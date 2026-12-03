import User from '../models/User.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import DeliveryWithdrawal from '../models/DeliveryWithdrawal.js';
import Order from '../models/Order.js';
import Restaurant from '../models/Restaurant.js';
import jwt from 'jsonwebtoken';
import { broadcastToRestaurant, broadcastToCustomerOrder } from '../config/websocket.js';

// Helper to generate JWT Token
const generateToken = (id) => {
    return jwt.sign({ id }, process.env.JWT_SECRET || 'supersecretjwtkey123', {
        expiresIn: '30d',
    });
};

// ─── AUTHENTICATION ─────────────────────────────────────────────────────────

// @desc    Send OTP to mobile number
// @route   POST /api/auth/delivery/send-otp
// @access  Public
export const sendOtp = async (req, res) => {
    try {
        const { phoneNumber } = req.body;
        if (!phoneNumber) {
            return res.status(400).json({ message: 'Phone number is required' });
        }

        const cleanPhone = String(phoneNumber).replace(/\D/g, '');
        const last10Digits = cleanPhone.slice(-10);

        console.log(`[OTP Request] Input Phone: "${phoneNumber}" | Normalized: "${last10Digits}"`);

        // Find user by phoneNumber suffix with DeliveryPartner role
        let user = await User.findOne({ 
            phoneNumber: { $regex: last10Digits + '$' }, 
            role: 'DeliveryPartner' 
        });
        
        if (!user) {
            return res.status(404).json({ message: 'Delivery partner not registered. Please contact restaurant admin.' });
        }

        // Simulate sending OTP
        console.log(`[OTP Sent] To: ${phoneNumber} | OTP: 1234`);
        res.json({ message: 'OTP sent successfully', phoneNumber });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Verify OTP and log in
// @route   POST /api/auth/delivery/verify-otp
// @access  Public
export const verifyOtp = async (req, res) => {
    try {
        const { phoneNumber, otp } = req.body;
        if (!phoneNumber || !otp) {
            return res.status(400).json({ message: 'Phone number and OTP are required' });
        }

        if (otp !== '1234') {
            return res.status(400).json({ message: 'Invalid OTP' });
        }

        const cleanPhone = String(phoneNumber).replace(/\D/g, '');
        const last10Digits = cleanPhone.slice(-10);

        let user = await User.findOne({ 
            phoneNumber: { $regex: last10Digits + '$' }, 
            role: 'DeliveryPartner' 
        });
        
        if (!user) {
            return res.status(404).json({ message: 'Delivery partner not found' });
        }

        const partnerProfile = await DeliveryPartner.findOne({ userId: user._id });

        res.json({
            _id: user._id,
            name: user.name,
            email: user.email,
            phoneNumber: user.phoneNumber,
            role: user.role,
            restaurantId: user.restaurantId,
            profile: partnerProfile,
            token: generateToken(user._id)
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// ─── PARTNER ACTIONS ────────────────────────────────────────────────────────

// @desc    Get delivery partner profile
// @route   GET /api/delivery/profile
// @access  Private (DeliveryPartner)
export const getDeliveryProfile = async (req, res) => {
    try {
        let partner = await DeliveryPartner.findOne({ userId: req.user._id })
            .populate('userId', 'name email phoneNumber')
            .populate('restaurantId', 'name address phone');
        if (!partner) {
            partner = await DeliveryPartner.create({
                userId: req.user._id,
                restaurantId: req.user.restaurantId || null,
                vehicleDetails: { vehicleType: 'Bike', registrationNumber: req.user.phoneNumber ? `TN-${req.user.phoneNumber.slice(-4)}` : 'KA-01-DP-2024' },
                verificationStatus: 'Approved',
                status: 'Online'
            });
            partner = await DeliveryPartner.findById(partner._id)
                .populate('userId', 'name email phoneNumber')
                .populate('restaurantId', 'name address phone');
        }
        res.json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Toggle partner status (Online/Offline)
// @route   PUT /api/delivery/profile/status
// @access  Private (DeliveryPartner)
export const togglePartnerStatus = async (req, res) => {
    try {
        const { status } = req.body;
        if (!['Online', 'Offline'].includes(status)) {
            return res.status(400).json({ message: 'Invalid status' });
        }

        const partner = await DeliveryPartner.findOne({ userId: req.user._id });
        if (!partner) {
            return res.status(404).json({ message: 'Profile not found' });
        }

        if (partner.verificationStatus !== 'Approved') {
            return res.status(403).json({ message: 'Your account is not approved yet.' });
        }

        partner.status = status;
        await partner.save();

        res.json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get assigned and available delivery orders
// @route   GET /api/delivery/orders/assigned
// @access  Private (DeliveryPartner)
export const getAssignedOrders = async (req, res) => {
    try {
        const userRestId = req.user.restaurantId;
        const query = {
            orderType: 'Delivery',
            $or: [
                { deliveryPartner: req.user._id },
                { deliveryPartner: null, deliveryStatus: 'Pending Assignment' },
                { deliveryPartner: { $exists: false }, deliveryStatus: 'Pending Assignment' }
            ],
            deliveryStatus: { $in: ['Pending Assignment', 'Accepted', 'Picked Up', 'On the Way'] }
        };

        if (userRestId) {
            query.restaurantId = userRestId;
        }

        const orders = await Order.find(query)
            .populate('restaurantId', 'name deliverySettings')
            .sort({ updatedAt: -1 });

        res.json(orders);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update order delivery status
// @route   PUT /api/delivery/orders/:id/status
// @access  Private (DeliveryPartner)
export const updateOrderDeliveryStatus = async (req, res) => {
    try {
        const { status } = req.body;
        const validStatuses = ['Accepted', 'Rejected', 'Picked Up', 'On the Way', 'Delivered', 'Completed', 'Cancelled'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: 'Invalid status update' });
        }

        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Allow accepting unassigned orders or orders assigned to this partner
        if (order.deliveryPartner && String(order.deliveryPartner) !== String(req.user._id) && status !== 'Accepted') {
            return res.status(403).json({ message: 'Not authorized for this order' });
        }

        if (status === 'Accepted') {
            order.deliveryPartner = req.user._id;
            order.deliveryStatus = 'Accepted';
            order.status = 'Out for Delivery';
            if (!order.deliveryOtp) {
                order.deliveryOtp = Math.floor(1000 + Math.random() * 9000).toString();
            }
        } else if (status === 'Picked Up') {
            order.deliveryPartner = req.user._id;
            order.deliveryStatus = 'Picked Up';
            order.status = 'Out for Delivery';
        } else if (status === 'On the Way') {
            order.deliveryPartner = req.user._id;
            order.deliveryStatus = 'On the Way';
            order.status = 'Out for Delivery';
        } else if (status === 'Delivered' || status === 'Completed') {
            if (!order.deliveryOtp) {
                order.deliveryOtp = Math.floor(1000 + Math.random() * 9000).toString();
            }

            const inputOtp = String(req.body.otp || '').trim();
            const expectedOtp = String(order.deliveryOtp).trim();

            if (!inputOtp || inputOtp !== expectedOtp) {
                return res.status(400).json({ 
                    message: `Invalid Delivery OTP. Please enter the 4-digit OTP shown on the customer's order tracking screen.` 
                });
            }

            order.deliveryStatus = 'Delivered';
            order.status = 'Completed';
            order.isPaid = true;
            order.paidAt = new Date();

            // Payout Earnings to Delivery Partner's Wallet!
            const partner = await DeliveryPartner.findOne({ userId: req.user._id });
            if (partner) {
                const charge = order.deliveryCharge || 30;
                partner.walletBalance = (partner.walletBalance || 0) + charge;
                partner.earnings = (partner.earnings || 0) + charge;
                await partner.save();
            }
        } else if (status === 'Rejected' || status === 'Cancelled') {
            order.deliveryStatus = 'Cancelled';
            order.deliveryPartner = null;
        }

        const updatedOrder = await order.save();

        // Broadcast real-time WebSocket events to Staff & Customer Tracking
        broadcastToRestaurant(updatedOrder.restaurantId, 'order_updated', updatedOrder);
        broadcastToCustomerOrder(updatedOrder._id, 'order_status_updated', updatedOrder);

        res.json(updatedOrder);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Create withdrawal request
// @route   POST /api/delivery/withdrawals
// @access  Private (DeliveryPartner)
export const createWithdrawalRequest = async (req, res) => {
    try {
        const { amount, payoutDetails } = req.body;
        if (!amount || amount <= 0) {
            return res.status(400).json({ message: 'Invalid amount' });
        }

        const partner = await DeliveryPartner.findOne({ userId: req.user._id });
        if (!partner) {
            return res.status(404).json({ message: 'Profile not found' });
        }

        if (partner.walletBalance < amount) {
            return res.status(400).json({ message: 'Insufficient balance' });
        }

        const withdrawal = await DeliveryWithdrawal.create({
            partnerId: partner._id,
            amount,
            payoutDetails
        });

        // Deduct from wallet instantly
        partner.walletBalance -= amount;
        await partner.save();

        res.status(201).json(withdrawal);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get withdrawals list
// @route   GET /api/delivery/withdrawals
// @access  Private (DeliveryPartner)
export const getWithdrawalRequests = async (req, res) => {
    try {
        let partner = await DeliveryPartner.findOne({ userId: req.user._id });
        if (!partner) {
            partner = await DeliveryPartner.create({
                userId: req.user._id,
                restaurantId: req.user.restaurantId || null,
                vehicleDetails: { vehicleType: 'Bike', registrationNumber: req.user.phoneNumber ? `TN-${req.user.phoneNumber.slice(-4)}` : 'KA-01-DP-2024' },
                verificationStatus: 'Approved',
                status: 'Online'
            });
        }

        const withdrawals = await DeliveryWithdrawal.find({ partnerId: partner._id }).sort({ createdAt: -1 });
        res.json(withdrawals);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get earnings history & stats
// @route   GET /api/delivery/earnings
// @access  Private (DeliveryPartner)
export const getEarningsHistory = async (req, res) => {
    try {
        let partner = await DeliveryPartner.findOne({ userId: req.user._id });
        if (!partner) {
            partner = await DeliveryPartner.create({
                userId: req.user._id,
                restaurantId: req.user.restaurantId || null,
                vehicleDetails: { vehicleType: 'Bike', registrationNumber: req.user.phoneNumber ? `TN-${req.user.phoneNumber.slice(-4)}` : 'KA-01-DP-2024' },
                verificationStatus: 'Approved',
                status: 'Online'
            });
        }

        const completedOrders = await Order.find({
            deliveryPartner: req.user._id,
            deliveryStatus: 'Delivered'
        }).sort({ updatedAt: -1 });

        // Calculate stats
        const totalDeliveries = completedOrders.length;
        const totalEarnings = partner.earnings;
        const walletBalance = partner.walletBalance;

        res.json({
            stats: {
                totalDeliveries,
                totalEarnings,
                walletBalance
            },
            history: completedOrders
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// ─── ADMIN ACTIONS ──────────────────────────────────────────────────────────

// @desc    Get all delivery partners for admin
// @route   GET /api/delivery-partners
// @access  Private (Admin/Manager)
export const getDeliveryPartners = async (req, res) => {
    try {
        const partners = await DeliveryPartner.find({ restaurantId: req.user.restaurantId })
            .populate('userId', 'name email phoneNumber isActive');
        res.json(partners);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Manually add delivery partner
// @route   POST /api/delivery-partners
// @access  Private (Admin/Manager)
export const addDeliveryPartner = async (req, res) => {
    try {
        const { 
            name, email, phoneNumber, vehicleType, vehicleModel, 
            rcNumber, licenseNumber, profilePhoto, drivingLicense, idProof 
        } = req.body;

        // Check if user already exists
        const userExists = await User.findOne({ email });
        if (userExists) {
            return res.status(400).json({ message: 'User already exists' });
        }

        // Create User
        const user = await User.create({
            name,
            email,
            phoneNumber,
            role: 'DeliveryPartner',
            password: 'password123', // Default credentials
            restaurantId: req.user.restaurantId
        });

        // Create Delivery Partner Profile
        const partner = await DeliveryPartner.create({
            userId: user._id,
            restaurantId: req.user.restaurantId,
            verificationStatus: 'Approved', // Auto-approved when added by admin
            vehicleDetails: {
                type: vehicleType || 'Bike',
                model: vehicleModel || '',
                rcNumber: rcNumber || '',
                licenseNumber: licenseNumber || ''
            },
            documents: {
                profilePhoto: profilePhoto || '',
                drivingLicense: drivingLicense || '',
                aadhaarProof: idProof || ''
            }
        });

        // Automatically enable delivery settings on the restaurant
        const restaurantDoc = await Restaurant.findById(req.user.restaurantId);
        if (restaurantDoc) {
            if (!restaurantDoc.deliverySettings) {
                restaurantDoc.deliverySettings = { enabled: true };
            } else {
                restaurantDoc.deliverySettings.enabled = true;
            }
            await restaurantDoc.save();
        }

        res.status(201).json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Toggle delivery partner active status (Active/Inactive)
// @route   PUT /api/delivery/partners/:id/toggle-active
// @access  Private (Admin/Manager)
export const togglePartnerActiveStatus = async (req, res) => {
    try {
        const partner = await DeliveryPartner.findById(req.params.id);
        if (!partner) {
            return res.status(404).json({ message: 'Delivery partner profile not found' });
        }

        const user = await User.findById(partner.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        user.isActive = !user.isActive;
        await user.save();

        res.json({ message: `Partner is now ${user.isActive ? 'Active' : 'Inactive'}`, isActive: user.isActive });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update partner status (Approve/Reject/Suspend)
// @route   PUT /api/delivery-partners/:id/status
// @access  Private (Admin/Manager)
export const updatePartnerVerificationStatus = async (req, res) => {
    try {
        const { verificationStatus } = req.body;
        if (!['Pending', 'Approved', 'Rejected', 'Suspended'].includes(verificationStatus)) {
            return res.status(400).json({ message: 'Invalid verification status' });
        }

        const partner = await DeliveryPartner.findById(req.params.id);
        if (!partner) {
            return res.status(404).json({ message: 'Delivery partner profile not found' });
        }

        partner.verificationStatus = verificationStatus;
        if (verificationStatus !== 'Approved') {
            partner.status = 'Offline'; // Force offline if not approved
        }
        await partner.save();

        res.json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Manually assign delivery partner to order
// @route   PUT /api/orders/:id/assign-delivery
// @access  Private (Admin/Manager)
export const assignDeliveryPartner = async (req, res) => {
    try {
        const { partnerUserId } = req.body;
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        const partnerUser = await User.findById(partnerUserId);
        if (!partnerUser || partnerUser.role !== 'DeliveryPartner') {
            return res.status(400).json({ message: 'Invalid delivery partner selected' });
        }

        const partnerProfile = await DeliveryPartner.findOne({ userId: partnerUserId });
        if (!partnerProfile || partnerProfile.status !== 'Online' || partnerProfile.verificationStatus !== 'Approved') {
            return res.status(400).json({ message: 'Delivery partner is offline or not approved' });
        }

        // Fetch Restaurant details to compute distance/charges
        const restaurant = await Restaurant.findById(order.restaurantId);
        const settings = restaurant?.deliverySettings || {};

        order.deliveryPartner = partnerUserId;
        order.deliveryStatus = 'Pending Assignment';
        if (!order.deliveryOtp) {
            order.deliveryOtp = Math.floor(1000 + Math.random() * 9000).toString();
        }
        order.deliveryDistance = Math.floor(Math.random() * 8) + 1; // Simulated distance
        
        // Calculate dynamic delivery fee
        let fee = settings.baseFee || 30;
        const dist = order.deliveryDistance;
        const freeD = settings.freeRadius || 2;
        if (dist > freeD) {
            fee += (dist - freeD) * (settings.perKmCharge || 10);
        }
        if (settings.minOrderAmountForFreeDelivery && order.totalPrice >= settings.minOrderAmountForFreeDelivery) {
            fee = 0;
        }
        
        order.deliveryCharge = fee;
        order.deliveryETA = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes from now
        await order.save();

        // Emit Real-time WebSocket update
        broadcastToRestaurant(order.restaurantId, 'order_status_updated', order);
        broadcastToCustomerOrder(order._id, 'order_status_updated', order);

        res.json(order);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Auto-assign nearest online delivery partner
// @route   PUT /api/orders/:id/auto-assign
// @access  Private (Admin/Manager)
export const autoAssignDeliveryPartner = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Find all online & approved delivery partners who do not have an active task
        const onlinePartners = await DeliveryPartner.find({
            restaurantId: order.restaurantId,
            status: 'Online',
            verificationStatus: 'Approved'
        });

        if (onlinePartners.length === 0) {
            return res.status(404).json({ message: 'No online delivery partners available' });
        }

        // Choose a random one (simulating "nearest")
        const partner = onlinePartners[Math.floor(Math.random() * onlinePartners.length)];

        // Configure order fields
        const restaurant = await Restaurant.findById(order.restaurantId);
        const settings = restaurant?.deliverySettings || {};

        order.deliveryPartner = partner.userId;
        order.deliveryStatus = 'Pending Assignment';
        if (!order.deliveryOtp) {
            order.deliveryOtp = Math.floor(1000 + Math.random() * 9000).toString();
        }
        if (!order.deliveryDistance || Number(order.deliveryDistance) <= 0) {
            const restLoc = order.restaurantLocation || settings.location;
            const custLoc = order.customerLocation;
            if (restLoc?.latitude && restLoc?.longitude && custLoc?.latitude && custLoc?.longitude) {
                const R = 6371;
                const dLat = (Number(custLoc.latitude) - Number(restLoc.latitude)) * Math.PI / 180;
                const dLon = (Number(custLoc.longitude) - Number(restLoc.longitude)) * Math.PI / 180;
                const a = Math.sin(dLat / 2) ** 2 +
                    Math.cos(Number(restLoc.latitude) * Math.PI / 180) * Math.cos(Number(custLoc.latitude) * Math.PI / 180) *
                    Math.sin(dLon / 2) ** 2;
                const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
                order.deliveryDistance = Number((R * c).toFixed(1));
            } else {
                order.deliveryDistance = 0;
            }
        }
        
        let fee = settings.baseFee || 30;
        const dist = order.deliveryDistance;
        const freeD = settings.freeRadius || 2;
        if (dist > freeD) {
            fee += (dist - freeD) * (settings.perKmCharge || 10);
        }
        if (settings.minOrderAmountForFreeDelivery && order.totalPrice >= settings.minOrderAmountForFreeDelivery) {
            fee = 0;
        }

        order.deliveryCharge = fee;
        order.deliveryETA = new Date(Date.now() + 25 * 60 * 1000);
        await order.save();

        // Real-time WebSocket update
        broadcastToRestaurant(order.restaurantId, 'order_status_updated', order);
        broadcastToCustomerOrder(order._id, 'order_status_updated', order);

        res.json(order);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get delivery analytics
// @route   GET /api/delivery/analytics
// @access  Private (Admin/Manager)
export const getDeliveryAnalytics = async (req, res) => {
    try {
        const completedOrders = await Order.find({
            restaurantId: req.user.restaurantId,
            orderType: 'Delivery',
            status: 'Delivered'
        });

        const cancelledOrders = await Order.find({
            restaurantId: req.user.restaurantId,
            orderType: 'Delivery',
            deliveryStatus: 'Cancelled'
        });

        const totalDeliveries = completedOrders.length;
        const totalEarnings = completedOrders.reduce((acc, curr) => acc + (curr.deliveryCharge || 0), 0);
        
        const deliveryTimes = completedOrders
            .map(o => {
                const end = o.deliveredAt ? new Date(o.deliveredAt) : (o.updatedAt ? new Date(o.updatedAt) : null);
                const start = o.createdAt ? new Date(o.createdAt) : null;
                if (!end || !start) return null;
                const mins = Math.round((end.getTime() - start.getTime()) / 60000);
                return mins > 0 && mins < 600 ? mins : null;
            })
            .filter(m => m !== null);
        const avgDeliveryTime = deliveryTimes.length > 0
            ? Math.round(deliveryTimes.reduce((sum, m) => sum + m, 0) / deliveryTimes.length)
            : 0;

        const successRate = totalDeliveries + cancelledOrders.length > 0
            ? Math.round((totalDeliveries / (totalDeliveries + cancelledOrders.length)) * 100)
            : 0;

        const ratedOrders = completedOrders.filter(o => o.deliveryRating && typeof o.deliveryRating.overall === 'number');
        const avgRating = ratedOrders.length > 0
            ? Number((ratedOrders.reduce((sum, o) => sum + o.deliveryRating.overall, 0) / ratedOrders.length).toFixed(1))
            : 0;

        res.json({
            totalDeliveries,
            avgDeliveryTime: `${avgDeliveryTime} mins`,
            deliverySuccessRate: `${successRate}%`,
            cancellationRate: `${totalDeliveries + cancelledOrders.length > 0 ? 100 - successRate : 0}%`,
            totalDeliveryEarnings: totalEarnings,
            avgRating
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Submit customer feedback rating
// @route   PUT /api/orders/:id/delivery-rating
// @access  Public
export const submitDeliveryRating = async (req, res) => {
    try {
        const { speed, behaviour, foodHandling, overall, review } = req.body;
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        order.deliveryRating = {
            speed: speed || 5,
            behaviour: behaviour || 5,
            foodHandling: foodHandling || 5,
            overall: overall || 5,
            review: review || ''
        };

        await order.save();
        res.json(order);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update restaurant settings for delivery
// @route   PUT /api/restaurants/mine/delivery-settings
// @access  Private (Admin/Manager)
export const updateDeliverySettings = async (req, res) => {
    try {
        const restaurant = await Restaurant.findById(req.user.restaurantId);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        restaurant.deliverySettings = {
            ...restaurant.deliverySettings,
            ...req.body
        };

        await restaurant.save();
        res.json(restaurant);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Add support message to order (for delivery partner or customer)
// @route   POST /api/delivery/orders/:id/support
// @access  Private (DeliveryPartner / Customer)
export const addSupportMessage = async (req, res) => {
    try {
        const { message, sender } = req.body;
        if (!message || !message.trim()) {
            return res.status(400).json({ message: 'Message text is required' });
        }

        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        if (!order.supportMessages) {
            order.supportMessages = [];
        }

        const msgObj = {
            sender: sender || 'DeliveryPartner',
            message: message.trim(),
            timestamp: new Date()
        };

        order.supportMessages.push(msgObj);
        const updatedOrder = await order.save();

        // Real-time broadcast to Customer & Restaurant dashboard WebSocket
        broadcastToCustomerOrder(updatedOrder._id, 'order_status_updated', updatedOrder);
        broadcastToRestaurant(updatedOrder.restaurantId, 'order_updated', updatedOrder);

        res.json(updatedOrder);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};


// @desc    Get delivery settings for the restaurant
// @route   GET /api/delivery/settings
// @access  Private (Admin / Manager)
export const getDeliverySettings = async (req, res) => {
    try {
        let restaurantId = req.user.restaurantId;
        if (!restaurantId && (req.user.role === 'RestaurantAdmin' || req.user.role === 'Admin')) {
            const rest = await Restaurant.findOne({ ownerId: req.user._id });
            if (rest) restaurantId = rest._id;
        }
        const restaurant = await Restaurant.findById(restaurantId);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }
        res.json(restaurant.deliverySettings || {});
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
