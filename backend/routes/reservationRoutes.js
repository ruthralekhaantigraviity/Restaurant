import express from 'express';
import { 
    getReservations, 
    createReservation, 
    updateReservationStatus, 
    getBookedSlots, 
    extendReservation 
} from '../controllers/reservationController.js';
import { protect, optionalProtect, authorize, checkSubscription } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/booked-slots', getBookedSlots);

router.route('/')
    .get(protect, authorize('RestaurantAdmin', 'Admin', 'Owner', 'BranchManager', 'Waiter', 'SuperAdmin', 'Customer'), getReservations)
    .post(optionalProtect, createReservation);

router.post('/:id/extend', optionalProtect, extendReservation);

router.route('/:id/status')
    .patch(protect, authorize('RestaurantAdmin', 'Admin', 'Owner', 'BranchManager', 'Waiter', 'SuperAdmin'), updateReservationStatus);

export default router;
