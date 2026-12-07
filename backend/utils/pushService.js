import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { broadcastToUser, broadcastToSuperAdmins, broadcastToRestaurant } from '../config/websocket.js';

/**
 * Send push notification via FCM (if configured) and/or Web Push, plus WebSocket and deduplicated in-app Notification.
 */
export const sendPushToTokens = async (tokens = [], { title, body, data = {} }) => {
    const cleanTokens = [...new Set((tokens || []).map(t => (typeof t === 'string' ? t : t?.token)).filter(Boolean))];
    if (cleanTokens.length === 0) return { sent: 0, skipped: 'no_tokens' };

    const fcmServerKey = process.env.FCM_SERVER_KEY;
    if (fcmServerKey) {
        try {
            const resp = await fetch('https://fcm.googleapis.com/fcm/send', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `key=${fcmServerKey}`
                },
                body: JSON.stringify({
                    registration_ids: cleanTokens,
                    notification: {
                        title,
                        body,
                        sound: 'default',
                        android_channel_id: 'foodnest_orders'
                    },
                    priority: 'high',
                    data: Object.fromEntries(Object.entries(data || {}).map(([k, v]) => [k, String(v ?? '')]))
                })
            });
            return { sent: resp.ok ? cleanTokens.length : 0, status: resp.status };
        } catch (err) {
            console.warn('[PushService] FCM dispatch error:', err.message);
        }
    }

    return { sent: 0, skipped: 'fcm_not_configured' };
};

export const notifyUserWithPush = async ({
    userId,
    title,
    desc,
    type = 'Order',
    restaurantId = null,
    targetRole = [],
    isSuperAdminOnly = false,
    metadata = {},
    wsEvent = 'new_notification',
    wsPayload = null,
    dedupeKey = ''
}) => {
    try {
        // Avoid duplicate notifications for the same event
        if (dedupeKey) {
            const existing = await Notification.findOne({
                'metadata.dedupeKey': dedupeKey,
                ...(userId ? { userId } : {}),
                createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) }
            }).lean();
            if (existing) return existing;
        }

        const notif = await Notification.create({
            title,
            desc,
            type,
            restaurantId: restaurantId || undefined,
            userId: userId || undefined,
            targetRole,
            isSuperAdminOnly,
            metadata: { ...metadata, ...(dedupeKey ? { dedupeKey } : {}) },
            read: false
        });

        if (userId) {
            broadcastToUser(userId, wsEvent, wsPayload || notif);
            const targetUser = await User.findById(userId).select('pushTokens').lean();
            if (targetUser?.pushTokens?.length > 0) {
                await sendPushToTokens(targetUser.pushTokens, {
                    title,
                    body: desc,
                    data: { ...metadata, notificationId: String(notif._id), event: wsEvent }
                });
            }
        }

        if (isSuperAdminOnly) {
            broadcastToSuperAdmins(wsEvent, wsPayload || notif);
        } else if (restaurantId && !userId) {
            broadcastToRestaurant(restaurantId, wsEvent, wsPayload || notif);
        }

        return notif;
    } catch (err) {
        console.error('[PushService] notifyUserWithPush error:', err.message);
        return null;
    }
};
