import mongoose from 'mongoose';

const deliveryPartnerSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        unique: true
    },
    restaurantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Restaurant',
        default: null
    },
    partnerType: {
        type: String,
        enum: ['Restaurant', 'Independent'],
        default: 'Restaurant'
    },
    registeredByRole: {
        type: String,
        default: ''
    },
    status: {
        type: String,
        enum: ['Online', 'Offline', 'Busy', 'On Delivery'],
        default: 'Offline'
    },
    verificationStatus: {
        type: String,
        enum: ['Pending', 'Approved', 'Rejected', 'Suspended'],
        default: 'Pending'
    },
    vehicleDetails: {
        type: { type: String, default: 'Bike' }, // Bike, Scooter, Car, etc.
        model: { type: String, default: '' },
        rcNumber: { type: String, default: '' },
        licenseNumber: { type: String, default: '' }
    },
    documents: {
        drivingLicense: { type: String, default: '' },
        aadhaarProof: { type: String, default: '' },
        vehicleRc: { type: String, default: '' },
        vehicleInsurance: { type: String, default: '' },
        profilePhoto: { type: String, default: '' }
    },
    walletBalance: {
        type: Number,
        default: 0
    },
    earnings: {
        type: Number,
        default: 0
    },
    withdrawnAmount: {
        type: Number,
        default: 0
    },
    pendingEarnings: {
        type: Number,
        default: 0
    },
    walletTransactions: [{
        type: { type: String, enum: ['Earning', 'Withdrawal', 'WithdrawalRefund', 'Bonus', 'Adjustment'], required: true },
        amount: { type: Number, required: true },
        balanceAfter: { type: Number, default: 0 },
        orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
        withdrawalId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryWithdrawal', default: null },
        description: { type: String, default: '' },
        createdAt: { type: Date, default: Date.now }
    }],
    bankDetails: {
        accountHolderName: { type: String, default: '' },
        accountNumber: { type: String, default: '' },
        bankName: { type: String, default: '' },
        ifscCode: { type: String, default: '' },
        upiId: { type: String, default: '' },
        verified: { type: Boolean, default: false }
    },
    pendingBankDetails: {
        accountHolderName: { type: String, default: '' },
        accountNumber: { type: String, default: '' },
        bankName: { type: String, default: '' },
        ifscCode: { type: String, default: '' },
        upiId: { type: String, default: '' },
        requestedAt: { type: Date, default: null }
    },
    bankReviewStatus: {
        type: String,
        enum: ['None', 'Pending Review', 'Approved', 'Rejected'],
        default: 'None'
    },
    bankRejectionReason: {
        type: String,
        default: ''
    },
    bankAuditHistory: [{
        action: { type: String, enum: ['Submitted', 'Edit Requested', 'Approved', 'Rejected'], required: true },
        details: { type: mongoose.Schema.Types.Mixed },
        reason: { type: String, default: '' },
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        timestamp: { type: Date, default: Date.now }
    }],
    averageRating: {
        type: Number,
        default: 0
    },
    totalRatings: {
        type: Number,
        default: 0
    },
    currentLocation: {
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null }
    },
    locationUpdatedAt: {
        type: Date,
        default: null
    }
}, { timestamps: true });

const DeliveryPartner = mongoose.model('DeliveryPartner', deliveryPartnerSchema);

export default DeliveryPartner;
