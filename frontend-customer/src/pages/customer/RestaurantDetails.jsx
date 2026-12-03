import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { MapPin, Star, Clock, Info, ShoppingBag, Plus, Minus, CheckCircle, Store, AlertCircle, ArrowLeft, Heart, Truck, Navigation, ShieldAlert, CreditCard, QrCode } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import { getItemImage } from '../../utils/imageHelper';
import api, { getApiUrl } from '../../utils/axiosInstance';
import toast from 'react-hot-toast';
import DishDetailModal from '../../components/DishDetailModal';
import { getSavedCoordinates, getSavedLocation, calculateDistanceKm, requestBrowserGpsLocation, EVENT_LOCATION_UPDATED } from '../../utils/locationHelper';

const HOURLY_TIME_SLOTS = [
    { value: '11:00 AM - 12:00 PM', label: '11:00 AM - 12:00 PM', shift: 'Morning / Brunch' },
    { value: '12:00 PM - 1:00 PM', label: '12:00 PM - 1:00 PM', shift: 'Lunch Slot' },
    { value: '1:00 PM - 2:00 PM', label: '1:00 PM - 2:00 PM', shift: 'Lunch Prime' },
    { value: '2:00 PM - 3:00 PM', label: '2:00 PM - 3:00 PM', shift: 'Late Lunch' },
    { value: '4:00 PM - 5:00 PM', label: '4:00 PM - 5:00 PM', shift: 'High Tea' },
    { value: '5:00 PM - 6:00 PM', label: '5:00 PM - 6:00 PM', shift: 'Early Dinner' },
    { value: '6:00 PM - 7:00 PM', label: '6:00 PM - 7:00 PM', shift: 'Dinner Slot' },
    { value: '7:00 PM - 8:00 PM', label: '7:00 PM - 8:00 PM', shift: 'Dinner Prime' },
    { value: '8:00 PM - 9:00 PM', label: '8:00 PM - 9:00 PM', shift: 'Dinner Peak' },
    { value: '9:00 PM - 10:00 PM', label: '9:00 PM - 10:00 PM', shift: 'Late Evening' },
    { value: '10:00 PM - 11:00 PM', label: '10:00 PM - 11:00 PM', shift: 'Night Dining' }
];

