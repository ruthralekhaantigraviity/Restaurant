import Order from '../models/Order.js';
import KOT from '../models/KOT.js';
import Restaurant from '../models/Restaurant.js';
import Branch from '../models/Branch.js';
import User from '../models/User.js';
import mongoose from 'mongoose';
import { broadcastToRestaurant, broadcastToCustomerOrder, broadcastToUser } from '../config/websocket.js';
import { generateKOTsForOrder } from '../utils/kotHelper.js';
import { initiateDeliveryDiscovery, generate4DigitOtp } from '../utils/deliveryDiscoveryHelper.js';
import { notifyUserWithPush } from '../utils/pushService.js';

const sanitizeOrderItems = (items) => {
    if (!items) return items;
    return items.map(item => {
        const sanitizedItem = { ...item };
        if (sanitizedItem.product && !mongoose.Types.ObjectId.isValid(sanitizedItem.product)) {
            delete sanitizedItem.product;
        }
        if (!sanitizedItem.image) {
            sanitizedItem.image = '';
        }
        return sanitizedItem;
    });
};

// @desc    Create new order
// @route   POST /api/orders
// @access  Private (Customer/Waiter)
export const addOrderItems = async (req, res) => {
    try {
        const {
            orderItems, orderType, source, restaurantId, branchId,
            paymentMethod, subscriptionPlan, taxPrice, totalPrice,
            tableNumber, notes, customerLocation, restaurantLocation,
            shippingAddress, customerName, customerPhone, serviceType, isPaid
        } = req.body;

        if (!orderItems || orderItems.length === 0) {
            return res.status(400).json({ message: 'No order items' });
        }

        const validSources = ['Walk-in', 'QR', 'Self-Pickup'];
        const finalSource = validSources.includes(source) ? source : (orderType === 'Delivery' ? 'Walk-in' : 'Self-Pickup');

        let finalBranchId = (branchId && mongoose.Types.ObjectId.isValid(branchId)) ? branchId : (req.user ? req.user.branchId : null);
        let finalRestaurantId = (restaurantId && mongoose.Types.ObjectId.isValid(restaurantId)) ? restaurantId : (req.user ? req.user.restaurantId : null);

        // If restaurantId is missing from request and user, extract it from the ordered menuItem product
        if (!finalRestaurantId && orderItems && orderItems.length > 0 && orderItems[0].product) {
            const MenuItem = mongoose.model('MenuItem');
            const itemObj = await MenuItem.findById(orderItems[0].product);
            if (itemObj && itemObj.restaurantId) {
                finalRestaurantId = itemObj.restaurantId;
            }
        }

        // If the user is an owner/admin testing the system and doesn't have a branchId, 
        // fallback to the branch belonging to that specific restaurant
        if (!finalBranchId && finalRestaurantId) {
            const Branch = mongoose.model('Branch');
            const firstBranch = await Branch.findOne({ restaurantId: finalRestaurantId });
            if (firstBranch) {
                finalBranchId = firstBranch._id;
            }
        }

        // Only fallback to demo restaurant if restaurantId is completely unknown
        if (!finalRestaurantId) {
            const Restaurant = mongoose.model('Restaurant');
            const Branch = mongoose.model('Branch');
            let demoRestaurant = await Restaurant.findOne({ name: 'Pizza Palace' }) || await Restaurant.findOne({ isDemo: true });
            if (!demoRestaurant) {
                const User = mongoose.model('User');
                const adminUser = await User.findOne({ role: 'SuperAdmin' }) || await User.findOne();
                demoRestaurant = await Restaurant.create({
                    name: 'Pizza Palace',
                    isDemo: true,
                    ownerId: adminUser ? adminUser._id : new mongoose.Types.ObjectId(),
                    approvalStatus: 'Approved',
                    subscription: { status: 'Active', plan: 'Pro' }
                });
            }
            finalRestaurantId = demoRestaurant._id;

            let demoBranch = await Branch.findOne({ restaurantId: demoRestaurant._id });
            if (!demoBranch) {
                demoBranch = await Branch.create({
                    name: 'Downtown Branch',
                    restaurantId: demoRestaurant._id
                });
            }
            finalBranchId = demoBranch._id;
        } else if (!finalBranchId) {
            // Auto-heal branch for the user's actual restaurant
            const Branch = mongoose.model('Branch');
            const Restaurant = mongoose.model('Restaurant');
            let branch = await Branch.findOne({ restaurantId: finalRestaurantId });
            if (!branch) {
                const restDoc = await Restaurant.findById(finalRestaurantId);
                branch = await Branch.create({
                    name: `${restDoc?.name || 'Main'} Branch`,
                    restaurantId: finalRestaurantId
                });
            }
            finalBranchId = branch?._id;
        }

        let finalUserId = req.user ? req.user._id : null;
        if (!finalUserId) {
            const User = mongoose.model('User');
            let guestUser = await User.findOne({ role: 'Customer' }) || await User.findOne();
            if (!guestUser) {
                guestUser = await User.create({
                    name: 'Guest Customer',
                    email: 'guest@example.com',
                    password: 'password123',
                    role: 'Customer'
                });
            }
            finalUserId = guestUser._id;
        }

        const finalCustomerLoc = (customerLocation && customerLocation.latitude && customerLocation.longitude) ? {
            latitude: Number(customerLocation.latitude),
            longitude: Number(customerLocation.longitude)
        } : {
            latitude: 13.0827,
            longitude: 80.2707
        };

        const targetRestaurant = await Restaurant.findById(finalRestaurantId);
        if (!targetRestaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        // Validate restaurant visibility and status before accepting order
        const isRestBlocked = targetRestaurant.isDeleted ||
            targetRestaurant.status === 'Deleted' ||
            targetRestaurant.status === 'Inactive' ||
            targetRestaurant.status === 'Suspended' ||
            targetRestaurant.isActive === false ||
            targetRestaurant.approvalStatus !== 'Approved';

        if (isRestBlocked) {
            return res.status(403).json({
                message: 'This restaurant is currently inactive or suspended and cannot accept orders.'
            });
        }

        const { evaluateSubscriptionAccess } = await import('../utils/subscriptionHelper.js');
        const subVerdict = await evaluateSubscriptionAccess(targetRestaurant, { notifyOnExpire: false });
        if (subVerdict.isFrozen) {
            return res.status(403).json({
                message: subVerdict.message || 'This restaurant is temporarily unavailable due to subscription status.'
            });
        }

        const restDeliverySettings = targetRestaurant?.deliverySettings || {};

        const restCoords = restDeliverySettings.location || {};
        const finalRestaurantLoc = (restaurantLocation && restaurantLocation.latitude && restaurantLocation.longitude) ? {
            latitude: Number(restaurantLocation.latitude),
            longitude: Number(restaurantLocation.longitude)
        } : {
            latitude: Number(restCoords.latitude) || 13.0475,
            longitude: Number(restCoords.longitude) || 80.2090
        };

        const isDefaultRestFallback = !restCoords.latitude ||
            (Math.abs(finalRestaurantLoc.latitude - 13.0475) < 0.005 && Math.abs(finalRestaurantLoc.longitude - 80.2090) < 0.005);
        const restCityText = `${targetRestaurant?.city || ''} ${targetRestaurant?.address || ''}`.toLowerCase();
        const shipCityText = `${shippingAddress?.city || ''} ${shippingAddress?.area || ''} ${shippingAddress?.address || ''}`.toLowerCase();
        const shipTokens = shipCityText.split(/[\s,]+/).filter(t => t.length >= 4);
        const isSameCityFallback = isDefaultRestFallback && shipTokens.some(tok => restCityText.includes(tok));

        // Enforce strict delivery radius validation & compute delivery fee for Delivery orders
        let serverDeliveryDistance = 0;
        let serverDeliveryCharge = 0;
        if (orderType === 'Delivery') {
            const isKitchenDeliveryEnabled = targetRestaurant?.restaurantConfig?.orderKitchen?.homeDelivery === true;
            if (restDeliverySettings.enabled === false && !isKitchenDeliveryEnabled) {
                return res.status(400).json({ message: 'Delivery is currently disabled by this restaurant.' });
            }

            const maxRadiusKm = Number(restDeliverySettings.radius || 5);

            // Haversine Distance Formula in KM
            const R = 6371; // Earth's radius in km
            const dLat = (finalCustomerLoc.latitude - finalRestaurantLoc.latitude) * Math.PI / 180;
            const dLon = (finalCustomerLoc.longitude - finalRestaurantLoc.longitude) * Math.PI / 180;
            const a =
                Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(finalRestaurantLoc.latitude * Math.PI / 180) * Math.cos(finalCustomerLoc.latitude * Math.PI / 180) *
                Math.sin(dLon / 2) * Math.sin(dLon / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            const calculatedDistanceKm = isSameCityFallback ? 0 : Number((R * c).toFixed(1));

            if (calculatedDistanceKm > maxRadiusKm) {
                return res.status(400).json({
                    message: `Out of delivery area: Delivery location (${calculatedDistanceKm} km) exceeds the maximum allowed delivery radius of ${maxRadiusKm} km set by the restaurant.`
                });
            }

            serverDeliveryDistance = calculatedDistanceKm;
            const baseFee = Number(restDeliverySettings.baseFee ?? 30);
            const freeRadius = Number(restDeliverySettings.freeRadius ?? 2);
            const perKmCharge = Number(restDeliverySettings.perKmCharge ?? 10);
            const itemsSubtotal = orderItems.reduce((sum, it) => sum + ((Number(it.price) || 0) * (Number(it.qty || it.quantity) || 1)), 0);
            let computedFee = baseFee;
            if (calculatedDistanceKm > freeRadius) {
                computedFee += Number(((calculatedDistanceKm - freeRadius) * perKmCharge).toFixed(2));
            }
            if (restDeliverySettings.minOrderAmountForFreeDelivery && itemsSubtotal >= restDeliverySettings.minOrderAmountForFreeDelivery) {
                computedFee = 0;
            }
            serverDeliveryCharge = Number(computedFee.toFixed(2));
        }

        const deliveryOtp = (orderType === 'Delivery')
            ? Math.floor(1000 + Math.random() * 9000).toString()
            : null;

        const restConfig = targetRestaurant?.restaurantConfig || {};

        let determinedServiceType = serviceType;
        if (!determinedServiceType) {
            if (orderType === 'Self-Pickup' || orderType === 'Takeaway') {
                determinedServiceType = 'Self-Pickup';
            } else if (orderType === 'Delivery') {
                determinedServiceType = 'Delivery';
            } else {
                determinedServiceType = 'Waiter Table Service';
            }
        } else if ((orderType === 'Self-Pickup' || orderType === 'Takeaway') && determinedServiceType === 'Self Dine-In (KFC Style)') {
            determinedServiceType = 'Self-Pickup';
        }

        // Validate QR Ordering and Service Modes
        if (finalSource === 'QR') {
            if (restConfig.qrOrdering?.enabled === false) {
                return res.status(400).json({ message: 'QR Table Ordering is currently disabled for this restaurant.' });
            }
            if (determinedServiceType === 'Self Dine-In (KFC Style)' && restConfig.qrOrdering?.allowSelfDineIn === false) {
                return res.status(400).json({ message: 'Self Dine-in ordering is currently disabled for this restaurant.' });
            }
            if (determinedServiceType === 'Waiter Table Service' && restConfig.qrOrdering?.allowWaiterOrdering === false) {
                return res.status(400).json({ message: 'Waiter table service ordering is currently disabled for this restaurant.' });
            }
            if (restConfig.qrOrdering?.allowSelfDineIn === false && restConfig.qrOrdering?.allowWaiterOrdering === false) {
                return res.status(400).json({ message: 'Table ordering service modes are currently disabled.' });
            }
        }

        // Validate Payment Method against restaurant configuration
        const pmConfig = restConfig.paymentMethods || { cash: true, upi: true, card: true, onlineGateway: true };
        const lowerMethod = String(paymentMethod || '').toLowerCase();

        if ((lowerMethod.includes('cash') || lowerMethod.includes('counter')) && pmConfig.cash === false) {
            return res.status(400).json({ message: 'Cash payment method is currently disabled by this restaurant.' });
        }
        if (lowerMethod.includes('upi') && pmConfig.upi === false) {
            return res.status(400).json({ message: 'UPI payment method is currently disabled by this restaurant.' });
        }
        if (lowerMethod.includes('card') && pmConfig.card === false) {
            return res.status(400).json({ message: 'Card payment method is currently disabled by this restaurant.' });
        }
        if (lowerMethod.includes('online') && pmConfig.onlineGateway === false) {
            return res.status(400).json({ message: 'Online payment gateway is currently disabled by this restaurant.' });
        }

        // Tips validation and calculation
        const rawTip = Number(req.body.tipAmount) || 0;
        const finalTip = (restConfig.waiterTips?.enabled !== false && rawTip > 0) ? rawTip : 0;

        const defaultPrepMins = (orderType === 'Delivery') ? 30 : 20;
        const finalPrepMinutes = Number(req.body.estimatedPrepMinutes) || defaultPrepMins;
        const finalEstimatedReadyTime = req.body.estimatedReadyTime
            ? new Date(req.body.estimatedReadyTime)
            : new Date(Date.now() + finalPrepMinutes * 60 * 1000);

        const promoCode = req.body.promoCode ? String(req.body.promoCode).trim().toUpperCase() : '';
        if (promoCode) {
            const Offer = (await import('../models/Offer.js')).default;
            const offerDoc = await Offer.findOne({ code: promoCode }).lean();
            if (offerDoc) {
                if (offerDoc.isActive === false) {
                    return res.status(400).json({ message: 'Promo code is inactive.' });
                }
                if (offerDoc.expiresAt && new Date(offerDoc.expiresAt) < new Date()) {
                    return res.status(400).json({ message: 'Promo code has expired.' });
                }
                if (offerDoc.newCustomerOnly) {
                    if (!req.user || !req.user._id) {
                        return res.status(401).json({ message: 'Please sign in to redeem a new customer offer.' });
                    }
                    const priorOrders = await Order.countDocuments({
                        user: req.user._id,
                        status: { $nin: ['Cancelled', 'Refunded'] }
                    });
                    if (priorOrders > 0) {
                        return res.status(403).json({ message: 'This offer is valid for one use per new customer only.' });
                    }
                }
                const claimFilter = {
                    _id: offerDoc._id,
                    isActive: { $ne: false },
                    ...(offerDoc.usageLimit > 0 ? { usedCount: { $lt: offerDoc.usageLimit } } : {}),
                    ...(offerDoc.newCustomerOnly && req.user?._id ? { redeemedByUsers: { $ne: req.user._id } } : {})
                };
                const claimUpdate = {
                    $inc: { usedCount: 1 },
                    ...(req.user?._id ? { $addToSet: { redeemedByUsers: req.user._id } } : {})
                };
                const claimed = await Offer.findOneAndUpdate(claimFilter, claimUpdate, { new: true });
                if (!claimed) {
                    return res.status(400).json({
                        message: offerDoc.newCustomerOnly
                            ? 'This offer has already been redeemed or is no longer eligible for your account.'
                            : 'Promo code usage limit reached.'
                    });
                }
            }
        }

        const isWalletMethod = lowerMethod === 'wallet' || lowerMethod === 'foodnest wallet';
        const isCashMethod = ['cash on delivery', 'cash', 'pay at counter', 'cod'].some(m =>
            String(paymentMethod || '').toLowerCase().includes(m)
        );
        const walletChargeAmount = Number((Number(totalPrice) || 0).toFixed(2));
        let walletDeductedUserId = null;

        if (isWalletMethod) {
            if (!req.user || !req.user._id) {
                return res.status(401).json({ message: 'Please sign in to pay using your FoodNest Wallet.' });
            }
            if (walletChargeAmount <= 0) {
                return res.status(400).json({ message: 'Invalid order total for wallet payment.' });
            }
            const walletTx = {
                id: `tx-${Date.now()}`,
                description: `Order Payment (${targetRestaurant.name || 'FoodNest'})`,
                date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
                ref: `ORD-${Date.now().toString().slice(-6)}`,
                amount: walletChargeAmount,
                type: 'debit',
                createdAt: new Date()
            };
            const debitedUser = await User.findOneAndUpdate(
                { _id: req.user._id, walletBalance: { $gte: walletChargeAmount } },
                {
                    $inc: { walletBalance: -walletChargeAmount },
                    $push: { walletTransactions: { $each: [walletTx], $position: 0 } }
                },
                { new: true }
            );
            if (!debitedUser) {
                return res.status(400).json({ message: 'Insufficient wallet balance. Please add funds or choose another payment method.' });
            }
            walletDeductedUserId = req.user._id;
        }

        const restaurantKitchenMode = targetRestaurant.kitchenMode || restConfig.orderKitchen?.kitchenMode || (restConfig.orderKitchen?.kdsEnabled === false ? 'KOT_ONLY' : 'KDS');
        const isStaffInitiated = Boolean(req.user && ['Cashier', 'Waiter', 'RestaurantAdmin', 'Admin', 'BranchManager', 'SuperAdmin'].includes(req.user.role));
        const requiresCashierApproval = !isStaffInitiated && (orderType === 'Delivery' || finalSource === 'Online' || finalSource === 'Website' || finalSource === 'App');
        const normalizedShippingAddress = shippingAddress ? {
            doorNumber: shippingAddress.doorNumber || '',
            streetName: shippingAddress.streetName || '',
            area: shippingAddress.area || '',
            address: shippingAddress.address || [shippingAddress.doorNumber, shippingAddress.streetName, shippingAddress.area, shippingAddress.city, shippingAddress.state, shippingAddress.postalCode].filter(Boolean).join(', '),
            city: shippingAddress.city || '',
            state: shippingAddress.state || '',
            postalCode: shippingAddress.postalCode || '',
            phone: shippingAddress.phone || customerPhone || '',
            latitude: shippingAddress.latitude ?? finalCustomerLoc?.latitude ?? null,
            longitude: shippingAddress.longitude ?? finalCustomerLoc?.longitude ?? null
        } : undefined;

        const order = new Order({
            orderItems: sanitizeOrderItems(orderItems),
            user: finalUserId,
            restaurantId: finalRestaurantId,
            branchId: finalBranchId,
            orderType,
            serviceType: determinedServiceType,
            customerName: customerName || '',
            customerPhone: customerPhone || '',
            tableNumber,
            notes,
            source: finalSource,
            paymentMethod: isWalletMethod ? 'Wallet' : paymentMethod,
            subscriptionPlan: subscriptionPlan || 'One-time Order',
            taxPrice: Number(taxPrice) || 0,
            totalPrice: Number(totalPrice) || 0,
            discountAmount: Number(req.body.discountAmount) || 0,
            deliveryCharge: orderType === 'Delivery' ? serverDeliveryCharge : 0,
            deliveryDistance: orderType === 'Delivery' ? serverDeliveryDistance : 0,
            tipAmount: finalTip,
            waiter: req.user?.role === 'Waiter' ? req.user._id : undefined,
            deliveryOtp,
            deliveryOtpExpiresAt: deliveryOtp ? new Date(Date.now() + 3 * 60 * 60 * 1000) : null,
            shippingAddress: normalizedShippingAddress,
            customerLocation: finalCustomerLoc,
            restaurantLocation: finalRestaurantLoc,
            status: 'Pending', // Strictly force new order to Pending status
            cashierApproved: !requiresCashierApproval,
            cashierApprovedAt: !requiresCashierApproval ? new Date() : null,
            kitchenMode: restaurantKitchenMode,
            deliveryStatus: 'None',
            isPaid: isWalletMethod ? true : (isCashMethod ? false : Boolean(isPaid)),
            paymentStatus: isWalletMethod ? 'Completed' : (isCashMethod ? 'Pending' : (isPaid ? 'Completed' : 'Pending')),
            paidAt: isWalletMethod ? new Date() : ((!isCashMethod && isPaid) ? new Date() : null),
            estimatedPrepMinutes: finalPrepMinutes,
            estimatedReadyTime: finalEstimatedReadyTime,
            statusHistory: [{
                status: 'Pending',
                timestamp: Date.now()
            }]
        });

        let createdOrder;
        try {
            createdOrder = await order.save();
        } catch (saveErr) {
            if (walletDeductedUserId) {
                await User.findByIdAndUpdate(walletDeductedUserId, {
                    $inc: { walletBalance: walletChargeAmount },
                    $push: {
                        walletTransactions: {
                            $each: [{
                                id: `tx-refund-${Date.now()}`,
                                description: 'Wallet Refund (Order creation failed)',
                                date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
                                ref: `RFD-${Date.now().toString().slice(-6)}`,
                                amount: walletChargeAmount,
                                type: 'credit',
                                createdAt: new Date()
                            }],
                            $position: 0
                        }
                    }
                }).catch(() => {});
            }
            throw saveErr;
        }

        // Create verified Tip record if tip provided and enabled
        if (finalTip > 0) {
            try {
                const Tip = (await import('../models/Tip.js')).default;
                await Tip.create({
                    restaurantId: finalRestaurantId,
                    branchId: finalBranchId,
                    orderId: createdOrder._id,
                    tableNumber: createdOrder.tableNumber || '',
                    amount: finalTip,
                    paymentMethod: createdOrder.paymentMethod,
                    source: finalSource === 'QR' ? 'Customer QR' : 'Cashier Settlement',
                    status: createdOrder.isPaid ? 'Settled' : 'Pending',
                    waiterId: req.user?.role === 'Waiter' ? req.user._id : null,
                    waiterName: req.user?.role === 'Waiter' ? req.user.name : 'Table Service Staff',
                    date: new Date()
                });
            } catch (tipErr) {
                console.error('Failed to log tip record:', tipErr);
            }
        }

        // Update table occupancy status if Dine In
        if (orderType === 'Dine In' && tableNumber) {
            try {
                const Table = (await import('../models/Table.js')).default;
                const numericTable = parseInt(String(tableNumber).replace(/\D/g, ''), 10);
                const tableQuery = {
                    restaurantId: finalRestaurantId,
                    branchId: finalBranchId
                };
                if (!isNaN(numericTable)) {
                    tableQuery.tableNumber = numericTable;
                }
                const table = await Table.findOne(tableQuery);
                if (table) {
                    table.status = 'Occupied';
                    table.activeOrder = createdOrder._id;
                    table.customers = Math.max(table.customers, 1);
                    await table.save();
                }
            } catch (tableErr) {
                console.error('Failed to set table status to Occupied', tableErr);
            }
        }

        // Create a notification for Cashier (online orders await Cashier approval before reaching Kitchen)
        try {
            const isHighValue = Number(totalPrice) >= 1000 || orderType === 'Party';
            const targetRoles = requiresCashierApproval
                ? ['Cashier', 'BranchManager', 'RestaurantAdmin', 'Admin']
                : ['Chef', 'Kitchen', 'Waiter', 'Cashier', ...(isHighValue ? ['RestaurantAdmin', 'Admin'] : [])];

            const Notification = (await import('../models/Notification.js')).default;
            await Notification.create({
                title: requiresCashierApproval
                    ? `🛎️ Online Order #${createdOrder._id.toString().substring(createdOrder._id.toString().length - 5).toUpperCase()} Awaiting Cashier Approval`
                    : `🔔 New Order #${createdOrder._id.toString().substring(createdOrder._id.toString().length - 5).toUpperCase()}`,
                desc: `${determinedServiceType} ${tableNumber ? `(Table ${tableNumber})` : ''}${customerName ? ` • Guest: ${customerName}` : ''} - ${orderItems.map(i => `${i.qty}x ${i.name}`).join(', ')} (₹${totalPrice})`,
                type: 'Order',
                restaurantId: finalRestaurantId,
                targetRole: targetRoles,
                metadata: {
                    orderId: createdOrder._id,
                    orderType: createdOrder.orderType,
                    tableNumber: createdOrder.tableNumber,
                    customerName: createdOrder.customerName,
                    totalPrice: createdOrder.totalPrice,
                    items: orderItems,
                    requiresCashierApproval,
                    isImportant: isHighValue
                },
                read: false
            });
        } catch (notifErr) {
            console.error('Failed to create order notification', notifErr);
        }

        // Only generate KOTs immediately for staff/POS orders; online orders generate KOTs after Cashier approval
        let generatedKOTs = [];
        if (!requiresCashierApproval) {
            try {
                generatedKOTs = await generateKOTsForOrder(createdOrder, {
                    user: req.user,
                    serverName: req.user?.name || (createdOrder.customerName ? `Guest (${createdOrder.customerName})` : 'QR / Customer'),
                    notes: notes || createdOrder.notes
                });
            } catch (kotErr) {
                console.error('Failed to auto-generate KOT for order:', kotErr);
            }
        }

        const responseOrder = createdOrder.toObject ? createdOrder.toObject() : createdOrder;
        responseOrder.kots = generatedKOTs;
        responseOrder.kotNumbers = generatedKOTs.map(k => k.kotNumber);
        responseOrder.kitchenMode = restaurantKitchenMode;
        responseOrder.isKdsEnabled = restConfig.orderKitchen ? (restConfig.orderKitchen.kdsEnabled !== false) : true;
        responseOrder.isKotEnabled = restConfig.orderKitchen ? (restConfig.orderKitchen.kotEnabled !== false) : true;
        responseOrder.orderWorkflow = (!responseOrder.isKdsEnabled && responseOrder.isKotEnabled) ? 'KOT' : (responseOrder.isKdsEnabled && !responseOrder.isKotEnabled ? 'KDS' : 'HYBRID');

        // Attach populated restaurant metadata to responseOrder so auto-print receipts and kitchen screens have restaurant info
        responseOrder.restaurantId = {
            _id: targetRestaurant._id,
            name: targetRestaurant.name,
            address: targetRestaurant.address,
            phone: targetRestaurant.phone,
            gstin: targetRestaurant.gstin,
            kitchenMode: restaurantKitchenMode,
            restaurantConfig: targetRestaurant.restaurantConfig,
            logo: targetRestaurant.logo
        };

        // Broadcast real-time websocket alert to kitchen display, cashier, and staff
        broadcastToRestaurant(finalRestaurantId, 'new_order', responseOrder);

        return res.status(201).json(responseOrder);
    } catch (error) {
        console.error('Error creating order:', error);
        return res.status(500).json({ message: error.message || 'Server error creating order' });
    }
};

// @desc    Append items to an existing active order (Modify Order)
// @route   PUT /api/orders/:id/items
// @access  Private (Staff)
export const appendOrderItems = async (req, res) => {
    const { orderItems, totalPrice, taxPrice, notes } = req.body;

    if (orderItems && orderItems.length === 0) {
        res.status(400).json({ message: 'No new order items provided' });
        return;
    }

    try {
        const order = await Order.findById(req.params.id);
        if (order) {
            order.orderItems.push(...sanitizeOrderItems(orderItems));
            // Recalculate total price
            order.totalPrice += totalPrice;
            if (taxPrice) order.taxPrice += taxPrice;

            if (notes) {
                order.notes = order.notes ? `${order.notes}\n${notes}` : notes;
            }

            // If the order was already completed/ready, set back to Preparing for the new items
            order.status = 'Preparing';

            const updatedOrder = await order.save();

            // Automatically generate a new Running / Add-on KOT for newly added items only
            let addonKOTs = [];
            try {
                addonKOTs = await generateKOTsForOrder(updatedOrder, {
                    items: orderItems,
                    isAddon: true,
                    user: req.user,
                    serverName: req.user?.name || (updatedOrder.customerName ? `Guest (${updatedOrder.customerName})` : 'Waiter / QR'),
                    notes: notes || 'Additional items added'
                });
            } catch (kotErr) {
                console.error('Failed to generate add-on KOT for appended items:', kotErr);
            }

            // Create a notification for the chef
            try {
                const Notification = (await import('../models/Notification.js')).default;
                await Notification.create({
                    title: `Items Added: Table ${order.tableNumber || 'Any'}`,
                    desc: `${orderItems.map(i => `${i.qty}x ${i.name}`).join(', ')}`,
                    type: 'Order',
                    restaurantId: order.restaurantId,
                    read: false
                });
            } catch (notifErr) {
                console.error('Failed to create order append notification', notifErr);
            }

            // Broadcast order updates to kitchen & customers
            broadcastToRestaurant(order.restaurantId, 'order_updated', updatedOrder);
            broadcastToCustomerOrder(order._id, 'order_status_updated', updatedOrder);

            const responseData = updatedOrder.toObject ? updatedOrder.toObject() : updatedOrder;
            responseData.newKots = addonKOTs;

            res.json(responseData);
        } else {
            res.status(404).json({ message: 'Order not found' });
        }
    } catch (error) {
        res.status(500).json({ message: 'Failed to append items' });
    }
};

// @desc    Get order by ID
// @route   GET /api/orders/:id
// @access  Private
export const getOrderById = async (req, res) => {
    const order = await Order.findById(req.params.id)
        .populate('user', 'name email')
        .populate('deliveryPartner', 'name email phoneNumber')
        .populate('restaurantId', 'name address phone restaurantConfig logo');

    if (order) {
        if (order.orderType === 'Delivery' && !order.deliveryOtp) {
            order.deliveryOtp = Math.floor(1000 + Math.random() * 9000).toString();
            await order.save();
        }

        const orderObj = order.toObject();
        // Fetch any KOTs created for this order
        try {
            const kots = await KOT.find({ orderId: order._id }).sort({ createdAt: 1 }).select('kotNumber kotSequence kitchenStation status isAddon createdAt');
            orderObj.kots = kots;
            orderObj.kotNumbers = kots.map(k => k.kotNumber);
        } catch (kotFindErr) {
            orderObj.kots = [];
            orderObj.kotNumbers = [];
        }

        // Determine if this is a KDS order or KOT-only order based on restaurant configuration
        const restConfig = order.restaurantId?.restaurantConfig || {};
        const kdsEnabled = restConfig.orderKitchen ? (restConfig.orderKitchen.kdsEnabled !== false) : true;
        const kotEnabled = restConfig.orderKitchen ? (restConfig.orderKitchen.kotEnabled !== false) : true;

        orderObj.isKdsEnabled = kdsEnabled;
        orderObj.isKotEnabled = kotEnabled;
        orderObj.orderWorkflow = (!kdsEnabled && kotEnabled) ? 'KOT' : (kdsEnabled && !kotEnabled ? 'KDS' : 'HYBRID');

        res.json(orderObj);
    } else {
        res.status(404).json({ message: 'Order not found' });
    }
};

// @desc    Get logged in user orders
// @route   GET /api/orders/myorders
// @access  Private
export const getMyOrders = async (req, res) => {
    const orders = await Order.find({ user: req.user._id })
        .populate('restaurantId', 'name deliverySettings')
        .populate({
            path: 'deliveryPartner',
            select: 'name phoneNumber vehicleDetails status'
        })
        .sort({ createdAt: -1 });
    res.json(orders);
};

// @desc    Get all orders
// @route   GET /api/orders
// @access  Private (Admin/Manager/Chef/Waiter/Cashier)
export const getOrders = async (req, res) => {
    try {
        const filter = {};

        // Parse status query array if provided
        if (req.query.status) {
            const statusArr = req.query.status.split(',').map(s => s.trim()).filter(Boolean);
            if (statusArr.length > 0) {
                filter.status = { $in: statusArr };
            }
        }

        // Filter by paid status if provided
        if (req.query.isPaid !== undefined) {
            filter.isPaid = req.query.isPaid === 'true';
        }

        // Scope orders strictly to the logged-in user's restaurant (unless SuperAdmin)
        if (req.user && req.user.role !== 'SuperAdmin') {
            let userRestaurantId = req.user.restaurantId || req.user.restaurant;

            // Auto-heal: If user has no restaurantId set on req.user object, resolve by ownerId, branchId, or managed branch
            if (!userRestaurantId && req.user._id) {
                if (req.user.role === 'RestaurantAdmin') {
                    const ownedRestaurant = await Restaurant.findOne({ ownerId: req.user._id });
                    if (ownedRestaurant) {
                        userRestaurantId = ownedRestaurant._id;
                        req.user.restaurantId = ownedRestaurant._id;
                    }
                } else if (req.user.branchId) {
                    const branchDoc = await Branch.findById(req.user.branchId);
                    if (branchDoc && branchDoc.restaurantId) {
                        userRestaurantId = branchDoc.restaurantId;
                        req.user.restaurantId = branchDoc.restaurantId;
                    }
                } else if (req.user.role === 'BranchManager') {
                    const managedBranch = await Branch.findOne({ manager: req.user._id });
                    if (managedBranch) {
                        userRestaurantId = managedBranch.restaurantId;
                        req.user.branchId = managedBranch._id;
                        req.user.restaurantId = managedBranch.restaurantId;
                    }
                }
            }

            if (userRestaurantId) {
                filter.restaurantId = userRestaurantId;
            } else {
                // If staff/user has no restaurant associated at all, return empty array (prevent showing legacy/unscoped orders)
                return res.json([]);
            }

            // Branch scoping: staff with an assigned branch are strictly locked to their branch;
            // RestaurantAdmin/Admin can optionally filter by a branch belonging to their restaurant.
            const isRestaurantOwnerOrAdmin = ['RestaurantAdmin', 'Admin', 'Owner'].includes(req.user.role);
            if (!isRestaurantOwnerOrAdmin) {
                let effectiveBranchId = req.user.branchId;
                if (!effectiveBranchId && req.user.role === 'BranchManager') {
                    const managedBranch = await Branch.findOne({ manager: req.user._id }).select('_id').lean();
                    if (managedBranch) {
                        effectiveBranchId = managedBranch._id;
                        req.user.branchId = managedBranch._id;
                    }
                }
                if (effectiveBranchId) {
                    filter.branchId = effectiveBranchId;
                }
            } else if (req.query.branchId && mongoose.Types.ObjectId.isValid(req.query.branchId)) {
                const ownedBranch = await Branch.findOne({
                    _id: req.query.branchId,
                    restaurantId: userRestaurantId
                }).select('_id').lean();
                if (!ownedBranch) {
                    return res.status(403).json({ message: 'Not authorized to access orders for this branch' });
                }
                filter.branchId = ownedBranch._id;
            }

            // Chef / Kitchen must NOT see unapproved online orders awaiting Cashier approval
            if (req.user.role === 'Chef' || req.user.role === 'Kitchen') {
                filter.$and = filter.$and || [];
                filter.$and.push({
                    $or: [
                        { cashierApproved: true },
                        { cashierApproved: { $exists: false } },
                        { status: { $ne: 'Pending' } }
                    ]
                });
            }

            // Exclude legacy seed orders for non-demo new admin accounts so new user dashboards start 100% fresh (0 orders)
            const isDemoUser = (req.user.email && (req.user.email.toLowerCase().includes('pizzapalace') || req.user.email.toLowerCase().includes('demo')));
            if (!isDemoUser && req.user.role === 'RestaurantAdmin' && req.user.createdAt) {
                const cutoff = new Date(new Date(req.user.createdAt).getTime() - 5 * 60 * 1000);
                filter.createdAt = { $gte: cutoff };
            }
        } else if (req.query.restaurantId && mongoose.Types.ObjectId.isValid(req.query.restaurantId)) {
            filter.restaurantId = req.query.restaurantId;
            if (req.query.branchId && mongoose.Types.ObjectId.isValid(req.query.branchId)) {
                filter.branchId = req.query.branchId;
            }
        }

        // Dedicated customer orders endpoint is GET /api/orders/myorders.
        if (req.query.myOrders === 'true' && req.user) {
            filter.user = req.user._id;
        }

        let query = Order.find(filter)
            .populate('user', 'id name email')
            .populate('deliveryPartner', 'id name phoneNumber')
            .populate('restaurantId', 'name address phone restaurantConfig gstin kitchenMode')
            .populate('branchId', 'name location contact')
            .sort({ createdAt: -1 })
            .lean();

        if (req.query.limit) {
            const limit = parseInt(req.query.limit, 10);
            if (!isNaN(limit) && limit > 0) {
                query = query.limit(limit);
            }
        }

        const orders = await query;
        orders.forEach(o => {
            if (o.restaurantId && typeof o.restaurantId === 'object') {
                o.restaurantId.logo = `/api/restaurants/${o.restaurantId._id}/thumbnail?kind=logo`;
            }
        });
        res.json(orders);
    } catch (error) {
        console.error('Failed to fetch orders', error);
        res.status(500).json({ message: 'Failed to fetch orders' });
    }
};

// @desc    Update order status
// @route   PUT /api/orders/:id/status
// @access  Private (Staff)
export const updateOrderStatus = async (req, res) => {
    const order = await Order.findById(req.params.id);

    if (order) {
        const oldStatus = order.status;
        const newStatus = req.body.status || order.status;

        if (req.body.tableNumber && req.body.tableNumber !== order.tableNumber) {
            const oldTableNum = order.tableNumber;
            const newTableNum = req.body.tableNumber;
            order.tableNumber = newTableNum;

            // Update old and new table statuses in MongoDB if Dine In
            if (order.orderType === 'Dine In') {
                try {
                    const Table = mongoose.model('Table');
                    // Free old table
                    if (oldTableNum) {
                        const oldTable = await Table.findOne({
                            tableNumber: oldTableNum,
                            restaurantId: order.restaurantId,
                            branchId: order.branchId
                        });
                        if (oldTable) {
                            oldTable.status = 'Available';
                            oldTable.customers = 0;
                            oldTable.activeOrder = null;
                            await oldTable.save();
                        }
                    }
                    // Occupy new table
                    const newTable = await Table.findOne({
                        tableNumber: newTableNum,
                        restaurantId: order.restaurantId,
                        branchId: order.branchId
                    });
                    if (newTable) {
                        newTable.status = 'Occupied';
                        newTable.activeOrder = order._id;
                        newTable.customers = newTable.customers > 0 ? newTable.customers : 2;
                        await newTable.save();
                    }
                } catch (tErr) {
                    console.error('Failed to transfer table statuses', tErr);
                }
            }
        }

        if (newStatus !== oldStatus) {
            // Strict workflow validation to prevent premature completion
            const isSelfPickup = order.orderType === 'Self-Pickup' || order.orderType === 'Self Pickup';
            const isDelivery = order.orderType === 'Delivery';

            if (newStatus === 'Completed') {
                if (isSelfPickup) {
                    // For Self-Pickup: Chef -> 'Ready for Pickup', Waiter/Staff -> 'Picked Up' (or counter hand-off), Cashier -> 'Completed'
                    if (!['Ready for Pickup', 'Picked Up'].includes(oldStatus)) {
                        return res.status(400).json({
                            message: `Cannot mark Self-Pickup order as Completed until Chef marks it as Ready for Pickup and food is collected at the counter.`
                        });
                    }
                } else if (isDelivery) {
                    // For Delivery: Delivery partner MUST mark 'Delivered' first
                    if (oldStatus !== 'Delivered' && order.deliveryStatus !== 'Delivered') {
                        return res.status(400).json({
                            message: `Cannot mark Delivery order as Completed until the delivery partner completes delivery via OTP.`
                        });
                    }
                }
            }

            if (newStatus === 'Picked Up' && isSelfPickup) {
                if (!['Ready', 'Ready for Pickup'].includes(oldStatus)) {
                    return res.status(400).json({
                        message: `Cannot mark Self-Pickup order as Picked Up until Chef finishes preparing food.`
                    });
                }
            }

            order.status = newStatus;
            if (isDelivery) {
                if (['Pending', 'Accepted'].includes(newStatus)) {
                    order.deliveryStatus = 'None';
                    order.deliveryPartner = null;
                } else if (newStatus === 'Preparing') {
                    // Immediately initiate delivery partner discovery when Chef starts Preparing
                    if (!order.deliveryPartner && ['None', 'Rejected'].includes(order.deliveryStatus)) {
                        order.deliveryStatus = 'Pending Assignment';
                    }
                } else if (['Ready', 'Ready for Pickup', 'Ready for Dispatch'].includes(newStatus)) {
                    if (!order.deliveryPartner && ['None', 'Rejected'].includes(order.deliveryStatus)) {
                        order.deliveryStatus = 'Pending Assignment';
                    }
                } else if (newStatus === 'Out for Delivery') {
                    order.deliveryStatus = 'On the Way';
                } else if (newStatus === 'Delivered' || newStatus === 'Completed') {
                    order.deliveryStatus = 'Delivered';
                }
            }
            order.statusHistory.push({
                status: newStatus,
                timestamp: Date.now(),
                updatedBy: req.user ? req.user._id : null
            });

            // Synchronize KOT statuses with order status update
            try {
                if (newStatus === 'Cancelled') {
                    await KOT.updateMany(
                        { orderId: order._id, status: { $ne: 'Cancelled' } },
                        { $set: { status: 'Cancelled' }, $push: { statusHistory: { status: 'Cancelled', timestamp: Date.now(), updatedBy: req.user?._id || null } } }
                    );
                } else if (newStatus === 'Preparing' || newStatus === 'In Kitchen') {
                    await KOT.updateMany(
                        { orderId: order._id, status: 'Pending' },
                        { $set: { status: 'Preparing', prepStartTime: new Date() }, $push: { statusHistory: { status: 'Preparing', timestamp: Date.now(), updatedBy: req.user?._id || null } } }
                    );
                } else if (newStatus === 'Served' || newStatus === 'Completed') {
                    await KOT.updateMany(
                        { orderId: order._id, status: { $nin: ['Served', 'Cancelled'] } },
                        { $set: { status: 'Served', servedTime: new Date() }, $push: { statusHistory: { status: 'Served', timestamp: Date.now(), updatedBy: req.user?._id || null } } }
                    );
                } else if (['Ready', 'Ready for Pickup', 'Ready for Dispatch'].includes(newStatus)) {
                    await KOT.updateMany(
                        { orderId: order._id, status: { $in: ['Pending', 'Preparing'] } },
                        { $set: { status: 'Ready', prepReadyTime: new Date() }, $push: { statusHistory: { status: 'Ready', timestamp: Date.now(), updatedBy: req.user?._id || null } } }
                    );
                }
            } catch (kotSyncErr) {
                console.error('Error synchronizing KOT status on order update', kotSyncErr);
            }

            const ticketNum = order._id.toString().substring(order._id.toString().length - 5).toUpperCase();

            if (newStatus === 'Preparing') {
                if (order.orderType === 'Delivery') {
                    try {
                        await initiateDeliveryDiscovery(order);
                    } catch (discErr) {
                        console.error('Failed to initiate delivery discovery on Preparing:', discErr);
                    }
                }
                if (order.user) {
                    await notifyUserWithPush({
                        userId: order.user,
                        title: `🍳 Order #${ticketNum} is Being Prepared`,
                        desc: `Chef has started preparing your order #${ticketNum}.`,
                        type: 'Order',
                        restaurantId: order.restaurantId,
                        targetRole: ['Customer'],
                        metadata: { orderId: order._id, status: 'Preparing' },
                        wsEvent: 'order_status_updated',
                        dedupeKey: `preparing_cust_${order._id}`
                    });
                }
            }

            if (newStatus === 'Cancelled') {
                try {
                    const Notification = (await import('../models/Notification.js')).default;
                    const notif = await Notification.create({
                        title: `⚠️ Order #${ticketNum} Cancelled`,
                        desc: `Order #${ticketNum} ${order.tableNumber ? `(Table ${order.tableNumber})` : ''} has been cancelled.`,
                        type: 'Alert',
                        restaurantId: order.restaurantId,
                        targetRole: ['Chef', 'Kitchen', 'Waiter', 'Cashier', 'RestaurantAdmin', 'Admin'],
                        metadata: {
                            orderId: order._id,
                            isImportant: true,
                            status: 'Cancelled'
                        },
                        read: false
                    });
                    broadcastToRestaurant(order.restaurantId, 'new_notification', notif);
                } catch (err) { }
            }

            if (newStatus === 'Ready' || newStatus === 'Ready for Pickup' || newStatus === 'Ready for Dispatch') {
                // Waiter & Cashier notification
                try {
                    const Notification = (await import('../models/Notification.js')).default;
                    const notif = await Notification.create({
                        title: `✨ Order #${ticketNum} is Ready!`,
                        desc: `Order #${ticketNum} ${order.tableNumber ? `(Table ${order.tableNumber})` : ''} is plated and ready for pickup/service.`,
                        type: 'Order',
                        restaurantId: order.restaurantId,
                        targetRole: ['Waiter', 'Cashier'],
                        metadata: {
                            orderId: order._id,
                            orderType: order.orderType,
                            tableNumber: order.tableNumber
                        },
                        read: false
                    });
                    broadcastToRestaurant(order.restaurantId, 'new_notification', notif);
                } catch (err) {
                    console.error('Failed to create waiter notification', err);
                }

                // Customer notification
                try {
                    const Notification = (await import('../models/Notification.js')).default;
                    await Notification.create({
                        title: `✨ Order Ready!`,
                        desc: `Your order #${ticketNum} is freshly prepared and ready!`,
                        type: 'Order',
                        restaurantId: order.restaurantId,
                        userId: order.user,
                        targetRole: ['Customer'],
                        metadata: {
                            orderId: order._id
                        },
                        read: false
                    });
                } catch (err) {
                    console.error('Failed to create customer notification', err);
                }

                if (order.orderType === 'Delivery' && order.deliveryPartner) {
                    try {
                        const Notification = (await import('../models/Notification.js')).default;
                        await Notification.create({
                            title: `Delivery Order Ready`,
                            desc: `Order #${ticketNum} is prepared. Pick it up from the kitchen.`,
                            type: 'Order',
                            restaurantId: order.restaurantId,
                            read: false
                        });
                    } catch (err) {
                        console.error('Failed to create delivery partner notification', err);
                    }
                }
            }

            if (newStatus === 'Picked Up') {
                // Cashier notification when food is collected from kitchen and placed on cashier counter
                try {
                    const Notification = (await import('../models/Notification.js')).default;
                    const notif = await Notification.create({
                        title: `📦 Order #${ticketNum} Placed at Cashier Counter`,
                        desc: `Self-Pickup Order #${ticketNum} collected by waiter and placed at cashier counter for customer settlement.`,
                        type: 'Order',
                        restaurantId: order.restaurantId,
                        targetRole: ['Cashier', 'RestaurantAdmin', 'Admin'],
                        read: false
                    });
                    broadcastToRestaurant(order.restaurantId, 'new_notification', notif);
                } catch (err) {
                    console.error('Failed to create cashier pickup notification', err);
                }
            }

            if (['Served', 'Delivered', 'Completed'].includes(newStatus)) {
                try {
                    const Notification = (await import('../models/Notification.js')).default;
                    await Notification.create({
                        title: `🎉 Order Served / Completed`,
                        desc: `Order #${ticketNum} has been served. Thank you!`,
                        type: 'Order',
                        restaurantId: order.restaurantId,
                        userId: order.user,
                        read: false
                    });
                } catch (err) {
                    console.error('Failed to create completed notification', err);
                }
            }

            if (newStatus === 'Completed') {
                order.pickupTime = Date.now();
                if (isSelfPickup) {
                    order.isPaid = true;
                    order.paidAt = Date.now();
                }

                // Clean up table occupancy if Dine In
                if (order.orderType === 'Dine In') {
                    try {
                        const Table = mongoose.model('Table');
                        const table = await Table.findOne({
                            tableNumber: order.tableNumber,
                            restaurantId: order.restaurantId,
                            branchId: order.branchId
                        });
                        if (table) {
                            table.status = 'Available';
                            table.customers = 0;
                            table.activeOrder = null;
                            await table.save();
                        }
                    } catch (err) {
                        console.error('Failed to clear table status', err);
                    }
                }
            }
        }

        const updatedOrder = await order.save();

        // Broadcast status update to customer tracking & restaurant staff
        broadcastToCustomerOrder(order._id, 'order_status_updated', updatedOrder);
        broadcastToRestaurant(order.restaurantId, 'order_status_updated', updatedOrder);
        broadcastToRestaurant(order.restaurantId, 'order_updated', updatedOrder);

        if (updatedOrder.status === 'Ready' || updatedOrder.status === 'Ready for Pickup') {
            broadcastToRestaurant(order.restaurantId, 'ready_to_serve', updatedOrder);
        }

        res.json(updatedOrder);
    } else {
        res.status(404).json({ message: 'Order not found' });
    }
};

// @desc    Update order to paid
// @route   PUT /api/orders/:id/pay
// @access  Private (Cashier)
export const updateOrderToPaid = async (req, res) => {
    const { paymentMethod, taxPrice, totalPrice } = req.body;
    const order = await Order.findById(req.params.id);

    if (order) {
        const effectiveMethod = paymentMethod || order.paymentMethod;
        const isCashMethod = ['cash on delivery', 'cash', 'pay at counter', 'cod'].some(m =>
            String(effectiveMethod || '').toLowerCase().includes(m)
        );
        const isStaff = req.user && ['SuperAdmin', 'RestaurantAdmin', 'BranchManager', 'Cashier', 'Waiter', 'DeliveryPartner'].includes(req.user.role);

        if (isCashMethod && !isStaff && req.body.paymentStatus !== 'CASH_COLLECTED') {
            return res.status(400).json({
                message: 'Cash on Delivery orders cannot be marked as paid online. Payment will be collected upon delivery or at the counter.'
            });
        }

        order.isPaid = true;
        order.paidAt = Date.now();

        // IMPORTANT: Never mutate order.status during payment processing!
        // Kitchen workflow status is managed exclusively via updateOrderStatus.

        if (paymentMethod) order.paymentMethod = paymentMethod;
        if (taxPrice !== undefined) order.taxPrice = taxPrice;
        if (totalPrice !== undefined) order.totalPrice = totalPrice;

        // Payment result would normally come from Stripe/PayPal
        order.paymentResult = {
            id: 'mock_payment_id',
            status: 'completed',
            update_time: Date.now(),
            email_address: 'mock@example.com'
        };

        // Also update table status if it's a Dine In order
        if (order.orderType === 'Dine In') {
            try {
                const mongoose = await import('mongoose');
                const Table = mongoose.model('Table');
                const table = await Table.findOne({
                    tableNumber: order.tableNumber,
                    restaurantId: order.restaurantId,
                    branchId: order.branchId
                });
                if (table) {
                    table.status = 'Available';
                    table.customers = 0;
                    table.activeOrder = null;
                    await table.save();
                }
            } catch (tableErr) {
                console.error('Failed to reset table status on pay', tableErr);
            }
        }

        const updatedOrder = await order.save();

        // Broadcast status and payment updates to customer tracking & restaurant dashboards
        broadcastToCustomerOrder(order._id, 'order_status_updated', updatedOrder);
        broadcastToRestaurant(order.restaurantId, 'order_status_updated', updatedOrder);
        broadcastToRestaurant(order.restaurantId, 'order_updated', updatedOrder);

        res.json(updatedOrder);
    } else {
        res.status(404).json({ message: 'Order not found' });
    }
};

// @desc    Merge source order into target order
// @route   POST /api/orders/merge
// @access  Private (Cashier)
export const mergeOrders = async (req, res) => {
    const { sourceOrderId, targetOrderId } = req.body;

    try {
        const sourceOrder = await Order.findById(sourceOrderId);
        const targetOrder = await Order.findById(targetOrderId);

        if (!sourceOrder || !targetOrder) {
            return res.status(404).json({ message: 'One or both orders not found' });
        }

        // Push source order items into target order
        targetOrder.orderItems.push(...sourceOrder.orderItems);
        targetOrder.totalPrice += sourceOrder.totalPrice;
        targetOrder.taxPrice += sourceOrder.taxPrice;
        targetOrder.notes = targetOrder.notes
            ? `${targetOrder.notes}\nMerged from table ${sourceOrder.tableNumber || 'Any'}`
            : `Merged from table ${sourceOrder.tableNumber || 'Any'}`;

        await targetOrder.save();

        // Release the source table
        if (sourceOrder.orderType === 'Dine In' && sourceOrder.tableNumber) {
            const Table = mongoose.model('Table');
            const table = await Table.findOne({
                tableNumber: sourceOrder.tableNumber,
                restaurantId: sourceOrder.restaurantId,
                branchId: sourceOrder.branchId
            });
            if (table) {
                table.status = 'Available';
                table.customers = 0;
                table.activeOrder = null;
                await table.save();
            }
        }

        // Delete the source order
        await Order.findByIdAndDelete(sourceOrderId);

        res.json({ message: 'Orders merged successfully', mergedOrder: targetOrder });
    } catch (error) {
        res.status(500).json({ message: 'Failed to merge orders', error: error.message });
    }
};

// @desc    Refund transaction
// @route   PUT /api/orders/:id/refund
// @access  Private (Cashier)
export const refundOrder = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        if (req.user?.role !== 'SuperAdmin') {
            const userRestId = req.user?.restaurantId ? String(req.user.restaurantId) : null;
            if (!userRestId || String(order.restaurantId) !== userRestId) {
                return res.status(403).json({ message: 'Not authorized to refund orders outside your restaurant.' });
            }
        }

        order.status = 'Refunded';
        order.paymentMethod = 'Refunded';
        order.isPaid = false;

        const updatedOrder = await order.save();
        broadcastToRestaurant(order.restaurantId, 'order_updated', updatedOrder);
        broadcastToCustomerOrder(order._id, 'order_status_updated', updatedOrder);
        res.json({ message: 'Order refunded successfully', order: updatedOrder });
    } catch (error) {
        res.status(500).json({ message: 'Refund failed', error: error.message });
    }
};

