import { useState, useEffect } from 'react';
import { useCart } from '../../context/CartContext';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { CreditCard, MapPin, Ticket, ChevronRight, Utensils, CheckCircle, ShieldCheck, ArrowRight, Store, AlertTriangle, QrCode, Wallet } from 'lucide-react';
import axios from 'axios';
import { getItemImage } from '../../utils/imageHelper';
import { getApiUrl } from '../../utils/axiosInstance';
import toast from 'react-hot-toast';
import { getSavedCoordinates, getSavedLocation, requestBrowserGpsLocation, EVENT_LOCATION_UPDATED } from '../../utils/locationHelper';

const Checkout = () => {
    const { cartItems, cartTotal, clearCart } = useCart();
    const { api, user, refreshProfile, updateUser } = useCustomerAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const { restaurantId, branchId } = location.state || {};
    
    const [orderType, setOrderType] = useState('Self-Pickup');
    const [tableNumber, setTableNumber] = useState('');
    const [address, setAddress] = useState('');
    const [doorNumber, setDoorNumber] = useState('');
    const [streetName, setStreetName] = useState('');
    const [area, setArea] = useState('');
    const [city, setCity] = useState('');
    const [stateName, setStateName] = useState('');
    const [pinCode, setPinCode] = useState('');
    const [savedAddresses, setSavedAddresses] = useState(() => Array.isArray(user?.savedAddresses) ? user.savedAddresses : []);
    const [hasEditedAddress, setHasEditedAddress] = useState(false);
    const [walletBalance, setWalletBalance] = useState(() => Number(user?.walletBalance || 0));
    const [coupon, setCoupon] = useState('');
    const [discount, setDiscount] = useState(0);
    const [availableOffers, setAvailableOffers] = useState([]);
    const [appliedOffer, setAppliedOffer] = useState(null);
    const [isPlacingOrder, setIsPlacingOrder] = useState(false);
    const [orderPlaced, setOrderPlaced] = useState(false);
    const [confirmedOrderAmount, setConfirmedOrderAmount] = useState(0);
    const [confirmedOrderItems, setConfirmedOrderItems] = useState([]);
    const [calculatedDeliveryFee, setCalculatedDeliveryFee] = useState(0);
    const [deliveryValidation, setDeliveryValidation] = useState({ isValid: true, error: '' });

    const [subscriptionPlan, setSubscriptionPlan] = useState('One-time Order');
    const [paymentMethod, setPaymentMethod] = useState('Card');
    const [upiMethod, setUpiMethod] = useState('QR');
    const [upiId, setUpiId] = useState('');
    const [isScanned, setIsScanned] = useState(false);
    const [checkoutStep, setCheckoutStep] = useState(1);
    const [restaurantsList, setRestaurantsList] = useState([]);
    const [selectedRestaurantId, setSelectedRestaurantId] = useState('');
    const [publicConfig, setPublicConfig] = useState(null);

    // Fetch live customer profile for saved delivery address & authoritative wallet balance
    useEffect(() => {
        if (!api) return;
        if (typeof refreshProfile === 'function') {
            refreshProfile().then((fresh) => {
                if (fresh) {
                    if (fresh.walletBalance !== undefined) setWalletBalance(Number(fresh.walletBalance) || 0);
                    if (Array.isArray(fresh.savedAddresses)) setSavedAddresses(fresh.savedAddresses);
                    if (!hasEditedAddress && !address && fresh.address) {
                        setAddress(fresh.address);
                    }
                }
            }).catch(() => {});
        }
    }, [api]);

    // Auto-populate saved address when Home Delivery is selected (without overwriting manual edits)
    useEffect(() => {
        if (orderType === 'Delivery' && !hasEditedAddress && !address.trim()) {
            const savedAddr = user?.address || user?.location || '';
            if (savedAddr) {
                setAddress(savedAddr);
            }
        }
    }, [orderType, user?.address, user?.location, hasEditedAddress, address]);

    // Fetch live restaurants list so delivery radius, fees & hours validate properly
    useEffect(() => {
        if (!api) return;
        api.get('/restaurants')
            .then(res => {
                if (Array.isArray(res.data)) setRestaurantsList(res.data);
            })
            .catch(() => {});
    }, [api]);

    // Fetch live active offers / promo codes to display in checkout
    useEffect(() => {
        let isMounted = true;
        const fetchOffers = async () => {
            try {
                const API_URL = getApiUrl();
                const res = await axios.get(`${API_URL}/offers`);
                if (isMounted && Array.isArray(res.data)) {
                    const active = res.data.filter(o => o.isActive !== false && (!o.expiresAt || new Date(o.expiresAt) > new Date()));
                    setAvailableOffers(active);
                }
            } catch (err) {
                console.error("Failed to load offers in Checkout", err);
            }
        };
        fetchOffers();
        return () => { isMounted = false; };
    }, []);

    useEffect(() => {
        const rawCartRestId = cartItems.length > 0 ? cartItems[0].restaurantId : null;
        const cartRestId = typeof rawCartRestId === 'object' ? rawCartRestId?._id : (rawCartRestId || cartItems[0]?.restaurant);
        const initialId = location.state?.restaurantId || cartRestId;

        if (initialId) {
            setSelectedRestaurantId(initialId);
        }
    }, [cartItems, location.state?.restaurantId]);

    const rawCartRestId = cartItems.length > 0 ? cartItems[0].restaurantId : null;
    const cartRestId = typeof rawCartRestId === 'object' ? rawCartRestId?._id : (rawCartRestId || cartItems[0]?.restaurant);
    const cartRestName = cartItems.length > 0 ? (typeof cartItems[0].restaurantId === 'object' ? cartItems[0].restaurantId?.name : (cartItems[0].restaurantName || cartItems[0].restaurantTitle)) : null;

    const targetResId = String(selectedRestaurantId || location.state?.restaurantId || cartRestId || '');
    const selectedRestaurantObj = restaurantsList.find(r => String(r._id) === targetResId) || (restaurantsList.length > 0 ? restaurantsList[0] : null);
    const selectedRestaurantName = selectedRestaurantObj ? selectedRestaurantObj.name : (cartRestName || 'Restaurant');

    // Fetch live public-config (paymentMethods, deliverySettings, orderKitchen) for target restaurant
    useEffect(() => {
        const resolvedId = selectedRestaurantObj?._id || (targetResId && /^[0-9a-fA-F]{24}$/.test(targetResId) ? targetResId : '');
        if (!api || !resolvedId) return;
        api.get(`/restaurants/${resolvedId}/public-config`)
            .then(res => {
                if (res?.data) setPublicConfig(res.data);
            })
            .catch(() => {});
    }, [api, selectedRestaurantObj?._id, targetResId]);

    let subscriptionDiscount = 0;
    if (subscriptionPlan === 'Weekly Subscription') {
        subscriptionDiscount = cartTotal * 0.10;
    } else if (subscriptionPlan === 'Monthly Subscription') {
        subscriptionDiscount = cartTotal * 0.20;
    }

    const [customerCoords, setCustomerCoords] = useState(() => getSavedCoordinates() || null); // Customer location
    const [actualDistance, setActualDistance] = useState(0);

    // Auto-detect browser GPS on mount if customer has not saved coordinates yet
    useEffect(() => {
        if (!customerCoords && 'geolocation' in navigator) {
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    setCustomerCoords({
                        latitude: Number(pos.coords.latitude.toFixed(6)),
                        longitude: Number(pos.coords.longitude.toFixed(6))
                    });
                },
                () => { },
                { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 }
            );
        }
    }, []);

    // Auto-geocode typed delivery address (area/city/pincode) when edited
    useEffect(() => {
        if (orderType !== 'Delivery' || !hasEditedAddress) return;
        const query = [area, city, stateName, pinCode].filter(Boolean).join(', ').trim();
        if (query.length < 3) return;
        const timer = setTimeout(async () => {
            try {
                const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`);
                if (!res.ok) return;
                const data = await res.json();
                if (Array.isArray(data) && data[0]?.lat && data[0]?.lon) {
                    setCustomerCoords({
                        latitude: Number(parseFloat(data[0].lat).toFixed(6)),
                        longitude: Number(parseFloat(data[0].lon).toFixed(6))
                    });
                }
            } catch (_) { }
        }, 700);
        return () => clearTimeout(timer);
    }, [area, city, stateName, pinCode, orderType, hasEditedAddress]);

    // Sync coordinates when GPS location is updated
    useEffect(() => {
        const handleLocUpdate = (e) => {
            if (e.detail?.coordinates) {
                setCustomerCoords(e.detail.coordinates);
            } else {
                const saved = getSavedCoordinates();
                if (saved) setCustomerCoords(saved);
            }
        };
        window.addEventListener(EVENT_LOCATION_UPDATED, handleLocUpdate);
        return () => window.removeEventListener(EVENT_LOCATION_UPDATED, handleLocUpdate);
    }, []);

    // Evaluate delivery availability & fee upfront (even before Proceed or clicking Home Delivery)
    useEffect(() => {
        if (!selectedRestaurantObj && !publicConfig) {
            setCalculatedDeliveryFee(0);
            setDeliveryValidation({ isValid: true, error: '' });
            return;
        }

        const settings = selectedRestaurantObj?.deliverySettings || publicConfig?.deliverySettings || {};
        const deliveryDisabledByConfig = (publicConfig?.orderKitchen?.homeDelivery === false && selectedRestaurantObj?.restaurantConfig?.orderKitchen?.homeDelivery === false) && 
            (settings.enabled === false);

        if (deliveryDisabledByConfig) {
            setCalculatedDeliveryFee(0);
            setDeliveryValidation({ isValid: false, error: 'Home Delivery is currently not enabled by the restaurant.' });
            return;
        }

        const restCoords = settings.location || { latitude: 13.0475, longitude: 80.2090 };
        const isDefaultRestFallback = !settings.location?.latitude ||
            (Math.abs(Number(restCoords.latitude) - 13.0475) < 0.005 && Math.abs(Number(restCoords.longitude) - 80.2090) < 0.005);
        const restCityText = `${selectedRestaurantObj?.city || ''} ${selectedRestaurantObj?.address || ''}`.toLowerCase();
        const custCityText = `${city || ''} ${area || ''} ${address || ''} ${getSavedLocation() || ''}`.toLowerCase();
        const cityTokens = custCityText.split(/[\s,]+/).filter(t => t.length >= 4);
        const isSameCityWithMissingRestCoords = isDefaultRestFallback && cityTokens.some(tok => restCityText.includes(tok));

        const effectiveCoords = (customerCoords?.latitude != null && customerCoords?.longitude != null) ? customerCoords : restCoords;

        // Calculate Haversine distance in KM between customer location and restaurant location
        const R = 6371; // Earth's radius in km
        const dLat = (effectiveCoords.latitude - restCoords.latitude) * Math.PI / 180;
        const dLon = (effectiveCoords.longitude - restCoords.longitude) * Math.PI / 180;
        const a = 
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(restCoords.latitude * Math.PI / 180) * Math.cos(effectiveCoords.latitude * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const distKm = isSameCityWithMissingRestCoords ? 0 : Number((R * c).toFixed(1));
        setActualDistance(distKm);

        const maxRadius = settings.radius || 5;
        if (distKm > maxRadius) {
            setCalculatedDeliveryFee(0);
            setDeliveryValidation({
                isValid: false,
                error: `Out of delivery area: Your address is ${distKm} km away, which exceeds the ${maxRadius} km delivery limit. Please select Self-Pickup or Dine In.`
            });
            return;
        }

        const minOrderAmt = settings.minOrderAmountForDelivery || 0;
        if (cartTotal < minOrderAmt) {
            setCalculatedDeliveryFee(0);
            setDeliveryValidation({ isValid: false, error: `Minimum order amount for delivery is ₹${minOrderAmt}. (Your cart: ₹${cartTotal})` });
            return;
        }

        if (settings.deliveryOperatingHours) {
            const now = new Date();
            const currentHour = now.getHours();
            const currentMin = now.getMinutes();
            const currentTimeStr = `${String(currentHour).padStart(2, '0')}:${String(currentMin).padStart(2, '0')}`;
            
            const startHour = settings.deliveryOperatingHours.start || '09:00';
            const endHour = settings.deliveryOperatingHours.end || '23:00';
            
            if (currentTimeStr < startHour || currentTimeStr > endHour) {
                setCalculatedDeliveryFee(0);
                setDeliveryValidation({ isValid: false, error: `Delivery is closed. Operating hours are from ${startHour} to ${endHour}.` });
                return;
            }
        }

        let fee = Number(settings.baseFee ?? 30);
        const freeRadius = Number(settings.freeRadius ?? 2);
        if (distKm > freeRadius) {
            fee += Number(((distKm - freeRadius) * Number(settings.perKmCharge ?? 10)).toFixed(2));
        }

        if (settings.minOrderAmountForFreeDelivery && cartTotal >= settings.minOrderAmountForFreeDelivery) {
            fee = 0;
        }

        setCalculatedDeliveryFee(orderType === 'Delivery' ? Number(fee.toFixed(2)) : 0);
        setDeliveryValidation({ isValid: true, error: '' });

    }, [selectedRestaurantObj, publicConfig, orderType, cartTotal, customerCoords]);

    const isSelfPickupAvailable = publicConfig?.orderKitchen?.selfPickup !== false && selectedRestaurantObj?.restaurantConfig?.orderKitchen?.selfPickup !== false;
    const isDeliveryConfigEnabled = (publicConfig?.orderKitchen?.homeDelivery !== false && selectedRestaurantObj?.restaurantConfig?.orderKitchen?.homeDelivery !== false) || 
        (selectedRestaurantObj?.deliverySettings?.enabled === true || publicConfig?.deliverySettings?.enabled === true);
    const isHomeDeliveryAvailable = isDeliveryConfigEnabled;

    const pmRaw = publicConfig?.paymentMethods || selectedRestaurantObj?.restaurantConfig?.paymentMethods || { cash: true, upi: true, card: true, onlineGateway: true };
    const paymentOptionsList = [
        { id: 'UPI', label: 'UPI (GPay / PhonePe)', enabled: pmRaw.upi !== false || pmRaw.onlineGateway !== false },
        { id: 'Card', label: 'Credit / Debit Card', enabled: pmRaw.card !== false || pmRaw.onlineGateway !== false },
        { id: 'Wallet', label: `Wallet (₹${walletBalance.toFixed(2)})`, enabled: true },
        { id: 'NetBanking', label: 'Net Banking', enabled: pmRaw.onlineGateway !== false },
        { id: 'Cash on Delivery', label: 'Cash on Delivery', enabled: pmRaw.cash !== false && orderType !== 'Self-Pickup' }
    ];
    // For Self-Pickup orders, Cash on Delivery is strictly removed
    const filteredPaymentList = orderType === 'Self-Pickup' 
        ? paymentOptionsList.filter(p => p.id !== 'Cash on Delivery')
        : paymentOptionsList;
    const enabledPaymentOptions = filteredPaymentList.filter(p => p.enabled);
    const unavailablePaymentOptions = filteredPaymentList.filter(p => !p.enabled);

    // Keep selected orderType & paymentMethod synchronized with live restaurant availability
    useEffect(() => {
        if (orderType === 'Delivery' && !isHomeDeliveryAvailable && isSelfPickupAvailable) {
            setOrderType('Self-Pickup');
        } else if (orderType === 'Self-Pickup' && !isSelfPickupAvailable && isHomeDeliveryAvailable) {
            setOrderType('Delivery');
        }
    }, [orderType, isSelfPickupAvailable, isHomeDeliveryAvailable]);

    // Ensure Self-Pickup never has Cash on Delivery selected
    useEffect(() => {
        if (orderType === 'Self-Pickup' && paymentMethod === 'Cash on Delivery') {
            const nextOption = enabledPaymentOptions.find(p => p.id !== 'Cash on Delivery') || { id: 'UPI' };
            setPaymentMethod(nextOption.id);
        }
    }, [orderType, paymentMethod, enabledPaymentOptions]);

    useEffect(() => {
        if (enabledPaymentOptions.length > 0 && !enabledPaymentOptions.some(p => p.id === paymentMethod)) {
            setPaymentMethod(enabledPaymentOptions[0].id);
        }
    }, [pmRaw.card, pmRaw.upi, pmRaw.cash, pmRaw.onlineGateway, paymentMethod, orderType]);

    useEffect(() => {
        if (restaurantId && !selectedRestaurantId) {
            setSelectedRestaurantId(restaurantId);
        }
    }, [restaurantId, selectedRestaurantId]);

    const totalDiscount = discount + subscriptionDiscount;
    const tax = (cartTotal - totalDiscount) * 0.05;
    const deliveryFee = orderType === 'Delivery' ? calculatedDeliveryFee : 0;
    const grandTotal = cartTotal - totalDiscount + tax + deliveryFee;

    if (cartItems.length === 0 && !orderPlaced) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center p-4">
                <h2 className="text-2xl font-bold text-gray-900 mb-4">Your cart is empty</h2>
                <Link to="/menu" className="bg-orange-600 text-white px-6 py-3 rounded-xl font-bold">Return to Menu</Link>
            </div>
        );
    }

    const applySpecificOffer = async (matchedOffer) => {
        if (!matchedOffer || matchedOffer.isActive === false) {
            toast.error('Invalid or inactive coupon code');
            setDiscount(0);
            setAppliedOffer(null);
            return;
        }

        if (matchedOffer.expiresAt && new Date(matchedOffer.expiresAt) < new Date()) {
            toast.error('This coupon code has expired');
            setDiscount(0);
            setAppliedOffer(null);
            return;
        }

        if (matchedOffer.minSpend > 0 && cartTotal < matchedOffer.minSpend) {
            toast.error(`Minimum cart spend of ₹${matchedOffer.minSpend} required for code ${matchedOffer.code}`);
            setDiscount(0);
            setAppliedOffer(null);
            return;
        }

        if (api && matchedOffer.newCustomerOnly) {
            try {
                await api.post('/offers/validate', { code: matchedOffer.code, cartTotal });
            } catch (valErr) {
                toast.error(valErr?.response?.data?.message || 'You are not eligible for this offer.');
                setDiscount(0);
                setAppliedOffer(null);
                return;
            }
        }

        let computedDiscount = 0;
        if (matchedOffer.type === 'Percentage') {
            computedDiscount = cartTotal * (matchedOffer.discountValue / 100);
        } else if (matchedOffer.type === 'Fixed Amount') {
            computedDiscount = Math.min(cartTotal, matchedOffer.discountValue);
        } else if (matchedOffer.type === 'Free Shipping') {
            computedDiscount = calculatedDeliveryFee;
        }

        setCoupon(matchedOffer.code);
        setDiscount(computedDiscount);
        setAppliedOffer(matchedOffer);
        toast.success(`Coupon '${matchedOffer.code}' applied! Saved ₹${computedDiscount.toFixed(2)} 🎉`);
    };

    const handleApplyCoupon = async (e) => {
        if (e && e.preventDefault) e.preventDefault();
        if (!coupon || !coupon.trim()) {
            toast.error('Please enter a coupon code');
            return;
        }

        const inputCode = coupon.trim().toUpperCase();

        try {
            let API_URL = getApiUrl();
            const { data } = await axios.get(`${API_URL}/offers`);
            const matchedOffer = data.find(o => o.code.toUpperCase() === inputCode);

            if (!matchedOffer) {
                if (inputCode === 'WELCOME20') {
                    const fallbackDiscount = cartTotal * 0.20;
                    setDiscount(fallbackDiscount);
                    setAppliedOffer({ code: 'WELCOME20', type: 'Percentage', discountValue: 20 });
                    toast.success('Coupon WELCOME20 applied! Saved ₹' + fallbackDiscount.toFixed(2));
                    return;
                }
                toast.error(`Coupon code "${inputCode}" not found or inactive`);
                setDiscount(0);
                setAppliedOffer(null);
                return;
            }

            await applySpecificOffer(matchedOffer);
        } catch (error) {
            console.error("Failed to apply coupon", error);
            if (inputCode === 'WELCOME20') {
                const fallbackDiscount = cartTotal * 0.20;
                setDiscount(fallbackDiscount);
                setAppliedOffer({ code: 'WELCOME20', type: 'Percentage', discountValue: 20 });
                toast.success('Coupon WELCOME20 applied!');
            } else {
                toast.error('Failed to apply coupon');
                setDiscount(0);
                setAppliedOffer(null);
            }
        }
    };

    const buildOrderPayload = (resolvedRestId) => ({
        orderItems: cartItems.map(item => ({
            name: item.name,
            qty: item.quantity || item.qty || 1,
            image: item.image || '',
            price: item.price,
            product: (item._id || item.id) && String(item._id || item.id).length === 24 ? String(item._id || item.id) : undefined
        })),
        orderType: orderType === 'Delivery' ? 'Delivery' : 'Self-Pickup',
        serviceType: orderType === 'Delivery' ? 'Delivery' : 'Self-Pickup',
        source: orderType === 'Delivery' ? 'Walk-in' : 'Self-Pickup',
        restaurantId: resolvedRestId && resolvedRestId !== 'cart_rest' && /^[0-9a-fA-F]{24}$/.test(resolvedRestId) ? resolvedRestId : undefined,
        branchId: branchId || undefined,
        paymentMethod: paymentMethod || 'Cash on Delivery',
        subscriptionPlan,
        promoCode: appliedOffer?.code || undefined,
        taxPrice: tax,
        totalPrice: Number(grandTotal.toFixed(2)),
        shippingAddress: orderType === 'Delivery' ? {
            doorNumber: doorNumber.trim(),
            streetName: streetName.trim(),
            area: area.trim(),
            address: (address || [doorNumber, streetName, area, city, stateName, pinCode].filter(Boolean).join(', ')).trim(),
            city: city.trim(),
            state: stateName.trim(),
            postalCode: pinCode.trim(),
            phone: user?.phoneNumber || '',
            latitude: customerCoords?.latitude ?? null,
            longitude: customerCoords?.longitude ?? null
        } : undefined,
        customerLocation: orderType === 'Delivery'
            ? (customerCoords || selectedRestaurantObj?.deliverySettings?.location || publicConfig?.deliverySettings?.location || undefined)
            : undefined,
        deliveryDistance: orderType === 'Delivery' ? actualDistance : undefined,
        deliveryCharge: orderType === 'Delivery' ? calculatedDeliveryFee : undefined,
        deliveryStatus: 'None',
        isPaid: false
    });

    const handlePlaceOrder = async (e) => {
        if (e && e.preventDefault) e.preventDefault();
        if (isPlacingOrder) return;

        let targetRestaurantId = selectedRestaurantId || restaurantId || (targetResId && targetResId !== 'cart_rest' ? targetResId : '');
        if (!targetRestaurantId && restaurantsList.length > 0) {
            targetRestaurantId = restaurantsList[0]._id;
            setSelectedRestaurantId(targetRestaurantId);
        }

        if (orderType === 'Delivery') {
            if (!deliveryValidation.isValid) {
                toast.error(`Cannot place delivery order: ${deliveryValidation.error}`);
                return;
            }
            if (!doorNumber.trim() || !streetName.trim() || !area.trim() || !city.trim() || !stateName.trim() || !/^\d{6}$/.test(pinCode.trim())) {
                toast.error('Please complete all mandatory address fields (Door No, Street, Area, City, State, and 6-digit PIN Code).');
                return;
            }
            if (!address.trim()) {
                setAddress([doorNumber, streetName, area, city, stateName, pinCode].filter(Boolean).join(', '));
            }
        }

        const orderPayload = buildOrderPayload(targetRestaurantId);

        // Wallet payment flow (authoritative atomic deduction on backend)
        if (paymentMethod === 'Wallet') {
            if (walletBalance < grandTotal) {
                toast.error(`Insufficient wallet balance (Available: ₹${walletBalance.toFixed(2)}, Required: ₹${grandTotal.toFixed(2)}). Please add funds or choose another payment method.`);
                return;
            }
            setIsPlacingOrder(true);
            try {
                const { data: createdOrder } = await api.post('/orders', orderPayload);
                if (typeof refreshProfile === 'function') {
                    refreshProfile().then((fresh) => {
                        if (fresh && typeof updateUser === 'function') updateUser(fresh);
                    }).catch(() => {});
                }
                toast.success('Paid via FoodNest Wallet & order confirmed!');
                setConfirmedOrderItems(cartItems.map(i => ({ name: i.name, qty: i.quantity || i.qty || 1, price: Number(i.price || 0) })));
                setConfirmedOrderAmount(Number((createdOrder?.totalAmount ?? createdOrder?.totalPrice ?? grandTotal) || 0));
                setOrderPlaced(createdOrder._id || 'ORD' + Date.now());
                if (typeof clearCart === 'function') clearCart();
            } catch (error) {
                console.error('Wallet Order failed:', error);
                toast.error(error.response?.data?.message || error.message || 'Wallet payment failed.');
            } finally {
                setIsPlacingOrder(false);
            }
            return;
        }

        // Cash on Delivery flow
        if (paymentMethod === 'Cash on Delivery') {
            setIsPlacingOrder(true);
            try {
                const { data: createdOrder } = await api.post('/orders', orderPayload);
                toast.success('Order placed with Cash on Delivery!');
                setConfirmedOrderItems(cartItems.map(i => ({ name: i.name, qty: i.quantity || i.qty || 1, price: Number(i.price || 0) })));
                setConfirmedOrderAmount(Number((createdOrder?.totalAmount ?? createdOrder?.totalPrice ?? grandTotal) || 0));
                setOrderPlaced(createdOrder._id || 'ORD' + Date.now());
                if (typeof clearCart === 'function') clearCart();
            } catch (error) {
                console.error('COD Order failed:', error);
                toast.error(error.response?.data?.message || error.message || 'Failed to place order.');
            } finally {
                setIsPlacingOrder(false);
            }
            return;
        }

        // Direct Online / UPI / Card / NetBanking Order Placement (no Razorpay gateway required)
        setIsPlacingOrder(true);
        try {
            const { data: createdOrder } = await api.post('/orders', {
                ...orderPayload,
                paymentMethod,
                isPaid: false
            });
            toast.success('Order placed successfully!');
            setConfirmedOrderItems(cartItems.map(i => ({ name: i.name, qty: i.quantity || i.qty || 1, price: Number(i.price || 0) })));
            setConfirmedOrderAmount(Number((createdOrder?.totalAmount ?? createdOrder?.totalPrice ?? grandTotal) || 0));
            setOrderPlaced(createdOrder._id || 'ORD' + Date.now());
            if (typeof clearCart === 'function') clearCart();
        } catch (error) {
            console.error('Order placement error:', error);
            toast.error(error.response?.data?.message || error.message || 'Failed to place order.');
        } finally {
            setIsPlacingOrder(false);
        }
    };

    if (orderPlaced) {
        return (
            <div className="min-h-[80vh] flex items-center justify-center p-4">
                <div className="bg-white rounded-3xl p-8 md:p-12 shadow-xl border border-gray-100 max-w-lg w-full text-center animate-in zoom-in duration-500">
                    <div className="w-24 h-24 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
                        <CheckCircle size={48} className="text-green-500" />
                    </div>
                    <h1 className="text-3xl font-bold text-gray-900 font-sans tracking-tight mb-2">Order Confirmed!</h1>
                    <p className="text-gray-500 mb-8 text-lg">Your order #{orderPlaced.substring(orderPlaced.length - 6).toUpperCase()} has been sent to the kitchen.</p>
                    
                    <div className="bg-gray-50 rounded-2xl p-6 mb-8 text-left border border-gray-100 space-y-2.5">
                        <p className="text-sm font-bold text-gray-400 uppercase tracking-widest mb-4">Order Details</p>
                        <div className="flex justify-between items-center text-sm">
                            <span className="font-medium text-gray-600">Restaurant</span>
                            <span className="font-bold text-gray-900">{selectedRestaurantName}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <span className="font-medium text-gray-600">Type</span>
                            <span className="font-bold text-gray-900">{orderType}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <span className="font-medium text-gray-600">Plan / Subscription</span>
                            <span className="font-bold text-purple-700 bg-purple-100/50 px-2 py-0.5 rounded-lg border border-purple-200 text-xs">{subscriptionPlan}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <span className="font-medium text-gray-600">Payment Method</span>
                            <span className="font-bold text-gray-900">{paymentMethod}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <span className="font-medium text-gray-600">Amount Paid</span>
                            <span className="font-bold text-gray-900">₹{(confirmedOrderAmount || grandTotal || 0).toFixed(2)}</span>
                        </div>
                        {confirmedOrderItems.length > 0 && (
                            <div className="border-t border-gray-200/50 pt-2.5 space-y-1.5">
                                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Items Ordered ({confirmedOrderItems.length})</p>
                                {confirmedOrderItems.map((it, idx) => (
                                    <div key={idx} className="flex justify-between items-center text-xs">
                                        <span className="font-semibold text-gray-700">{it.qty}× {it.name}</span>
                                        <span className="font-bold text-gray-900">₹{(it.price * it.qty).toFixed(2)}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                        <div className="flex justify-between items-center text-sm border-t border-gray-200/50 pt-2">
                            <span className="font-medium text-gray-600">Est. Prep Time</span>
                            <span className="font-bold text-orange-600">20-25 mins</span>
                        </div>
                    </div>
                    
                    <button 
                        onClick={() => navigate(`/track/${orderPlaced}`)}
                        className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-4 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-orange-600/20 active:scale-95 cursor-pointer"
                    >
                        Track Live Order Progress <ArrowRight size={18} />
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
            <h1 className="text-3xl font-bold text-gray-900 font-sans tracking-tight mb-8">Checkout</h1>
            
            <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Left Column: Details & Payment */}
                <div className="lg:col-span-2 space-y-8">
                    
                    {/* Order Type Tabs */}
                    <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 space-y-6">
                        <h2 className="text-xl font-bold text-gray-900 font-sans">How would you like your order?</h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {isSelfPickupAvailable ? (
                                <button
                                    type="button"
                                    onClick={() => setOrderType('Self-Pickup')}
                                    className={`py-3 px-4 rounded-2xl font-bold text-sm border transition-all flex items-center justify-center gap-2 cursor-pointer ${
                                        orderType === 'Self-Pickup'
                                        ? 'bg-orange-50 border-orange-500 text-orange-600 font-black'
                                        : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
                                    }`}
                                >
                                    <Utensils size={18} /> Self-Pickup
                                </button>
                            ) : (
                                <div className="py-3 px-4 rounded-2xl font-bold text-sm border border-dashed border-gray-200 bg-gray-50 text-gray-400 flex items-center justify-center gap-2 select-none">
                                    <Utensils size={18} />
                                    <span>Self-Pickup</span>
                                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">Unavailable</span>
                                </div>
                            )}

                            {isHomeDeliveryAvailable ? (
                                <button
                                    type="button"
                                    onClick={() => setOrderType('Delivery')}
                                    className={`py-3 px-4 rounded-2xl font-bold text-sm border transition-all flex items-center justify-center gap-2 cursor-pointer ${
                                        orderType === 'Delivery'
                                        ? 'bg-orange-50 border-orange-500 text-orange-600 font-black'
                                        : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
                                    }`}
                                >
                                    <MapPin size={18} /> Home Delivery
                                </button>
                            ) : (
                                <div className="py-3 px-4 rounded-2xl font-bold text-sm border border-dashed border-gray-200 bg-gray-50 text-gray-400 flex items-center justify-center gap-2 select-none" title={deliveryValidation.error || 'Home Delivery is unavailable'}>
                                    <MapPin size={18} />
                                    <span>Home Delivery</span>
                                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">Unavailable</span>
                                </div>
                            )}
                        </div>

                        {!isHomeDeliveryAvailable && deliveryValidation.error && (
                            <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold rounded-2xl flex items-center gap-2">
                                <AlertTriangle size={16} className="shrink-0 text-amber-600" />
                                <span>Home Delivery Unavailable: {deliveryValidation.error}</span>
                            </div>
                        )}

                        {orderType === 'Self-Pickup' && isSelfPickupAvailable ? (
                            <div className="flex items-center gap-4 p-4 border border-orange-200 bg-orange-50 rounded-2xl">
                                <div className="w-12 h-12 rounded-full bg-orange-500 text-white flex items-center justify-center shrink-0">
                                    <Utensils size={24} />
                                </div>
                                <div>
                                    <h3 className="font-bold text-gray-900 text-lg">Self-Pickup Order</h3>
                                    <p className="text-sm text-gray-600 font-medium">Your order will be prepared and ready for you to pick up from the restaurant counter.</p>
                                </div>
                            </div>
                        ) : orderType === 'Delivery' && isHomeDeliveryAvailable ? (
                            <div className="space-y-4 text-left">
                                <div className="flex items-center gap-4 p-4 border border-orange-200 bg-orange-50 rounded-2xl">
                                    <div className="w-12 h-12 rounded-full bg-orange-500 text-white flex items-center justify-center shrink-0">
                                        <MapPin size={24} />
                                    </div>
                                    <div>
                                        <h3 className="font-bold text-gray-900 text-lg">Home Delivery</h3>
                                        <p className="text-sm text-gray-600 font-medium">
                                            Our self-managed restaurant delivery executive will deliver your order directly to your door.{' '}
                                            <span className="font-bold text-orange-700">
                                                Home Delivery is available only within a {selectedRestaurantObj?.deliverySettings?.radius || 5} km radius.
                                            </span>
                                        </p>
                                    </div>
                                </div>

                                {!deliveryValidation.isValid && deliveryValidation.error && (
                                    <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold rounded-2xl flex items-center gap-2">
                                        <AlertTriangle size={16} className="shrink-0 text-rose-600" />
                                        <span>{deliveryValidation.error}</span>
                                    </div>
                                )}

                                {selectedRestaurantObj && (
                                    <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 text-xs font-semibold text-gray-600 space-y-1.5">
                                        <p className="font-extrabold text-gray-800 uppercase tracking-wider text-[9px] mb-1">Delivery Settings</p>
                                        <div className="flex justify-between">
                                            <span>Radius Limit:</span>
                                            <span className="inline-block font-bold text-gray-900 dark:text-gray-100">{selectedRestaurantObj.deliverySettings?.radius || 5} km</span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span>Operating Hours:</span>
                                            <span className="font-bold text-gray-900">
                                                {selectedRestaurantObj.deliverySettings?.deliveryOperatingHours?.start || '09:00'} - {selectedRestaurantObj.deliverySettings?.deliveryOperatingHours?.end || '22:00'}
                                            </span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span>Base Fee (up to {selectedRestaurantObj.deliverySettings?.freeRadius || 2} km):</span>
                                            <span className="font-bold text-gray-900">₹{selectedRestaurantObj.deliverySettings?.baseFee || 30}</span>
                                        </div>
                                        <div className="flex justify-between text-orange-600 font-black">
                                            <span>Dynamic Fee (Distance: {actualDistance} km):</span>
                                            <span>₹{calculatedDeliveryFee}</span>
                                        </div>
                                    </div>
                                )}

                                <div className="space-y-3">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest">Delivery Address Details</label>
                                        <div className="flex items-center gap-2">
                                            <span className="text-[11px] font-semibold text-gray-500">
                                                {customerCoords?.latitude != null ? `GPS: ${customerCoords.latitude.toFixed(4)}, ${customerCoords.longitude.toFixed(4)}` : 'GPS: Using restaurant area'}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={async () => {
                                                    try {
                                                        const res = await requestBrowserGpsLocation();
                                                        if (res?.coordinates) {
                                                            setCustomerCoords(res.coordinates);
                                                            if (res.city) setCity(res.city);
                                                            if (res.state) setStateName(res.state);
                                                            if (res.fullAddress) setAddress(res.fullAddress);
                                                            toast.success('Delivery GPS updated!');
                                                        }
                                                    } catch (err) {
                                                        toast.error(err?.message || 'Unable to read GPS location');
                                                    }
                                                }}
                                                className="px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 text-[11px] font-bold cursor-pointer"
                                            >
                                                📍 Use GPS
                                            </button>
                                        </div>
                                    </div>
                                    {savedAddresses.length > 0 && (
                                        <div className="flex flex-wrap gap-2">
                                            {savedAddresses.map((sa, idx) => (
                                                <button
                                                    key={idx}
                                                    type="button"
                                                    onClick={() => {
                                                        setDoorNumber(sa.doorNumber || '');
                                                        setStreetName(sa.streetName || '');
                                                        setArea(sa.area || '');
                                                        setCity(sa.city || '');
                                                        setStateName(sa.state || '');
                                                        setPinCode(sa.postalCode || '');
                                                        setAddress(sa.completeAddress || [sa.doorNumber, sa.streetName, sa.area, sa.city, sa.state, sa.postalCode].filter(Boolean).join(', '));
                                                        if (sa.latitude && sa.longitude) {
                                                            setCustomerCoords({ latitude: Number(sa.latitude), longitude: Number(sa.longitude) });
                                                        }
                                                        setHasEditedAddress(true);
                                                    }}
                                                    className="px-3 py-1.5 rounded-xl border border-orange-200 bg-orange-50 text-orange-700 text-xs font-bold hover:bg-orange-100 cursor-pointer"
                                                >
                                                    📍 {sa.label || `Address ${idx + 1}`}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                        <div className="relative">
                                            <input
                                                type="text"
                                                required={orderType === 'Delivery'}
                                                value={doorNumber}
                                                onChange={(e) => { setHasEditedAddress(true); setDoorNumber(e.target.value); }}
                                                placeholder="Door / Building / Street No"
                                                className="w-full pl-3.5 pr-7 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 focus:outline-none focus:border-orange-500"
                                            />
                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                                        </div>
                                        <div className="relative">
                                            <input
                                                type="text"
                                                required={orderType === 'Delivery'}
                                                value={streetName}
                                                onChange={(e) => { setHasEditedAddress(true); setStreetName(e.target.value); }}
                                                placeholder="Street Name"
                                                className="w-full pl-3.5 pr-7 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 focus:outline-none focus:border-orange-500"
                                            />
                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                                        </div>
                                        <div className="relative">
                                            <input
                                                type="text"
                                                required={orderType === 'Delivery'}
                                                value={area}
                                                onChange={(e) => { setHasEditedAddress(true); setArea(e.target.value); }}
                                                placeholder="Area / Locality"
                                                className="w-full pl-3.5 pr-7 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 focus:outline-none focus:border-orange-500"
                                            />
                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                                        </div>
                                        <div className="relative">
                                            <input
                                                type="text"
                                                required={orderType === 'Delivery'}
                                                value={city}
                                                onChange={(e) => { setHasEditedAddress(true); setCity(e.target.value); }}
                                                placeholder="City"
                                                className="w-full pl-3.5 pr-7 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 focus:outline-none focus:border-orange-500"
                                            />
                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                                        </div>
                                        <div className="relative">
                                            <input
                                                type="text"
                                                required={orderType === 'Delivery'}
                                                value={stateName}
                                                onChange={(e) => { setHasEditedAddress(true); setStateName(e.target.value); }}
                                                placeholder="State"
                                                className="w-full pl-3.5 pr-7 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 focus:outline-none focus:border-orange-500"
                                            />
                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                                        </div>
                                        <div className="relative">
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                maxLength={6}
                                                required={orderType === 'Delivery'}
                                                value={pinCode}
                                                onChange={(e) => { setHasEditedAddress(true); setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6)); }}
                                                placeholder="6-Digit PIN Code"
                                                className="w-full pl-3.5 pr-7 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 focus:outline-none focus:border-orange-500"
                                            />
                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                                        </div>
                                    </div>
                                    <div className="relative">
                                        <textarea
                                            required={orderType === 'Delivery'}
                                            rows="2"
                                            value={address}
                                            onChange={(e) => {
                                                setHasEditedAddress(true);
                                                setAddress(e.target.value);
                                            }}
                                            placeholder="Complete delivery address & landmark details..."
                                            className="w-full p-3.5 pr-7 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:border-orange-500 focus:bg-white transition-all text-gray-900 resize-none font-semibold"
                                        ></textarea>
                                        <span className="pointer-events-none absolute right-3 top-3 text-red-500 font-black text-sm">*</span>
                                    </div>
                                </div>
                            </div>
                        ) : null}

                        {/* Payment Method Availability Preview BEFORE Proceed Button */}
                        <div className="pt-4 border-t border-gray-100 space-y-2.5 text-left">
                            <span className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Accepted Payment Methods</span>
                            <div className="flex flex-wrap gap-2">
                                {filteredPaymentList.map((pm) => (
                                    <span
                                        key={pm.id}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                                            pm.enabled
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : 'bg-gray-50 text-gray-400 border-gray-200 line-through'
                                        }`}
                                    >
                                        <span>{pm.label}</span>
                                        <span className={`text-[10px] font-black uppercase px-1.5 py-0.2 rounded-full ${
                                            pm.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700 no-underline'
                                        }`}>
                                            {pm.enabled ? 'Available' : 'Unavailable'}
                                        </span>
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Help banner for Step 1 */}
                    {checkoutStep === 1 && (
                        <div className="bg-orange-50 border border-orange-100 rounded-3xl p-6 text-left animate-in fade-in duration-300">
                            <h3 className="font-bold text-orange-950 text-base">Complete your details to proceed</h3>
                            <p className="text-sm text-orange-800/80 mt-1">Review your order details and click the <strong>Proceed</strong> button in the order summary sidebar to select a subscription plan and choose your payment method.</p>
                        </div>
                    )}

                    {/* Subscription & Restaurant selection dropdown */}
                    {checkoutStep === 2 && (
                        <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
                            <div>
                                <h2 className="text-xl font-bold text-gray-900 font-sans flex items-center gap-2">
                                    <Store className="text-orange-600" size={24} /> Choose Restaurant & Subscription
                                </h2>
                                <p className="text-sm text-gray-500 leading-relaxed mt-1">Select your preferred restaurant and subscription plan for this order. Subscriptions give you additional discounts on your total.</p>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                {/* Auto-Selected Restaurant Card */}
                                <div className="space-y-2 text-left">
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest">Ordering From</label>
                                    <div className="w-full px-4 py-3 rounded-xl border border-orange-200 bg-orange-50/70 flex items-center justify-between shadow-sm">
                                        <div className="flex items-center gap-3">
                                            <div className="w-9 h-9 rounded-lg bg-orange-500 text-white flex items-center justify-center font-bold shrink-0">
                                                <Store size={18} />
                                            </div>
                                            <div>
                                                <h4 className="font-extrabold text-gray-900 text-sm">
                                                    {selectedRestaurantName}
                                                </h4>
                                                <p className="text-xs text-orange-700/80 font-medium">
                                                    {selectedRestaurantObj?.address 
                                                        ? (typeof selectedRestaurantObj.address === 'object' 
                                                            ? `${selectedRestaurantObj.address.city || ''} ${selectedRestaurantObj.address.street || ''}`.trim() || 'Main Outlet'
                                                            : selectedRestaurantObj.address)
                                                        : 'Auto-linked from cart items'}
                                                </p>
                                            </div>
                                        </div>
                                        <span className="text-[10px] font-black text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full uppercase tracking-wider flex items-center gap-1 border border-emerald-200">
                                            ✓ Auto Selected
                                        </span>
                                    </div>
                                </div>

                                {/* Subscription Plan Selector */}
                                <div className="space-y-2 text-left">
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest">Subscription Plan</label>
                                    <select
                                        value={subscriptionPlan}
                                        onChange={(e) => setSubscriptionPlan(e.target.value)}
                                        className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 transition-colors bg-white font-semibold text-gray-800 text-sm"
                                    >
                                        <option value="One-time Order">One-time Order (Standard Price)</option>
                                        <option value="Weekly Subscription">Weekly Subscription (10% Discount)</option>
                                        <option value="Monthly Subscription">Monthly Subscription (20% Discount)</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Payment Information */}
                    {checkoutStep === 2 && (
                        <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
                            <div className="flex justify-between items-center">
                                <h2 className="text-xl font-bold text-gray-900 font-sans">Payment Method</h2>
                                <ShieldCheck className="text-green-500" size={24} />
                            </div>

                            {/* Payment Method Selector */}
                            {enabledPaymentOptions.length === 0 ? (
                                <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-xs font-bold text-rose-700">
                                    No payment methods are currently available for this restaurant.
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    <div className={`grid grid-cols-1 ${enabledPaymentOptions.length === 2 ? 'sm:grid-cols-2' : enabledPaymentOptions.length >= 3 ? 'sm:grid-cols-3' : ''} gap-4`}>
                                        {enabledPaymentOptions.map((methodObj) => (
                                            <button
                                                key={methodObj.id}
                                                type="button"
                                                onClick={() => setPaymentMethod(methodObj.id)}
                                                className={`py-3.5 px-4 rounded-xl border text-sm font-bold transition-all cursor-pointer ${
                                                    paymentMethod === methodObj.id
                                                        ? 'border-orange-500 bg-orange-50 text-orange-600 shadow-sm shadow-orange-500/10'
                                                        : 'border-gray-200 hover:border-gray-300 text-gray-600'
                                                }`}
                                            >
                                                {methodObj.label}
                                            </button>
                                        ))}
                                    </div>
                                    {unavailablePaymentOptions.length > 0 && (
                                        <p className="text-xs text-gray-400 font-semibold">
                                            Unavailable: {unavailablePaymentOptions.map(p => p.label).join(', ')}
                                        </p>
                                    )}
                                </div>
                            )}

                            {/* Payment Details Container */}
                            {paymentMethod === 'UPI' && (
                                <div className="p-6 bg-gradient-to-br from-orange-50/70 to-amber-50/70 rounded-2xl border border-orange-200/80 animate-in fade-in slide-in-from-top-4 duration-300 space-y-4">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <span className="text-xs font-extrabold text-orange-950 uppercase tracking-wider flex items-center gap-2">
                                            <QrCode size={18} className="text-orange-600" />
                                            UPI QR Scanner
                                        </span>
                                        <div className="flex gap-2">
                                            {['QR', 'ID'].map((m) => (
                                                <button
                                                    key={m}
                                                    type="button"
                                                    onClick={() => setUpiMethod(m)}
                                                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${upiMethod === m ? 'bg-orange-600 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
                                                >
                                                    {m === 'QR' ? 'Scan QR Code' : 'Enter UPI ID'}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {upiMethod === 'QR' ? (
                                        <div className="flex flex-col sm:flex-row items-center gap-5 bg-white p-4 rounded-xl border border-orange-100">
                                            <div className="p-2 bg-slate-50 rounded-xl border border-slate-200 shrink-0">
                                                <img
                                                    src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(`upi://pay?pa=resto@upi&pn=${encodeURIComponent(selectedRestaurantName)}&am=${grandTotal.toFixed(2)}&cu=INR`)}`}
                                                    alt="UPI Payment QR"
                                                    className="w-32 h-32 object-contain"
                                                />
                                            </div>
                                            <div className="space-y-2 text-left">
                                                <p className="text-xs font-bold text-slate-800">
                                                    Scan to pay <span className="text-orange-600 font-black">₹{grandTotal.toFixed(2)}</span> via GPay, PhonePe, or Paytm
                                                </p>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsScanned(true);
                                                        toast.success('UPI QR Payment marked as scanned!');
                                                    }}
                                                    className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${isScanned ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-white hover:bg-slate-800'}`}
                                                >
                                                    <CheckCircle size={14} />
                                                    {isScanned ? 'QR Scanned & Ready' : 'Mark QR Scanned'}
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div>
                                            <input
                                                type="text"
                                                value={upiId}
                                                onChange={(e) => setUpiId(e.target.value)}
                                                placeholder="Enter your UPI ID (e.g. name@okaxis)"
                                                className="w-full px-4 py-2.5 bg-white rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-orange-500"
                                            />
                                        </div>
                                    )}
                                </div>
                            )}

                            {paymentMethod === 'Wallet' && (
                                <div className={`p-6 rounded-2xl border animate-in fade-in slide-in-from-top-4 duration-300 space-y-3 text-left ${
                                    walletBalance >= grandTotal ? 'bg-emerald-50/70 border-emerald-200' : 'bg-rose-50/70 border-rose-200'
                                }`}>
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2.5">
                                            <Wallet size={20} className={walletBalance >= grandTotal ? 'text-emerald-600' : 'text-rose-600'} />
                                            <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                                                FoodNest Wallet
                                            </span>
                                        </div>
                                        <span className={`text-sm font-black ${walletBalance >= grandTotal ? 'text-emerald-700' : 'text-rose-700'}`}>
                                            Balance: ₹{walletBalance.toFixed(2)}
                                        </span>
                                    </div>
                                    {walletBalance >= grandTotal ? (
                                        <p className="text-xs text-emerald-800 leading-relaxed font-medium">
                                            <strong>₹{grandTotal.toFixed(2)}</strong> will be securely deducted from your FoodNest Wallet upon placing the order. Remaining balance: <strong>₹{(walletBalance - grandTotal).toFixed(2)}</strong>.
                                        </p>
                                    ) : (
                                        <div className="space-y-2">
                                            <p className="text-xs text-rose-700 leading-relaxed font-bold">
                                                Insufficient wallet balance. You need ₹{(grandTotal - walletBalance).toFixed(2)} more to pay with your wallet.
                                            </p>
                                            <Link to="/profile?tab=wallet" className="inline-flex items-center gap-1 text-xs font-black text-orange-600 hover:underline">
                                                Add Funds to Wallet <ArrowRight size={13} />
                                            </Link>
                                        </div>
                                    )}
                                </div>
                            )}

                            {(paymentMethod === 'Card' || paymentMethod === 'NetBanking') && (
                                <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 animate-in fade-in slide-in-from-top-4 duration-300 space-y-3 text-left">
                                    <div className="flex items-center gap-2.5">
                                        <CreditCard size={20} className="text-orange-600 shrink-0" />
                                        <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">
                                            Direct {paymentMethod} Checkout
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-600 leading-relaxed font-medium">
                                        Click <strong>Place Order</strong> to place your order for <strong>₹{grandTotal.toFixed(2)}</strong> via {paymentMethod}. Payment can be settled directly with the restaurant or delivery executive.
                                    </p>
                                </div>
                            )}

                            {paymentMethod === 'Cash on Delivery' && (
                                <div className="p-6 bg-green-50/50 rounded-2xl border border-green-100 animate-in fade-in slide-in-from-top-4 duration-300 text-left">
                                    <h3 className="font-bold text-green-800 text-base">Cash on Delivery / Counter Confirmed</h3>
                                    <p className="text-sm text-green-700/80 mt-1 leading-relaxed">No online payment is required. You can pay via cash, card, or UPI directly when receiving or picking up your order.</p>
                                </div>
                            )}
                        </div>
                    )}

                </div>

                {/* Right Column: Order Summary */}
                <div className="lg:col-span-1">
                    <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 sticky top-28">
                        <h2 className="text-xl font-bold text-gray-900 font-sans mb-6">Order Summary</h2>
                        
                        <div className="space-y-4 mb-6 max-h-64 overflow-y-auto custom-scrollbar pr-2">
                            {cartItems.map(item => (
                                <div key={item.id} className="flex gap-4">
                                    <div className="w-16 h-16 rounded-xl bg-gray-50 overflow-hidden shrink-0 border border-gray-100 flex items-center justify-center">
                                        {getItemImage(item) ? (
                                            <img 
                                                src={getItemImage(item)} 
                                                onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                                alt={item.name} 
                                                className="w-full h-full object-cover" 
                                            />
                                        ) : (
                                            <span className="text-xl opacity-40">🍽️</span>
                                        )}
                                    </div>
                                    <div className="flex-1 flex flex-col justify-center">
                                        <h4 className="font-bold text-gray-900 text-sm leading-tight">{item.name}</h4>
                                        <p className="text-gray-500 text-xs mt-0.5">Qty: {item.quantity}</p>
                                    </div>
                                    <div className="font-bold text-gray-900 flex items-center">
                                        ₹{(item.price * item.quantity).toFixed(2)}
                                    </div>
                                </div>
                            ))}
                        </div>
                        
                        {/* Coupon */}
                        <div className="flex gap-2 mb-2.5">
                            <div className="relative flex-1">
                                <Ticket size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                <input 
                                    type="text" 
                                    value={coupon}
                                    onChange={(e) => setCoupon(e.target.value)}
                                    placeholder="Add coupon code..." 
                                    className="w-full pl-9 pr-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-orange-500 focus:bg-white text-sm font-bold uppercase transition-colors" 
                                />
                            </div>
                            <button 
                                type="button"
                                onClick={handleApplyCoupon}
                                className="bg-gray-900 text-white px-4 rounded-xl text-sm font-bold hover:bg-gray-800 transition-colors cursor-pointer"
                            >
                                Apply
                            </button>
                        </div>

                        {/* Available Offers / Promo Code Pills */}
                        {availableOffers.length > 0 ? (
                            <div className="mb-5 space-y-1.5">
                                <span className="text-[11px] font-extrabold text-gray-500 uppercase tracking-wider block">
                                    Available Promo Codes:
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                    {availableOffers.map((offer) => {
                                        const isApplied = appliedOffer?.code === offer.code;
                                        return (
                                            <button
                                                key={offer._id || offer.code}
                                                type="button"
                                                onClick={() => applySpecificOffer(offer)}
                                                className={`px-2.5 py-1 rounded-lg text-xs font-black transition-all flex items-center gap-1 cursor-pointer ${
                                                    isApplied
                                                        ? 'bg-emerald-600 text-white shadow-xs'
                                                        : 'bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200'
                                                }`}
                                            >
                                                <span>{offer.code}</span>
                                                <span className={`text-[10px] font-bold ${isApplied ? 'text-emerald-100' : 'text-orange-600'}`}>
                                                    ({offer.type === 'Percentage' ? `${offer.discountValue}% OFF` : `₹${offer.discountValue} OFF`})
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ) : (
                            <p className="text-xs text-orange-600 mb-5 font-medium">Use promo codes like WELCOME for discounts</p>
                        )}
                        
                        {/* Totals */}
                        <div className="space-y-3 pt-6 border-t border-gray-100">
                            <div className="flex justify-between items-center text-sm font-medium text-gray-500">
                                <span>Subtotal</span>
                                <span>₹{cartTotal.toFixed(2)}</span>
                            </div>
                            {discount > 0 && (
                                <div className="flex justify-between items-center text-sm font-bold text-green-600">
                                    <span>
                                        Promo Discount {appliedOffer ? `(${appliedOffer.code} - ${appliedOffer.type === 'Percentage' ? `${appliedOffer.discountValue}%` : `₹${appliedOffer.discountValue}`})` : ''}
                                    </span>
                                    <span>-₹{discount.toFixed(2)}</span>
                                </div>
                            )}
                            {subscriptionDiscount > 0 && (
                                <div className="flex justify-between items-center text-sm font-bold text-purple-600">
                                    <span>Subscription Discount ({subscriptionPlan === 'Weekly Subscription' ? '10%' : '20%'})</span>
                                    <span>-₹{subscriptionDiscount.toFixed(2)}</span>
                                </div>
                            )}
                            <div className="flex justify-between items-center text-sm font-medium text-gray-500">
                                <span>Tax (5%)</span>
                                <span>₹{tax.toFixed(2)}</span>
                            </div>
                            {orderType === 'Delivery' && (
                                <div className="flex justify-between items-center text-sm font-bold text-orange-600">
                                    <span>Delivery Fee ({actualDistance} km)</span>
                                    <span>₹{calculatedDeliveryFee.toFixed(2)}</span>
                                </div>
                            )}
                            
                            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4 pt-4">
                                <span>Total</span>
                                <span className="text-3xl font-bold text-orange-600 tracking-tight">₹{grandTotal.toFixed(2)}</span>
                            </div>
                        </div>
                        
                        {checkoutStep === 1 ? (
                            <button 
                                type="button" 
                                disabled={(!isSelfPickupAvailable && !isHomeDeliveryAvailable) || (orderType === 'Delivery' && !isHomeDeliveryAvailable) || (orderType === 'Self-Pickup' && !isSelfPickupAvailable) || enabledPaymentOptions.length === 0}
                                onClick={() => setCheckoutStep(2)}
                                className="w-full bg-orange-600 hover:bg-orange-700 disabled:bg-gray-300 disabled:text-gray-500 text-white font-bold py-4 rounded-xl mt-8 transition-all flex justify-center items-center gap-2 shadow-lg shadow-orange-600/20 active:scale-[0.98] cursor-pointer disabled:cursor-not-allowed disabled:shadow-none"
                            >
                                {(!isSelfPickupAvailable && !isHomeDeliveryAvailable) || enabledPaymentOptions.length === 0 ? 'Ordering Unavailable' : <>Proceed <ChevronRight size={18} /></>}
                            </button>
                        ) : (
                            <div className="space-y-3 mt-8">
                                <button 
                                    type="button"
                                    onClick={handlePlaceOrder}
                                    disabled={isPlacingOrder}
                                    className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-4 rounded-xl transition-all flex justify-center items-center gap-2 shadow-lg shadow-orange-600/20 active:scale-[0.98] disabled:opacity-70 disabled:active:scale-100 cursor-pointer"
                                >
                                    {isPlacingOrder ? (
                                        <>
                                            <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                                            </svg>
                                            Placing Order...
                                        </>
                                    ) : (
                                        <>Place Order <ChevronRight size={18} /></>
                                    )}
                                </button>
                                <button 
                                    type="button" 
                                    onClick={() => setCheckoutStep(1)}
                                    className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-sm transition-colors cursor-pointer"
                                >
                                    Back to Details
                                </button>
                            </div>
                        )}
                        
                    </div>
                </div>
            </form>
        </div>
    );
};

export default Checkout;
