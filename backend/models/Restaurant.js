import mongoose from 'mongoose';

const restaurantSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
    },
    phone: {
        type: String,
    },
    address: {
        type: String,
    },
    logo: {
        type: String,
        default: '',
    },
    bannerImage: {
        type: String,
        default: '',
    },
    showcaseImages: {
        type: [String],
        default: [],
    },
    cuisineType: {
        type: String,
        default: 'Multi-Cuisine',
    },
    dietaryType: {
        type: String,
        enum: ['Pure Veg', 'Non-Veg', 'Veg & Non-Veg', 'Pure Veg & Non-Veg'],
        default: 'Veg & Non-Veg',
    },
    currency: {
        type: String,
        default: 'USD',
    },
    contactEmail: {
        type: String,
    },
    timezone: {
        type: String,
        default: 'America/New_York (EST)',
    },
    features: {
        onlineOrdering: { type: Boolean, default: true },
        tableReservations: { type: Boolean, default: true }
    },
    taxRate: {
        type: Number,
        default: 0,
    },
    ownerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },
    subscription: {
        status: { 
            type: String, 
            enum: ['Pending Approval', 'Active', 'Frozen', 'Cancelled', 'Inactive', 'Expiring Soon', 'Expired', 'Suspended', 'Rejected'], 
            default: 'Inactive' 
        },
        plan: {
            type: String,
            default: 'Basic'
        },
        billingCycle: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
        trialActive: { type: Boolean, default: false },
        trialRequestDate: { type: Date },
        trialStartDate: { type: Date },
        trialEndDate: { type: Date },
        approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        approvedAt: { type: Date },
        rejectedAt: { type: Date },
        rejectionReason: { type: String, default: '' },
        paymentStatus: { type: String, enum: ['Unpaid', 'Trial', 'Paid', 'Pending', 'Failed'], default: 'Unpaid' },
        manualFreeze: { type: Boolean, default: false },
        freezeReason: { type: String, default: '' },
        frozenAt: { type: Date },
        subscriptionStartDate: { type: Date },
        subscriptionEndDate: { type: Date },
        expiryDate: { type: Date },
        startDate: { type: Date, default: Date.now },
        price: { type: Number, default: 0 },
        reminderSent24h: { type: Boolean, default: false },
        downgradeScheduledPlan: { type: String, default: '' },
        downgradeScheduledDate: { type: Date }
    },
    approvalStatus: {
        type: String,
        enum: ['Pending', 'Approved', 'Rejected'],
        default: 'Pending'
    },
    verificationStatus: {
        type: String,
        enum: ['Pending', 'Under Review', 'Verified', 'Rejected', 'Re-upload Required', 'Expired'],
        default: 'Pending'
    },
    commissionRate: {
        type: Number,
        default: 0
    },
    deliverySettings: {
        deliveryType: { type: String, enum: ['Self', 'Third-Party', 'Both'], default: 'Both' },
        enabled: { type: Boolean, default: false },
        radius: { type: Number, default: 5 },
        freeRadius: { type: Number, default: 2 },
        baseFee: { type: Number, default: 30 },
        perKmCharge: { type: Number, default: 10 },
        extraPerKmCharge: { type: Number, default: 10 },
        fallbackWindowMinutes: { type: Number, default: 5 },
        partnerSearchRadiusKm: { type: Number, default: 5 },
        minWithdrawalAmount: { type: Number, default: 100 },
        peakHourFee: { type: Number, default: 15 },
        rainSurcharge: { type: Number, default: 20 },
        minOrderAmountForFreeDelivery: { type: Number, default: 300 },
        minOrderAmountForDelivery: { type: Number, default: 0 },
        deliveryOperatingHours: {
            start: { type: String, default: '09:00' },
            end: { type: String, default: '22:00' }
        },
        location: {
            latitude: { type: Number, default: 13.0475 },
            longitude: { type: Number, default: 80.2090 }
        }
    },
    workingHours: {
        type: [{
            day: { type: String, enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], required: true },
            openTime: { type: String, default: '09:00' },
            closeTime: { type: String, default: '22:00' },
            isClosed: { type: Boolean, default: false }
        }],
        default: () => [
            { day: 'Monday', openTime: '09:00', closeTime: '22:00', isClosed: false },
            { day: 'Tuesday', openTime: '09:00', closeTime: '22:00', isClosed: false },
            { day: 'Wednesday', openTime: '09:00', closeTime: '22:00', isClosed: false },
            { day: 'Thursday', openTime: '09:00', closeTime: '22:00', isClosed: false },
            { day: 'Friday', openTime: '09:00', closeTime: '22:00', isClosed: false },
            { day: 'Saturday', openTime: '09:00', closeTime: '22:00', isClosed: false },
            { day: 'Sunday', openTime: '09:00', closeTime: '22:00', isClosed: false }
        ]
    },
    status: {
        type: String,
        enum: ['Active', 'Inactive', 'Suspended', 'Deleted'],
        default: 'Active',
    },
    isDeleted: {
        type: Boolean,
        default: false,
    },
    deletedAt: {
        type: Date,
        default: null,
    },
    deletedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
    },
    gstin: {
        type: String,
        default: '',
    },
    isActive: {
        type: Boolean,
        default: true,
    },
    kitchenMode: {
        type: String,
        enum: ['KDS', 'KOT_ONLY'],
        default: 'KDS',
    },
    posConfig: {
        outletFormat: { type: String, default: 'Fine Dine & Resto-Bar' },
        tablesEnabled: { type: Boolean, default: true },
        qsrCounterMode: { type: Boolean, default: false },
        kdsEnabled: { type: Boolean, default: true },
        inventoryAutoDeduct: { type: Boolean, default: true },
        deliveryFleetEnabled: { type: Boolean, default: true },
        loyaltyPointsEnabled: { type: Boolean, default: true },
        whatsappPnlAlerts: { type: Boolean, default: true },
        happyHoursEnabled: { type: Boolean, default: true },
        serviceChargePercent: { type: Number, default: 5 },
        barcodeScannerEnabled: { type: Boolean, default: false },
        guestQrOrdering: { type: Boolean, default: true }
    },
    billingConfig: {
        isCustomBillingActive: { type: Boolean, default: false },
        activatedAt: { type: Date, default: null },
        demoRequestId: { type: mongoose.Schema.Types.ObjectId, ref: 'BillingDemoRequest', default: null },
        outletFormat: { type: String, default: 'Fine Dine & Resto-Bar' },
        branchLimit: { type: Number, default: 1 },
        staffLimit: { type: Number, default: 10 },
        customPlanName: { type: String, default: 'Custom Plan' },
        modules: {
            posBilling: { type: Boolean, default: true },
            dineInTakeawayOrders: { type: Boolean, default: true },
            kot: { type: Boolean, default: true },
            kds: { type: Boolean, default: true },
            menuManagement: { type: Boolean, default: true },
            inventoryManagement: { type: Boolean, default: true },
            rawMaterials: { type: Boolean, default: true },
            staffManagement: { type: Boolean, default: true },
            attendance: { type: Boolean, default: true },
            payroll: { type: Boolean, default: true },
            reports: { type: Boolean, default: true },
            salesReports: { type: Boolean, default: true },
            expenseManagement: { type: Boolean, default: true },
            tableManagement: { type: Boolean, default: true },
            reservations: { type: Boolean, default: true },
            deliveryManagement: { type: Boolean, default: true },
            customerManagement: { type: Boolean, default: true },
            branchManagement: { type: Boolean, default: true },
            qrOrdering: { type: Boolean, default: true },
            onlineOrdering: { type: Boolean, default: true },
            kitchenOrderManagement: { type: Boolean, default: true },
            gstInvoice: { type: Boolean, default: true },
            discounts: { type: Boolean, default: true }
        },
        paymentMethods: {
            cash: { type: Boolean, default: true },
            upi: { type: Boolean, default: true },
            card: { type: Boolean, default: true },
            split: { type: Boolean, default: true }
        },
        serviceChargePercent: { type: Number, default: 5 },
        gstRatePercent: { type: Number, default: 5 }
    },
    restaurantConfig: {
        orderKitchen: {
            kitchenMode: { type: String, enum: ['KDS', 'KOT_ONLY'], default: 'KDS' },
            kotEnabled: { type: Boolean, default: true },
            kdsEnabled: { type: Boolean, default: true },
            kotPrintEnabled: { type: Boolean, default: true }
        },
        waiterTips: {
            enabled: { type: Boolean, default: true },
            allowCustomerTips: { type: Boolean, default: true },
            tipPercentages: { type: [Number], default: [5, 10, 15, 20] },
            customTipAllowed: { type: Boolean, default: true }
        },
        qrOrdering: {
            enabled: { type: Boolean, default: true },
            allowSelfDineIn: { type: Boolean, default: true },
            allowWaiterOrdering: { type: Boolean, default: true }
        },
        paymentMethods: {
            cash: { type: Boolean, default: true },
            upi: { type: Boolean, default: true },
            card: { type: Boolean, default: true },
            onlineGateway: { type: Boolean, default: true }
        },
        upiId: { type: String, default: '' },
        payrollConfig: {
            lopCalculationPolicy: {
                type: String,
                enum: ['Configured_Working_Days', 'Standard_26_Days', 'Calendar_Days'],
                default: 'Configured_Working_Days'
            },
            monthlyPaidLeaveQuota: { type: Number, default: 2 },
            unpaidLeaveDeductionType: {
                type: String,
                enum: ['Full_Day_Basic', 'Pro_Rata_Gross'],
                default: 'Full_Day_Basic'
            }
        },
        setupWizardCompleted: { type: Boolean, default: false },
        setupStep: { type: Number, default: 1 },
        reservationPolicy: { type: String, default: "If you don't arrive within your reserved time slot, restaurant offers and discounts will not be allowed for extra timing or delayed seating." },
        reservationFee: { type: Number, default: 99 },
        reservationExtensionFee: { type: Number, default: 99 }
    }
}, { timestamps: true });

const Restaurant = mongoose.model('Restaurant', restaurantSchema);

export default Restaurant;
