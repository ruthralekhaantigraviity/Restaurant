import mongoose from 'mongoose';

const reservationSchema = new mongoose.Schema({
    restaurant: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Restaurant',
    },
    branch: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Branch',
        required: false,
    },
    customer: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
    },
    guestName: {
        type: String,
        required: true,
    },
    guestPhone: {
        type: String,
        required: true,
    },
    guestEmail: {
        type: String,
    },
    date: {
        type: Date,
        required: true,
    },
    timeSlot: {
        type: String, // e.g., '12:00 PM - 1:00 PM'
        required: true,
    },
    checkInTime: {
        type: String, // e.g., '12:00 PM'
    },
    checkOutTime: {
        type: String, // e.g., '1:00 PM'
    },
    guestCount: {
        type: Number,
        required: true,
    },
    seatingSetup: {
        type: String,
    },
    table: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Table',
    },
    status: {
        type: String,
        enum: ['Pending', 'Confirmed', 'Cancelled', 'Completed'],
        default: 'Confirmed',
    },
    policyAccepted: {
        type: Boolean,
        default: true,
    },
    paymentStatus: {
        type: String,
        enum: ['Pending', 'Paid', 'Refunded'],
        default: 'Paid',
    },
    paymentMethod: {
        type: String,
        default: 'UPI',
    },
    paymentAmount: {
        type: Number,
        default: 99,
    },
    originalTimeSlot: {
        type: String,
    },
    extendedHours: {
        type: Number,
        default: 0,
    },
    extensionFee: {
        type: Number,
        default: 0,
    },
    extensionStatus: {
        type: String,
        enum: ['None', 'Requested', 'Approved', 'Paid'],
        default: 'None',
    },
    totalAmount: {
        type: Number,
        default: 99,
    },
    specialRequests: {
        type: String,
    }
}, { timestamps: true });

const Reservation = mongoose.model('Reservation', reservationSchema);

export default Reservation;