// @desc    Create Razorpay Order for Customer Checkout
// @route   POST /api/orders/razorpay-order
// @access  Public / Customer
export const createRazorpayCustomerOrder = async (req, res) => {
    try {
        const { amount, currency = 'INR', restaurantId } = req.body;
        if (!amount || amount <= 0) {
            return res.status(400).json({ message: 'Valid payment amount is required.' });
        }

        const { getRazorpayInstance } = await import('../utils/subscriptionHelper.js');
        const { keyId, instance } = getRazorpayInstance();

        const razorpayOrder = await instance.orders.create({
            amount: Math.round(amount * 100), // in paise
            currency: currency,
            receipt: `food_${Date.now().toString().slice(-8)}`,
            notes: {
                restaurantId: restaurantId || '',
                type: 'Customer Food Order'
            }
        });

        res.json({
            orderId: razorpayOrder.id,
            amount: amount,
            amountPaise: Math.round(amount * 100),
            currency: currency,
            keyId: keyId
        });
    } catch (error) {
        console.error('Razorpay Customer Order Error:', error);
        res.status(error.statusCode || 400).json({ message: error.message || 'Failed to create Razorpay payment order' });
    }
};

// @desc    Verify Razorpay Payment and Mark Customer Order as Paid
// @route   POST /api/orders/razorpay-verify
// @access  Public / Customer
export const verifyRazorpayCustomerPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId, paymentMethod, expectedAmount } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ message: 'Missing Razorpay signature verification parameters.' });
        }

        const { verifyRazorpaySignature, getRazorpayInstance } = await import('../utils/subscriptionHelper.js');
        if (!verifyRazorpaySignature({ orderId: razorpay_order_id, paymentId: razorpay_payment_id, signature: razorpay_signature })) {
            return res.status(400).json({ message: 'Razorpay payment signature verification failed.' });
        }

        // Prevent duplicate payment processing
        const existingPaidOrder = await Order.findOne({ 'paymentResult.id': razorpay_payment_id }).lean();
        if (existingPaidOrder && (!orderId || String(existingPaidOrder._id) !== String(orderId))) {
            return res.status(409).json({ message: 'This payment transaction has already been processed for another order.' });
        }

        if (orderId) {
            const order = await Order.findById(orderId);
            if (order) {
                if (order.isPaid && order.paymentResult?.id === razorpay_payment_id) {
                    return res.json({ success: true, message: 'Payment already verified for this order.', order });
                }

                // Verify paid amount matches order total via Razorpay API
                try {
                    const { instance } = getRazorpayInstance();
                    const rzpOrder = await instance.orders.fetch(razorpay_order_id);
                    const expectedPaise = Math.round((expectedAmount ?? order.totalPrice ?? 0) * 100);
                    if (rzpOrder && rzpOrder.amount && Math.abs(rzpOrder.amount - expectedPaise) > 100) {
                        return res.status(400).json({ message: 'Payment amount mismatch detected.' });
                    }
                } catch (fetchErr) {
                    console.warn('Razorpay order amount fetch check notice:', fetchErr.message);
                }

                order.isPaid = true;
                order.paidAt = new Date();
                order.paymentMethod = paymentMethod || 'Razorpay UPI';
                order.paymentResult = {
                    id: razorpay_payment_id,
                    status: 'captured',
                    update_time: new Date().toISOString()
                };
                await order.save();

                // Broadcast real-time order update
                broadcastToRestaurant(order.restaurantId, 'order_updated', order);
                broadcastToCustomerOrder(order._id, 'order_status_updated', order);

                return res.json({ success: true, message: 'Payment verified and order updated!', order });
            }
        }

        res.json({ success: true, message: 'Razorpay payment verified successfully!', paymentId: razorpay_payment_id });
    } catch (error) {
        console.error('Razorpay Customer Payment Verification Error:', error);
        res.status(error.statusCode || 400).json({ message: error.message || 'Payment verification failed' });
    }
};

