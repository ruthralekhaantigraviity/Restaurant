import mongoose from 'mongoose';
import { sendTrialApprovedEmail, sendTrialRejectedEmail, sendTrialStartedEmail, sendManualFreezeEmail, sendManualUnfreezeEmail, sendSubscriptionSuccessEmail, sendWelcomeEmail } from '../utils/emailService.js';
import { broadcastToRestaurant } from '../config/websocket.js';
import Restaurant from '../models/Restaurant.js';
import User from '../models/User.js';
import Order from '../models/Order.js';
import Plan from '../models/Plan.js';
import Ticket from '../models/Ticket.js';
import Notification from '../models/Notification.js';
import Branch from '../models/Branch.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import DeliveryWithdrawal from '../models/DeliveryWithdrawal.js';
import { invalidateSubscriptionCache } from '../middleware/subscriptionMiddleware.js';
import { invalidateAuthCache } from '../middleware/authMiddleware.js';
import { notifyUserWithPush } from '../utils/pushService.js';

// @desc    Get global stats
// @route   GET /api/super-admin/stats
// @access  Private/SuperAdmin
export const getStats = async (req, res) => {
    try {
        const activeRestaurantsList = await Restaurant.find({ isDeleted: { $ne: true } }).select('_id').lean();
        const activeRestaurantIds = activeRestaurantsList.map(r => r._id);

        const [
            totalRestaurants,
            activeRestaurants,
            pendingRestaurants,
            frozenRestaurants,
            totalUsers,
            totalOrders,
            activeSubscribedRestaurants,
            restaurantsCommission,
            paidOrders
        ] = await Promise.all([
            Restaurant.countDocuments({ isDeleted: { $ne: true } }),
            Restaurant.countDocuments({ 
                isDeleted: { $ne: true }, 
                status: 'Active', 
                approvalStatus: 'Approved', 
                'subscription.status': { $nin: ['Cancelled', 'Frozen', 'Expired', 'Suspended', 'Inactive'] } 
            }),
            Restaurant.countDocuments({ isDeleted: { $ne: true }, approvalStatus: 'Pending' }),
            Restaurant.countDocuments({ isDeleted: { $ne: true }, 'subscription.status': 'Frozen' }),
            User.countDocuments({ isDeleted: { $ne: true } }),
            Order.countDocuments({ isDeleted: { $ne: true } }),
            Restaurant.find(
                { approvalStatus: { $ne: 'Rejected' }, 'subscription.status': { $ne: 'Cancelled' }, isDeleted: { $ne: true } },
                '_id subscription'
            ).lean(),
            Restaurant.find({ isDeleted: { $ne: true } }, '_id commissionRate').lean(),
            Order.find({ isPaid: true }, 'restaurantId totalPrice').lean()
        ]);

        // Calculate real MRR from active restaurant subscriptions
        let totalRevenue = 0;
        activeSubscribedRestaurants.forEach(r => {
            const planPrice = (r.subscription?.price && r.subscription.price > 100)
                ? r.subscription.price 
                : (r.subscription?.plan === 'Enterprise' ? 12999 : r.subscription?.plan === 'Pro' ? 5999 : 2999);
            const cycle = r.subscription?.billingCycle || 'monthly';
            totalRevenue += cycle === 'yearly' ? Math.round(planPrice / 12) : planPrice;
        });

        // Calculate total commission earned across all registered subscribed restaurants from customer food orders
        const restaurantRevenueMap = {};
        paidOrders.forEach(o => {
            if (o.restaurantId) {
                const rId = o.restaurantId.toString();
                restaurantRevenueMap[rId] = (restaurantRevenueMap[rId] || 0) + (o.totalPrice || 0);
            }
        });

        let totalCommission = 0;
        restaurantsCommission.forEach(r => {
            const rev = restaurantRevenueMap[r._id.toString()] || 0;
            const rate = r.commissionRate !== undefined && r.commissionRate !== null ? r.commissionRate : 5; // Default 5% platform commission if set
            totalCommission += (rev * rate) / 100;
        });

        res.json({
            totalRestaurants,
            activeRestaurants,
            pendingRestaurants,
            frozenRestaurants,
            totalUsers,
            totalOrders,
            totalRevenue,
            totalCommission: Math.round(totalCommission)
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all restaurants
// @route   GET /api/super-admin/restaurants
// @access  Private/SuperAdmin
export const getRestaurants = async (req, res) => {
    try {
        const [restaurants, revenues, users, payments] = await Promise.all([
            Restaurant.find({ isDeleted: { $ne: true } })
                .select('_id name status approvalStatus verificationStatus isActive isDeleted subscription ownerId address city phone contactEmail posConfig billingConfig createdAt')
                .populate('ownerId', 'name email phoneNumber')
                .sort({ createdAt: -1 })
                .lean(),
            Order.aggregate([
                { $match: { isPaid: true } },
                { $group: { _id: "$restaurantId", totalRevenue: { $sum: "$totalPrice" } } }
            ]),
            User.find({ role: { $in: ['RestaurantAdmin', 'Admin'] } })
                .select('_id name email phoneNumber restaurantId')
                .lean(),
            SubscriptionPayment.find({ status: 'Completed' })
                .select('restaurantId planName amount createdAt status')
                .sort({ createdAt: -1 })
                .lean()
        ]);

        const revMap = {};
        revenues.forEach(r => {
            if (r._id) revMap[r._id.toString()] = r.totalRevenue;
        });

        const paymentMap = {};
        payments.forEach(p => {
            if (p.restaurantId && !paymentMap[p.restaurantId.toString()]) {
                paymentMap[p.restaurantId.toString()] = p;
            }
        });

        const result = (restaurants || []).map(r => {
            let owner = r.ownerId;
            if (!owner || !owner.name || typeof owner === 'string') {
                const matchedUser = users.find(u => 
                    (u.restaurantId && u.restaurantId.toString() === r._id.toString()) || 
                    (r.contactEmail && u.email && u.email.toLowerCase() === r.contactEmail.toLowerCase())
                );
                if (matchedUser) {
                    owner = {
                        _id: matchedUser._id,
                        name: matchedUser.name,
                        email: matchedUser.email,
                        phoneNumber: matchedUser.phoneNumber || r.phone
                    };
                } else {
                    owner = {
                        name: r.name ? `${r.name} Admin` : 'Authorized Admin',
                        email: r.contactEmail || 'N/A',
                        phoneNumber: r.phone || 'N/A'
                    };
                }
            }

            const sub = r.subscription || {};
            let verifiedPaymentStatus = sub.paymentStatus || 'Pending';
            const hasPaidTransaction = !!paymentMap[r._id.toString()];

            if (hasPaidTransaction) {
                verifiedPaymentStatus = 'Paid';
            } else if (sub.paymentStatus === 'Paid' && !sub.trialActive) {
                verifiedPaymentStatus = 'Paid';
            } else if (sub.trialActive || sub.paymentStatus === 'Trial') {
                verifiedPaymentStatus = 'Trial';
            } else {
                verifiedPaymentStatus = sub.paymentStatus || 'Pending';
            }

            return {
                ...r,
                name: r.name || (owner?.name ? `${owner.name}'s Restaurant` : 'Partner Restaurant'),
                ownerId: owner,
                contactEmail: r.contactEmail || owner?.email || '',
                subscription: {
                    ...sub,
                    paymentStatus: verifiedPaymentStatus
                },
                hasVerifiedPayment: hasPaidTransaction,
                totalRevenue: revMap[r._id.toString()] || 0
            };
        });

        res.json(result);
    } catch (error) {
        console.error("getRestaurants error:", error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update restaurant subscription
// @route   PUT /api/super-admin/restaurants/:id/subscription
// @access  Private/SuperAdmin
export const updateSubscription = async (req, res) => {
    const { status, plan, expiryDate, billingCycle, price } = req.body;
    try {
        const restaurant = await Restaurant.findById(req.params.id);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        if (!restaurant.subscription) restaurant.subscription = {};
        if (status) restaurant.subscription.status = status;
        if (plan) {
            restaurant.subscription.plan = plan;
            const isPaidPlan = ['Basic', 'Starter', 'Pro', 'Professional', 'Enterprise', 'Custom', 'Custom SaaS'].includes(plan);
            if (isPaidPlan) {
                restaurant.subscription.trialActive = false;
                restaurant.subscription.paymentStatus = 'Paid';
                restaurant.subscription.manualFreeze = false;
                restaurant.subscription.freezeReason = '';
                if (!restaurant.subscription.subscriptionStartDate) {
                    restaurant.subscription.subscriptionStartDate = new Date();
                }
                if (!restaurant.subscription.price && price === undefined) {
                    restaurant.subscription.price = plan === 'Enterprise' ? 199 : (plan === 'Pro' || plan === 'Professional' ? 99 : 49);
                }
            }
        }
        if (billingCycle) restaurant.subscription.billingCycle = billingCycle;
        if (price !== undefined) restaurant.subscription.price = Number(price);
        if (expiryDate) {
            restaurant.subscription.expiryDate = expiryDate;
            restaurant.subscription.subscriptionEndDate = expiryDate;
        } else if (plan && !restaurant.subscription.subscriptionEndDate) {
            const defaultEnd = new Date();
            defaultEnd.setDate(defaultEnd.getDate() + (restaurant.subscription.billingCycle === 'yearly' ? 365 : 30));
            restaurant.subscription.expiryDate = defaultEnd;
            restaurant.subscription.subscriptionEndDate = defaultEnd;
        }

        await restaurant.save();

        // Notify restaurant owner on subscription plan update
        if (plan || status === 'Active') {
            User.findById(restaurant.ownerId).select('email name').lean()
                .then((owner) => {
                    const targetEmail = owner?.email || restaurant.contactEmail || restaurant.email;
                    if (targetEmail) {
                        return sendSubscriptionSuccessEmail({
                            email: targetEmail,
                            name: owner?.name || restaurant.name,
                            restaurantName: restaurant.name,
                            plan: restaurant.subscription?.plan || plan,
                            billingCycle: restaurant.subscription?.billingCycle || 'monthly',
                            price: restaurant.subscription?.price || 0,
                            expiryDate: restaurant.subscription?.subscriptionEndDate || restaurant.subscription?.expiryDate
                        });
                    }
                })
                .catch((err) => console.error('SuperAdmin updateSubscription email error:', err.message));
        }

        res.json(restaurant);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update restaurant visibility status (Active, Inactive, Suspended, Deleted)
// @route   PUT /api/super-admin/restaurants/:id/status
// @access  Private/SuperAdmin
export const updateRestaurantVisibilityStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        const validStatuses = ['Active', 'Inactive', 'Suspended', 'Deleted'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ 
                message: `Invalid status. Must be one of: ${validStatuses.join(', ')}` 
            });
        }

        const restaurant = await Restaurant.findById(id);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        restaurant.status = status;
        if (status === 'Active') {
            restaurant.isActive = true;
            restaurant.isDeleted = false;
            restaurant.deletedAt = null;
            restaurant.deletedBy = null;
            if (restaurant.subscription && (restaurant.subscription.status === 'Suspended' || restaurant.subscription.status === 'Frozen')) {
                restaurant.subscription.status = 'Active';
            }
        } else if (status === 'Inactive') {
            restaurant.isActive = false;
            restaurant.isDeleted = false;
        } else if (status === 'Suspended') {
            restaurant.isActive = false;
            restaurant.isDeleted = false;
            if (restaurant.subscription) {
                restaurant.subscription.status = 'Suspended';
            }
        } else if (status === 'Deleted') {
            restaurant.isActive = false;
            restaurant.isDeleted = true;
            restaurant.deletedAt = new Date();
            restaurant.deletedBy = req.user._id;
        }

        await restaurant.save();

        res.json({
            message: `Restaurant status updated to ${status} successfully`,
            restaurant
        });
    } catch (error) {
        console.error("Failed to update restaurant status:", error);
        res.status(500).json({ message: error.message || 'Failed to update restaurant status' });
    }
};

// @desc    Restore a soft-deleted or inactive restaurant
// @route   PUT /api/super-admin/restaurants/:id/restore
// @access  Private/SuperAdmin
export const restoreRestaurant = async (req, res) => {
    try {
        const { id } = req.params;
        const restaurant = await Restaurant.findById(id);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        restaurant.status = 'Active';
        restaurant.isActive = true;
        restaurant.isDeleted = false;
        restaurant.deletedAt = null;
        restaurant.deletedBy = null;
        if (restaurant.subscription && (restaurant.subscription.status === 'Suspended' || restaurant.subscription.status === 'Frozen')) {
            restaurant.subscription.status = 'Active';
        }

        await restaurant.save();

        res.json({
            message: 'Restaurant restored and activated successfully',
            restaurant
        });
    } catch (error) {
        console.error("Failed to restore restaurant:", error);
        res.status(500).json({ message: error.message || 'Failed to restore restaurant' });
    }
};

// @desc    Delete a restaurant and cascade delete all its employers, orders, menus, and data
// @route   DELETE /api/super-admin/restaurants/:id
// @access  Private/SuperAdmin
export const deleteRestaurant = async (req, res) => {
    try {
        const { id } = req.params;

        const restaurant = await Restaurant.findById(id);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        // Dynamically import models for cascade deletion
        const [
            { default: Branch },
            { default: RestaurantVerification },
            { default: MenuItem },
            { default: Table },
            { default: Category },
            { default: Order },
            { default: User },
            { default: KOT },
            { default: DeliveryPartner },
            { default: Attendance },
            { default: Leave },
            { default: Payroll },
            { default: Expense },
            { default: Inventory },
            { default: Notification },
            { default: ServiceRequest },
            { default: Reservation },
            { default: Payment }
        ] = await Promise.all([
            import('../models/Branch.js'),
            import('../models/RestaurantVerification.js'),
            import('../models/MenuItem.js'),
            import('../models/Table.js'),
            import('../models/Category.js'),
            import('../models/Order.js'),
            import('../models/User.js'),
            import('../models/KOT.js'),
            import('../models/DeliveryPartner.js'),
            import('../models/Attendance.js'),
            import('../models/Leave.js'),
            import('../models/Payroll.js'),
            import('../models/Expense.js'),
            import('../models/Inventory.js'),
            import('../models/Notification.js'),
            import('../models/ServiceRequest.js'),
            import('../models/Reservation.js'),
            import('../models/Payment.js')
        ]);

        // Cascade delete all associated records
        await Promise.all([
            Branch.deleteMany({ restaurantId: id }),
            RestaurantVerification.deleteMany({ restaurantId: id }),
            MenuItem.deleteMany({ restaurantId: id }),
            Table.deleteMany({ restaurantId: id }),
            Category.deleteMany({ restaurantId: id }),
            Order.deleteMany({ restaurantId: id }),
            // Delete employers/staff associated with this restaurant, but preserve SuperAdmin accounts
            User.deleteMany({ 
                role: { $ne: 'SuperAdmin' },
                $or: [
                    { restaurantId: id },
                    ...(restaurant.ownerId ? [{ _id: restaurant.ownerId }] : [])
                ]
            }),
            KOT.deleteMany({ restaurantId: id }),
            DeliveryPartner.deleteMany({ restaurantId: id }),
            Attendance.deleteMany({ restaurantId: id }),
            Leave.deleteMany({ restaurantId: id }),
            Payroll.deleteMany({ restaurantId: id }),
            Expense.deleteMany({ restaurantId: id }),
            Inventory.deleteMany({ restaurantId: id }),
            Notification.deleteMany({ restaurantId: id }),
            ServiceRequest.deleteMany({ restaurantId: id }),
            Reservation.deleteMany({ restaurantId: id }),
            Payment.deleteMany({ restaurantId: id })
        ]);

        // Permanently remove the restaurant
        await Restaurant.findByIdAndDelete(id);

        res.json({ 
            message: 'Restaurant and all associated employers, orders, menus, and operations deleted successfully.' 
        });
    } catch (error) {
        console.error("Failed to delete restaurant:", error);
        res.status(500).json({ message: error.message || 'Failed to delete restaurant' });
    }
};

// --- PLAN MANAGEMENT ---

export const getPlans = async (req, res) => {
    try {
        const { ensureDefaultPlansSeeded } = await import('../utils/subscriptionHelper.js');
        await ensureDefaultPlansSeeded();
        const plans = await Plan.find().sort({ monthlyPrice: 1, createdAt: 1 });
        res.json(plans);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const createPlan = async (req, res) => {
    try {
        const payload = { ...req.body };
        if (payload.monthlyPrice === undefined && payload.price !== undefined) payload.monthlyPrice = Number(payload.price);
        if (payload.yearlyPrice === undefined && payload.price !== undefined) payload.yearlyPrice = Number(payload.price);
        if (payload.isActive === undefined) payload.isActive = true;
        const plan = await Plan.create(payload);
        res.status(201).json(plan);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const updatePlan = async (req, res) => {
    try {
        const payload = { ...req.body };
        if (payload.monthlyPrice === undefined && payload.price !== undefined) payload.monthlyPrice = Number(payload.price);
        if (payload.yearlyPrice === undefined && payload.price !== undefined) payload.yearlyPrice = Number(payload.price);
        const plan = await Plan.findByIdAndUpdate(req.params.id, payload, { new: true });
        res.json(plan);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const deletePlan = async (req, res) => {
    try {
        const plan = await Plan.findById(req.params.id);
        if (!plan) {
            return res.status(404).json({ message: 'Plan not found' });
        }

        // Validate if any restaurant is currently subscribed to this plan
        const subscribedCount = await Restaurant.countDocuments({ 'subscription.plan': plan.name });
        if (subscribedCount > 0) {
            return res.status(400).json({ 
                message: `Cannot delete plan "${plan.name}" because ${subscribedCount} restaurant(s) are currently subscribed to it. Please deactivate the plan instead.` 
            });
        }

        await Plan.findByIdAndDelete(req.params.id);
        res.json({ message: 'Plan removed' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// --- SUPPORT TICKETS ---

export const getTickets = async (req, res) => {
    try {
        const tickets = await Ticket.find().populate('restaurantId', 'name email').sort({ createdAt: -1 });
        res.json(tickets);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateTicket = async (req, res) => {
    try {
        const ticket = await Ticket.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
        res.json(ticket);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

export const deleteTicket = async (req, res) => {
    try {
        const ticket = await Ticket.findById(req.params.id);
        if (!ticket) {
            return res.status(404).json({ message: 'Ticket not found' });
        }
        await Ticket.findByIdAndDelete(req.params.id);
        res.json({ message: 'Ticket deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};


// --- RESTAURANT APPROVAL ---

export const updateApprovalStatus = async (req, res) => {
    try {
        const restaurant = await Restaurant.findById(req.params.id);
        if (!restaurant) return res.status(404).json({ message: 'Restaurant not found' });
        
        if (req.body.approvalStatus) {
            restaurant.approvalStatus = req.body.approvalStatus;
            if (req.body.approvalStatus === 'Approved') {
                restaurant.verificationStatus = 'Verified';
                if (!restaurant.subscription) restaurant.subscription = {};
                // Do not unlock expired or pending-trial accounts without trial approval or paid dates

                try {
                    const RestaurantVerification = (await import('../models/RestaurantVerification.js')).default;
                    const verif = await RestaurantVerification.findOne({ restaurantId: restaurant._id });
                    if (verif) {
                        verif.status = 'Verified';
                        await verif.save();
                    }
                } catch (vErr) {
                    console.error("Failed to sync verification record on approval", vErr);
                }
            } else if (req.body.approvalStatus === 'Rejected') {
                restaurant.verificationStatus = 'Rejected';
            }
        }
        if (req.body.commissionRate !== undefined) restaurant.commissionRate = req.body.commissionRate;
        
        await restaurant.save();
        invalidateSubscriptionCache(restaurant._id);
        invalidateAuthCache(restaurant._id);
        res.json(restaurant);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all notifications for Super Admin
// @route   GET /api/super-admin/notifications
// @access  Private/SuperAdmin
export const getSuperAdminNotifications = async (req, res) => {
    try {
        // Get notifications that are either flagged as super-admin-only,
        // or are System type with no restaurantId (legacy support)
        const notifications = await Notification.find({
            $or: [
                { isSuperAdminOnly: true },
                { type: 'System', restaurantId: { $exists: false } },
                { type: 'System', restaurantId: null }
            ]
        }).sort({ createdAt: -1 }).limit(200);
        res.json(notifications);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Mark notification as read for Super Admin
// @route   PUT /api/super-admin/notifications/:id/read
// @access  Private/SuperAdmin
export const markSuperAdminNotificationAsRead = async (req, res) => {
    try {
        const notification = await Notification.findById(req.params.id);
        if (!notification) {
            return res.status(404).json({ message: 'Notification not found' });
        }
        notification.read = true;
        await notification.save();
        res.json(notification);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Mark all notifications as read for Super Admin
// @route   PUT /api/super-admin/notifications/read-all
// @access  Private/SuperAdmin
export const markAllSuperAdminNotificationsAsRead = async (req, res) => {
    try {
        await Notification.updateMany(
            {
                read: false,
                $or: [
                    { isSuperAdminOnly: true },
                    { type: 'System', restaurantId: { $exists: false } },
                    { type: 'System', restaurantId: null }
                ]
            },
            { $set: { read: true } }
        );
        res.json({ message: 'All notifications marked as read' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all users on the platform
// @route   GET /api/super-admin/users
// @access  Private/SuperAdmin
export const getAllUsers = async (req, res) => {
    try {
        const users = await User.find().populate('restaurantId', 'name email').sort({ createdAt: -1 });
        res.json(users);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Toggle user status (active/inactive)
// @route   PUT /api/super-admin/users/:id/status
// @access  Private/SuperAdmin
export const updateUserStatus = async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        user.isActive = !user.isActive;
        await user.save();
        res.json(user);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Delete a user from the platform
// @route   DELETE /api/super-admin/users/:id
// @access  Private/SuperAdmin
export const deleteUser = async (req, res) => {
    try {
        const user = await User.findById(req.params.id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Prevent self-deletion
        if (req.user._id.toString() === req.params.id) {
            return res.status(400).json({ message: 'You cannot delete your own Super Admin account' });
        }

        await User.findByIdAndDelete(req.params.id);
        res.json({ message: 'User deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Broadcast a new system alert/notification
// @route   POST /api/super-admin/notifications/broadcast
// @access  Private/SuperAdmin
export const broadcastNotification = async (req, res) => {
    const { title, desc, type, restaurantId } = req.body;
    try {
        const payload = {
            title,
            desc,
            type: type || 'System',
            read: false
        };
        if (restaurantId) {
            payload.restaurantId = restaurantId;
        }
        const notification = await Notification.create(payload);
        res.status(201).json(notification);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

// @desc    Delete a system notification
// @route   DELETE /api/super-admin/notifications/:id
// @access  Private/SuperAdmin
export const deleteSuperAdminNotification = async (req, res) => {
    try {
        const notification = await Notification.findById(req.params.id);
        if (!notification) {
            return res.status(404).json({ message: 'Notification not found' });
        }
        await Notification.findByIdAndDelete(req.params.id);
        res.json({ message: 'Notification deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all subscription billing history
// @route   GET /api/super-admin/billing-history
// @access  Private/SuperAdmin
export const getSubscriptionPayments = async (req, res) => {
    try {
        const payments = await SubscriptionPayment.find()
            .populate('restaurantId', 'name contactEmail')
            .sort({ createdAt: -1 })
            .limit(100)
            .lean();
        res.json(payments || []);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get platform subscription analytics
// @route   GET /api/super-admin/subscription-analytics
// @access  Private/SuperAdmin
export const getSubscriptionAnalytics = async (req, res) => {
    try {
        const allRestos = await Restaurant.find({}, 'name subscription createdAt').lean();
        const totalRestaurants = allRestos.length;

        let activeRestaurants = 0;
        let expiredRestaurants = 0;
        let cancelledRestaurants = 0;
        let activeBasic = 0;
        let activePro = 0;
        let activeEnt = 0;
        let mrr = 0;

        for (const r of allRestos) {
            const sub = r.subscription || {};
            const status = sub.status || 'Pending';
            const plan = (sub.plan || '').toLowerCase();
            const cycle = (sub.billingCycle || '').toLowerCase();
            const price = Number(sub.price) || 0;

            if (status === 'Active') {
                activeRestaurants++;
                if (plan.includes('pro')) activePro++;
                else if (plan.includes('ent')) activeEnt++;
                else activeBasic++;

                if (cycle === 'yearly') {
                    mrr += (price || 490) / 12;
                } else {
                    mrr += price || 49;
                }
            } else if (status === 'Expired') {
                expiredRestaurants++;
            } else if (status === 'Cancelled') {
                cancelledRestaurants++;
            }
        }

        mrr = Math.round(mrr);
        const arr = mrr * 12;

        const churnRate = totalRestaurants > 0 ? Number(((cancelledRestaurants / totalRestaurants) * 100).toFixed(1)) : 0;
        const renewalRate = totalRestaurants > 0 ? Number(((activeRestaurants / (activeRestaurants + expiredRestaurants || 1)) * 100).toFixed(1)) : 100;

        res.json({
            stats: {
                totalSubscriptions: totalRestaurants,
                activeSubscriptions: activeRestaurants,
                basicSubscribers: activeBasic,
                proSubscribers: activePro,
                enterpriseSubscribers: activeEnt,
                monthlyRecurringRevenue: mrr,
                annualRecurringRevenue: arr,
                renewalRate,
                churnRate
            },
            trends: {
                subscriptionGrowth: [
                    { month: 'Jan', count: 12 },
                    { month: 'Feb', count: 18 },
                    { month: 'Mar', count: 25 },
                    { month: 'Apr', count: 32 },
                    { month: 'May', count: 45 },
                    { month: 'Jun', count: totalRestaurants || 50 }
                ],
                revenueByPlan: [
                    { plan: 'Basic', revenue: activeBasic * 49 },
                    { plan: 'Pro', revenue: activePro * 99 },
                    { plan: 'Enterprise', revenue: activeEnt * 199 }
                ],
                planDistribution: [
                    { name: 'Basic', value: activeBasic },
                    { name: 'Pro', value: activePro },
                    { name: 'Enterprise', value: activeEnt }
                ]
            }
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update restaurant custom modules & limits directly (Super Admin)
// @route   PUT /api/super-admin/restaurants/:id/modules
// @access  Private/SuperAdmin
export const updateRestaurantModules = async (req, res) => {
    try {
        const { id } = req.params;
        const { modules, branchLimit, staffLimit, isCustomBillingActive, customPlanName } = req.body;

        const restaurant = await Restaurant.findById(id);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        if (!restaurant.billingConfig) {
            restaurant.billingConfig = { modules: {}, paymentMethods: {} };
        }

        if (isCustomBillingActive !== undefined) {
            restaurant.billingConfig.isCustomBillingActive = Boolean(isCustomBillingActive);
        } else {
            restaurant.billingConfig.isCustomBillingActive = true;
        }

        if (customPlanName) {
            restaurant.billingConfig.customPlanName = customPlanName;
        }

        if (branchLimit !== undefined) {
            restaurant.billingConfig.branchLimit = Number(branchLimit);
        }

        if (staffLimit !== undefined) {
            restaurant.billingConfig.staffLimit = Number(staffLimit);
        }

        if (modules) {
            restaurant.billingConfig.modules = {
                ...restaurant.billingConfig.modules,
                ...modules
            };

            // Sync kitchenMode, kotEnabled, kdsEnabled in restaurantConfig
            if (!restaurant.restaurantConfig) restaurant.restaurantConfig = {};
            if (!restaurant.restaurantConfig.orderKitchen) restaurant.restaurantConfig.orderKitchen = {};

            if (modules.kot !== undefined) {
                restaurant.restaurantConfig.orderKitchen.kotEnabled = modules.kot;
            }
            if (modules.kds !== undefined) {
                restaurant.restaurantConfig.orderKitchen.kdsEnabled = modules.kds;
                restaurant.restaurantConfig.orderKitchen.kitchenMode = modules.kds ? 'KDS' : 'KOT_ONLY';
            }
        }

        await restaurant.save();

        res.json({
            success: true,
            message: `Custom module permissions updated for "${restaurant.name}"!`,
            data: restaurant.billingConfig
        });
    } catch (error) {
        console.error('Error updating restaurant modules:', error);
        res.status(500).json({ message: error.message || 'Server error updating modules' });
    }
};

// ============================================================================
// 7-DAY FREE TRIAL & SUBSCRIPTION MANAGEMENT CONTROLLERS
// ============================================================================

// @desc    Get all free trial subscription requests
// @route   GET /api/super-admin/trial-requests
// @access  Private/SuperAdmin
export const getTrialRequests = async (req, res) => {
    try {
        const { status } = req.query;
        let query = {
            $or: [
                { 'subscription.paymentStatus': 'Trial' },
                { 'subscription.trialRequestDate': { $exists: true } },
                { 'subscription.status': { $in: ['Pending Approval', 'Active', 'Frozen', 'Expired', 'Rejected'] } }
            ]
        };

        if (status && status !== 'All') {
            if (status === 'Pending') {
                query = { 'subscription.status': 'Pending Approval' };
            } else if (status === 'Frozen') {
                query = { $or: [{ 'subscription.status': 'Frozen' }, { 'subscription.manualFreeze': true }] };
            } else {
                query = { 'subscription.status': status };
            }
        }

        const restaurants = await Restaurant.find(query)
            .select('name address phone subscription approvalStatus verificationStatus ownerId createdAt')
            .populate('ownerId', 'name email phoneNumber')
            .populate('subscription.approvedBy', 'name email')
            .sort({ 'subscription.trialRequestDate': -1, createdAt: -1 })
            .lean();

        // Ensure active / paid subscriptions have clean approval details
        const enriched = (restaurants || []).map(r => {
            if (!r.subscription) r.subscription = {};
            const isLive = r.subscription.status === 'Active' || r.subscription.paymentStatus === 'Paid';
            if (isLive && !r.subscription.approvedBy) {
                r.subscription.approvedBy = { name: 'SuperAdmin' };
            }
            if (isLive && !r.subscription.approvedAt) {
                r.subscription.approvedAt = r.subscription.startDate || r.createdAt;
            }
            return r;
        });

        res.json(enriched);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Approve a 7-day free trial request (starts the 7-day countdown)
// @route   POST /api/super-admin/trial-requests/:id/approve
// @access  Private/SuperAdmin
export const approveTrialRequest = async (req, res) => {
    try {
        const restaurant = await Restaurant.findById(req.params.id).populate('ownerId');
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        const now = new Date();
        const trialEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 full days from exact approval timestamp

        if (!restaurant.subscription) restaurant.subscription = {};
        restaurant.subscription.status = 'Active';
        restaurant.subscription.trialActive = true;
        restaurant.subscription.trialStartDate = now;
        restaurant.subscription.trialEndDate = trialEnd;
        restaurant.subscription.expiryDate = trialEnd;
        restaurant.subscription.approvedBy = req.user._id;
        restaurant.subscription.approvedAt = now;
        restaurant.subscription.paymentStatus = 'Trial';
        restaurant.subscription.manualFreeze = false;
        restaurant.subscription.freezeReason = '';
        restaurant.subscription.rejectionReason = '';
        restaurant.subscription.reminderSent24h = false;

        restaurant.approvalStatus = 'Approved';
        restaurant.verificationStatus = 'Verified';
        restaurant.isActive = true;

        await restaurant.save();

        try {
            const RestaurantVerification = (await import('../models/RestaurantVerification.js')).default;
            await RestaurantVerification.findOneAndUpdate(
                { restaurantId: restaurant._id },
                { $set: { status: 'Verified' } }
            );
        } catch (_) {}

        broadcastToRestaurant(restaurant._id, 'subscription_updated', {
            restaurantId: String(restaurant._id),
            subscription: restaurant.subscription
        });

        // Create in-app notification for owner
        try {
            await Notification.create({
                title: 'Free Trial Approved! 🎉',
                desc: `Super Admin has approved your 7-Day Free Trial. Your 7-day countdown has begun and will expire on ${trialEnd.toLocaleDateString()}.`,
                type: 'System',
                restaurantId: restaurant._id
            });
        } catch (notifErr) {
            console.error('Approval notification error:', notifErr.message);
        }

        // Email Owner: Trigger 2 (Approved) & Trigger 4 (Trial Started)
        const ownerEmail = restaurant.ownerId?.email;
        const ownerName = restaurant.ownerId?.name || restaurant.name;
        if (ownerEmail) {
            sendTrialApprovedEmail({
                email: ownerEmail,
                name: ownerName,
                restaurantName: restaurant.name,
                trialStartDate: now,
                trialEndDate: trialEnd,
                plan: restaurant.subscription.plan
            }).catch(e => console.error('Trial approved email error:', e.message));

            sendTrialStartedEmail({
                email: ownerEmail,
                name: ownerName,
                restaurantName: restaurant.name,
                trialEndDate: trialEnd,
                plan: restaurant.subscription.plan
            }).catch(e => console.error('Trial started email error:', e.message));
        }

        res.json({
            message: '7-Day Free Trial approved successfully! The 7-day countdown has begun.',
            restaurant
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Reject a free trial request
// @route   POST /api/super-admin/trial-requests/:id/reject
// @access  Private/SuperAdmin
export const rejectTrialRequest = async (req, res) => {
    try {
        const { reason } = req.body;
        const restaurant = await Restaurant.findById(req.params.id).populate('ownerId');
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        const rejectionReason = reason || 'Documentation criteria or verification requirements not met.';

        if (!restaurant.subscription) restaurant.subscription = {};
        restaurant.subscription.status = 'Rejected';
        restaurant.subscription.trialActive = false;
        restaurant.subscription.rejectedAt = new Date();
        restaurant.subscription.rejectionReason = rejectionReason;
        restaurant.approvalStatus = 'Rejected';

        await restaurant.save();

        broadcastToRestaurant(restaurant._id, 'subscription_updated', {
            restaurantId: String(restaurant._id),
            subscription: restaurant.subscription
        });

        // Email Owner: Trigger 3 (Rejected)
        const ownerEmail = restaurant.ownerId?.email;
        const ownerName = restaurant.ownerId?.name || restaurant.name;
        if (ownerEmail) {
            sendTrialRejectedEmail({
                email: ownerEmail,
                name: ownerName,
                restaurantName: restaurant.name,
                rejectionReason
            }).catch(e => console.error('Trial rejected email error:', e.message));
        }

        res.json({
            message: 'Free trial request rejected.',
            restaurant
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Manually freeze a restaurant dashboard
// @route   POST /api/super-admin/restaurants/:id/freeze
// @access  Private/SuperAdmin
export const manualFreezeRestaurant = async (req, res) => {
    try {
        const { reason } = req.body;
        const restaurant = await Restaurant.findById(req.params.id).populate('ownerId');
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        const freezeReason = reason || 'Administrative freeze placed by Super Admin.';
        const frozenAt = new Date();

        if (!restaurant.subscription) restaurant.subscription = {};
        restaurant.subscription.status = 'Frozen';
        restaurant.subscription.manualFreeze = true;
        restaurant.subscription.freezeReason = freezeReason;
        restaurant.subscription.frozenAt = frozenAt;

        await restaurant.save();

        broadcastToRestaurant(restaurant._id, 'subscription_updated', {
            restaurantId: String(restaurant._id),
            subscription: restaurant.subscription
        });

        // Email Owner: Trigger 9 (Manually frozen)
        const ownerEmail = restaurant.ownerId?.email;
        const ownerName = restaurant.ownerId?.name || restaurant.name;
        if (ownerEmail) {
            sendManualFreezeEmail({
                email: ownerEmail,
                name: ownerName,
                restaurantName: restaurant.name,
                freezeReason,
                frozenAt
            }).catch(e => console.error('Manual freeze email error:', e.message));
        }

        res.json({
            message: `Restaurant "${restaurant.name}" dashboard has been manually frozen.`,
            restaurant
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Manually unfreeze a restaurant dashboard (only if subscription is valid)
// @route   POST /api/super-admin/restaurants/:id/unfreeze
// @access  Private/SuperAdmin
export const manualUnfreezeRestaurant = async (req, res) => {
    try {
        const restaurant = await Restaurant.findById(req.params.id).populate('ownerId');
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        const sub = restaurant.subscription || {};
        const now = new Date();

        // STRICT VALIDATION: Do not allow unfreezing to bypass expired trial or unpaid subscription
        if (sub.status === 'Pending Approval') {
            return res.status(400).json({
                message: 'Cannot unfreeze: Free trial request is still pending approval. Please approve the trial request instead.'
            });
        }

        if (sub.paymentStatus === 'Trial') {
            if (!sub.trialStartDate || !sub.trialEndDate || now > new Date(sub.trialEndDate)) {
                return res.status(400).json({
                    message: 'Cannot unfreeze restaurant: 7-day free trial has expired. The restaurant owner must purchase or renew an active subscription plan.'
                });
            }
        } else if (sub.paymentStatus === 'Paid') {
            if (sub.subscriptionEndDate && now > new Date(sub.subscriptionEndDate)) {
                return res.status(400).json({
                    message: 'Cannot unfreeze restaurant: Paid subscription has expired. The restaurant owner must renew payment.'
                });
            }
        } else if (sub.status === 'Expired' || sub.status === 'Inactive' || sub.status === 'Rejected') {
            return res.status(400).json({
                message: 'Cannot unfreeze restaurant: No active subscription found. Restaurant must have a valid trial or paid subscription.'
            });
        }

        restaurant.subscription.manualFreeze = false;
        restaurant.subscription.status = 'Active';
        restaurant.subscription.freezeReason = '';

        await restaurant.save();

        broadcastToRestaurant(restaurant._id, 'subscription_updated', {
            restaurantId: String(restaurant._id),
            subscription: restaurant.subscription
        });

        // Email Owner: Trigger 10 (Manually unfrozen)
        const ownerEmail = restaurant.ownerId?.email;
        const ownerName = restaurant.ownerId?.name || restaurant.name;
        if (ownerEmail) {
            sendManualUnfreezeEmail({
                email: ownerEmail,
                name: ownerName,
                restaurantName: restaurant.name,
                plan: restaurant.subscription.plan,
                status: 'Active'
            }).catch(e => console.error('Manual unfreeze email error:', e.message));
        }

        res.json({
            message: `Restaurant "${restaurant.name}" dashboard has been unfrozen successfully.`,
            restaurant
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    SuperAdmin creates restaurant with selected plan
// @route   POST /api/super-admin/restaurants
// @access  Private/SuperAdmin
export const createRestaurantBySuperAdmin = async (req, res) => {
    try {
        const { name, ownerName, email, password, phoneNumber, plan, billingCycle, paymentStatus, workingHours } = req.body;
        
        if (!name || !ownerName || !email || !password || !phoneNumber) {
            return res.status(400).json({ message: 'Restaurant name, owner name, email, password, and phone number are required.' });
        }

        const cleanEmail = email.toLowerCase().trim();
        const existingUser = await User.findOne({ email: cleanEmail });
        if (existingUser) {
            return res.status(400).json({ message: 'An account with this email address already exists.' });
        }

        const selectedPlan = plan || 'Starter';
        const chosenPaymentStatus = ['Paid', 'Trial', 'Pending'].includes(paymentStatus) ? paymentStatus : 'Pending';
        const expiryDate = new Date();
        if (billingCycle === 'yearly') {
            expiryDate.setFullYear(expiryDate.getFullYear() + 1);
        } else {
            expiryDate.setDate(expiryDate.getDate() + 30);
        }

        const restaurantId = new mongoose.Types.ObjectId();
        const userId = new mongoose.Types.ObjectId();

        const user = await User.create({
            _id: userId,
            name: ownerName.trim(),
            email: cleanEmail,
            password,
            phoneNumber: phoneNumber.trim(),
            role: 'RestaurantAdmin',
            restaurantId: restaurantId,
            isActive: true
        });

        const planPrice = selectedPlan === 'Enterprise' ? 199 : (selectedPlan === 'Pro' ? 99 : 49);

        const restaurant = await Restaurant.create({
            _id: restaurantId,
            name: name.trim(),
            contactEmail: cleanEmail,
            phone: phoneNumber.trim(),
            ownerId: user._id,
            approvalStatus: 'Approved',
            verificationStatus: 'Pending',
            isActive: true,
            isProfileApproved: true,
            status: 'Active',
            ...(Array.isArray(workingHours) && workingHours.length > 0 ? {
                workingHours: workingHours.map(w => ({
                    day: w.day,
                    openTime: w.openTime || '09:00',
                    closeTime: w.closeTime || '22:00',
                    isClosed: Boolean(w.isClosed)
                }))
            } : {}),
            subscription: {
                plan: selectedPlan,
                status: 'Active',
                billingCycle: billingCycle || 'monthly',
                trialActive: chosenPaymentStatus === 'Trial',
                paymentStatus: chosenPaymentStatus,
                manualFreeze: false,
                subscriptionStartDate: new Date(),
                subscriptionEndDate: expiryDate,
                startDate: new Date(),
                expiryDate,
                price: planPrice
            }
        });

        // Record a verified transaction if payment status is explicitly Paid
        if (chosenPaymentStatus === 'Paid') {
            await SubscriptionPayment.create({
                restaurantId: restaurant._id,
                planName: selectedPlan,
                amount: planPrice,
                billingCycle: billingCycle || 'monthly',
                paymentMethod: 'SuperAdmin Verified Transaction',
                transactionId: `SUB-TXN-${Date.now()}`,
                status: 'Completed',
                effectiveDate: new Date(),
                expiryDate
            });
        }

        await Branch.create({
            restaurantId: restaurant._id,
            name: 'Main Branch',
            address: 'Headquarters',
            phone: phoneNumber.trim(),
            isMain: true
        });

        sendWelcomeEmail({
            email: user.email,
            name: user.name,
            restaurantName: restaurant.name,
            plan: selectedPlan
        }).catch((err) => console.error('SuperAdmin createRestaurant welcome email error:', err.message));

        sendSubscriptionSuccessEmail({
            email: user.email,
            name: user.name,
            restaurantName: restaurant.name,
            plan: selectedPlan,
            billingCycle: billingCycle || 'monthly',
            price: restaurant.subscription?.price || 0,
            expiryDate: restaurant.subscription?.subscriptionEndDate || restaurant.subscription?.expiryDate
        }).catch((err) => console.error('SuperAdmin createRestaurant subscription email error:', err.message));

        const restaurantObj = restaurant.toObject ? restaurant.toObject() : { ...restaurant };
        restaurantObj.ownerId = {
            _id: user._id,
            name: user.name,
            email: user.email,
            phoneNumber: user.phoneNumber
        };

        res.status(201).json({
            message: `Restaurant "${restaurant.name}" created successfully with ${selectedPlan} plan.`,
            restaurant: restaurantObj,
            user: { _id: user._id, name: user.name, email: user.email, role: user.role }
        });
    } catch (error) {
        console.error('SuperAdmin Create Restaurant Error:', error);
        res.status(500).json({ message: error.message || 'Failed to create restaurant.' });
    }
};

const SUPER_ADMIN_PARTNER_QUERY = {
    $or: [
        { registeredByRole: 'SuperAdmin' },
        { partnerType: 'Independent' },
        { restaurantId: null }
    ]
};

// @desc    Get Super Admin / Platform-registered delivery partners with wallets & bank reviews
// @route   GET /api/super-admin/delivery-partners
// @access  Private/SuperAdmin
export const getSuperAdminDeliveryPartners = async (req, res) => {
    try {
        const partners = await DeliveryPartner.find(SUPER_ADMIN_PARTNER_QUERY)
            .populate('userId', 'name email phoneNumber isActive')
            .populate('restaurantId', 'name city')
            .sort({ createdAt: -1 })
            .lean();
        res.json(partners);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Register a Platform / Independent delivery partner by Super Admin
// @route   POST /api/super-admin/delivery-partners
// @access  Private/SuperAdmin
export const addSuperAdminDeliveryPartner = async (req, res) => {
    try {
        const {
            name, email, phoneNumber, vehicleType, vehicleModel,
            rcNumber, licenseNumber, password
        } = req.body;

        if (!name || !email || !phoneNumber) {
            return res.status(400).json({ message: 'Name, email, and mobile number are required.' });
        }

        const existing = await User.findOne({ email: String(email).trim().toLowerCase() });
        if (existing) {
            return res.status(400).json({ message: 'A user with this email already exists.' });
        }

        const user = await User.create({
            name: String(name).trim(),
            email: String(email).trim().toLowerCase(),
            phoneNumber: String(phoneNumber).trim(),
            role: 'DeliveryPartner',
            password: password || 'password123'
        });

        const partner = await DeliveryPartner.create({
            userId: user._id,
            restaurantId: null,
            partnerType: 'Independent',
            registeredByRole: 'SuperAdmin',
            verificationStatus: 'Approved',
            vehicleDetails: {
                type: vehicleType || 'Bike',
                model: vehicleModel || '',
                rcNumber: rcNumber || '',
                licenseNumber: licenseNumber || ''
            }
        });

        const populated = await DeliveryPartner.findById(partner._id)
            .populate('userId', 'name email phoneNumber isActive')
            .lean();

        res.status(201).json(populated);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get Super Admin / Platform delivery partner withdrawal requests
// @route   GET /api/super-admin/withdrawals
// @access  Private/SuperAdmin
export const getSuperAdminWithdrawals = async (req, res) => {
    try {
        const platformPartners = await DeliveryPartner.find(SUPER_ADMIN_PARTNER_QUERY).select('_id').lean();
        const partnerIds = platformPartners.map(p => p._id);

        const filter = { partnerId: { $in: partnerIds } };
        if (req.query.status && req.query.status !== 'All') {
            filter.status = req.query.status;
        }
        const withdrawals = await DeliveryWithdrawal.find(filter)
            .populate({
                path: 'partnerId',
                populate: [
                    { path: 'userId', select: 'name email phoneNumber' },
                    { path: 'restaurantId', select: 'name' }
                ]
            })
            .sort({ createdAt: -1 })
            .lean();
        res.json(withdrawals);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Approve, mark Paid, or Reject a delivery partner withdrawal request
// @route   PUT /api/super-admin/withdrawals/:id/review
// @access  Private/SuperAdmin
export const reviewSuperAdminWithdrawal = async (req, res) => {
    try {
        const { status, rejectionReason, transactionReference } = req.body;
        if (!['Approved', 'Paid', 'Rejected'].includes(status)) {
            return res.status(400).json({ message: 'Invalid withdrawal review status.' });
        }

        const withdrawal = await DeliveryWithdrawal.findById(req.params.id);
        if (!withdrawal) return res.status(404).json({ message: 'Withdrawal request not found.' });

        if (withdrawal.status === 'Rejected' || withdrawal.status === 'Paid') {
            return res.status(400).json({ message: `Withdrawal is already finalized as ${withdrawal.status}.` });
        }

        const partner = await DeliveryPartner.findById(withdrawal.partnerId);
        if (!partner) return res.status(404).json({ message: 'Delivery partner not found.' });

        withdrawal.status = status;
        withdrawal.reviewedBy = req.user._id;
        withdrawal.reviewedAt = new Date();

        if (status === 'Rejected') {
            withdrawal.rejectionReason = String(rejectionReason || 'Rejected by Super Admin').trim();
            // Refund reserved balance back to partner wallet once
            const refundAmt = Number(withdrawal.amount || 0);
            partner.walletBalance = Number(((partner.walletBalance || 0) + refundAmt).toFixed(2));
            partner.walletTransactions = partner.walletTransactions || [];
            partner.walletTransactions.unshift({
                type: 'WithdrawalRefund',
                amount: refundAmt,
                balanceAfter: partner.walletBalance,
                withdrawalId: withdrawal._id,
                description: `Refund for rejected withdrawal (${withdrawal.rejectionReason})`,
                createdAt: new Date()
            });
            await partner.save();
        } else if (status === 'Paid') {
            withdrawal.paidAt = new Date();
            withdrawal.transactionReference = String(transactionReference || `PAYOUT-${Date.now().toString().slice(-6)}`).trim();
            partner.withdrawnAmount = Number(((partner.withdrawnAmount || 0) + Number(withdrawal.amount || 0)).toFixed(2));
            await partner.save();
        }

        await withdrawal.save();

        await notifyUserWithPush({
            userId: partner.userId,
            title: `💸 Withdrawal ${status}`,
            desc: status === 'Rejected'
                ? `Your ₹${withdrawal.amount} withdrawal request was rejected: ${withdrawal.rejectionReason}. Amount refunded to wallet.`
                : status === 'Paid'
                    ? `Your ₹${withdrawal.amount} withdrawal has been paid (Ref: ${withdrawal.transactionReference}).`
                    : `Your ₹${withdrawal.amount} withdrawal request has been approved for payout.`,
            type: 'Alert',
            targetRole: ['DeliveryPartner'],
            metadata: { withdrawalId: withdrawal._id, status },
            wsEvent: 'withdrawal_updated',
            wsPayload: withdrawal,
            dedupeKey: `withdrawal_rev_${withdrawal._id}_${status}`
        });

        res.json(withdrawal);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Approve or Reject delivery partner bank account details change
// @route   PUT /api/super-admin/delivery-partners/:id/bank-review
// @access  Private/SuperAdmin
export const reviewPartnerBankDetails = async (req, res) => {
    try {
        const { status, reason } = req.body;
        if (!['Approved', 'Rejected'].includes(status)) {
            return res.status(400).json({ message: 'Status must be Approved or Rejected.' });
        }

        const partner = await DeliveryPartner.findById(req.params.id);
        if (!partner) return res.status(404).json({ message: 'Delivery partner not found.' });

        if (status === 'Approved') {
            const pending = partner.pendingBankDetails || {};
            if (!pending.accountNumber && !pending.upiId) {
                return res.status(400).json({ message: 'No pending bank details found to approve.' });
            }
            partner.bankDetails = {
                accountHolderName: pending.accountHolderName || '',
                accountNumber: pending.accountNumber || '',
                bankName: pending.bankName || '',
                ifscCode: pending.ifscCode || '',
                upiId: pending.upiId || '',
                verified: true
            };
            partner.pendingBankDetails = {};
            partner.bankReviewStatus = 'Approved';
            partner.bankRejectionReason = '';
            partner.bankAuditHistory = partner.bankAuditHistory || [];
            partner.bankAuditHistory.unshift({
                action: 'Approved',
                details: partner.bankDetails,
                reviewedBy: req.user._id,
                timestamp: new Date()
            });
        } else {
            partner.bankReviewStatus = 'Rejected';
            partner.bankRejectionReason = String(reason || 'Bank details could not be verified').trim();
            partner.bankAuditHistory = partner.bankAuditHistory || [];
            partner.bankAuditHistory.unshift({
                action: 'Rejected',
                details: partner.pendingBankDetails,
                reason: partner.bankRejectionReason,
                reviewedBy: req.user._id,
                timestamp: new Date()
            });
        }

        await partner.save();

        await notifyUserWithPush({
            userId: partner.userId,
            title: `🏦 Bank Details ${status}`,
            desc: status === 'Approved'
                ? 'Your updated bank account details have been approved and activated.'
                : `Your bank account update was rejected: ${partner.bankRejectionReason}`,
            type: 'Alert',
            targetRole: ['DeliveryPartner'],
            metadata: { partnerId: partner._id, status },
            wsEvent: 'bank_review_updated',
            wsPayload: { partnerId: partner._id, status },
            dedupeKey: `bank_rev_${partner._id}_${Date.now()}`
        });

        res.json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