const RestaurantDetails = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useCustomerAuth();
    const { cartItems, addToCart, removeFromCart, clearCart, cartTotal, cartCount, wishlist, toggleWishlist, setIsWishlistOpen } = useCart();

    const [customerCoords, setCustomerCoords] = useState(() => getSavedCoordinates());
    const [customerLocation, setCustomerLocation] = useState(() => getSavedLocation() || '');
    const [detectingGps, setDetectingGps] = useState(false);

    const [restaurant, setRestaurant] = useState(() => {
        try {
            const cached = sessionStorage.getItem(`restosys_rest_${id}`);
            return cached ? JSON.parse(cached) : null;
        } catch { return null; }
    });
    const [branches, setBranches] = useState(() => {
        try {
            const cached = sessionStorage.getItem(`restosys_branches_${id}`);
            return cached ? JSON.parse(cached) : [];
        } catch { return []; }
    });
    const [menu, setMenu] = useState(() => {
        try {
            const cached = sessionStorage.getItem(`restosys_menu_${id}`);
            return cached ? JSON.parse(cached) : [];
        } catch { return []; }
    });
    const [selectedBranch, setSelectedBranch] = useState(null);
    const [loading, setLoading] = useState(() => {
        try {
            return !sessionStorage.getItem(`restosys_rest_${id}`);
        } catch { return true; }
    });
    const [selectedDish, setSelectedDish] = useState(null);

    const [bookingDate, setBookingDate] = useState(() => new Date().toISOString().split('T')[0]);
    const [bookingTime, setBookingTime] = useState('12:00 PM - 1:00 PM');
    const [bookingGuests, setBookingGuests] = useState('2');
    const [bookingSeating, setBookingSeating] = useState('Middle / Central Dining');
    const [bookingSuccess, setBookingSuccess] = useState(false);
    const [bookingLoading, setBookingLoading] = useState(false);
    const [policyAccepted, setPolicyAccepted] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState('UPI');
    const [bookedSlots, setBookedSlots] = useState([]);
    const [checkingSlots, setCheckingSlots] = useState(false);

    // Fetch existing booked slots for this date to prevent double-booking
    useEffect(() => {
        const fetchBooked = async () => {
            const targetId = restaurant?._id || id;
            if (!targetId || !bookingDate) return;
            try {
                setCheckingSlots(true);
                const res = await api.get(`/reservations/booked-slots?restaurantId=${targetId}&date=${bookingDate}`);
                const slots = Array.isArray(res.data?.bookedSlots) ? res.data.bookedSlots : [];
                setBookedSlots(slots);
            } catch (_) {
                setBookedSlots([]);
            } finally {
                setCheckingSlots(false);
            }
        };
        fetchBooked();
    }, [restaurant?._id, id, bookingDate]);

    const isSlotBooked = (slotValue) => {
        return bookedSlots.some(b => 
            b.timeSlot === slotValue && 
            (!bookingSeating || !b.seatingSetup || b.seatingSetup.toLowerCase() === bookingSeating.toLowerCase())
        );
    };

    // Check if table reservations are allowed by admin for this restaurant
    const isTableBookingAvailable = restaurant
        ? (restaurant.features?.tableReservations !== false &&
           restaurant.posConfig?.tablesEnabled !== false &&
           restaurant.modules?.reservations !== false)
        : true;

    const disclaimerText = restaurant?.restaurantConfig?.reservationPolicy || 
        "If you don't arrive within your reserved time slot, restaurant offers and discounts will not be allowed for extra timing or delayed seating.";

    const bookingFee = restaurant?.restaurantConfig?.reservationFee !== undefined
        ? Number(restaurant?.restaurantConfig?.reservationFee)
        : 99;

    const handleBookTable = async (e) => {
        if (e && e.preventDefault) e.preventDefault();
        if (e && e.stopPropagation) e.stopPropagation();

        if (!isTableBookingAvailable) {
            toast.error('Table reservations are currently not available for this restaurant.');
            return;
        }
        if (!bookingDate) {
            toast.error('Please select a reservation date.');
            return;
        }
        if (!bookingTime) {
            toast.error('Please select an hourly dining slot.');
            return;
        }
        if (isSlotBooked(bookingTime)) {
            toast.error(`The slot ${bookingTime} is already booked by another guest for ${bookingSeating}. Please select another time slot.`);
            return;
        }
        if (!policyAccepted) {
            toast.error('Please accept the arrival timing policy checkbox to proceed.');
            return;
        }

        setBookingLoading(true);

        let formattedTime = bookingTime;
        let formattedDate = bookingDate;
        try {
            const d = new Date(bookingDate + 'T00:00:00');
            formattedDate = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        } catch (err) { }

        const targetRestaurantId = restaurant?._id || id;
        const targetBranchId = selectedBranch || (branches?.[0]?._id || (typeof branches?.[0] === 'string' ? branches[0] : undefined));

        const reservationPayload = {
            restaurant: targetRestaurantId,
            restaurantName: restaurant?.name || 'Restaurant',
            branch: targetBranchId,
            guestName: user?.name || 'Guest',
            guestPhone: user?.phoneNumber || user?.phone || '9876543210',
            guestEmail: user?.email || '',
            date: bookingDate,
            timeSlot: formattedTime,
            guestCount: parseInt(bookingGuests) || 2,
            seatingSetup: bookingSeating,
            policyAccepted: true,
            paymentStatus: 'Paid',
            paymentMethod: paymentMethod || 'UPI',
            paymentAmount: bookingFee
        };

        try {
            // Persist to backend MongoDB database so Admin & Manager dashboards immediately see it
            const res = await api.post('/reservations', reservationPayload);

            const newRes = {
                id: res?.data?._id ? ('RES-' + res.data._id.toString().slice(-6).toUpperCase()) : ('RES-' + Date.now().toString().slice(-6)),
                date: formattedDate,
                time: formattedTime,
                guests: parseInt(bookingGuests) || 2,
                type: bookingSeating,
                seatingSetup: bookingSeating,
                status: 'Confirmed',
                paymentStatus: 'Paid',
                paymentAmount: bookingFee,
                paymentMethod: paymentMethod,
                statusColor: 'bg-green-50 text-green-700 border-green-100',
                restaurantName: restaurant?.name || 'Restaurant'
            };

            const existing = JSON.parse(localStorage.getItem('customerReservations') || '[]');
            localStorage.setItem('customerReservations', JSON.stringify([newRes, ...existing]));
            setBookingSuccess(true);
            toast.success(`Table booked for ${bookingSeating}! ₹${bookingFee} deposit confirmed.`);
        } catch (err) {
            console.error('Table booking error:', err);
            const errMsg = err?.response?.data?.message || err?.message || 'Failed to complete reservation. Please try again.';
            toast.error(errMsg);
        } finally {
            setBookingLoading(false);
        }
    };

    useEffect(() => {
        const capTimer = setTimeout(() => setLoading(false), 1500);
        const fetchDetails = async () => {
            try {
                // Fetch restaurant profile, branches, and menu in parallel
                const [restRes, branchRes, menuRes] = await Promise.all([
                    api.get(`/restaurants/${id}`).catch(() =>
                        api.get('/restaurants').then(res => ({
                            data: Array.isArray(res.data) ? res.data.find(r => String(r._id) === String(id)) : null
                        })).catch(() => ({ data: null }))
                    ),
                    api.get(`/restaurants/${id}/branches`).catch(() => ({ data: [] })),
                    api.get(`/menu?restaurantId=${id}`).catch(() => ({ data: [] }))
                ]);

                const fetchedRest = restRes?.data || null;

                // Check if restaurant is inactive, suspended, or soft-deleted
                const isInactiveStatus = fetchedRest?.status && fetchedRest.status.toLowerCase() === 'inactive';
                const isSoftDeleted = fetchedRest?.isDeleted === true;
                const isExplicitlyDisabled = fetchedRest?.isActive === false;
                const isRejected = fetchedRest?.approvalStatus === 'Rejected';

                if (!fetchedRest || isSoftDeleted || isInactiveStatus || isExplicitlyDisabled || isRejected) {
                    setRestaurant(null);
                    // Clean up cart if it holds items for this unavailable restaurant (synced with CartContext)
                    const hasMatchingItems = cartItems.some(item => {
                        const rId = typeof item.restaurantId === 'object' ? item.restaurantId?._id : (item.restaurantId || item.restaurant);
                        return String(rId) === String(id);
                    });
                    if (hasMatchingItems) clearCart();
                    setLoading(false);
                    return;
                }

                setRestaurant(fetchedRest);

                const branchList = Array.isArray(branchRes?.data) ? branchRes.data : [];
                setBranches(branchList);
                if (branchList.length > 0) {
                    setSelectedBranch(branchList[0]._id);
                }

                const rawMenu = Array.isArray(menuRes?.data) ? menuRes.data : [];
                const restaurantMenu = rawMenu.filter(m => {
                    const rId = typeof m.restaurantId === 'object' ? (m.restaurantId?._id || m.restaurantId?.id) : m.restaurantId;
                    return !rId || String(rId) === String(id);
                });
                setMenu(restaurantMenu);

                try {
                    sessionStorage.setItem(`restosys_rest_${id}`, JSON.stringify(fetchedRest));
                    sessionStorage.setItem(`restosys_branches_${id}`, JSON.stringify(branchList));
                    sessionStorage.setItem(`restosys_menu_${id}`, JSON.stringify(restaurantMenu));
                } catch { }
            } catch (error) {
                console.error("Failed to load restaurant details", error);
                setRestaurant(null);
            } finally {
                clearTimeout(capTimer);
                setLoading(false);
            }
        };
        fetchDetails();
        return () => clearTimeout(capTimer);
    }, [id]);

    // Synchronize customer GPS location when updated across tabs/modals
    useEffect(() => {
        const handleLocUpdate = (e) => {
            if (e.detail?.location) setCustomerLocation(e.detail.location);
            if (e.detail?.coordinates) {
                setCustomerCoords(e.detail.coordinates);
            } else {
                setCustomerCoords(getSavedCoordinates());
            }
        };
        window.addEventListener(EVENT_LOCATION_UPDATED, handleLocUpdate);
        return () => window.removeEventListener(EVENT_LOCATION_UPDATED, handleLocUpdate);
    }, []);

    const handleDetectGps = async () => {
        setDetectingGps(true);
        try {
            const res = await requestBrowserGpsLocation();
            if (res?.coordinates) {
                setCustomerCoords(res.coordinates);
                toast.success('GPS location detected successfully!');
            } else {
                toast.error('Unable to retrieve GPS coordinates. Please enable location services in your browser.');
            }
        } catch (err) {
            toast.error('GPS location request failed.');
        } finally {
            setDetectingGps(false);
        }
    };

    const getItemQuantity = (itemId) => {
        const item = cartItems.find((i) => (i.id || i._id) === itemId);
        return item ? (item.quantity || item.qty || 0) : 0;
    };

    // Calculate delivery radius & distance to customer GPS
    const deliverySettings = restaurant?.deliverySettings || { enabled: true, radius: 5, freeRadius: 2, baseFee: 30, perKmCharge: 10 };
    const deliveryRadius = deliverySettings.radius || 5;
    const restLat = deliverySettings.location?.latitude || restaurant?.branches?.[0]?.location?.latitude || null;
    const restLon = deliverySettings.location?.longitude || restaurant?.branches?.[0]?.location?.longitude || null;

    const distanceKm = (customerCoords?.latitude && customerCoords?.longitude && restLat && restLon)
        ? calculateDistanceKm(customerCoords.latitude, customerCoords.longitude, restLat, restLon)
        : null;

    const isWithinRadius = distanceKm !== null ? distanceKm <= deliveryRadius : null;
    const isHomeDeliveryEnabled = deliverySettings.enabled !== false && restaurant?.restaurantConfig?.orderKitchen?.homeDelivery !== false;

    const handleCheckout = () => {
        const storedCustomer = localStorage.getItem('restosys_customer_user');
        if (!storedCustomer) {
            toast.error('Please sign in or create an account to place your order.');
            navigate('/customer/login', { state: { from: { pathname: '/checkout', state: { restaurantId: id, branchId: selectedBranch, isWithinRadius, distanceKm } } } });
            return;
        }
        navigate('/checkout', { state: { restaurantId: id, branchId: selectedBranch, isWithinRadius, distanceKm } });
    };

    if (loading) return <div className="flex items-center justify-center min-h-screen bg-gray-50 dark:bg-slate-950"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-red-600"></div></div>;

    if (!restaurant) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50 dark:bg-slate-950 px-4 text-center">
                <div className="w-20 h-20 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-3xl flex items-center justify-center text-amber-600 mb-6 shadow-sm">
                    <Store size={36} />
                </div>
                <h2 className="text-2xl font-black text-gray-900 dark:text-white mb-2">Restaurant Currently Unavailable</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md mb-8">
                    This restaurant is currently hidden, inactive, or not accepting online orders at this time. Please check back later or explore other nearby restaurants.
                </p>
                <Link
                    to="/explore"
                    className="inline-flex items-center gap-2 px-6 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-2xl shadow-lg shadow-red-600/20 transition-all text-sm"
                >
                    <ArrowLeft size={16} /> Explore Other Restaurants
                </Link>
            </div>
        );
    }

    const categories = [...new Set(menu.map(item => item.category))];

    return (
        <div className="bg-gray-50 dark:bg-slate-950 min-h-screen pb-32 transition-colors">
            {/* Header Images / Clean Store Banner */}
            <div className="h-32 sm:h-52 md:h-64 w-full bg-gradient-to-r from-stone-900 via-neutral-900 to-orange-950 overflow-hidden relative flex items-center justify-center">
                {(() => {
                    const hasDedicatedBanner = (restaurant.bannerImage && restaurant.bannerImage !== restaurant.logo) ||
                        (restaurant.image && restaurant.image !== restaurant.logo);
                    const rawBanner = hasDedicatedBanner ? (restaurant.bannerImage || restaurant.image) : null;
                    if (rawBanner && typeof rawBanner === 'string') {
                        const apiBase = getApiUrl();
                        const origin = apiBase.startsWith('http') ? new URL(apiBase).origin : (typeof window !== 'undefined' ? window.location.origin : '');
                        const bannerSrc = (rawBanner.startsWith('http') || rawBanner.startsWith('data:'))
                            ? rawBanner
                            : `${origin}${rawBanner.startsWith('/') ? '' : '/'}${rawBanner}`;
                        return (
                            <img
                                src={bannerSrc}
                                alt={restaurant.name}
                                onError={(e) => { e.target.style.display = 'none'; }}
                                className="w-full h-full object-cover opacity-75"
                            />
                        );
                    }
                    return (
                        <div className="flex flex-col items-center justify-center text-white/40 space-y-1.5">
                            <div className="w-10 h-10 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/15 text-[#FF5A1F]">
                                <Store size={22} />
                            </div>
                            <span className="text-[11px] font-bold tracking-widest uppercase text-white/60">{restaurant.name}</span>
                        </div>
                    );
                })()}
            </div>

            {/* Restaurant Info Card - Full width & Balanced for Mobile & Desktop */}
            <div className="w-full max-w-7xl 2xl:max-w-[1600px] mx-auto px-3 sm:px-6 lg:px-8 -mt-8 sm:-mt-12 relative z-10">
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-5 shadow-sm border border-slate-100 dark:border-slate-800">
                    <div className="flex items-start justify-between gap-2.5 sm:gap-4">
                        <div className="flex items-start gap-2.5 sm:gap-4 min-w-0 text-left flex-1">
                            {/* Restaurant Logo */}
                            {restaurant.logo && (() => {
                                const apiBase = getApiUrl();
                                const origin = apiBase.startsWith('http') ? new URL(apiBase).origin : (typeof window !== 'undefined' ? window.location.origin : '');
                                const logoSrc = (restaurant.logo.startsWith('http') || restaurant.logo.startsWith('data:'))
                                    ? restaurant.logo
                                    : `${origin}${restaurant.logo.startsWith('/') ? '' : '/'}${restaurant.logo}`;
                                return (
                                    <div className="w-13 h-13 sm:w-16 sm:h-16 rounded-xl sm:rounded-2xl overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-800 shrink-0 shadow-sm flex items-center justify-center">
                                        <img
                                            src={logoSrc}
                                            alt={restaurant.name}
                                            onError={(e) => { e.target.parentElement.style.display = 'none'; }}
                                            className="w-full h-full object-cover"
                                        />
                                    </div>
                                );
                            })()}

                            <div className="space-y-0.5 sm:space-y-1 min-w-0 flex-1">
                                <h1 className="text-base sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight truncate leading-snug">
                                    {restaurant.name}
                                </h1>
                                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium truncate">
                                    {restaurant.cuisines || 'Multi-Cuisine • Fast Food • Beverages'}
                                </p>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5 text-[11px] sm:text-xs text-slate-600 dark:text-slate-300">
                                    <span className="inline-flex items-center gap-1 font-semibold text-[#FF5A1F] truncate">
                                        <MapPin size={11} className="shrink-0" />
                                        <span className="truncate">{restaurant.address || restaurant.city || 'Verified Outlet'}</span>
                                    </span>
                                    <span className="inline-flex items-center gap-1 font-medium text-slate-400 shrink-0">
                                        <Clock size={11} className="shrink-0" />
                                        <span>Open Now</span>
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Dining Rating Pill */}
                        <div className="shrink-0 flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/40 rounded-xl text-emerald-700 dark:text-emerald-400 font-black text-xs sm:text-sm shadow-2xs self-start">
                            {restaurant.rating ? (
                                <>
                                    <span>{restaurant.rating}</span>
                                    <Star size={12} className="fill-emerald-600 text-emerald-600 dark:fill-emerald-400 dark:text-emerald-400" />
                                </>
                            ) : (
                                <span className="text-[11px] font-bold">No reviews yet</span>
                            )}
                        </div>
                    </div>

                    {/* Showcase Image Gallery Preview */}
                    {Array.isArray(restaurant.showcaseImages) && restaurant.showcaseImages.length > 0 && (
                        <div className="mt-4 pt-3.5 border-t border-gray-100 dark:border-slate-800">
                            <span className="text-[11px] font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wider block mb-2 text-left">
                                Outlet Showcase &amp; Ambiance
                            </span>
                            <div className="flex items-center gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                                {restaurant.showcaseImages.map((imgUrl, i) => {
                                    const apiBase = getApiUrl();
                                    const origin = apiBase.startsWith('http') ? new URL(apiBase).origin : (typeof window !== 'undefined' ? window.location.origin : '');
                                    const src = (imgUrl.startsWith('http') || imgUrl.startsWith('data:'))
                                        ? imgUrl
                                        : `${origin}${imgUrl.startsWith('/') ? '' : '/'}${imgUrl}`;
                                    return (
                                        <div key={i} className="relative w-20 h-14 sm:w-24 sm:h-16 shrink-0 rounded-lg overflow-hidden border border-gray-200 dark:border-slate-800 shadow-2xs">
                                            <img src={src} alt={`Showcase ${i + 1}`} onError={(e) => { e.currentTarget.parentElement.style.display = 'none'; }} className="w-full h-full object-cover hover:scale-105 transition-transform" />
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>

                {/* Delivery Radius & Customer GPS Distance Card */}
                <div className="mt-3 sm:mt-4 bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded-xl sm:rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 text-left">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-gray-100 dark:border-slate-800">
                        <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-orange-50 dark:bg-orange-950/40 text-[#FF5A1F] flex items-center justify-center shrink-0">
                                <Truck size={17} />
                            </div>
                            <div>
                                <h3 className="font-bold text-gray-900 dark:text-white text-xs sm:text-sm">
                                    Fixed Delivery Radius: <span className="text-[#FF5A1F]">{deliveryRadius} km</span>
                                </h3>
                                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                    Home delivery accepted within {deliveryRadius} km of this outlet
                                </p>
                            </div>
                        </div>

                        {/* Customer Delivery Radius Pill */}
                        <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800">
                                <Truck size={13} />
                                <span>Home Delivery: Within {deliveryRadius} km</span>
                            </span>
                        </div>
                    </div>

                    {/* Delivery Availability Status Notice */}
                    <div className="pt-2.5">
                        {!isHomeDeliveryEnabled ? (
                            <div className="flex items-center gap-2 text-xs text-rose-600 dark:text-rose-400 font-medium bg-rose-50 dark:bg-rose-950/30 p-2.5 rounded-xl border border-rose-100 dark:border-rose-900/40">
                                <AlertCircle size={15} className="shrink-0" />
                                <span>Home Delivery is currently disabled by this restaurant. Self-Pickup and Dine-In are available.</span>
                            </div>
                        ) : isWithinRadius === true ? (
                            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 font-semibold bg-emerald-50 dark:bg-emerald-950/30 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/40">
                                <CheckCircle size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <span>🟢 Home Delivery is available for your location (Within the {deliveryRadius} km fixed delivery radius).</span>
                            </div>
                        ) : isWithinRadius === false ? (
                            <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300 font-medium bg-amber-50 dark:bg-amber-950/30 p-2.5 rounded-xl border border-amber-200 dark:border-amber-900/40">
                                <AlertCircle size={15} className="shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                                <div>
                                    <span className="font-bold block">Outside Delivery Radius (Limit: {deliveryRadius} km)</span>
                                    <span>This outlet's fixed delivery limit is {deliveryRadius} km. Home Delivery is unavailable for your address, but Self-Pickup and Dine-In orders are available!</span>
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-medium bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800">
                                <Info size={15} className="shrink-0 text-slate-400" />
                                <span>Home delivery is served within {deliveryRadius} km of this outlet.</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* Branch Selection - Compact */}
                <div className="mt-3 sm:mt-4 bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-xl sm:rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 text-left">
                    <div className="flex items-center justify-between mb-2.5">
                        <h3 className="font-bold text-gray-900 dark:text-white text-xs sm:text-sm flex items-center gap-1.5">
                            <MapPin size={15} className="text-[#FF5A1F]" />
                            <span>Select Pickup Branch</span>
                        </h3>
                        {branches.length > 0 && (
                            <span className="text-[11px] text-gray-400 dark:text-slate-500 font-medium">
                                {branches.length} available
                            </span>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {branches.map(branch => (
                            <button
                                key={branch._id}
                                onClick={() => setSelectedBranch(branch._id)}
                                className={`px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg sm:rounded-xl font-bold text-xs border transition-all cursor-pointer ${selectedBranch === branch._id
                                    ? 'border-[#FF5A1F] bg-orange-50/70 dark:bg-orange-950/40 text-[#FF5A1F] shadow-2xs'
                                    : 'border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-gray-700 dark:text-slate-300 hover:border-orange-200 hover:bg-orange-50/30'
                                    }`}
                            >
                                <span>{branch.name}</span>
                                {branch.address && (
                                    <span className="block text-[10px] opacity-75 font-normal mt-0.5">{branch.address}</span>
                                )}
                            </button>
                        ))}
                        {branches.length === 0 && (
                            <span className="text-xs text-gray-400 dark:text-slate-500 italic py-0.5">
                                Default counter pickup available.
                            </span>
                        )}
                    </div>
                </div>

                {/* Mobile Categories Quick Bar */}
                {categories.length > 0 && (
                    <div className="md:hidden mt-5 sm:mt-6 flex gap-2 overflow-x-auto py-2 -mx-1 px-1 scrollbar-none items-center">
                        {categories.map(cat => (
                            <a
                                href={`#category-${cat}`}
                                key={cat}
                                className="px-4 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl text-xs font-bold text-gray-700 dark:text-slate-300 hover:text-[#FF5A1F] hover:border-[#FF5A1F] transition-all whitespace-nowrap shadow-2xs shrink-0"
                            >
                                {cat}
                            </a>
                        ))}
                    </div>
                )}

                {/* Main Content: Menu Items FIRST, followed by Table Booking */}
                <div className="mt-8 flex flex-col lg:flex-row gap-8 items-start">
                    {/* Left Categories Sidebar (Desktop) */}
                    <div className="lg:w-56 shrink-0 hidden lg:block">
                        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border border-gray-100 dark:border-slate-800 sticky top-24 space-y-4">
                            <div className="flex items-center justify-between px-2">
                                <h3 className="font-bold text-gray-900 dark:text-white">Menu</h3>
                                <button
                                    type="button"
                                    onClick={() => setIsWishlistOpen(true)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/50 text-xs font-bold hover:bg-rose-100 transition-colors cursor-pointer"
                                    title="View Wishlist"
                                >
                                    <Heart size={12} className="fill-rose-500 text-rose-500" />
                                    <span>{wishlist?.length || 0}</span>
                                </button>
                            </div>
                            <div className="space-y-1 min-w-0 flex-1">
                                {categories.map(cat => (
                                    <a href={`#category-${cat}`} key={cat} className="block px-4 py-2.5 rounded-lg text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 hover:text-red-600 dark:hover:text-red-400 transition-colors font-medium text-sm">
                                        {cat}
                                    </a>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Menu Items (Appears First) */}
                    <div className="flex-1 w-full space-y-10 order-1">
                        <div className="flex items-center justify-between bg-white dark:bg-slate-900 rounded-2xl px-4 py-3 border border-gray-100 dark:border-slate-800 shadow-2xs">
                            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-gray-800 dark:text-white">
                                <ShoppingBag size={16} className="text-[#FF5A1F]" />
                                <span>Restaurant Menu ({menu.length} Dishes)</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsWishlistOpen(true)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/50 text-xs font-extrabold transition-colors cursor-pointer"
                            >
                                <Heart size={14} className={wishlist?.length > 0 ? 'fill-rose-500 text-rose-500' : ''} />
                                <span>Wishlist ({wishlist?.length || 0})</span>
                            </button>
                        </div>

                        {categories.map(category => (
                            <div key={category} id={`category-${category}`} className="scroll-mt-24">
                                <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white mb-4">{category}</h2>
                                <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-800 overflow-hidden divide-y divide-gray-50 dark:divide-slate-800">
                                    {menu.filter(item => item.category === category).map(item => {
                                        const isFav = wishlist?.some(w => (w._id || w.id) === (item._id || item.id));
                                        return (
                                            <div
                                                key={item._id}
                                                onClick={() => setSelectedDish({ ...item, restaurantName: restaurant?.name })}
                                                className="p-4 sm:p-6 flex gap-4 sm:gap-6 hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors group rounded-2xl cursor-pointer"
                                            >
                                                <div className="flex-1">
                                                    <div className="flex items-start justify-between gap-2 mb-1">
                                                        <h3 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white group-hover:text-red-600 dark:group-hover:text-red-400 transition-colors">{item.name}</h3>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                toggleWishlist(item);
                                                                toast.success(isFav ? `${item.name} removed from wishlist` : `${item.name} added to wishlist!`);
                                                            }}
                                                            className={`p-1.5 rounded-full border transition-all cursor-pointer shrink-0 ${isFav
                                                                ? 'bg-rose-50 border-rose-200 text-rose-600 dark:bg-rose-950/40 dark:border-rose-800'
                                                                : 'bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-400 hover:text-rose-500 hover:border-rose-200'
                                                                }`}
                                                            title={isFav ? 'Remove from Wishlist' : 'Add to Wishlist'}
                                                            aria-label="Toggle Wishlist"
                                                        >
                                                            <Heart size={15} className={isFav ? 'fill-rose-500 text-rose-500' : ''} />
                                                        </button>
                                                    </div>
                                                    <div className="font-extrabold text-red-600 dark:text-red-400 mb-1.5">₹{item.price}</div>
                                                    <p className="text-gray-500 dark:text-slate-400 text-xs sm:text-sm leading-relaxed line-clamp-2">{item.description}</p>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => { e.stopPropagation(); setSelectedDish({ ...item, restaurantName: restaurant?.name }); }}
                                                        className="mt-3 px-4 py-1.5 bg-orange-600 hover:bg-orange-700 text-white font-extrabold text-xs rounded-xl shadow-sm transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                                                    >
                                                        <Plus size={14} /> Add
                                                    </button>
                                                </div>
                                                {item.image && item.image.trim() !== '' && !item.image.includes('unsplash.com') && !item.image.includes('placeholder') && (
                                                    <div className="w-24 h-24 sm:w-32 sm:h-32 shrink-0 relative overflow-hidden rounded-xl bg-gray-100 dark:bg-slate-800">
                                                        <img
                                                            src={item.image}
                                                            alt={item.name}
                                                            className="w-full h-full object-cover rounded-xl shadow-sm group-hover:scale-105 transition-transform duration-300"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                        {menu.length === 0 && <div className="text-center text-gray-500 dark:text-slate-400 py-10 bg-white dark:bg-slate-900 rounded-2xl border border-gray-100 dark:border-slate-800">Menu not available for this restaurant.</div>}
                    </div>

                    {/* Table Booking Column (Positioned after the menu items) */}
                    <div className="w-full lg:w-80 shrink-0 order-2">
                        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-slate-800 sticky top-24">
                            <h3 className="font-bold text-gray-900 dark:text-white text-lg mb-4 flex items-center gap-2">
                                <Clock size={20} className="text-red-500" /> Book a Table
                            </h3>
                            {bookingSuccess ? (
                                <div className="text-center py-6 animate-in zoom-in duration-300">
                                    <div className="w-16 h-16 bg-green-100 dark:bg-green-950/60 rounded-full flex items-center justify-center mx-auto mb-4">
                                        <CheckCircle size={32} className="text-green-600 dark:text-green-400" />
                                    </div>
                                    <h4 className="font-bold text-gray-900 dark:text-white mb-1">Table Confirmed!</h4>
                                    <p className="text-xs text-gray-500 dark:text-slate-400 mb-2">Your dining table is reserved in the system.</p>
                                    <div className="bg-emerald-50 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 font-bold mb-5">
                                        ✓ ₹{bookingFee} Deposit Paid via {paymentMethod} (Adjustable in Bill)
                                    </div>
                                    <div className="flex flex-col gap-3">
                                        <Link
                                            to="/profile/reservations"
                                            className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-2.5 rounded-xl text-sm transition-all shadow-md active:scale-95 flex items-center justify-center gap-1"
                                        >
                                            View Details
                                        </Link>
                                        <button
                                            onClick={() => setBookingSuccess(false)}
                                            className="text-xs text-gray-500 dark:text-slate-400 hover:text-red-500 font-bold transition-colors"
                                        >
                                            Book Another Table
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <form onSubmit={handleBookTable} className="space-y-4 min-w-0 pr-1.5 flex-1">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 dark:text-slate-500 uppercase mb-1">Date</label>
                                        <input
                                            type="date"
                                            value={bookingDate}
                                            onChange={(e) => setBookingDate(e.target.value)}
                                            className="w-full px-3 py-2 border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-gray-900 dark:text-white rounded-xl outline-none focus:border-red-500 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1">
                                            <label className="block text-xs font-bold text-gray-400 dark:text-slate-500 uppercase">Hourly Time Slot *</label>
                                            {bookingTime && (
                                                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                                    isSlotBooked(bookingTime)
                                                        ? 'text-red-700 bg-red-100 dark:bg-red-950/80 border border-red-300'
                                                        : 'text-red-600 bg-red-50 dark:bg-red-950/60'
                                                }`}>
                                                    {bookingTime} {isSlotBooked(bookingTime) ? '(Booked)' : ''}
                                                </span>
                                            )}
                                        </div>
                                        <select
                                            value={bookingTime}
                                            onChange={(e) => {
                                                setBookingTime(e.target.value);
                                                setPolicyAccepted(false);
                                            }}
                                            className={`w-full px-3 py-2 border rounded-xl outline-none text-sm font-semibold cursor-pointer ${
                                                isSlotBooked(bookingTime)
                                                    ? 'border-red-400 bg-red-50/40 dark:bg-red-950/20 text-red-900 dark:text-red-200'
                                                    : 'border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-gray-900 dark:text-white focus:border-red-500'
                                            }`}
                                        >
                                            <option value="">Select hourly dining slot...</option>
                                            {HOURLY_TIME_SLOTS.map(s => {
                                                const booked = isSlotBooked(s.value);
                                                return (
                                                    <option 
                                                        key={s.value} 
                                                        value={s.value} 
                                                        disabled={booked}
                                                        className={booked ? 'text-gray-400 bg-gray-100 dark:bg-slate-800 italic' : ''}
                                                    >
                                                        {s.label} ({s.shift}){booked ? ' — ⚠️ ALREADY BOOKED' : ''}
                                                    </option>
                                                );
                                            })}
                                        </select>
                                        {bookingTime && isSlotBooked(bookingTime) && (
                                            <div className="mt-2 p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-bold flex items-center gap-2 animate-in fade-in">
                                                <AlertCircle size={15} className="shrink-0 text-red-600" />
                                                <span>This slot is already booked from another guest for {bookingSeating}. Please choose another time slot.</span>
                                            </div>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 dark:text-slate-500 uppercase mb-1">Guests</label>
                                        <select
                                            value={bookingGuests}
                                            onChange={(e) => setBookingGuests(e.target.value)}
                                            className="w-full px-3 py-2 border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-gray-900 dark:text-white rounded-xl outline-none focus:border-red-500 text-sm"
                                        >
                                            <option value="1">1 Guest</option>
                                            <option value="2">2 Guests</option>
                                            <option value="3">3 Guests</option>
                                            <option value="4">4 Guests</option>
                                            <option value="5">5 Guests</option>
                                            <option value="6">6 Guests</option>
                                            <option value="8">8 Guests</option>
                                            <option value="10">10 Guests</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 dark:text-slate-500 uppercase mb-1">Dining Setup & Seating</label>
                                        <select
                                            value={bookingSeating}
                                            onChange={(e) => setBookingSeating(e.target.value)}
                                            className="w-full px-3 py-2 border border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-gray-900 dark:text-white rounded-xl outline-none focus:border-red-500 text-sm font-semibold cursor-pointer"
                                        >
                                            <option value="Corner Table">🛋️ Corner Table (Quiet & Secluded)</option>
                                            <option value="Middle / Central Dining">🍽️ Middle / Central Dining (Main Hall)</option>
                                            <option value="Window Side Table">🪟 Window Side Table (Scenic View)</option>
                                            <option value="Private Booth / Alcove">🍷 Private Booth / Alcove (Family Dining)</option>
                                            <option value="Outdoor Patio / Terrace">🌿 Outdoor Patio / Terrace (Alfresco)</option>
                                            <option value="Bar & High-Top Counter">🍸 Bar & High-Top Counter (Casual)</option>
                                        </select>
                                    </div>

                                    {/* Policy Disclaimer Box (Revealed upon selecting hourly slot) */}
                                    {bookingTime && (
                                        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 space-y-2 animate-in fade-in duration-200">
                                            <div className="flex items-start gap-2">
                                                <ShieldAlert size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                                <div className="space-y-0.5 min-w-0">
                                                    <p className="text-[11px] font-black uppercase text-amber-900 dark:text-amber-200">
                                                        Arrival & Late Policy
                                                    </p>
                                                    <p className="text-xs text-amber-900 dark:text-amber-200 font-medium leading-relaxed">
                                                        "{disclaimerText}"
                                                    </p>
                                                </div>
                                            </div>
                                            <label className="flex items-start gap-2 pt-1 cursor-pointer select-none border-t border-amber-200/80 dark:border-amber-800/50">
                                                <input
                                                    type="checkbox"
                                                    checked={policyAccepted}
                                                    onChange={(e) => setPolicyAccepted(e.target.checked)}
                                                    className="mt-0.5 w-4 h-4 rounded border-amber-400 text-red-600 focus:ring-red-500 cursor-pointer shrink-0"
                                                />
                                                <span className="text-[11px] font-bold text-amber-950 dark:text-amber-100 leading-tight">
                                                    I agree that if I don't arrive within my reserved slot ({bookingTime}), restaurant offers will not be allowed for extra timing.
                                                </span>
                                            </label>
                                        </div>
                                    )}

                                    {/* Payment Option Gate (Revealed after ticking the checkbox) */}
                                    {bookingTime && policyAccepted && (
                                        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700/60 space-y-2.5 animate-in fade-in duration-300">
                                            <div className="flex items-center justify-between">
                                                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                                                    <CreditCard size={15} className="text-emerald-600 dark:text-emerald-400" />
                                                    <span>Table Deposit</span>
                                                </div>
                                                <div className="text-right">
                                                    <span className="text-base font-black text-emerald-700 dark:text-emerald-300">₹{bookingFee}</span>
                                                    <span className="block text-[9px] text-emerald-600/80 uppercase font-bold">100% Bill Deductible</span>
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setPaymentMethod('UPI')}
                                                    className={`p-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                                                        paymentMethod === 'UPI'
                                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                                                    }`}
                                                >
                                                    <QrCode size={14} /> UPI Instant
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setPaymentMethod('Card')}
                                                    className={`p-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                                                        paymentMethod === 'Card'
                                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                                                    }`}
                                                >
                                                    <CreditCard size={14} /> Card
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {!isTableBookingAvailable ? (
                                        <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 rounded-xl text-xs text-amber-800 dark:text-amber-300 font-medium">
                                            ⚠️ Table booking is currently disabled by admin for this restaurant.
                                        </div>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={handleBookTable}
                                            disabled={bookingLoading || !isTableBookingAvailable || (bookingTime && isSlotBooked(bookingTime))}
                                            className={`w-full font-bold py-3.5 rounded-xl transition-all shadow-md active:scale-95 text-sm flex items-center justify-center gap-2 cursor-pointer ${
                                                isSlotBooked(bookingTime)
                                                    ? 'bg-gray-400 dark:bg-slate-700 text-white cursor-not-allowed opacity-80'
                                                    : (!bookingTime || !policyAccepted)
                                                    ? 'bg-red-500/80 hover:bg-red-600 text-white'
                                                    : 'bg-red-600 hover:bg-red-700 text-white shadow-red-600/30'
                                            } ${bookingLoading ? 'opacity-80 cursor-wait' : ''}`}
                                        >
                                            {bookingLoading ? (
                                                <span className="flex items-center gap-2">
                                                    <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"></span>
                                                    <span>Verifying ₹{bookingFee} Deposit & Booking...</span>
                                                </span>
                                            ) : isSlotBooked(bookingTime) ? (
                                                <span>Slot Already Booked from Another Guest</span>
                                            ) : !bookingTime ? (
                                                <span>Select Time Slot to Book</span>
                                            ) : !policyAccepted ? (
                                                <span>Tick Policy Checkbox to Book</span>
                                            ) : (
                                                <span>Pay ₹{bookingFee} & Book {bookingSeating}</span>
                                            )}
                                        </button>
                                    )}
                                </form>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Sticky Cart Banner */}
            {cartItems.length > 0 && (
                <div className="fixed bottom-0 left-0 right-0 bg-white dark:bg-slate-900 border-t border-gray-200 dark:border-slate-800 p-4 shadow-[0_-10px_40px_rgba(0,0,0,0.1)] z-50">
                    <div className="max-w-7xl 2xl:max-w-[1600px] mx-auto flex items-center justify-between">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 bg-red-100 dark:bg-red-950/60 rounded-xl flex items-center justify-center text-red-600 dark:text-red-400 relative">
                                <ShoppingBag size={24} />
                                <span className="absolute -top-2 -right-2 w-6 h-6 bg-gray-900 dark:bg-white text-white dark:text-gray-900 rounded-full text-xs font-bold flex items-center justify-center shadow-sm">
                                    {cartCount}
                                </span>
                            </div>
                            <div>
                                <p className="text-sm text-gray-500 dark:text-slate-400 font-medium">Subtotal</p>
                                <p className="font-bold text-xl text-gray-900 dark:text-white">₹{cartTotal.toFixed(2)}</p>
                            </div>
                        </div>
                        <button
                            onClick={handleCheckout}
                            disabled={branches.length > 0 && !selectedBranch}
                            className={`px-8 py-3.5 font-bold rounded-xl transition-all shadow-lg flex items-center gap-2 ${(branches.length === 0 || selectedBranch)
                                ? 'bg-red-600 hover:bg-red-700 text-white shadow-red-600/30'
                                : 'bg-gray-300 dark:bg-slate-800 text-gray-500 dark:text-slate-500 cursor-not-allowed'
                                }`}
                        >
                            Continue to Checkout
                        </button>
                    </div>
                </div>
            )}

            <DishDetailModal
                dish={selectedDish}
                isOpen={Boolean(selectedDish)}
                onClose={() => setSelectedDish(null)}
                onAddToCart={(d, qty) => {
                    addToCart(d, qty);
                    toast.success(`${qty > 1 ? `${qty}x ` : ''}${d.name} added to cart!`);
                }}
                isWishlisted={Boolean(selectedDish && wishlist?.some(w => (w._id || w.id) === (selectedDish._id || selectedDish.id)))}
                onToggleWishlist={(d) => {
                    const isFavNow = wishlist?.some(w => (w._id || w.id) === (d._id || d.id));
                    toggleWishlist(d);
                    toast.success(isFavNow ? `${d.name} removed from wishlist` : `${d.name} added to wishlist!`);
                }}
            />
        </div>
    );
};

export default RestaurantDetails;
