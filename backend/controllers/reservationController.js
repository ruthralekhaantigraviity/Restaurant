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

        // Slot collision check: prevent double-booking the same slot and seating setup
        if (restaurantId) {
            const startOfDay = new Date(resDate);
            startOfDay.setHours(0, 0, 0, 0);
            const endOfDay = new Date(resDate);
            endOfDay.setHours(23, 59, 59, 999);

            const collisionFilter = {
                restaurant: restaurantId,
                status: { $in: ['Pending', 'Confirmed'] },
                date: { $gte: startOfDay, $lte: endOfDay },
                timeSlot: slot
            };
            if (branchId) {
                collisionFilter.$or = [
                    { branch: branchId },
                    { branch: { $in: [null, undefined] } }
                ];
            }
            if (seatingSetup) {
                collisionFilter.seatingSetup = seatingSetup;
            }

            const existingBooking = await Reservation.findOne(collisionFilter);
            if (existingBooking) {
                return res.status(409).json({
                    message: `The ${slot} slot for ${seatingSetup || 'this seating'} is already booked by another guest. Please choose a different hourly slot or seating setup.`
                });
            }
        }

        const validCustomerId = (req.user?._id && mongoose.Types.ObjectId.isValid(req.user._id)) ? req.user._id : undefined;
        const validTableId = (table && mongoose.Types.ObjectId.isValid(table)) ? table : undefined;
        const finalGuestPhone = guestPhone || req.user?.phoneNumber || req.user?.phone || '9876543210';
        const finalGuestName = String(guestName || req.user?.name || 'Guest').trim();
        if (finalGuestName.length > 20) {
            return res.status(400).json({ message: 'Guest name cannot exceed 20 characters.' });
        }

        // Validate reservation date is not in the past (local server date)
        if (date) {
            const todayLocal = new Date().toLocaleDateString('en-CA');
            const reqDateStr = String(date).split('T')[0];
            if (reqDateStr < todayLocal) {
                return res.status(400).json({ message: 'Reservation date cannot be in the past.' });
            }
            if (reqDateStr === todayLocal) {
                const startStr = (checkInTime || String(timeSlot || '').split('-')[0] || '').trim();
                const match = startStr.match(/^(\d{1,2}):(\d{2})/);
                if (match) {
                    const slotMins = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
                    const now = new Date();
                    const nowMins = now.getHours() * 60 + now.getMinutes();
                    if (slotMins < nowMins - 5) {
                        return res.status(400).json({ message: 'Cannot book a reservation time that has already passed today.' });
                    }
                }
            }
        }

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
            totalAmount: Number(paymentAmount) || 99,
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

        if (req.user && req.user.role !== 'SuperAdmin' && req.user.restaurantId) {
            if (String(reservation.restaurantId) !== String(req.user.restaurantId)) {
                return res.status(403).json({ message: 'Not authorized to update this reservation' });
            }
        }

        const allowedTransitions = {
            Pending: ['Confirmed', 'Cancelled'],
            Confirmed: ['Seated', 'Cancelled', 'Completed'],
            Seated: ['Completed'],
            Completed: [],
            Cancelled: []
        };

        if (status) {
            if (reservation.status === status) {
                return res.status(400).json({ message: `Reservation is already ${status}.` });
            }
            const allowed = allowedTransitions[reservation.status] || [];
            if (!allowed.includes(status)) {
                return res.status(400).json({ message: `Cannot change reservation from ${reservation.status} to ${status}.` });
            }
            reservation.status = status;
        }
        if (req.body.table !== undefined) {
            reservation.table = req.body.table || undefined;
        }
        await reservation.save();

        res.json(reservation);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get already booked slots for a restaurant on a given date
// @route   GET /api/reservations/booked-slots
// @access  Public
export const getBookedSlots = async (req, res) => {
    try {
        const { restaurantId, branchId, date, seatingSetup } = req.query;
        if (!restaurantId) {
            return res.status(400).json({ message: 'restaurantId is required' });
        }

        let resolvedRestId = restaurantId;
        if (!mongoose.Types.ObjectId.isValid(restaurantId)) {
            const Restaurant = (await import('../models/Restaurant.js')).default;
            const rDoc = await Restaurant.findOne({
                $or: [
                    { slug: restaurantId },
                    { name: new RegExp(`^${restaurantId}$`, 'i') }
                ]
            }).select('_id');
            if (rDoc) resolvedRestId = rDoc._id;
        }

        let targetDate = new Date();
        if (date) {
            const parsed = new Date(date);
            if (!isNaN(parsed.getTime())) targetDate = parsed;
        }

        const startOfDay = new Date(targetDate);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(targetDate);
        endOfDay.setHours(23, 59, 59, 999);

        const filter = {
            restaurant: resolvedRestId,
            status: { $in: ['Pending', 'Confirmed'] },
            date: { $gte: startOfDay, $lte: endOfDay }
        };

        if (branchId && mongoose.Types.ObjectId.isValid(branchId)) {
            filter.$or = [
                { branch: branchId },
                { branch: { $in: [null, undefined] } }
            ];
        }

        if (seatingSetup) {
            filter.seatingSetup = seatingSetup;
        }

        const booked = await Reservation.find(filter).select('timeSlot seatingSetup guestCount status date checkInTime checkOutTime');
        res.json({
            date: targetDate.toISOString().split('T')[0],
            bookedSlots: booked
        });
    } catch (error) {
        console.error('Error in getBookedSlots:', error);
        res.status(500).json({ message: error.message });
    }
};