// @desc    Update delivery partner location for live map tracking
// @route   PUT /api/orders/:id/location
// @access  Private (DeliveryPartner / Admin)
export const updateDeliveryLocation = async (req, res) => {
    try {
        const { latitude, longitude } = req.body;
        if (latitude == null || longitude == null) {
            return res.status(400).json({ message: 'Latitude and Longitude are required.' });
        }

        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found.' });
        }

        const updatedAt = new Date();
        order.deliveryPartnerLocation = {
            latitude: Number(latitude),
            longitude: Number(longitude),
            updatedAt
        };

        const updatedOrder = await order.save();

        const payload = {
            orderId: String(updatedOrder._id),
            latitude: Number(latitude),
            longitude: Number(longitude),
            updatedAt,
            deliveryStatus: updatedOrder.deliveryStatus,
            status: updatedOrder.status
        };

        broadcastToCustomerOrder(updatedOrder._id, 'delivery_location_updated', payload);
        broadcastToRestaurant(updatedOrder.restaurantId, 'delivery_location_updated', payload);

        res.json({ success: true, location: updatedOrder.deliveryPartnerLocation });
    } catch (error) {
        console.error('Error updating order delivery location:', error);
        res.status(500).json({ message: 'Failed to update location' });
    }
};

// @desc    Cashier approves incoming online/delivery order and forwards to Kitchen
// @route   PUT /api/orders/:id/cashier-approve
// @access  Private (Cashier, Admin, BranchManager, RestaurantAdmin, SuperAdmin)
export const cashierApproveOrder = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (order.status === 'Cancelled') {
            return res.status(400).json({ message: 'Cancelled orders cannot be approved.' });
        }

        order.cashierApproved = true;
        order.cashierApprovedAt = new Date();
        order.cashierApprovedBy = req.user._id;
        if (order.status === 'Pending') {
            order.status = 'Accepted';
            order.statusHistory.push({
                status: 'Accepted',
                timestamp: new Date(),
                updatedBy: req.user._id
            });
        }
        await order.save();

        // Generate KOTs for Kitchen only after Cashier approval
        let generatedKOTs = [];
        try {
            const existingKots = await KOT.find({ orderId: order._id });
            if (existingKots.length === 0) {
                generatedKOTs = await generateKOTsForOrder(order, {
                    user: req.user,
                    serverName: req.user?.name || 'Cashier Approved',
                    notes: order.notes
                });
            } else {
                generatedKOTs = existingKots;
            }
        } catch (kotErr) {
            console.error('KOT generation error on Cashier approval:', kotErr);
        }

        const ticketNum = order._id.toString().slice(-5).toUpperCase();
        await notifyUserWithPush({
            title: `✅ Order #${ticketNum} Approved by Cashier`,
            desc: `Order #${ticketNum} (${order.orderType}) is ready for Kitchen preparation.`,
            type: 'Order',
            restaurantId: order.restaurantId,
            targetRole: ['Chef', 'Kitchen'],
            metadata: { orderId: order._id, orderType: order.orderType },
            wsEvent: 'new_order',
            wsPayload: order,
            dedupeKey: `cashier_approved_kitchen_${order._id}`
        });

        if (order.user) {
            await notifyUserWithPush({
                userId: order.user,
                title: `✅ Order #${ticketNum} Accepted`,
                desc: `The restaurant has accepted your order #${ticketNum} and sent it to the kitchen.`,
                type: 'Order',
                restaurantId: order.restaurantId,
                targetRole: ['Customer'],
                metadata: { orderId: order._id, status: 'Accepted' },
                wsEvent: 'order_status_updated',
                wsPayload: order,
                dedupeKey: `cashier_approved_cust_${order._id}`
            });
        }

        broadcastToRestaurant(order.restaurantId, 'order_updated', order);
        broadcastToCustomerOrder(order._id, 'order_status_updated', order);

        return res.json({ order, kots: generatedKOTs });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// @desc    Cashier rejects incoming online/delivery order (prevents reaching Kitchen)
