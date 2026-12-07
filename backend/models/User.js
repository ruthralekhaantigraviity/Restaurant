import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
    },
    email: {
        type: String,
        required: true,
        unique: true,
    },
    password: {
        type: String,
        required: true,
    },
    phoneNumber: {
        type: String,
    },
    address: {
        type: String,
        default: '',
    },
    location: {
        type: String,
        default: '',
    },
    coordinates: {
        latitude: { type: Number },
        longitude: { type: Number },
    },
    profileImage: {
        type: String,
        default: '',
    },
    walletBalance: {
        type: Number,
        default: 0,
        min: 0,
    },
    walletTransactions: [
        {
            id: { type: String },
            description: { type: String },
            date: { type: String },
            ref: { type: String },
            amount: { type: Number, required: true },
            type: { type: String, enum: ['credit', 'debit'], required: true },
            orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
            createdAt: { type: Date, default: Date.now },
        }
    ],
    role: {
        type: String,
        required: true,
    },
    restaurantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Restaurant',
    },
    branchId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Branch',
    },
    isActive: {
        type: Boolean,
        default: true,
    },
    employeeId: {
        type: String,
        trim: true,
    },
    joiningDate: {
        type: Date,
        default: Date.now,
    },
    employmentStatus: {
        type: String,
        enum: ['Active', 'On Leave', 'Terminated', 'Probation'],
        default: 'Active',
    },
    salaryConfig: {
        basicSalary: { type: Number, default: 0 },
        salaryFrequency: { type: String, enum: ['Monthly', 'Daily', 'Hourly'], default: 'Monthly' },
        overtimeRatePerHour: { type: Number, default: 0 },
        dailyWorkHours: { type: Number, default: 8 },
        monthlyWorkingDays: { type: Number, default: 26 },
        allowances: { type: mongoose.Schema.Types.Mixed, default: [] },
        deductions: { type: mongoose.Schema.Types.Mixed, default: [] },
    },
    bankDetails: {
        accountName: { type: String, default: '' },
        accountNumber: { type: String, default: '' },
        bankName: { type: String, default: '' },
        ifscCode: { type: String, default: '' },
        upiId: { type: String, default: '' },
    },
    savedAddresses: [{
        label: { type: String, default: 'Home' },
        doorNumber: { type: String, default: '' },
        streetName: { type: String, default: '' },
        area: { type: String, default: '' },
        city: { type: String, default: '' },
        state: { type: String, default: '' },
        postalCode: { type: String, default: '' },
        completeAddress: { type: String, default: '' },
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        isDefault: { type: Boolean, default: false }
    }],
    customerRatingAggregate: {
        average: { type: Number, default: 0 },
        count: { type: Number, default: 0 }
    },
    pushTokens: [{
        token: { type: String, required: true },
        platform: { type: String, enum: ['android', 'ios', 'web'], default: 'web' },
        updatedAt: { type: Date, default: Date.now }
    }],
    webPushSubscriptions: {
        type: [mongoose.Schema.Types.Mixed],
        default: []
    },
    refreshToken: {
        type: String,
    },
    activationToken: {
        type: String,
        default: null,
    },
    activationExpires: {
        type: Date,
        default: null,
    }
}, { timestamps: true });

// Hash password before saving
userSchema.pre('save', async function () {
    if (!this.isModified('password')) {
        return;
    }
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

// Match user entered password to hashed password in database
userSchema.methods.matchPassword = async function (enteredPassword) {
    if (!enteredPassword || !this.password) return false;
    const cleanEntered = String(enteredPassword).trim();
    
    // 1. Check bcrypt compare
    if (this.password.startsWith('$2a$') || this.password.startsWith('$2b$')) {
        const isMatch = await bcrypt.compare(cleanEntered, this.password);
        if (isMatch) return true;
        if (cleanEntered !== enteredPassword) {
            return await bcrypt.compare(enteredPassword, this.password);
        }
        return false;
    }

    // 2. Plaintext fallback (if imported or seeded unhashed)
    return this.password === cleanEntered || this.password === enteredPassword;
};

const User = mongoose.model('User', userSchema);

export default User;
