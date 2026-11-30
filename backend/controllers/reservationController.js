import mongoose from 'mongoose';
import Reservation from '../models/Reservation.js';

// @desc    Get all reservations for a restaurant or customer
// @route   GET /api/reservations
// @access  Private
export const getReservations = async (req, res) => {
    try {
        if (!req.user) {
            return res.json([]);
        }

        if (req.user.role === 'Customer') {
            const customerFilter = {
                $or: [
                    { customer: req.user._id }
                ]
            };
            if (req.user.phone) {
                customerFilter.$or.push({ guestPhone: req.user.phone });
            }
            const reservations = await Reservation.find(customerFilter)
                .populate('restaurant', 'name logo')
                .populate('branch', 'name location')
                .populate('table', 'tableNumber capacity')
                .sort({ date: -1, createdAt: -1 });
            return res.json(reservations);
        }

        if (!req.user.restaurantId && req.user.role !== 'SuperAdmin') {
            return res.json([]);
        }

        let branchIds = [];
        if (req.user.role !== 'SuperAdmin') {
            const Branch = (await import('../models/Branch.js')).default;
            const branches = await Branch.find({ restaurantId: req.user.restaurantId }).select('_id');
            branchIds = branches.map(b => b._id);
        }

        const filter = {};
        if (req.user.role !== 'SuperAdmin') {
            if (req.user.branchId) {
                filter.$or = [
                    { branch: req.user.branchId },
                    { restaurant: req.user.restaurantId, branch: { $in: [req.user.branchId, null, undefined] } }
                ];
            } else {
                filter.$or = [
                    { restaurant: req.user.restaurantId },
                    { branch: { $in: branchIds } }
                ];
            }
        }

        const reservations = await Reservation.find(filter)
            .populate('restaurant', 'name logo')
            .populate('branch', 'name location')
            .populate('table', 'tableNumber capacity')
            .sort({ date: -1, createdAt: -1 });

        res.json(reservations);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Create a new reservation
// @route   POST /api/reservations
// @access  Public / Optional Auth
export const createReservation = async (req, res) => {
    let { 
        restaurant, 
        branch, 
        guestName, 
        guestPhone, 
        guestEmail, 
        date, 
        timeSlot, 
        checkInTime, 
        checkOutTime, 
        guestCount, 
        table, 
        seatingSetup, 
        specialRequests,
        paymentStatus,
        paymentMethod,
        paymentAmount,
        policyAccepted
    } = req.body;

    try {
        let restaurantId = restaurant || req.user?.restaurantId;
        let branchId = branch || req.user?.branchId;

        const Restaurant = (await import('../models/Restaurant.js')).default;
        const Branch = (await import('../models/Branch.js')).default;

        // Resolve restaurantId if it's a slug, name, or invalid ObjectId
        if (restaurantId) {
            if (!mongoose.Types.ObjectId.isValid(restaurantId)) {
                const rDoc = await Restaurant.findOne({
                    $or: [
                        { slug: restaurantId },
                        { name: new RegExp(`^${restaurantId}$`, 'i') }
                    ]
                }).select('_id');
                if (rDoc) {
                    restaurantId = rDoc._id;
                } else {
                    restaurantId = undefined;
                }
            }
        }

        // Resolve branchId if not valid ObjectId
        if (branchId && !mongoose.Types.ObjectId.isValid(branchId)) {
            const bDoc = await Branch.findOne({
                $or: [
                    { name: new RegExp(`^${branchId}$`, 'i') },
                    { slug: branchId }
                ]
            });
            branchId = bDoc ? bDoc._id : undefined;
        }

        // If branch not provided or not valid ObjectId, find default branch for restaurant
        if (!branchId && restaurantId && mongoose.Types.ObjectId.isValid(restaurantId)) {
            const bDoc = await Branch.findOne({ restaurantId: restaurantId });
            if (bDoc) branchId = bDoc._id;
        }

        // If restaurant not provided but branch is, resolve restaurant from branch
        if (!restaurantId && branchId && mongoose.Types.ObjectId.isValid(branchId)) {
            const bDoc = await Branch.findById(branchId).select('restaurantId');
            if (bDoc && bDoc.restaurantId) {
                restaurantId = bDoc.restaurantId;
            }
        }

        const slot = timeSlot || (checkInTime && checkOutTime ? `${checkInTime} - ${checkOutTime}` : (checkInTime || '12:00 PM - 1:00 PM'));
        const inTime = checkInTime || (slot.includes('-') ? slot.split('-')[0].trim() : slot);
        const outTime = checkOutTime || (slot.includes('-') ? slot.split('-')[1].trim() : '');

        let resDate = new Date();
        if (date) {
            const d = new Date(date);
            if (!isNaN(d.getTime())) resDate = d;
        }

        const validCustomerId = (req.user?._id && mongoose.Types.ObjectId.isValid(req.user._id)) ? req.user._id : undefined;
        const validTableId = (table && mongoose.Types.ObjectId.isValid(table)) ? table : undefined;
        const finalGuestPhone = guestPhone || req.user?.phoneNumber || req.user?.phone || '9876543210';
        const finalGuestName = guestName || req.user?.name || 'Guest';

        const reservation = await Reservation.create({
            restaurant: (restaurantId && mongoose.Types.ObjectId.isValid(restaurantId)) ? restaurantId : undefined,
            branch: (branchId && mongoose.Types.ObjectId.isValid(branchId)) ? branchId : undefined,
            customer: validCustomerId,
            guestName: finalGuestName,
            guestPhone: finalGuestPhone,
            guestEmail: guestEmail || req.user?.email || '',
            date: resDate,
            timeSlot: slot,
            checkInTime: inTime,
            checkOutTime: outTime,
            guestCount: Number(guestCount) || 2,
            seatingSetup: seatingSetup || 'Standard',
            specialRequests: specialRequests || '',
            table: validTableId,
            policyAccepted: policyAccepted !== undefined ? Boolean(policyAccepted) : true,
            paymentStatus: paymentStatus || 'Paid',
            paymentMethod: paymentMethod || 'UPI',
            paymentAmount: Number(paymentAmount) || 99,
            status: 'Confirmed'
        });

        const populatedRes = await Reservation.findById(reservation._id)
            .populate('restaurant', 'name logo')
            .populate('branch', 'name location')
            .populate('table', 'tableNumber capacity');

        // Create in-app notification for restaurant staff/admin
        try {
            if (restaurantId && mongoose.Types.ObjectId.isValid(restaurantId)) {
                const Notification = (await import('../models/Notification.js')).default;
                await Notification.create({
                    restaurant: restaurantId,
                    title: 'New Table Reservation',
                    message: `${finalGuestName} reserved a table for ${Number(guestCount) || 2} guests at ${slot} (${seatingSetup || 'Standard'}). ₹${Number(paymentAmount) || 99} deposit paid.`,
                    type: 'reservation',
                    link: '/reservations'
                });
            }
        } catch (notifErr) { }

        res.status(201).json(populatedRes || reservation);
    } catch (error) {
        console.error('Reservation creation error:', error);
        res.status(400).json({ message: error.message });
    }
};

// @desc    Update reservation status
// @route   PATCH /api/reservations/:id/status
// @access  Private
export const updateReservationStatus = async (req, res) => {
    const { status } = req.body;

    try {
        const reservation = await Reservation.findById(req.params.id);

        if (!reservation) {
            return res.status(404).json({ message: 'Reservation not found' });
        }

        if (status) reservation.status = status;
        if (req.body.table !== undefined) {
            reservation.table = req.body.table || undefined;
        }
        await reservation.save();

        res.json(reservation);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
