import express from 'express';
import { 
    getNotifications, 
    createBroadcast, 
    markAsRead, 
    markAllAsRead, 
    deleteNotification, 
    clearAllNotifications, 
    requestRestock, 
    orderRestockFromNotification 
} from '../controllers/notificationController.js';
import { protect, authorize, checkSubscription } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protect);
router.use(authorize('RestaurantAdmin', 'Admin', 'BranchManager', 'Chef', 'Staff', 'Waiter', 'Cashier', 'SuperAdmin', 'DeliveryPartner', 'Customer'));
router.use(checkSubscription);

router.route('/')
    .get(getNotifications);

router.route('/broadcast')
    .post(authorize('RestaurantAdmin', 'Admin', 'BranchManager'), createBroadcast);

router.route('/restock')
    .post(requestRestock);

router.route('/:id/order-restock')
    .post(authorize('RestaurantAdmin', 'Admin', 'BranchManager'), orderRestockFromNotification);

router.route('/register-token')
    .post(async (req, res) => {
        try {
            const User = (await import('../models/User.js')).default;
            const { token, platform = 'web', webPushSubscription } = req.body;
            const user = await User.findById(req.user._id);
            if (!user) return res.status(404).json({ message: 'User not found' });
            if (token) {
                const existing = (user.pushTokens || []).filter(t => t.token !== token);
                existing.unshift({ token, platform, updatedAt: new Date() });
                user.pushTokens = existing.slice(0, 10);
            }
            if (webPushSubscription) {
                user.webPushSubscriptions = [webPushSubscription];
            }
            await user.save();
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ message: err.message });
        }
    });

router.route('/read-all')
    .put(markAllAsRead);

router.route('/clear-all')
    .delete(clearAllNotifications);

router.route('/:id/read')
    .put(markAsRead);

router.route('/:id')
    .delete(deleteNotification);

export default router;