// @route   PUT /api/orders/:id/cashier-reject
// @access  Private (Cashier, Admin, BranchManager, RestaurantAdmin, SuperAdmin)
export const cashierRejectOrder = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (['Delivered', 'Completed', 'Out for Delivery'].includes(order.status)) {
            return res.status(400).json({ message: 'Cannot reject an order that is already out for delivery or completed.' });
        }

        const reason = String(req.body.reason || 'Order rejected by Cashier').trim();
        order.cashierApproved = false;
        order.status = 'Cancelled';
        order.deliveryStatus = 'Cancelled';
        order.rejectionReason = reason;
        order.rejectedBy = req.user._id;
        order.statusHistory.push({
            status: 'Cancelled',
            timestamp: new Date(),
            updatedBy: req.user._id
        });

        // Refund Wallet payment if order was paid via Wallet
        if (order.paymentMethod === 'Wallet' && order.isPaid && order.user && order.paymentStatus !== 'Refunded') {
            const refundAmt = Number(order.totalPrice || 0);
            if (refundAmt > 0) {
                await User.findByIdAndUpdate(order.user, {
                    $inc: { walletBalance: refundAmt },
                    $push: {
                        walletTransactions: {
                            $each: [{
                                type: 'Refund',
                                amount: refundAmt,
                                description: `Refund for rejected order #${order._id.toString().slice(-5).toUpperCase()}`,
                                referenceId: order._id.toString(),
                                createdAt: new Date()
                            }],
                            $position: 0
                        }
                    }
                });
                order.paymentStatus = 'Refunded';
            }
        }

        await order.save();
        await KOT.updateMany({ orderId: order._id, status: { $ne: 'Cancelled' } }, { $set: { status: 'Cancelled' } });

        const ticketNum = order._id.toString().slice(-5).toUpperCase();
        if (order.user) {
            await notifyUserWithPush({
                userId: order.user,
                title: `❌ Order #${ticketNum} Rejected`,
                desc: `Your order #${ticketNum} could not be accepted: ${reason}`,
                type: 'Alert',
                restaurantId: order.restaurantId,
                targetRole: ['Customer'],
                metadata: { orderId: order._id, reason },
                wsEvent: 'order_status_updated',
                wsPayload: order,
                dedupeKey: `cashier_rejected_cust_${order._id}`
            });
        }

        broadcastToRestaurant(order.restaurantId, 'order_updated', order);
        broadcastToCustomerOrder(order._id, 'order_status_updated', order);

        return res.json(order);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// @desc    Cashier verifies 4-digit Pickup OTP provided by Delivery Partner before handing over food
