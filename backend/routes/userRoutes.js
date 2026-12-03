import express from 'express';
import { getUsers, inviteUser, deleteUser, getUserProfile, updateUserProfile, depositToWallet } from '../controllers/userController.js';
import { protect, authorize, checkSubscription } from '../middleware/authMiddleware.js';

const router = express.Router();

router.route('/profile')
    .get(protect, getUserProfile)
    .put(protect, updateUserProfile);

router.post('/wallet/deposit', protect, depositToWallet);

router.use(protect);
router.use(authorize('RestaurantAdmin', 'SuperAdmin', 'SupportAgent'));
router.use(checkSubscription);

router.route('/')
    .get(getUsers)
    .post(inviteUser);

router.route('/:id')
    .delete(deleteUser);

export default router;
