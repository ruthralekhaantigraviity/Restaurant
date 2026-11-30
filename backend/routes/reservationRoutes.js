import express from 'express';
import { getReservations, createReservation, updateReservationStatus } from '../controllers/reservationController.js';
import { protect, optionalProtect, authorize, checkSubscription } from '../middleware/authMiddleware.js';

const router = express.Router();

router.route('/')
    .get(protect, authorize('RestaurantAdmin', 'Admin', 'Owner', 'BranchManager', 'Waiter', 'SuperAdmin', 'Customer'), getReservations)
    .post(optionalProtect, createReservation);

router.route('/:id/status')
    .patch(protect, authorize('RestaurantAdmin', 'Admin', 'Owner', 'BranchManager', 'Waiter', 'SuperAdmin'), updateReservationStatus);

export default router;
