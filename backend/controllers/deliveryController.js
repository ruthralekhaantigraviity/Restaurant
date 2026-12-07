import User from '../models/User.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import DeliveryWithdrawal from '../models/DeliveryWithdrawal.js';
import Order from '../models/Order.js';
import Restaurant from '../models/Restaurant.js';
import jwt from 'jsonwebtoken';
import { broadcastToRestaurant, broadcastToCustomerOrder, broadcastToUser } from '../config/websocket.js';
import { haversineKm, generate4DigitOtp } from '../utils/deliveryDiscoveryHelper.js';
import { notifyUserWithPush } from '../utils/pushService.js';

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
const findDeliveryUserByPhone = async (last10Digits) => {
    const roleFilter = { $in: ['DeliveryPartner', 'Delivery', 'Delivery Partner'] };
    let user = await User.findOne({ phoneNumber: { $regex: last10Digits + '$' }, role: roleFilter });
    if (!user && last10Digits.length === 10) {
        const allPartners = await User.find({ role: roleFilter });
        user = allPartners.find(u => String(u.phoneNumber || '').replace(/\D/g, '').slice(-10) === last10Digits) || null;
    }
    if (!user && last10Digits.length === 10) {
        const profiles = await DeliveryPartner.find({}).populate('userId');
        const matchedProfile = profiles.find(
            p => p.userId && String(p.userId.phoneNumber || '').replace(/\D/g, '').slice(-10) === last10Digits
        );
        if (matchedProfile?.userId) {
            user = matchedProfile.userId;
        }
    }
    return user;
};