// Helper to shift a time string like "6:00 PM" by N hours
const shiftTimeString = (timeStr, extraHours) => {
    try {
        const str = String(timeStr || '').trim();
        let [time, modifier] = str.split(' ');
        let [hours, minutes] = time.split(':').map(Number);
        if (modifier) {
            if (modifier.toUpperCase() === 'PM' && hours < 12) hours += 12;
            if (modifier.toUpperCase() === 'AM' && hours === 12) hours = 0;
        }
        hours = (hours + Number(extraHours)) % 24;
        const newModifier = hours >= 12 ? 'PM' : 'AM';
        const displayHours = hours % 12 || 12;
        return `${displayHours}:${String(minutes || '00').padStart(2, '0')} ${newModifier}`;
    } catch (_) {
        return timeStr;
    }
};

// @desc    Extend a table reservation duration with extra hourly calculation
// @route   POST /api/reservations/:id/extend
// @access  Public / Optional Auth
export const extendReservation = async (req, res) => {
    try {
        const { id } = req.params;
        const { extraHours = 1, paymentMethod = 'UPI' } = req.body;

        const reservation = await Reservation.findById(id);
        if (!reservation) {
            return res.status(404).json({ message: 'Reservation not found' });
        }

        if (['Cancelled', 'Completed'].includes(reservation.status)) {
            return res.status(400).json({ message: `Cannot extend a ${reservation.status.toLowerCase()} reservation` });
        }

        // Get restaurant extension fee rate
        const Restaurant = (await import('../models/Restaurant.js')).default;
        const restaurantDoc = await Restaurant.findById(reservation.restaurant).select('name restaurantConfig');
        const extensionRate = restaurantDoc?.restaurantConfig?.reservationExtensionFee !== undefined
            ? Number(restaurantDoc.restaurantConfig.reservationExtensionFee)
            : (restaurantDoc?.restaurantConfig?.reservationFee !== undefined ? Number(restaurantDoc.restaurantConfig.reservationFee) : 99);

        const hoursToAdd = Math.max(1, Number(extraHours) || 1);
        const extraFee = extensionRate * hoursToAdd;

        // Calculate new time slot and checkout time
        const currentSlot = reservation.timeSlot || '12:00 PM - 1:00 PM';
        let startTime = reservation.checkInTime;
        let endTime = reservation.checkOutTime;

        if (currentSlot.includes('-')) {
            const parts = currentSlot.split('-');
            startTime = startTime || parts[0].trim();
            endTime = endTime || parts[1].trim();
        }

        const newEndTime = shiftTimeString(endTime || '1:00 PM', hoursToAdd);
        const newTimeSlot = `${startTime || '12:00 PM'} - ${newEndTime}`;

        if (!reservation.originalTimeSlot) {
            reservation.originalTimeSlot = reservation.timeSlot;
        }

        reservation.timeSlot = newTimeSlot;
        reservation.checkOutTime = newEndTime;
        reservation.extendedHours = (reservation.extendedHours || 0) + hoursToAdd;
        reservation.extensionFee = (reservation.extensionFee || 0) + extraFee;
        reservation.extensionStatus = 'Approved';
        reservation.totalAmount = (Number(reservation.paymentAmount) || 99) + reservation.extensionFee;
        reservation.paymentMethod = paymentMethod || reservation.paymentMethod;

        await reservation.save();

        const populated = await Reservation.findById(reservation._id)
            .populate('restaurant', 'name logo')
            .populate('branch', 'name location')
            .populate('table', 'tableNumber capacity');

        // Notify restaurant staff
        try {
            if (reservation.restaurant) {
                const Notification = (await import('../models/Notification.js')).default;
                await Notification.create({
                    restaurant: reservation.restaurant,
                    title: 'Reservation Timing Extended',
                    message: `${reservation.guestName} extended table timing by ${hoursToAdd} hr to ${newTimeSlot}. Extra ₹${extraFee} calculated (${paymentMethod}).`,
                    type: 'reservation',
                    link: '/reservations'
                });
            }
        } catch (_) {}

        // Broadcast websocket event
        try {
            const { broadcastToRestaurant } = await import('../config/websocket.js');
            broadcastToRestaurant(String(reservation.restaurant), {
                type: 'RESERVATION_EXTENDED',
                data: populated
            });
        } catch (_) {}

        res.json({
            success: true,
            message: `Reservation extended by ${hoursToAdd} hour(s) to ${newTimeSlot}. ₹${extraFee} extra amount recorded.`,
            reservation: populated
        });
    } catch (error) {
        console.error('Error extending reservation:', error);
        res.status(500).json({ message: error.message || 'Failed to extend reservation' });
    }
};