// @route   POST /api/orders/:id/verify-pickup-otp
// @access  Private (Cashier, RestaurantAdmin, Admin, BranchManager, SuperAdmin)
export const verifyPickupOtp = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (order.orderType !== 'Delivery') {
            return res.status(400).json({ message: 'Pickup OTP verification applies only to Delivery orders.' });
        }
        if (!order.deliveryPartner) {
            return res.status(400).json({ message: 'No delivery partner is assigned to this order yet.' });
        }
        if (req.user.role === 'DeliveryPartner' && String(order.deliveryPartner) !== String(req.user._id)) {
            return res.status(403).json({ message: 'You are not assigned to this delivery order.' });
        }
        if (!order.pickupOtp) {
            return res.status(400).json({ message: 'Pickup OTP has not been generated yet.' });
        }
        if (order.pickupOtpExpiresAt && new Date(order.pickupOtpExpiresAt) < new Date()) {
            return res.status(400).json({ message: 'Pickup OTP has expired. Ask the delivery partner to request a fresh Pickup OTP.' });
        }

        const inputOtp = String(req.body.otp || '').trim();
        if (!inputOtp || inputOtp !== String(order.pickupOtp).trim()) {
            return res.status(400).json({ message: 'Invalid Pickup OTP. Please check the 4-digit code with the delivery partner.' });
        }

        order.pickupOtpVerified = true;
        order.pickupOtpVerifiedAt = new Date();
        order.pickupOtpVerifiedBy = req.user._id;
        order.deliveryStatus = 'Picked Up';
        order.status = 'Out for Delivery';
        order.pickupTime = new Date();
        order.statusHistory.push({
            status: 'Out for Delivery',
            timestamp: new Date(),
            updatedBy: req.user._id
        });
        if (!order.deliveryOtp) {
            order.deliveryOtp = generate4DigitOtp();
            order.deliveryOtpExpiresAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
        }

        const updatedOrder = await order.save();
        const ticketNum = order._id.toString().slice(-5).toUpperCase();

        await notifyUserWithPush({
            userId: order.deliveryPartner,
            title: `📦 Pickup Verified for Order #${ticketNum}`,
            desc: `Cashier verified your Pickup OTP. Order #${ticketNum} is now Out for Delivery.`,
            type: 'Order',
            restaurantId: order.restaurantId,
            targetRole: ['DeliveryPartner'],
            metadata: { orderId: order._id },
            wsEvent: 'order_status_updated',
            wsPayload: updatedOrder,
            dedupeKey: `pickup_verified_partner_${order._id}`
        });

        if (order.user) {
            await notifyUserWithPush({
                userId: order.user,
                title: `🛵 Order #${ticketNum} Out for Delivery!`,
                desc: `Your order #${ticketNum} has been picked up and is on the way to your address.`,
                type: 'Order',
                restaurantId: order.restaurantId,
                targetRole: ['Customer'],
                metadata: { orderId: order._id },
                wsEvent: 'order_status_updated',
                wsPayload: updatedOrder,
                dedupeKey: `pickup_verified_cust_${order._id}`
            });
        }

        broadcastToRestaurant(order.restaurantId, 'order_updated', updatedOrder);
        broadcastToCustomerOrder(order._id, 'order_status_updated', updatedOrder);

        return res.json({ success: true, order: updatedOrder });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

