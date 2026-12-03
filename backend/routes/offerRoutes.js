import express from 'express';
import { getOffers, createOffer, updateOffer, deleteOffer, validateOfferCode } from '../controllers/offerController.js';
import { protect, optionalProtect, authorize, checkSubscription, checkBillingModule } from '../middleware/authMiddleware.js';

const router = express.Router();

// Public / Customer endpoint to get and validate offers
router.get('/', getOffers);
router.post('/validate', optionalProtect, validateOfferCode);

// Protected routes for Admin & Manager to create, update, delete offers
router.post('/', protect, authorize('SuperAdmin', 'Admin', 'RestaurantAdmin', 'BranchManager'), checkBillingModule('discounts'), checkSubscription, createOffer);
router.put('/:id', protect, authorize('SuperAdmin', 'Admin', 'RestaurantAdmin', 'BranchManager'), checkBillingModule('discounts'), checkSubscription, updateOffer);
router.delete('/:id', protect, authorize('SuperAdmin', 'Admin', 'RestaurantAdmin', 'BranchManager'), deleteOffer);

export default router;
