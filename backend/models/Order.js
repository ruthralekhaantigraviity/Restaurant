import mongoose from 'mongoose';

const orderSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        required: true,
        ref: 'User',
    },
    orderItems: [
        {
            name: { type: String, required: true },
            qty: { type: Number, required: true },
            image: { type: String, required: true },
            price: { type: Number, required: true },
            product: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'MenuItem',
            },
        }
    ],
    restaurantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Restaurant',
        required: true,
    },
    branchId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Branch',
        required: true,
    },
    source: {
        type: String,
        enum: ['Walk-in', 'QR', 'Self-Pickup'],
        default: 'Walk-in'
    },
    orderType: {
        type: String,
        required: true,
        enum: ['Dine In', 'Self-Pickup', 'Delivery', 'Takeaway'],
        default: 'Dine In'
    },
    serviceType: {
        type: String,
        enum: ['Self Dine-In (KFC Style)', 'Waiter Table Service', 'Delivery', 'Takeaway', 'Self-Pickup', ''],
        default: 'Waiter Table Service'
    },
    customerName: {
        type: String,
        default: ''
    },
    customerPhone: {
        type: String,
        default: ''
    },
    tableNumber: {
        type: String,
    },
    notes: {
        type: String,
    },
    shippingAddress: {
        doorNumber: { type: String, default: '' },
        streetName: { type: String, default: '' },
        area: { type: String, default: '' },
        address: { type: String, default: '' },
        city: { type: String, default: '' },
        state: { type: String, default: '' },
        postalCode: { type: String, default: '' },
        phone: { type: String, default: '' },
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null }
    },
    paymentMethod: {
        type: String,
        required: true,
        default: 'Card',
    },
    subscriptionPlan: {
        type: String,
        default: 'One-time Order',
    },
    paymentResult: {
        id: { type: String },
        status: { type: String },
        update_time: { type: String },
        email_address: { type: String },
    },
    taxPrice: {
        type: Number,
        required: true,
        default: 0.0,
    },
    totalPrice: {
        type: Number,
        required: true,
        default: 0.0,
    },
    discountAmount: {
        type: Number,
        default: 0.0,
    },
    tipAmount: {
        type: Number,
        default: 0.0,
    },
    waiter: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
    },
    isPaid: {
        type: Boolean,
        required: true,
        default: false,
    },
    paymentStatus: {
        type: String,
        enum: ['Pending', 'Collected', 'Completed', 'Failed', 'Refunded'],
        default: 'Pending',
    },
    paidAt: {
        type: Date,
    },
    cashierApproved: {
        type: Boolean,
        default: false,
    },
    cashierApprovedAt: {
        type: Date,
        default: null,
    },
    cashierApprovedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
    },
    rejectionReason: {
        type: String,
        default: '',
    },
    rejectedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
    },
    status: {
        type: String,
        required: true,
        enum: ['Pending', 'Accepted', 'Preparing', 'Ready', 'Ready for Pickup', 'Picked Up', 'Ready for Dispatch', 'Served', 'Billing Requested', 'Out for Delivery', 'Delivered', 'Cancelled', 'Completed', 'Refunded'],
        default: 'Pending'
    },
    kitchenMode: {
        type: String,
        enum: ['KDS', 'KOT_ONLY'],
        default: 'KDS'
    },
    statusHistory: [
        {
            status: { type: String, required: true },
            timestamp: { type: Date, default: Date.now },
            updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
        }
    ],
    pickupTime: {
        type: Date
    },
    estimatedPrepMinutes: {
        type: Number,
        default: 20
    },
    estimatedReadyTime: {
        type: Date
    },
    // Location Coordinates for Live OSRM Road Tracking
    customerLocation: {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null }
    },
    restaurantLocation: {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null }
    },
    deliveryPartnerLocation: {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        updatedAt: { type: Date, default: null }
    },
    // Delivery partner details
    deliveryPartner: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    deliveryStatus: {
        type: String,
        enum: ['None', 'Pending Assignment', 'Accepted', 'Rejected', 'Picked Up', 'On the Way', 'Delivered', 'Cancelled'],
        default: 'None'
    },
    deliveryDistance: {
        type: Number,
        default: 0
    },
    deliveryCharge: {
        type: Number,
        default: 0
    },
    deliveryETA: {
        type: Date
    },
    pickupOtp: {
        type: String,
        default: null
    },
    pickupOtpExpiresAt: {
        type: Date,
        default: null
    },
    pickupOtpVerified: {
        type: Boolean,
        default: false
    },
    pickupOtpVerifiedAt: {
        type: Date,
        default: null
    },
    pickupOtpVerifiedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
    },
    deliveryOtp: {
        type: String,
        default: null
    },
    deliveryOtpExpiresAt: {
        type: Date,
        default: null
    },
    deliveryDiscoveryStartedAt: {
        type: Date,
        default: null
    },
    deliveryFallbackAt: {
        type: Date,
        default: null
    },
    deliveryBroadcastScope: {
        type: String,
        enum: ['None', 'Restaurant', 'Platform'],
        default: 'None'
    },
    rejectedPartners: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    }],
    partnerEarningCredited: {
        type: Boolean,
        default: false
    },
    deliveryRating: {
        speed: { type: Number, default: 0 },
        behaviour: { type: Number, default: 0 },
        foodHandling: { type: Number, default: 0 },
        overall: { type: Number, default: 0 },
        review: { type: String, default: '' }
    },
    foodRatings: [{
        menuItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem' },
        name: { type: String, default: '' },
        rating: { type: Number, min: 1, max: 5 },
        review: { type: String, default: '' }
    }],
    restaurantRating: {
        rating: { type: Number, default: 0 },
        review: { type: String, default: '' },
        ratedAt: { type: Date, default: null }
    },
    customerRatedOrder: {
        type: Boolean,
        default: false
    },
    partnerToCustomerRating: {
        rating: { type: Number, default: 0 },
        behaviour: { type: Number, default: 0 },
        review: { type: String, default: '' },
        ratedAt: { type: Date, default: null }
    },
    partnerRatedCustomer: {
        type: Boolean,
        default: false
    },
    internalRating: {
        type: Number,
        default: 0
    },
    supportMessages: [
        {
            sender: { type: String, enum: ['DeliveryPartner', 'Customer', 'Restaurant', 'System'], default: 'DeliveryPartner' },
            message: { type: String, required: true },
            timestamp: { type: Date, default: Date.now }
        }
    ],
    kotNumbers: [{
        type: String
    }],
    kots: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'KOT'
    }]
}, { timestamps: true });

const Order = mongoose.model('Order', orderSchema);

export default Order;