// @desc    Customer submits Food, Restaurant, and Delivery Partner ratings after delivery
// @route   POST /api/orders/:id/ratings
// @access  Private (Customer)
export const submitOrderRatings = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });

        if (order.user && String(order.user) !== String(req.user._id) && req.user.role !== 'SuperAdmin') {
            return res.status(403).json({ message: 'Not authorized to rate this order' });
        }
        if (!['Delivered', 'Completed'].includes(order.status) && order.deliveryStatus !== 'Delivered') {
            return res.status(400).json({ message: 'Ratings can only be submitted after delivery completion.' });
        }
        if (order.customerRatedOrder) {
            return res.status(400).json({ message: 'You have already submitted ratings for this order.' });
        }

        const { foodRatings = [], restaurantRating, deliveryRating } = req.body;

        // 1. Food item ratings
        if (Array.isArray(foodRatings) && foodRatings.length > 0) {
            const MenuItem = (await import('../models/MenuItem.js')).default;
            order.foodRatings = foodRatings
                .filter(f => Number(f.rating) >= 1 && Number(f.rating) <= 5)
                .map(f => ({
                    menuItemId: f.menuItemId || undefined,
                    name: f.name || '',
                    rating: Number(f.rating),
                    review: String(f.review || '').trim()
                }));

            for (const fr of order.foodRatings) {
                if (fr.menuItemId && mongoose.Types.ObjectId.isValid(fr.menuItemId)) {
                    const itemDoc = await MenuItem.findById(fr.menuItemId);
                    if (itemDoc) {
                        const prevCount = Number(itemDoc.numReviews || 0);
                        const prevRating = Number(itemDoc.rating || 0);
                        const nextCount = prevCount + 1;
                        itemDoc.numReviews = nextCount;
                        itemDoc.rating = Number((((prevRating * prevCount) + fr.rating) / nextCount).toFixed(2));
                        await itemDoc.save();
                    }
                }
            }
        }

        // 2. Restaurant rating
        if (restaurantRating && Number(restaurantRating.rating) >= 1 && Number(restaurantRating.rating) <= 5) {
            const rVal = Number(restaurantRating.rating);
            order.restaurantRating = {
                rating: rVal,
                review: String(restaurantRating.review || '').trim(),
                ratedAt: new Date()
            };

            const restDoc = await Restaurant.findById(order.restaurantId);
            if (restDoc) {
                const prevCount = Number(restDoc.numReviews || 0);
                const prevRating = Number(restDoc.rating || 0);
                const nextCount = prevCount + 1;
                restDoc.numReviews = nextCount;
                restDoc.rating = Number((((prevRating * prevCount) + rVal) / nextCount).toFixed(2));
                await restDoc.save();
            }
        }

        // 3. Delivery partner rating
        if (deliveryRating && Number(deliveryRating.overall) >= 1 && Number(deliveryRating.overall) <= 5 && order.deliveryPartner) {
            const dVal = Number(deliveryRating.overall);
            order.deliveryRating = {
                speed: Number(deliveryRating.speed || dVal),
                behaviour: Number(deliveryRating.behaviour || dVal),
                foodHandling: Number(deliveryRating.foodHandling || dVal),
                overall: dVal,
                review: String(deliveryRating.review || '').trim()
            };

            const DeliveryPartner = (await import('../models/DeliveryPartner.js')).default;
            const partnerDoc = await DeliveryPartner.findOne({ userId: order.deliveryPartner });
            if (partnerDoc) {
                const prevCount = Number(partnerDoc.totalRatings || 0);
                const prevRating = Number(partnerDoc.averageRating || 0);
                const nextCount = prevCount + 1;
                partnerDoc.totalRatings = nextCount;
                partnerDoc.averageRating = Number((((prevRating * prevCount) + dVal) / nextCount).toFixed(2));
                await partnerDoc.save();
            }
        }

        order.customerRatedOrder = true;
        const saved = await order.save();
        return res.json({ success: true, order: saved });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