export const sendOtp = async (req, res) => {
    try {
        const { phoneNumber } = req.body;
        if (!phoneNumber) {
            return res.status(400).json({ message: 'Phone number is required' });
        }

        const cleanPhone = String(phoneNumber).replace(/\D/g, '');
        const last10Digits = cleanPhone.slice(-10);

        console.log(`[OTP Request] Input Phone: "${phoneNumber}" | Normalized: "${last10Digits}"`);

        const user = await findDeliveryUserByPhone(last10Digits);
        if (!user) {
            return res.status(404).json({ message: 'Delivery partner not registered. Please contact restaurant admin.' });
        }

        const otpCode = '1234';
        console.log(`[OTP Sent] To: ${phoneNumber} | OTP: ${otpCode}`);
        res.json({ message: 'OTP sent successfully', phoneNumber, otp: otpCode });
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

        if (String(otp).trim() !== '1234') {
            return res.status(400).json({ message: 'Invalid OTP' });
        }

        const cleanPhone = String(phoneNumber).replace(/\D/g, '');
        const last10Digits = cleanPhone.slice(-10);

        const user = await findDeliveryUserByPhone(last10Digits);
        if (!user) {
            return res.status(404).json({ message: 'Delivery partner not found' });
        }

        if (user.role === 'Delivery' || user.role === 'Delivery Partner') {
            user.role = 'DeliveryPartner';
            await user.save();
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
        const { status, latitude, longitude } = req.body;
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
        if (status === 'Online' && latitude != null && longitude != null && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude))) {
            partner.currentLocation = { latitude: Number(latitude), longitude: Number(longitude) };
            partner.locationUpdatedAt = new Date();
        }
        await partner.save();

        res.json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update delivery partner live GPS location
// @route   PUT /api/delivery/profile/location
// @access  Private (DeliveryPartner)
export const updatePartnerLocation = async (req, res) => {
    try {
        const { latitude, longitude } = req.body;
        if (latitude == null || longitude == null || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
            return res.status(400).json({ message: 'Valid latitude and longitude are required' });
        }
        const partner = await DeliveryPartner.findOneAndUpdate(
            { userId: req.user._id },
            {
                $set: {
                    currentLocation: { latitude: Number(latitude), longitude: Number(longitude) },
                    locationUpdatedAt: new Date()
                }
            },
            { new: true }
        );
        if (!partner) return res.status(404).json({ message: 'Profile not found' });
        res.json({ success: true, currentLocation: partner.currentLocation, locationUpdatedAt: partner.locationUpdatedAt });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get assigned and available delivery orders
// @route   GET /api/delivery/orders/assigned
// @access  Private (DeliveryPartner)
export const getAssignedOrders = async (req, res) => {
    try {
        const partner = await DeliveryPartner.findOne({ userId: req.user._id }).lean();
        const isPartnerOnline = partner ? (partner.status === 'Online' && partner.verificationStatus === 'Approved') : false;

        // 1. Always fetch orders already assigned to this partner
        const myActiveOrders = await Order.find({
            orderType: 'Delivery',
            deliveryPartner: req.user._id,
            deliveryStatus: { $in: ['Accepted', 'Picked Up', 'On the Way'] }
        })
            .populate('restaurantId', 'name address phone deliverySettings restaurantConfig')
            .populate('user', 'name phoneNumber')
            .sort({ updatedAt: -1 })
            .lean();

        let availableOrders = [];
        if (isPartnerOnline) {
            const now = new Date();
            // Auto-promote orders whose 5-min Type A window has elapsed
            await Order.updateMany(
                {
                    orderType: 'Delivery',
                    deliveryStatus: 'Pending Assignment',
                    $or: [{ deliveryPartner: null }, { deliveryPartner: { $exists: false } }],
                    deliveryBroadcastScope: 'Restaurant',
                    deliveryFallbackAt: { $lte: now }
                },
                { $set: { deliveryBroadcastScope: 'Platform' } }
            );

            const availQuery = {
                orderType: 'Delivery',
                deliveryStatus: 'Pending Assignment',
                $and: [
                    { $or: [{ deliveryPartner: null }, { deliveryPartner: { $exists: false } }] }
                ],
                rejectedPartners: { $ne: req.user._id },
                status: { $nin: ['Cancelled', 'Completed', 'Delivered', 'Refunded'] }
            };

            if (partner.registeredByRole === 'SuperAdmin' || partner.partnerType === 'Independent' || !partner.restaurantId) {
                availQuery.deliveryBroadcastScope = 'Platform';
            } else {
                availQuery.$and.push({
                    $or: [
                        { restaurantId: partner.restaurantId, deliveryBroadcastScope: { $in: ['Restaurant', 'Platform'] } },
                        { deliveryBroadcastScope: 'Platform' }
                    ]
                });
            }

            const rawAvailable = await Order.find(availQuery)
                .populate('restaurantId', 'name address phone deliverySettings restaurantConfig')
                .populate('user', 'name phoneNumber')
                .sort({ createdAt: -1 })
                .lean();

            const pLat = partner.currentLocation?.latitude;
            const pLon = partner.currentLocation?.longitude;

            availableOrders = rawAvailable.filter(o => {
                const restCoords = o.restaurantLocation || o.restaurantId?.deliverySettings?.location || {};
                const maxRadius = Number(o.restaurantId?.deliverySettings?.partnerSearchRadiusKm || o.restaurantId?.deliverySettings?.radius || 5);
                if (pLat != null && pLon != null && restCoords.latitude != null && restCoords.longitude != null) {
                    const dist = haversineKm(pLat, pLon, restCoords.latitude, restCoords.longitude);
                    if (dist !== null && dist > maxRadius) return false;
                }
                return true;
            });
        }

        const pLat = partner?.currentLocation?.latitude;
        const pLon = partner?.currentLocation?.longitude;
        const sanitizeForPartner = (o) => {
            const restCoords = o.restaurantLocation || o.restaurantId?.deliverySettings?.location || {};
            const custCoords = o.customerLocation || o.shippingAddress || {};
            const restaurantDistanceKm = (pLat != null && pLon != null && restCoords.latitude != null && restCoords.longitude != null)
                ? haversineKm(pLat, pLon, restCoords.latitude, restCoords.longitude)
                : null;
            const customerDistanceKm = (restCoords.latitude != null && restCoords.longitude != null && custCoords.latitude != null && custCoords.longitude != null)
                ? haversineKm(restCoords.latitude, restCoords.longitude, custCoords.latitude, custCoords.longitude)
                : (o.deliveryDistance || 0);

            const copy = { ...o };
            delete copy.pickupOtp;
            delete copy.deliveryOtp;
            copy.restaurantDistanceKm = restaurantDistanceKm;
            copy.customerDistanceKm = customerDistanceKm;
            copy.partnerEarning = Number(o.deliveryCharge || 30);
            copy.customerPhone = o.customerPhone || o.shippingAddress?.phone || o.user?.phoneNumber || '';
            copy.customerName = o.customerName || o.user?.name || 'Customer';
            return copy;
        };

        res.json([...myActiveOrders, ...availableOrders].map(sanitizeForPartner));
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

        const partner = await DeliveryPartner.findOne({ userId: req.user._id });
        if (status === 'Accepted') {
            if (!partner || partner.status !== 'Online' || partner.verificationStatus !== 'Approved') {
                return res.status(403).json({ message: 'You must be Online and Approved to accept delivery requests.' });
            }
            // Atomic lock prevents multiple delivery partners from accepting the same order
            const lockedOrder = await Order.findOneAndUpdate(
                {
                    _id: req.params.id,
                    orderType: 'Delivery',
                    deliveryStatus: 'Pending Assignment',
                    $or: [{ deliveryPartner: null }, { deliveryPartner: { $exists: false } }]
                },
                {
                    $set: {
                        deliveryPartner: req.user._id,
                        deliveryStatus: 'Accepted'
                    }
                },
                { new: true }
            );
            if (!lockedOrder) {
                return res.status(409).json({ message: 'This delivery request has already been accepted by another partner or is no longer available.' });
            }

            if (!lockedOrder.pickupOtp) {
                lockedOrder.pickupOtp = generate4DigitOtp();
                lockedOrder.pickupOtpExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
            }
            if (!lockedOrder.deliveryOtp) {
                lockedOrder.deliveryOtp = generate4DigitOtp();
                lockedOrder.deliveryOtpExpiresAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
            }
            await lockedOrder.save();

            const ticketNum = lockedOrder._id.toString().slice(-5).toUpperCase();
            await notifyUserWithPush({
                title: `🛵 Delivery Partner Assigned (#${ticketNum})`,
                desc: `${req.user.name || 'Delivery Partner'} accepted Order #${ticketNum} and is heading to the restaurant.`,
                type: 'Order',
                restaurantId: lockedOrder.restaurantId,
                targetRole: ['Cashier', 'Chef', 'RestaurantAdmin', 'Admin'],
                metadata: { orderId: lockedOrder._id, partnerName: req.user.name },
                wsEvent: 'order_updated',
                wsPayload: lockedOrder,
                dedupeKey: `partner_accepted_${lockedOrder._id}_${req.user._id}`
            });
            broadcastToRestaurant(lockedOrder.restaurantId, 'order_updated', lockedOrder);
            broadcastToCustomerOrder(lockedOrder._id, 'order_status_updated', lockedOrder);
            return res.json(lockedOrder);
        }

        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        if (status === 'Rejected') {
            if (!order.deliveryPartner) {
                await Order.findByIdAndUpdate(order._id, { $addToSet: { rejectedPartners: req.user._id } });
                return res.json({ success: true, message: 'Delivery request declined' });
            }
            if (String(order.deliveryPartner) !== String(req.user._id)) {
                return res.status(403).json({ message: 'Not authorized for this order' });
            }
            if (order.pickupOtpVerified || ['Picked Up', 'On the Way', 'Delivered'].includes(order.deliveryStatus)) {
                return res.status(400).json({ message: 'Cannot reject an order after pickup.' });
            }
            order.deliveryPartner = null;
            order.deliveryStatus = 'Pending Assignment';
            order.rejectedPartners = [...new Set([...(order.rejectedPartners || []).map(String), String(req.user._id)])];
            await order.save();
            broadcastToRestaurant(order.restaurantId, 'order_updated', order);
            return res.json(order);
        }

        if (!order.deliveryPartner || String(order.deliveryPartner) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized for this order' });
        }

        if (status === 'Picked Up' || status === 'On the Way') {
            if (!order.pickupOtpVerified) {
                return res.status(400).json({
                    message: 'Pickup OTP verification by the restaurant Cashier is required before marking food as Picked Up.'
                });
            }
            order.deliveryStatus = status;
            order.status = 'Out for Delivery';
            if (!order.pickupTime) order.pickupTime = new Date();
        } else if (status === 'Delivered' || status === 'Completed') {
            if (!order.pickupOtpVerified) {
                return res.status(400).json({ message: 'Order cannot be delivered before Pickup OTP verification.' });
            }
            if (!order.deliveryOtp) {
                return res.status(400).json({ message: 'Delivery OTP has not been generated yet. Please request Delivery OTP first.' });
            }
            if (order.deliveryOtpExpiresAt && new Date(order.deliveryOtpExpiresAt) < new Date()) {
                return res.status(400).json({ message: 'Delivery OTP has expired. Please request a fresh Delivery OTP.' });
            }

            const inputOtp = String(req.body.otp || '').trim();
            const expectedOtp = String(order.deliveryOtp).trim();
            if (!inputOtp || inputOtp !== expectedOtp) {
                return res.status(400).json({
                    message: `Invalid Delivery OTP. Please enter the 4-digit OTP shown on the customer's order tracking screen.`
                });
            }

            order.deliveryStatus = 'Delivered';
            order.status = 'Delivered';
            order.statusHistory.push({ status: 'Delivered', timestamp: new Date(), updatedBy: req.user._id });

            const isCod = String(order.paymentMethod || '').toLowerCase().includes('cash');
            if (!isCod || req.body.paymentCollected !== false) {
                order.isPaid = true;
                order.paymentStatus = isCod ? 'Collected' : 'Completed';
                order.paidAt = order.paidAt || new Date();
            }

            // Credit Delivery Partner Wallet exactly once with transaction ledger entry
            if (partner && !order.partnerEarningCredited) {
                const charge = Number(order.deliveryCharge || 30);
                const newBalance = Number(((partner.walletBalance || 0) + charge).toFixed(2));
                partner.walletBalance = newBalance;
                partner.earnings = Number(((partner.earnings || 0) + charge).toFixed(2));
                partner.walletTransactions = partner.walletTransactions || [];
                partner.walletTransactions.unshift({
                    type: 'Earning',
                    amount: charge,
                    balanceAfter: newBalance,
                    orderId: order._id,
                    description: `Delivery earning for Order #${order._id.toString().slice(-5).toUpperCase()}`,
                    createdAt: new Date()
                });
                await partner.save();
                order.partnerEarningCredited = true;
            }

            const ticketNum = order._id.toString().slice(-5).toUpperCase();
            if (order.user) {
                await notifyUserWithPush({
                    userId: order.user,
                    title: `🎉 Order #${ticketNum} Delivered!`,
                    desc: `Your order #${ticketNum} has been delivered. Rate your food and delivery experience!`,
                    type: 'Order',
                    restaurantId: order.restaurantId,
                    targetRole: ['Customer'],
                    metadata: { orderId: order._id, status: 'Delivered' },
                    wsEvent: 'order_status_updated',
                    dedupeKey: `delivered_cust_${order._id}`
                });
            }
            await notifyUserWithPush({
                title: `✅ Order #${ticketNum} Delivered`,
                desc: `Delivery completed for Order #${ticketNum} by ${req.user.name || 'Partner'}.`,
                type: 'Order',
                restaurantId: order.restaurantId,
                targetRole: ['Cashier', 'RestaurantAdmin', 'Admin'],
                metadata: { orderId: order._id, status: 'Delivered' },
                wsEvent: 'order_updated',
                dedupeKey: `delivered_rest_${order._id}`
            });
        } else if (status === 'Cancelled') {
            order.deliveryStatus = 'Cancelled';
            order.deliveryPartner = null;
        }

        const updatedOrder = await order.save();
        broadcastToRestaurant(updatedOrder.restaurantId, 'order_updated', updatedOrder);
        broadcastToCustomerOrder(updatedOrder._id, 'order_status_updated', updatedOrder);

        res.json(updatedOrder);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Delivery partner requests Pickup OTP (shown only to Cashier)
// @route   POST /api/delivery/orders/:id/request-pickup-otp
// @access  Private (DeliveryPartner)
export const requestPickupOtp = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (String(order.deliveryPartner) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized for this order' });
        }

        order.pickupOtp = generate4DigitOtp();
        order.pickupOtpExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
        order.pickupOtpVerified = false;
        await order.save();

        const ticketNum = order._id.toString().slice(-5).toUpperCase();
        await notifyUserWithPush({
            title: `🔐 Pickup OTP Requested (#${ticketNum})`,
            desc: `${req.user.name || 'Delivery partner'} arrived for Order #${ticketNum}. Verify Pickup OTP: ${order.pickupOtp}`,
            type: 'Order',
            restaurantId: order.restaurantId,
            targetRole: ['Cashier', 'RestaurantAdmin', 'Admin', 'BranchManager'],
            metadata: { orderId: order._id, pickupOtp: order.pickupOtp },
            wsEvent: 'pickup_otp_requested',
            wsPayload: { orderId: order._id, pickupOtp: order.pickupOtp },
            dedupeKey: ''
        });
        broadcastToRestaurant(order.restaurantId, 'order_updated', order);

        res.json({ success: true, message: 'Pickup OTP generated and sent to Cashier. Share it with the Cashier to collect food.' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Delivery partner requests Delivery Confirmation OTP (sent to Customer)
// @route   POST /api/delivery/orders/:id/request-delivery-otp
// @access  Private (DeliveryPartner)
export const requestDeliveryOtp = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (String(order.deliveryPartner) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized for this order' });
        }

        order.deliveryOtp = generate4DigitOtp();
        order.deliveryOtpExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
        await order.save();

        const ticketNum = order._id.toString().slice(-5).toUpperCase();
        if (order.user) {
            await notifyUserWithPush({
                userId: order.user,
                title: `🔑 Delivery OTP for Order #${ticketNum}`,
                desc: `Your delivery partner has arrived! Share Delivery OTP ${order.deliveryOtp} to complete your order.`,
                type: 'Order',
                restaurantId: order.restaurantId,
                targetRole: ['Customer'],
                metadata: { orderId: order._id, deliveryOtp: order.deliveryOtp },
                wsEvent: 'order_status_updated',
                wsPayload: order,
                dedupeKey: ''
            });
        }
        broadcastToCustomerOrder(order._id, 'order_status_updated', order);

        res.json({ success: true, message: 'Delivery OTP generated and sent to the customer.' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Create withdrawal request
// @route   POST /api/delivery/withdrawals
// @access  Private (DeliveryPartner)
export const createWithdrawalRequest = async (req, res) => {
    try {
        const numericAmount = Number(req.body.amount);
        if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            return res.status(400).json({ message: 'Invalid withdrawal amount' });
        }

        const partner = await DeliveryPartner.findOne({ userId: req.user._id });
        if (!partner) {
            return res.status(404).json({ message: 'Profile not found' });
        }

        if (partner.bankReviewStatus === 'Pending Review') {
            return res.status(400).json({ message: 'Withdrawals are paused while your bank account update is pending Super Admin review.' });
        }

        let minWithdrawal = Number(process.env.MIN_WITHDRAWAL_AMOUNT || 100);
        if (partner.restaurantId) {
            const rest = await Restaurant.findById(partner.restaurantId).select('deliverySettings.minWithdrawalAmount').lean();
            if (rest?.deliverySettings?.minWithdrawalAmount) {
                minWithdrawal = Number(rest.deliverySettings.minWithdrawalAmount);
            }
        }

        if (numericAmount < minWithdrawal) {
            return res.status(400).json({ message: `Minimum withdrawal amount is ₹${minWithdrawal}.` });
        }

        const hasApprovedBank = Boolean(partner.bankDetails?.accountNumber || partner.bankDetails?.upiId);
        const payoutDetails = req.body.payoutDetails || (hasApprovedBank
            ? `${partner.bankDetails.bankName || 'Bank'} • ${partner.bankDetails.accountNumber || partner.bankDetails.upiId}`
            : '');
        if (!payoutDetails) {
            return res.status(400).json({ message: 'Please add and verify your bank account or UPI details before requesting a withdrawal.' });
        }

        // Atomic balance check & deduction prevents duplicate/double-spend requests
        const debitedPartner = await DeliveryPartner.findOneAndUpdate(
            { _id: partner._id, walletBalance: { $gte: numericAmount } },
            { $inc: { walletBalance: -numericAmount } },
            { new: true }
        );
        if (!debitedPartner) {
            return res.status(400).json({ message: 'Insufficient wallet balance.' });
        }

        const withdrawal = await DeliveryWithdrawal.create({
            partnerId: partner._id,
            amount: numericAmount,
            payoutDetails,
            bankDetailsSnapshot: partner.bankDetails || { payoutDetails }
        });

        debitedPartner.walletTransactions = debitedPartner.walletTransactions || [];
        debitedPartner.walletTransactions.unshift({
            type: 'Withdrawal',
            amount: -numericAmount,
            balanceAfter: debitedPartner.walletBalance,
            withdrawalId: withdrawal._id,
            description: `Withdrawal request #${withdrawal._id.toString().slice(-5).toUpperCase()}`,
            createdAt: new Date()
        });
        await debitedPartner.save();

        const superAdminManaged = isSuperAdminManagedPartner(partner);
        await notifyUserWithPush({
            title: `💸 New Withdrawal Request (₹${numericAmount})`,
            desc: `${req.user.name || 'Delivery Partner'} requested ₹${numericAmount} payout.`,
            type: 'Alert',
            ...(superAdminManaged
                ? { isSuperAdminOnly: true }
                : { restaurantId: partner.restaurantId, targetRole: ['RestaurantAdmin', 'Admin', 'BranchManager'] }),
            metadata: { withdrawalId: withdrawal._id, partnerId: partner._id, amount: numericAmount },
            wsEvent: 'new_withdrawal_request',
            wsPayload: withdrawal,
            dedupeKey: `withdrawal_req_${withdrawal._id}`
        });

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

// @desc    Get withdrawal requests for a restaurant's own delivery partners
// @route   GET /api/delivery/partners/withdrawals
// @access  Private (RestaurantAdmin/Admin/BranchManager/SuperAdmin)
export const getRestaurantWithdrawals = async (req, res) => {
    try {
        const partners = await DeliveryPartner.find({
            restaurantId: req.user.restaurantId,
            partnerType: { $ne: 'Independent' }
        }).select('_id').lean();
        const partnerIds = partners.map(p => p._id);

        const withdrawals = await DeliveryWithdrawal.find({ partnerId: { $in: partnerIds } })
            .populate({
                path: 'partnerId',
                populate: { path: 'userId', select: 'name email phoneNumber' }
            })
            .sort({ createdAt: -1 })
            .lean();
        res.json(withdrawals);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Approve, mark Paid, or Reject a restaurant delivery partner withdrawal request
// @route   PUT /api/delivery/partners/withdrawals/:id/review
// @access  Private (RestaurantAdmin/Admin/BranchManager/SuperAdmin)
export const reviewRestaurantWithdrawal = async (req, res) => {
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
        if (req.user.role !== 'SuperAdmin' && String(partner.restaurantId) !== String(req.user.restaurantId)) {
            return res.status(403).json({ message: 'Not authorized to review withdrawals for another restaurant.' });
        }

        withdrawal.status = status;
        withdrawal.reviewedBy = req.user._id;
        withdrawal.reviewedAt = new Date();

        if (status === 'Paid') {
            withdrawal.paidAt = new Date();
            withdrawal.transactionReference = transactionReference || `TXN-${Date.now()}`;
            partner.withdrawnAmount = Number((Number(partner.withdrawnAmount || 0) + withdrawal.amount).toFixed(2));
            await partner.save();
        } else if (status === 'Rejected') {
            withdrawal.rejectionReason = rejectionReason || 'Rejected by Restaurant Admin';
            partner.walletBalance = Number((Number(partner.walletBalance || 0) + withdrawal.amount).toFixed(2));
            partner.walletTransactions = partner.walletTransactions || [];
            partner.walletTransactions.unshift({
                type: 'WithdrawalRefund',
                amount: withdrawal.amount,
                balanceAfter: partner.walletBalance,
                withdrawalId: withdrawal._id,
                description: `Withdrawal refund: ${withdrawal.rejectionReason}`,
                createdAt: new Date()
            });
            await partner.save();
        }

        await withdrawal.save();

        await notifyUserWithPush({
            userId: partner.userId,
            title: `💸 Withdrawal ${status}`,
            desc: status === 'Paid'
                ? `₹${withdrawal.amount} payout has been transferred (Ref: ${withdrawal.transactionReference}).`
                : status === 'Rejected'
                    ? `Your ₹${withdrawal.amount} withdrawal was rejected and refunded to your wallet.`
                    : `Your ₹${withdrawal.amount} withdrawal request was approved.`,
            type: 'Alert',
            targetRole: ['DeliveryPartner'],
            metadata: { withdrawalId: withdrawal._id, status },
            wsEvent: 'withdrawal_status_updated',
            wsPayload: withdrawal,
            dedupeKey: `withdrawal_rev_${withdrawal._id}_${status}`
        });

        res.json(withdrawal);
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

        const totalDeliveries = completedOrders.length;
        const totalEarnings = Number(partner.earnings || 0);
        const walletBalance = Number(partner.walletBalance || 0);
        const withdrawnAmount = Number(partner.withdrawnAmount || 0);
        const pendingOrders = await Order.find({
            deliveryPartner: req.user._id,
            deliveryStatus: { $in: ['Accepted', 'Picked Up', 'On the Way'] }
        }).select('deliveryCharge').lean();
        const pendingEarnings = pendingOrders.reduce((s, o) => s + Number(o.deliveryCharge || 30), 0);

        res.json({
            stats: {
                totalDeliveries,
                totalEarnings,
                walletBalance,
                withdrawnAmount,
                pendingEarnings,
                minWithdrawalAmount: Number(process.env.MIN_WITHDRAWAL_AMOUNT || 100)
            },
            transactions: partner.walletTransactions || [],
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
        const [partners, restaurant] = await Promise.all([
            DeliveryPartner.find({ restaurantId: req.user.restaurantId })
                .populate('userId', 'name email phoneNumber isActive')
                .lean(),
            Restaurant.findById(req.user.restaurantId).select('deliverySettings').lean()
        ]);
        const restCoords = restaurant?.deliverySettings?.location || {};
        const enriched = partners.map(p => {
            const pLat = p.currentLocation?.latitude;
            const pLon = p.currentLocation?.longitude;
            const distanceFromRestaurantKm = (pLat != null && pLon != null && restCoords.latitude != null && restCoords.longitude != null)
                ? haversineKm(pLat, pLon, restCoords.latitude, restCoords.longitude)
                : null;
            return { ...p, distanceFromRestaurantKm };
        });
        res.json(enriched);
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
            rcNumber, licenseNumber, profilePhoto, drivingLicense, idProof,
            partnerType, restaurantId: bodyRestId, password
        } = req.body;

        // Check if user already exists
        const userExists = await User.findOne({ email });
        if (userExists) {
            return res.status(400).json({ message: 'User already exists' });
        }

        const resolvedPartnerType = partnerType === 'Independent' ? 'Independent' : 'Restaurant';
        const resolvedRestaurantId = resolvedPartnerType === 'Independent' ? null : (bodyRestId || req.user.restaurantId || null);

        // Create User
        const user = await User.create({
            name,
            email,
            phoneNumber,
            role: 'DeliveryPartner',
            password: password || 'password123',
            ...(resolvedRestaurantId ? { restaurantId: resolvedRestaurantId } : {})
        });

        // Create Delivery Partner Profile
        const partner = await DeliveryPartner.create({
            userId: user._id,
            restaurantId: resolvedRestaurantId,
            partnerType: resolvedPartnerType,
            registeredByRole: req.user?.role || '',
            verificationStatus: 'Approved',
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

        // Automatically enable delivery settings on the restaurant for Type A partners
        if (resolvedRestaurantId) {
            const restaurantDoc = await Restaurant.findById(resolvedRestaurantId);
            if (restaurantDoc) {
                if (!restaurantDoc.deliverySettings) {
                    restaurantDoc.deliverySettings = { enabled: true };
                } else {
                    restaurantDoc.deliverySettings.enabled = true;
                }
                await restaurantDoc.save();
            }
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

// @desc    Get partner bank account details & review status
// @route   GET /api/delivery/bank-details
// @access  Private (DeliveryPartner)
export const getBankDetails = async (req, res) => {
    try {
        const partner = await DeliveryPartner.findOne({ userId: req.user._id }).select('bankDetails pendingBankDetails bankReviewStatus bankRejectionReason bankAuditHistory');
        if (!partner) return res.status(404).json({ message: 'Profile not found' });
        res.json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const isSuperAdminManagedPartner = (partner) => (
    partner?.registeredByRole === 'SuperAdmin' ||
    partner?.partnerType === 'Independent' ||
    !partner?.restaurantId
);

// @desc    Submit or request edit to bank account details (routed to Restaurant Owner or Super Admin)
// @route   PUT /api/delivery/bank-details
// @access  Private (DeliveryPartner)
export const submitBankDetailsUpdate = async (req, res) => {
    try {
        const { accountHolderName, accountNumber, bankName, ifscCode, upiId } = req.body;
        if (!accountHolderName || (!accountNumber && !upiId)) {
            return res.status(400).json({ message: 'Account holder name and either Bank Account Number or UPI ID are required.' });
        }

        const partner = await DeliveryPartner.findOne({ userId: req.user._id });
        if (!partner) return res.status(404).json({ message: 'Profile not found' });

        const isEdit = Boolean(partner.bankDetails?.accountNumber || partner.bankDetails?.upiId);
        partner.pendingBankDetails = {
            accountHolderName: String(accountHolderName).trim(),
            accountNumber: String(accountNumber || '').trim(),
            bankName: String(bankName || '').trim(),
            ifscCode: String(ifscCode || '').trim().toUpperCase(),
            upiId: String(upiId || '').trim(),
            requestedAt: new Date()
        };
        partner.bankReviewStatus = 'Pending Review';
        partner.bankRejectionReason = '';
        partner.bankAuditHistory = partner.bankAuditHistory || [];
        partner.bankAuditHistory.unshift({
            action: isEdit ? 'Edit Requested' : 'Submitted',
            details: partner.pendingBankDetails,
            timestamp: new Date()
        });
        await partner.save();

        const superAdminManaged = isSuperAdminManagedPartner(partner);
        const reviewerLabel = superAdminManaged ? 'Super Admin' : 'Restaurant Owner';

        await notifyUserWithPush({
            title: `🏦 Bank Account ${isEdit ? 'Edit ' : ''}Review Required`,
            desc: `${req.user.name || 'Delivery Partner'} submitted bank details for ${reviewerLabel} approval.`,
            type: 'Alert',
            ...(superAdminManaged
                ? { isSuperAdminOnly: true }
                : { restaurantId: partner.restaurantId, targetRole: ['RestaurantAdmin', 'Admin', 'BranchManager'] }),
            metadata: { partnerId: partner._id, userId: req.user._id, reviewTarget: superAdminManaged ? 'SuperAdmin' : 'RestaurantOwner' },
            wsEvent: 'bank_review_requested',
            wsPayload: { partnerId: partner._id, reviewTarget: superAdminManaged ? 'SuperAdmin' : 'RestaurantOwner' },
            dedupeKey: `bank_review_${partner._id}_${Date.now()}`
        });

        res.json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Approve or reject a restaurant-registered delivery partner's pending bank details
// @route   PUT /api/delivery/partners/:id/bank-review
// @access  Private (RestaurantAdmin/Admin/BranchManager/SuperAdmin)
export const reviewRestaurantPartnerBankDetails = async (req, res) => {
    try {
        const { status, reason } = req.body;
        if (!['Approved', 'Rejected'].includes(status)) {
            return res.status(400).json({ message: 'Status must be Approved or Rejected.' });
        }

        const partner = await DeliveryPartner.findById(req.params.id);
        if (!partner) return res.status(404).json({ message: 'Delivery partner not found.' });

        if (req.user.role !== 'SuperAdmin') {
            if (isSuperAdminManagedPartner(partner)) {
                return res.status(403).json({ message: 'Super Admin-registered partners must be reviewed by Super Admin.' });
            }
            if (!req.user.restaurantId || String(partner.restaurantId) !== String(req.user.restaurantId)) {
                return res.status(403).json({ message: 'Not authorized to review this delivery partner.' });
            }
        }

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
            dedupeKey: `bank_review_res_${partner._id}_${Date.now()}`
        });

        res.json(partner);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Delivery partner rates customer experience after completed delivery
// @route   POST /api/delivery/orders/:id/rate-customer
// @access  Private (DeliveryPartner)
export const submitPartnerCustomerRating = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });
        if (String(order.deliveryPartner) !== String(req.user._id)) {
            return res.status(403).json({ message: 'Not authorized for this order' });
        }
        if (!['Delivered', 'Completed'].includes(order.status) && order.deliveryStatus !== 'Delivered') {
            return res.status(400).json({ message: 'Customer rating can only be submitted after delivery completion.' });
        }
        if (order.partnerRatedCustomer) {
            return res.status(400).json({ message: 'You have already rated this customer for this order.' });
        }

        const ratingVal = Math.min(5, Math.max(1, Number(req.body.rating || 5)));
        order.partnerToCustomerRating = {
            rating: ratingVal,
            behaviour: Math.min(5, Math.max(1, Number(req.body.behaviour || ratingVal))),
            review: String(req.body.review || '').trim(),
            ratedAt: new Date()
        };
        order.partnerRatedCustomer = true;
        await order.save();

        if (order.user) {
            const cust = await User.findById(order.user);
            if (cust) {
                const prevCount = Number(cust.customerRatingAggregate?.count || 0);
                const prevAvg = Number(cust.customerRatingAggregate?.average || 0);
                const nextCount = prevCount + 1;
                cust.customerRatingAggregate = {
                    count: nextCount,
                    average: Number((((prevAvg * prevCount) + ratingVal) / nextCount).toFixed(2))
                };
                await cust.save();
            }
        }

        res.json({ success: true, order });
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
