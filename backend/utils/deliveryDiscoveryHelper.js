import Order from '../models/Order.js';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Restaurant from '../models/Restaurant.js';
import { notifyUserWithPush } from './pushService.js';
import { broadcastToRestaurant, broadcastToUser } from '../config/websocket.js';

export const haversineKm = (lat1, lon1, lat2, lon2) => {
    const aLat = Number(lat1);
    const aLon = Number(lon1);
    const bLat = Number(lat2);
    const bLon = Number(lon2);
    if (![aLat, aLon, bLat, bLon].every(Number.isFinite)) return null;
    const R = 6371;
    const dLat = (bLat - aLat) * Math.PI / 180;
    const dLon = (bLon - aLon) * Math.PI / 180;
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Number((R * c).toFixed(2));
};

export const generate4DigitOtp = () => Math.floor(1000 + Math.random() * 9000).toString();

export const findEligiblePartnersForOrder = async (order, scope = 'Restaurant', radiusKm = 5) => {
    const restLoc = order.restaurantLocation || {};
    const query = {
        status: 'Online',
        verificationStatus: 'Approved',
        userId: { $nin: order.rejectedPartners || [] }
    };

    if (scope === 'Restaurant') {
        query.restaurantId = order.restaurantId;
        query.partnerType = { $ne: 'Independent' };
    } else {
        query.$or = [
            { partnerType: 'Independent' },
            { restaurantId: order.restaurantId }
        ];
    }

    const candidates = await DeliveryPartner.find(query).lean();
    return candidates.filter((p) => {
        const pLat = p.currentLocation?.latitude;
        const pLon = p.currentLocation?.longitude;
        if (pLat != null && pLon != null && restLoc.latitude != null && restLoc.longitude != null) {
            const dist = haversineKm(pLat, pLon, restLoc.latitude, restLoc.longitude);
            if (dist !== null && dist > radiusKm) return false;
        }
        return true;
    });
};

export const initiateDeliveryDiscovery = async (order, restaurantDoc = null) => {
    if (!order || order.orderType !== 'Delivery') return order;

    const restaurant = restaurantDoc || await Restaurant.findById(order.restaurantId).select('name address phone deliverySettings').lean();
    const settings = restaurant?.deliverySettings || {};
    const fallbackMins = Number(settings.fallbackWindowMinutes || 5);
    const radiusKm = Number(settings.partnerSearchRadiusKm || settings.radius || 5);

    if (!order.pickupOtp) {
        order.pickupOtp = generate4DigitOtp();
        order.pickupOtpExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
        order.pickupOtpVerified = false;
    }
    if (!order.deliveryOtp) {
        order.deliveryOtp = generate4DigitOtp();
        order.deliveryOtpExpiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    }

    if (!order.deliveryPartner) {
        order.deliveryStatus = 'Pending Assignment';
        order.deliveryDiscoveryStartedAt = order.deliveryDiscoveryStartedAt || new Date();
        order.deliveryBroadcastScope = 'Restaurant';
        order.deliveryFallbackAt = order.deliveryFallbackAt || new Date(Date.now() + fallbackMins * 60 * 1000);
    }

    await order.save();

    if (!order.deliveryPartner) {
        const ticketNum = order._id.toString().slice(-5).toUpperCase();
        const eligiblePartners = await findEligiblePartnersForOrder(order, 'Restaurant', radiusKm);

        for (const p of eligiblePartners) {
            await notifyUserWithPush({
                userId: p.userId,
                title: `🛵 New Delivery Request #${ticketNum}`,
                desc: `Pickup at ${restaurant?.name || 'Restaurant'} • Earning ₹${order.deliveryCharge || 30}`,
                type: 'Order',
                restaurantId: order.restaurantId,
                targetRole: ['DeliveryPartner'],
                metadata: {
                    orderId: order._id,
                    restaurantName: restaurant?.name,
                    deliveryCharge: order.deliveryCharge || 30,
                    scope: 'Restaurant'
                },
                wsEvent: 'new_delivery_request',
                wsPayload: {
                    orderId: order._id,
                    restaurantId: order.restaurantId,
                    scope: 'Restaurant',
                    deliveryFallbackAt: order.deliveryFallbackAt
                },
                dedupeKey: `delivery_req_rest_${order._id}_${p.userId}`
            });
            broadcastToUser(p.userId, 'new_order', order);
        }
        broadcastToRestaurant(order.restaurantId, 'delivery_discovery_started', {
            orderId: order._id,
            scope: 'Restaurant',
            eligibleCount: eligiblePartners.length,
            fallbackAt: order.deliveryFallbackAt
        });
    }

    return order;
};

export const processDeliveryFallbacks = async () => {
    try {
        const now = new Date();
        const pendingFallbackOrders = await Order.find({
            orderType: 'Delivery',
            deliveryStatus: 'Pending Assignment',
            $or: [{ deliveryPartner: null }, { deliveryPartner: { $exists: false } }],
            deliveryBroadcastScope: 'Restaurant',
            deliveryFallbackAt: { $lte: now },
            status: { $nin: ['Cancelled', 'Completed', 'Delivered', 'Refunded'] }
        });

        for (const order of pendingFallbackOrders) {
            const restaurant = await Restaurant.findById(order.restaurantId).select('name address deliverySettings').lean();
            const radiusKm = Number(restaurant?.deliverySettings?.partnerSearchRadiusKm || restaurant?.deliverySettings?.radius || 5);

            order.deliveryBroadcastScope = 'Platform';
            await order.save();

            const ticketNum = order._id.toString().slice(-5).toUpperCase();
            const platformPartners = await findEligiblePartnersForOrder(order, 'Platform', radiusKm);
            for (const p of platformPartners) {
                await notifyUserWithPush({
                    userId: p.userId,
                    title: `🛵 Open Delivery Request #${ticketNum}`,
                    desc: `Pickup at ${restaurant?.name || 'Restaurant'} • Earning ₹${order.deliveryCharge || 30}`,
                    type: 'Order',
                    restaurantId: order.restaurantId,
                    targetRole: ['DeliveryPartner'],
                    metadata: {
                        orderId: order._id,
                        restaurantName: restaurant?.name,
                        deliveryCharge: order.deliveryCharge || 30,
                        scope: 'Platform'
                    },
                    wsEvent: 'new_delivery_request',
                    wsPayload: {
                        orderId: order._id,
                        restaurantId: order.restaurantId,
                        scope: 'Platform'
                    },
                    dedupeKey: `delivery_req_plat_${order._id}_${p.userId}`
                });
                broadcastToUser(p.userId, 'new_order', order);
            }

            broadcastToRestaurant(order.restaurantId, 'delivery_discovery_fallback', {
                orderId: order._id,
                scope: 'Platform',
                eligibleCount: platformPartners.length
            });
        }
    } catch (err) {
        console.error('[DeliveryFallback] Error processing fallbacks:', err.message);
    }
};

export const geocodeAddress = async (query) => {
    const q = String(query || '').trim();
    if (!q) return null;
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'FoodNestRestaurantApp/1.0' }
        });
        clearTimeout(timer);
        if (!res.ok) return null;
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0 && data[0].lat && data[0].lon) {
            return {
                latitude: Number(parseFloat(data[0].lat).toFixed(6)),
                longitude: Number(parseFloat(data[0].lon).toFixed(6))
            };
        }
        return null;
    } catch (_) {
        return null;
    }
};
