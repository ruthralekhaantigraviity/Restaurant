import express from 'express';
import { 
    getStats, getRestaurants, updateSubscription, deleteRestaurant, 
    updateRestaurantVisibilityStatus, restoreRestaurant,
    getSuperAdminNotifications, markSuperAdminNotificationAsRead, markAllSuperAdminNotificationsAsRead, 
    getPlans, createPlan, updatePlan, deletePlan, getTickets, 
    updateTicket, deleteTicket, updateApprovalStatus, getAllUsers, updateUserStatus, deleteUser,
    broadcastNotification, deleteSuperAdminNotification,
    getSubscriptionPayments, getSubscriptionAnalytics,
    updateRestaurantModules,
    getTrialRequests, approveTrialRequest, rejectTrialRequest,
    manualFreezeRestaurant, manualUnfreezeRestaurant,
    createRestaurantBySuperAdmin,
    getSuperAdminDeliveryPartners, addSuperAdminDeliveryPartner, getSuperAdminWithdrawals,
    reviewSuperAdminWithdrawal, reviewPartnerBankDetails
} from '../controllers/superAdminController.js';
import { deleteVerification, getAllVerifications } from '../controllers/verificationController.js';
import { protect, authorize } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(protect, authorize('SuperAdmin'));

router.route('/stats').get(getStats);
router.route('/restaurants').get(getRestaurants).post(createRestaurantBySuperAdmin);
router.route('/restaurants/:id').delete(deleteRestaurant);
router.route('/restaurants/:id/status').put(updateRestaurantVisibilityStatus);
router.route('/restaurants/:id/restore').put(restoreRestaurant);
router.route('/restaurants/:id/subscription').put(updateSubscription);
router.route('/restaurants/:id/approval').put(updateApprovalStatus);
router.route('/restaurants/:id/modules').put(updateRestaurantModules);

router.route('/verifications').get(getAllVerifications);
router.route('/verifications/:id').delete(deleteVerification);

router.route('/notifications').get(getSuperAdminNotifications);
router.route('/notifications/broadcast').post(broadcastNotification);
router.route('/notifications/:id').delete(deleteSuperAdminNotification);
router.route('/notifications/read-all').put(markAllSuperAdminNotificationsAsRead);
router.route('/notifications/:id/read').put(markSuperAdminNotificationAsRead);

router.route('/users')
    .get(getAllUsers);
router.route('/users/:id')
    .delete(deleteUser);
router.route('/users/:id/status')
    .put(updateUserStatus);

router.route('/plans')
    .get(getPlans)
    .post(createPlan);
router.route('/plans/:id')
    .put(updatePlan)
    .delete(deletePlan);

router.route('/tickets')
    .get(getTickets);
router.route('/tickets/:id')
    .put(updateTicket)
    .delete(deleteTicket);

router.route('/billing-history')
    .get(getSubscriptionPayments);

router.route('/subscription-analytics')
    .get(getSubscriptionAnalytics);

router.route('/trial-requests')
    .get(getTrialRequests);
router.route('/trial-requests/:id/approve')
    .post(approveTrialRequest);
router.route('/trial-requests/:id/reject')
    .post(rejectTrialRequest);

router.route('/restaurants/:id/freeze')
    .post(manualFreezeRestaurant);
router.route('/restaurants/:id/unfreeze')
    .post(manualUnfreezeRestaurant);

router.route('/delivery-partners')
    .get(getSuperAdminDeliveryPartners)
    .post(addSuperAdminDeliveryPartner);
router.route('/delivery-partners/:id/bank-review')
    .put(reviewPartnerBankDetails);
router.route('/withdrawals')
    .get(getSuperAdminWithdrawals);
router.route('/withdrawals/:id/review')
    .put(reviewSuperAdminWithdrawal);

export default router;
