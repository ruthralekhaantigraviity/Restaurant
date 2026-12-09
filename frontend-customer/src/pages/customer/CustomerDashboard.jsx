import { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';
import {
    LayoutGrid, BookOpen, ShoppingBag,
    Calendar, Heart, MessageSquare, Settings,
    Crown, Sparkles, Plus, Trash2,
    ChevronRight, LogOut, Wallet, Star, ShieldAlert,
    MapPin, Phone, Lock, Clock, Gift, User,
    Bike, Store, BellRing, Menu, X, ChevronDown, ChevronUp,
    Camera, Edit2, Eye, EyeOff, ArrowLeft, CreditCard, Check, Mail
} from 'lucide-react';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import defaultApi, { getApiUrl, PROD_API_URL } from '../../utils/axiosInstance';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import CustomerNavDrawer, { CUSTOMER_DASHBOARD_TABS } from '../../components/CustomerNavDrawer';
import { useCart } from '../../context/CartContext';
import { getItemImage } from '../../utils/imageHelper';
import toast from 'react-hot-toast';
import { ThemeSettingCard } from '../../components/ThemeToggle';
import LocationPickerModal from '../../components/LocationPickerModal';
import DishDetailModal from '../../components/DishDetailModal';
import { getSavedLocation, saveUserLocation, detectUserLocation, filterRestaurantsForLocation, matchesRestaurantLocation, EVENT_LOCATION_UPDATED } from '../../utils/locationHelper';
import { Navigation, Loader2 } from 'lucide-react';
import { getOrderReadyTimeInfo } from '../../utils/orderReadyHelper';
import PasswordStrengthMeter, { isStrongPassword } from '../../components/PasswordStrengthMeter';

const CustomerDashboard = () => {
    const { user, logout, api, updateUser, refreshProfile } = useCustomerAuth();

    // Safely get Cart context values with fallbacks
    const cartContext = useCart() || {};
    const wishlist = cartContext.wishlist || [];
    const addToCart = cartContext.addToCart || (() => { });
    const toggleWishlist = cartContext.toggleWishlist || (() => { });

    // Core states
    const [activeTab, setActiveTab] = useState(() => {
        try {
            const t = new URLSearchParams(window.location.search).get('tab');
            return t || 'profile';
        } catch { return 'profile'; }
    });
    const [isNavDrawerOpen, setIsNavDrawerOpen] = useState(false);
    const [orders, setOrders] = useState(() => {
        try {
            const cached = sessionStorage.getItem('restosys_cust_orders_cache');
            return cached ? JSON.parse(cached) : [];
        } catch { return []; }
    });
    const [loadingOrders, setLoadingOrders] = useState(() => {
        try {
            const cached = sessionStorage.getItem('restosys_cust_orders_cache');
            return !(cached && JSON.parse(cached)?.length >= 0);
        } catch { return true; }
    });
    const [reservations, setReservations] = useState([]);
    const [selectedCategory, setSelectedCategory] = useState('All');
    const [registeredRestaurants, setRegisteredRestaurants] = useState(() => {
        try {
            const cached = sessionStorage.getItem('restosys_reg_rests_cache');
            const parsed = cached ? JSON.parse(cached) : [];
            return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
        } catch { return []; }
    });
    const [selectedRestaurantFilter, setSelectedRestaurantFilter] = useState('All');
    const [userLocation, setUserLocation] = useState(() => getSavedLocation() || '');
    const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
    const [selectedDish, setSelectedDish] = useState(null);
    const [isDetectingLocation, setIsDetectingLocation] = useState(false);
    const [showOnlyLocalOutlets, setShowOnlyLocalOutlets] = useState(true);
    const [outletSearchFilter, setOutletSearchFilter] = useState('');
    const [isSidebarOpen, setIsSidebarOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));

// Add Funds Modal States
const [isAddFundsOpen, setIsAddFundsOpen] = useState(false);
const [addFundsAmount, setAddFundsAmount] = useState('500');

// Wallet State
const [walletBalance, setWalletBalance] = useState(() => {
    try {
        return parseFloat(localStorage.getItem('customerWalletBalance') || '0.00');
    } catch (e) {
        return 0.00;
    }
});

const [walletTransactions, setWalletTransactions] = useState(() => {
    try {
        return JSON.parse(localStorage.getItem('customerWalletTransactions') || '[]');
    } catch (e) {
        return [];
    }
});

// Reservations Form State
const [resDate, setResDate] = useState('');
const [resTime, setResTime] = useState('19:00');
const [resGuests, setResGuests] = useState('2');
const [resType, setResType] = useState('Dine In');

// Feedback Form State
const [feedbackSubject, setFeedbackSubject] = useState('');
const [feedbackMessage, setFeedbackMessage] = useState('');
const [feedbackType, setFeedbackType] = useState('Feedback');
const [feedbackRestaurantId, setFeedbackRestaurantId] = useState('');
const [submittingFeedback, setSubmittingFeedback] = useState(false);
const [myInquiries, setMyInquiries] = useState([]);
const [loadingInquiries, setLoadingInquiries] = useState(false);

// Customer Review (Landing Page Testimonials) State
const [reviewRating, setReviewRating] = useState(5);
const [reviewText, setReviewText] = useState('');
const [submittingReview, setSubmittingReview] = useState(false);
const [myReviews, setMyReviews] = useState([]);
const [loadingMyReviews, setLoadingMyReviews] = useState(false);

// Profile Form State
const [profileName, setProfileName] = useState(user?.name || '');
const [profilePhone, setProfilePhone] = useState(user?.phoneNumber || user?.phone || '');
const [profileAddress, setProfileAddress] = useState(user?.address || '');
const [currentPassword, setCurrentPassword] = useState('');
const [newPassword, setNewPassword] = useState('');
const [confirmNewPassword, setConfirmNewPassword] = useState('');
const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
const [uploadingPhoto, setUploadingPhoto] = useState(false);
const profilePhotoInputRef = useRef(null);

const handleProfilePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isImageFile = (file.type && file.type.startsWith('image/')) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name || '');
    if (!isImageFile) {
        toast.error('Please select a valid image file (JPG, PNG, WebP, or GIF).');
        e.target.value = '';
        return;
    }
    if (file.size > 10 * 1024 * 1024) {
        toast.error('Profile photo must be under 10 MB.');
        e.target.value = '';
        return;
    }
    setUploadingPhoto(true);
    try {
        const rawDataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read image'));
            reader.readAsDataURL(file);
        });

        // Compress/resize image to max 400x400 JPEG so uploads are fast and never exceed storage limits
        const compressedDataUrl = await new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                try {
                    const maxDim = 400;
                    let { width, height } = img;
                    if (width > maxDim || height > maxDim) {
                        if (width >= height) {
                            height = Math.round((height * maxDim) / width);
                            width = maxDim;
                        } else {
                            width = Math.round((width * maxDim) / height);
                            height = maxDim;
                        }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = width || maxDim;
                    canvas.height = height || maxDim;
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                        resolve(canvas.toDataURL('image/jpeg', 0.85));
                        return;
                    }
                } catch (_) { }
                resolve(rawDataUrl);
            };
            img.onerror = () => resolve(rawDataUrl);
            img.src = rawDataUrl;
        });

        const client = api || defaultApi;
        const { data } = await client.put('/users/profile', { profileImage: compressedDataUrl });
        if (typeof updateUser === 'function') {
            updateUser({ ...(data || {}), profileImage: data?.profileImage || compressedDataUrl });
        }
        toast.success('Profile photo updated!');
    } catch (err) {
        toast.error(err?.response?.data?.message || 'Failed to upload profile photo.');
    } finally {
        setUploadingPhoto(false);
        e.target.value = '';
    }
};
const [isAddressesModalOpen, setIsAddressesModalOpen] = useState(false);
const [isPaymentMethodsModalOpen, setIsPaymentMethodsModalOpen] = useState(false);
const [recentlyViewed, setRecentlyViewed] = useState(() => {
    try {
        const stored = localStorage.getItem('restosys_recently_viewed');
        return stored ? JSON.parse(stored) : [];
    } catch {
        return [];
    }
});

// Sync profile & wallet fields when user object loads or refreshes from DB
useEffect(() => {
    if (user) {
        if (user.name) setProfileName(user.name);
        const resolvedPhone = user.phoneNumber || user.phone;
        if (resolvedPhone !== undefined) setProfilePhone(resolvedPhone);
        if (user.address !== undefined) setProfileAddress(user.address);
        if (user.walletBalance !== undefined) setWalletBalance(Number(user.walletBalance) || 0);
        if (Array.isArray(user.walletTransactions)) setWalletTransactions(user.walletTransactions);
    }
}, [user]);

useEffect(() => {
    if (typeof refreshProfile === 'function') {
        refreshProfile().then((fresh) => {
            if (fresh) {
                if (fresh.name) setProfileName(fresh.name);
                const resolvedPhone = fresh.phoneNumber || fresh.phone;
                if (resolvedPhone !== undefined) setProfilePhone(resolvedPhone);
                if (fresh.address !== undefined) setProfileAddress(fresh.address);
                if (fresh.walletBalance !== undefined) setWalletBalance(Number(fresh.walletBalance) || 0);
                if (Array.isArray(fresh.walletTransactions)) setWalletTransactions(fresh.walletTransactions);
            }
        });
    }
}, []);

// Synchronize location across dashboard and listen for updates
useEffect(() => {
    const saved = getSavedLocation();
    if (saved) {
        setUserLocation(saved);
    }

    const handleLocationUpdate = (e) => {
        if (e?.detail?.location !== undefined) {
            setUserLocation(e.detail.location);
        } else {
            setUserLocation(getSavedLocation());
        }
    };

    window.addEventListener(EVENT_LOCATION_UPDATED, handleLocationUpdate);
    window.addEventListener('storage', handleLocationUpdate);
    return () => {
        window.removeEventListener(EVENT_LOCATION_UPDATED, handleLocationUpdate);
        window.removeEventListener('storage', handleLocationUpdate);
    };
}, []);

// Filter restaurants for current location
const locationFilteredRestaurants = useMemo(() => {
    if (!userLocation) return registeredRestaurants;
    return registeredRestaurants.filter(r => matchesRestaurantLocation(r, userLocation));
}, [registeredRestaurants, userLocation]);

// Handle detecting GPS location for Saved Delivery Address modal
const handleDetectModalAddress = async () => {
    setIsDetectingLocation(true);
    const loadingToast = toast.loading('Detecting high-accuracy GPS location...');
    try {
        const res = await detectUserLocation();
        toast.dismiss(loadingToast);
        const detectedAddr = res.fullAddress || res.formattedLocation;
        if (res.success && detectedAddr) {
            setProfileAddress(detectedAddr);
            if (res.formattedLocation) setUserLocation(res.formattedLocation);
            toast.success('Delivery address populated from GPS!');
        } else {
            toast.error('Could not resolve a readable delivery address. Please enter it manually.');
        }
    } catch (err) {
        toast.dismiss(loadingToast);
        toast.error(err?.message || 'Unable to detect GPS location. Please enter your address manually.');
    } finally {
        setIsDetectingLocation(false);
    }
};
const handleDetectLocation = async () => {
    setIsDetectingLocation(true);
    const loadingToast = toast.loading('Detecting your GPS location...');
    try {
        const res = await detectUserLocation();
        toast.dismiss(loadingToast);
        if (res.success && res.formattedLocation) {
            setUserLocation(res.formattedLocation);
            toast.success(`Location set to ${res.formattedLocation}!`, { icon: '📍' });
        } else {
            setIsLocationPickerOpen(true);
            toast('Please select your city from the list', { icon: '📍' });
        }
    } catch (err) {
        toast.dismiss(loadingToast);
        setIsLocationPickerOpen(true);
    } finally {
        setIsDetectingLocation(false);
    }
};

const [liveMenuItems, setLiveMenuItems] = useState(() => {
    try {
        const cached = sessionStorage.getItem('restosys_live_menu_cache') || sessionStorage.getItem('foodnest_menu_cache');
        const parsed = cached ? JSON.parse(cached) : [];
        return Array.isArray(parsed) && parsed.length > 0 ? parsed : [];
    } catch { return []; }
});
const [loadingMenuItems, setLoadingMenuItems] = useState(() => {
    try {
        const cached = sessionStorage.getItem('restosys_live_menu_cache') || sessionStorage.getItem('foodnest_menu_cache');
        const parsed = cached ? JSON.parse(cached) : [];
        return !(Array.isArray(parsed) && parsed.length > 0);
    } catch { return true; }
});

useEffect(() => {
    let isMounted = true;
    const client = api || defaultApi;

    // Safety timeout so dashboard menu items never hang loading
    const safetyTimer = setTimeout(() => {
        if (isMounted) setLoadingMenuItems(false);
    }, 8000);

    const fetchRegisteredRestaurants = async () => {
        try {
            const { data } = await client.get('/restaurants');
            if (isMounted && Array.isArray(data)) {
                setRegisteredRestaurants(data);
                try { sessionStorage.setItem('restosys_reg_rests_cache', JSON.stringify(data)); } catch { }
            }
        } catch (err) {
            console.warn('Initial restaurants fetch notice:', err?.message || err);
        }
    };

    const fetchLiveMenu = async () => {
        setLoadingMenuItems(true);
        try {
            const { data } = await client.get('/menu');
            if (isMounted && Array.isArray(data)) {
                setLiveMenuItems(data);
                try {
                    sessionStorage.setItem('restosys_live_menu_cache', JSON.stringify(data));
                    sessionStorage.setItem('foodnest_menu_cache', JSON.stringify(data));
                } catch { }
            }
        } catch (err) {
            console.warn('Initial menu fetch notice:', err?.message || err);
        } finally {
            if (isMounted) setLoadingMenuItems(false);
        }
    };

        fetchRegisteredRestaurants();
        fetchLiveMenu();
        return () => {
            isMounted = false;
            clearTimeout(safetyTimer);
        };
    }, [api]);

    // Auto-retry against active database if initial fetch returned empty
    useEffect(() => {
        if (!loadingMenuItems && liveMenuItems.length === 0) {
            const client = api || defaultApi;
            const timer = setTimeout(() => {
                client.get('/menu', { timeout: 8000 })
                    .then(res => {
                        if (Array.isArray(res.data) && res.data.length > 0) setLiveMenuItems(res.data);
                    })
                    .catch(() => {});
            }, 1200);
            return () => clearTimeout(timer);
        }
    }, [loadingMenuItems, liveMenuItems.length, api]);

    useEffect(() => {
        if (registeredRestaurants.length === 0) {
            const client = api || defaultApi;
            const timer = setTimeout(() => {
                client.get('/restaurants', { timeout: 8000 })
                    .then(res => {
                        if (Array.isArray(res.data) && res.data.length > 0) setRegisteredRestaurants(res.data);
                    })
                    .catch(() => {});
            }, 1200);
            return () => clearTimeout(timer);
        }
    }, [registeredRestaurants.length, api]);

// Safe short ID helper
const getShortId = (id) => {
    if (!id || typeof id !== 'string') return '';
    return id.substring(id.length - 6).toUpperCase();
};

    // Fetch user orders on mount
    const fetchOrders = async () => {
        const capTimer = setTimeout(() => setLoadingOrders(false), 1500);
        const client = api || defaultApi;
        try {
            const { data } = await client.get('/orders/myorders');
            if (Array.isArray(data)) {
                setOrders(data);
                try { sessionStorage.setItem('restosys_cust_orders_cache', JSON.stringify(data.slice(0, 30))); } catch { }
            } else {
                setOrders([]);
            }
        } catch (error) {
            console.error("Failed to fetch customer orders", error);
            try {
                const cached = sessionStorage.getItem('restosys_cust_orders_cache');
                if (cached) setOrders(JSON.parse(cached));
            } catch (_) { }
        } finally {
            clearTimeout(capTimer);
            setLoadingOrders(false);
        }
    };

    // Live Offers State from Admin
    const [liveOffers, setLiveOffers] = useState([]);
    const [loadingOffers, setLoadingOffers] = useState(true);

    const fetchLiveOffers = async () => {
        const capTimer = setTimeout(() => setLoadingOffers(false), 1500);
        const client = api || defaultApi;
        try {
            const { data } = await client.get('/offers');
            if (Array.isArray(data)) {
                setLiveOffers(data.filter(o => o.isActive !== false));
            }
        } catch (err) {
            console.error("Failed to fetch live offers", err);
        } finally {
            clearTimeout(capTimer);
            setLoadingOffers(false);
        }
    };

    const fetchMyInquiries = async () => {
        const capTimer = setTimeout(() => setLoadingInquiries(false), 1500);
        setLoadingInquiries(true);
        const client = api || defaultApi;
        try {
            const { data } = await client.get('/inquiries/mine');
            if (Array.isArray(data)) {
                setMyInquiries(data);
            }
        } catch (err) {
            console.error("Failed to fetch customer inquiries", err);
        } finally {
            clearTimeout(capTimer);
            setLoadingInquiries(false);
        }
    };

useEffect(() => {
    if (api) {
        api.get('/users/profile')
            .then((res) => {
                if (res?.data && typeof updateUser === 'function') {
                    updateUser(res.data);
                }
            })
            .catch(() => { });
        fetchOrders();
        fetchLiveOffers();
        fetchMyInquiries();
        const interval = setInterval(() => {
            fetchOrders();
            fetchLiveOffers();
            fetchMyInquiries();
        }, 15000);
        return () => clearInterval(interval);
    }
}, [api]);

// Real-time WebSocket connection to receive instant order updates (bfcache & lifecycle resilient)
useEffect(() => {
    let isUnmounted = false;
    let reconnectTimer;
    let connectTimer;
    let ws = null;

    const cleanupWS = () => {
        clearTimeout(reconnectTimer);
        clearTimeout(connectTimer);
        if (ws) {
            ws.onmessage = null;
            ws.onerror = null;
            ws.onclose = null;
            if (ws.readyState === WebSocket.OPEN) {
                ws.onopen = null;
                try {
                    ws.close(1000, 'Normal closure');
                } catch (_) { }
            } else if (ws.readyState === WebSocket.CONNECTING) {
                const pendingWs = ws;
                pendingWs.onopen = () => {
                    try {
                        pendingWs.close(1000, 'Normal closure');
                    } catch (_) { }
                };
            } else {
                ws.onopen = null;
            }
            ws = null;
        }
    };

    const connectWS = () => {
        if (isUnmounted || document.visibilityState === 'hidden') return;
        cleanupWS();

        try {
            const baseURL = getApiUrl();
            const wsURL = baseURL.replace(/^http/, 'ws').replace(/\/api$/, '');
            if (!wsURL || wsURL.includes('vercel.app')) return;
            ws = new WebSocket(wsURL);

            ws.onopen = () => {
                const token = sessionStorage.getItem('customer_token') || localStorage.getItem('customer_token') || sessionStorage.getItem('token') || localStorage.getItem('token');
                if (ws && ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({
                        type: 'register',
                        role: 'customer',
                        token
                    }));
                }
            };

            ws.onmessage = (event) => {
                try {
                    const msg = JSON.parse(event.data);
                    if (['new_order', 'order_updated', 'ready_to_serve', 'order_status_updated', 'delivery_updated'].includes(msg.type)) {
                        fetchOrders();
                    }
                } catch (_) { }
            };

            ws.onerror = () => {
                // Swallow connection drops cleanly to prevent unhandled console errors
            };

            ws.onclose = () => {
                ws = null;
                if (!isUnmounted && document.visibilityState !== 'hidden') {
                    reconnectTimer = setTimeout(connectWS, 5000);
                }
            };
        } catch (_) { }
    };

    connectTimer = setTimeout(connectWS, 60);

    // Gracefully close WebSocket before page enters Back-Forward Cache (bfcache)
    const handlePageHide = () => {
        cleanupWS();
    };

    // Reconnect when page is restored from Back-Forward Cache
    const handlePageShow = (e) => {
        if (e.persisted || !ws || ws.readyState === WebSocket.CLOSED) {
            fetchOrders();
            connectTimer = setTimeout(connectWS, 60);
        }
    };

    // Pause connection when tab/window is hidden and resume when visible
    const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
            if (!ws || ws.readyState === WebSocket.CLOSED) {
                fetchOrders();
                connectTimer = setTimeout(connectWS, 60);
            }
        } else {
            cleanupWS();
        }
    };

    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
        isUnmounted = true;
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('pageshow', handlePageShow);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        cleanupWS();
    };
}, []);

// Load reservations from localStorage
useEffect(() => {
    try {
        const localRes = JSON.parse(localStorage.getItem('customerReservations') || '[]');
        setReservations(Array.isArray(localRes) ? localRes : []);
    } catch (e) {
        setReservations([]);
    }
}, []);

// Save Wallet balance to local storage when changed
useEffect(() => {
    try {
        localStorage.setItem('customerWalletBalance', walletBalance.toString());
    } catch (e) {
        console.error("Failed to save wallet balance", e);
    }
}, [walletBalance]);

const handleReorder = (itemsList) => {
    if (!Array.isArray(itemsList)) return;
    itemsList.forEach(item => {
        addToCart(item);
    });
    toast.success('Items added to cart!');
};

// Add Funds to Wallet
const handleAddFunds = () => {
    setAddFundsAmount('500');
    setIsAddFundsOpen(true);
};

// Book table reservation
const handleBookReservation = (e) => {
    e.preventDefault();
    if (!resDate) {
        toast.error("Please pick a reservation date");
        return;
    }
    const newRes = {
        date: resDate,
        time: resTime,
        guests: resGuests,
        type: resType,
        status: 'Confirmed',
        statusColor: 'bg-green-50 text-green-700 border-green-200'
    };
    const updated = [newRes, ...reservations];
    setReservations(updated);
    try {
        localStorage.setItem('customerReservations', JSON.stringify(updated));
    } catch (err) {
        console.error(err);
    }
    toast.success(`Table booked for ${resGuests} guests on ${resDate} at ${resTime}!`);
    setResDate('');
};

// Submit Feedback/Inquiry
const handleSubmitFeedback = async (e) => {
    e.preventDefault();
    if (!feedbackSubject.trim() || !feedbackMessage.trim()) {
        toast.error("Please fill in all feedback fields");
        return;
    }
    setSubmittingFeedback(true);
    try {
        const selectedRest = registeredRestaurants.find(r => r._id === feedbackRestaurantId);
        await api.post('/inquiries', {
            name: user?.name || 'Guest User',
            email: user?.email || 'guest@example.com',
            phone: user?.phoneNumber || 'N/A',
            restaurantId: selectedRest?._id || null,
            restaurantName: selectedRest?.name || 'General',
            customerId: user?._id || null,
            source: 'Customer',
            subject: `[${feedbackType}] ${feedbackSubject.trim()}`,
            message: feedbackMessage.trim()
        });
        toast.success("Ticket submitted successfully! Thank you.");
        setFeedbackSubject('');
        setFeedbackMessage('');
        setFeedbackRestaurantId('');
        fetchMyInquiries();
    } catch (error) {
        console.error("Failed to submit inquiry", error);
        toast.error(error?.response?.data?.message || "Failed to submit ticket. Please try again.");
    } finally {
        setSubmittingFeedback(false);
    }
};

// Fetch Customer's Own Reviews for Landing Page
const fetchMyReviews = async () => {
    if (!api) return;
    const client = api || defaultApi;
    const capTimer = setTimeout(() => setLoadingMyReviews(false), 1500);
    setLoadingMyReviews(true);
    try {
        const { data } = await client.get('/customer-reviews/mine');
        if (data?.data && Array.isArray(data.data)) {
            setMyReviews(data.data);
        }
    } catch (err) {
        console.error("Failed to fetch customer reviews", err);
    } finally {
        clearTimeout(capTimer);
        setLoadingMyReviews(false);
    }
};

useEffect(() => {
    fetchMyReviews();
}, [api]);

// Submit Real Customer Review for Landing Page
const handleSubmitCustomerReview = async (e) => {
    e.preventDefault();
    if (!reviewText.trim()) {
        toast.error("Please enter your review text");
        return;
    }
    setSubmittingReview(true);
    try {
        const res = await api.post('/customer-reviews', {
            rating: reviewRating,
            reviewText: reviewText.trim()
        });
        toast.success(res.data?.message || "Review submitted! It will appear on the landing page once approved by our team.");
        setReviewText('');
        setReviewRating(5);
        fetchMyReviews();
    } catch (err) {
        console.error("Failed to submit customer review", err);
        toast.error(err.response?.data?.message || "Failed to submit review");
    } finally {
        setSubmittingReview(false);
    }
};

// Delete review
const handleDeleteCustomerReview = async (id) => {
    if (!window.confirm("Are you sure you want to remove this review?")) return;
    try {
        await api.delete(`/customer-reviews/${id}`);
        toast.success("Review removed");
        setMyReviews(prev => prev.filter(r => r._id !== id));
    } catch (err) {
        toast.error("Failed to delete review");
    }
};

// Update Profile Settings
const handleUpdateProfile = async (e) => {
    e.preventDefault();
    const trimmedName = profileName.trim();
    if (!trimmedName) {
        toast.error("Name cannot be empty");
        return;
    }
    if (/\d/.test(trimmedName) || !/^(?=.*\p{L})[\p{L}\s.'-]+$/u.test(trimmedName)) {
        toast.error("Please enter a valid alphabetic name without numbers");
        return;
    }
    const cleanPhone = String(profilePhone || '').replace(/\D/g, '');
    if (cleanPhone && !/^[6-9]\d{9}$/.test(cleanPhone)) {
        toast.error("Please enter a valid 10-digit Indian mobile number starting with 6-9");
        return;
    }
    if (newPassword && newPassword !== confirmNewPassword) {
        toast.error("Passwords do not match");
        return;
    }
    if (newPassword && !isStrongPassword(newPassword)) {
        toast.error("New password must be at least 8 characters and include uppercase, lowercase, number, and special character");
        return;
    }
    try {
        const { data } = await api.put('/users/profile', {
            name: trimmedName,
            phoneNumber: cleanPhone,
            address: profileAddress.trim(),
            location: profileAddress.trim(),
            password: newPassword || undefined
        });
        if (!data || !data._id) {
            throw new Error('Server did not confirm profile update');
        }
        if (typeof updateUser === 'function') {
            updateUser(data);
        }
        setProfileName(data.name || trimmedName);
        setProfilePhone(data.phoneNumber ?? cleanPhone);
        setProfileAddress(data.address ?? profileAddress.trim());
        if (data.address) {
            saveUserLocation(data.address);
        }
        toast.success("Profile updated and saved!");
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        setIsEditProfileOpen(false);
    } catch (error) {
        console.error("Profile update failed", error);
        toast.error(error?.response?.data?.message || error?.message || "Failed to update profile details");
    }
};

const [redeemedPoints, setRedeemedPoints] = useState(() => {
    try {
        return Number(localStorage.getItem('customer_redeemed_points') || 0);
    } catch {
        return 0;
    }
});

const deductUserPoints = (pts) => {
    setRedeemedPoints(prev => {
        const next = prev + pts;
        localStorage.setItem('customer_redeemed_points', String(next));
        return next;
    });
};

const safeOrders = Array.isArray(orders) ? orders : [];
const earnedPoints = user?.loyaltyPoints || (safeOrders.filter(o => o.status === 'Completed' || o.status === 'Delivered').length * 50) || 0;
const userPoints = Math.max(0, earnedPoints - redeemedPoints);
const tierName = userPoints >= 1000 ? 'GOLD MEMBER' : userPoints >= 500 ? 'SILVER MEMBER' : 'BRONZE MEMBER';

const activeOrders = safeOrders.filter(o =>
    !['Delivered', 'Completed', 'Served', 'Cancelled'].includes(o.status) &&
    o.deliveryStatus !== 'Delivered'
);

const location = useLocation();
const navigate = useNavigate();
const activeTabRef = useRef(null);
const contentScrollRef = useRef(null);
const tabBarScrollRef = useRef(null);

// Listen to custom tab change events and URL parameter changes
useEffect(() => {
    const handleTabEvent = (e) => {
        if (e.detail?.tab) {
            setActiveTab(prev => (prev !== e.detail.tab ? e.detail.tab : prev));
        }
    };
    window.addEventListener('customer-tab-change', handleTabEvent);
    return () => window.removeEventListener('customer-tab-change', handleTabEvent);
}, []);

useEffect(() => {
    const urlTab = new URLSearchParams(location.search).get('tab');
    if (urlTab) {
        setActiveTab(prev => (prev !== urlTab ? urlTab : prev));
    }
}, [location.search]);

useEffect(() => {
    // Keep tab changes completely stable: do not scroll or shift window or buttons
    if (contentScrollRef.current) {
        contentScrollRef.current.scrollTo({ top: 0, behavior: 'instant' });
    }
}, [activeTab]);

const activeTabObj = CUSTOMER_DASHBOARD_TABS.find(t => t.id === activeTab) || CUSTOMER_DASHBOARD_TABS[0];
const ActiveTabIcon = activeTabObj?.icon || LayoutGrid;

return (
    <div className="w-full max-w-[1600px] mx-auto px-3 sm:px-5 lg:px-6 pt-1 sm:pt-4 pb-0 flex flex-col text-slate-800">
        {/* Dashboard Navigation Bar - All Tabs Directly Visible & Stationary (No Overlapping, No Sliding, No Jitter) */}
        <div className="shrink-0 mb-3 z-30 isolate">
            <div className="bg-white dark:bg-[#0f172a] rounded-2xl p-1.5 sm:p-2 border border-slate-200/90 dark:border-slate-800 shadow-xs transition-colors duration-150">
                <div ref={tabBarScrollRef} className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 pl-0.5 pr-8 sm:pr-2 scroll-smooth touch-pan-x">
                    {CUSTOMER_DASHBOARD_TABS.map(tab => {
                        const isTabActive = activeTab === tab.id;
                        const TabIcon = tab.icon;
                        return (
                            <button
                                key={tab.id}
                                ref={isTabActive ? activeTabRef : null}
                                type="button"
                                onClick={() => {
                                    if (activeTab === tab.id) return;
                                    setActiveTab(tab.id);
                                    navigate(`/profile?tab=${tab.id}`, { replace: true });
                                }}
                                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer select-none transition-colors duration-150 ${
                                    isTabActive
                                        ? 'bg-[#FF5A1F] text-white border border-[#FF5A1F] shadow-xs'
                                        : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0a0f1d] hover:bg-orange-50 dark:hover:bg-orange-950/40 hover:text-[#FF5A1F] dark:hover:text-[#ff7844] border border-slate-200/80 dark:border-slate-800 hover:border-orange-200 dark:hover:border-orange-800/60'
                                }`}
                                aria-label={tab.name}
                            >
                                <TabIcon size={14} className={`pointer-events-none shrink-0 ${isTabActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`} />
                                <span className="pointer-events-none">{tab.name}</span>
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>

        {/* Independent Scrollable Content Container */}
        <div
            ref={contentScrollRef}
            className="flex-1 overflow-y-auto pr-1 pb-24 sm:pb-16 space-y-4 sm:space-y-6"
        >

            {/* Header Welcome banner with Landing Page Warm Organic Gradient Canvas - ONLY displayed on Overview */}
            {activeTab === 'overview' && (
                <div className="relative overflow-hidden rounded-2xl sm:rounded-3xl bg-gradient-to-r from-white via-[#FCF9F5] to-[#F8F5EE] dark:from-[#0b1120] dark:via-[#0e172a] dark:to-[#0b1120] p-4 sm:p-7 border border-slate-200/80 dark:border-slate-800 shadow-[0_2px_12px_rgba(0,0,0,0.02)] flex flex-col md:flex-row justify-between items-center gap-4 sm:gap-6 transition-colors duration-200">
                    {/* Soft ambient blur glow */}
                        <div className="absolute top-0 left-0 w-64 h-64 bg-gradient-to-br from-emerald-100/30 via-orange-100/20 to-transparent rounded-full blur-2xl pointer-events-none" />

                        <div className="flex flex-row items-center gap-3.5 sm:gap-5 text-left relative z-10 w-full sm:w-auto">
                            <div className="w-12 h-12 sm:w-16 sm:h-16 bg-gradient-to-tr from-[#FF5A1F] to-orange-400 rounded-xl sm:rounded-2xl flex items-center justify-center text-white shadow-md shadow-[#FF5A1F]/25 shrink-0">
                                <span className="text-xl sm:text-2xl font-black font-sans uppercase">
                                    {user?.name?.charAt(0) || 'C'}
                                </span>
                            </div>
                            <div className="min-w-0">
                                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white border border-orange-200/80 text-[#FF5A1F] text-[10px] font-bold shadow-xs mb-0.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#FF5A1F]" />
                                    <span>Customer Portal</span>
                                </div>
                                <h1 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight truncate">
                                    Welcome back, {user?.name || 'Foodie'}!
                                </h1>
                                <p className="text-[11px] sm:text-xs text-slate-500 font-medium truncate">Track your orders, view loyalty scores, and reserve tables.</p>
                            </div>
                        </div>

                        <div className="flex gap-2 w-full sm:w-auto relative z-10">
                            <Link
                                to="/menu"
                                className="flex-1 sm:flex-initial px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e04f1a] text-white font-bold shadow-sm shadow-[#FF5A1F]/30 hover:shadow-md transition-all flex items-center justify-center gap-1 text-xs cursor-pointer"
                            >
                                <span>Order Now</span>
                                <ChevronRight size={14} />
                            </Link>
                        </div>
                    </div>
                )}

                    {/* Portal Layout Container */}
                    <div className="w-full">
                        {/* Main Dynamic Viewport Panel */}
                        <div className="w-full">

                            {/* Tab: Nearby Outlets */}
                            {activeTab === 'outlets' && (
                                <div className="space-y-6 text-left">
                                    <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-xs border border-slate-200/80 space-y-4">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                                            <div>
                                                <h3 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                                                    <Store className="text-[#FF5A1F]" size={20} /> Verified Outlets &amp; Dining Locations
                                                </h3>
                                                <p className="text-xs text-slate-500 font-medium mt-0.5">
                                                    {userLocation
                                                        ? `Found ${locationFilteredRestaurants.length} kitchen outlets serving ${userLocation}`
                                                        : `Found ${registeredRestaurants.length} registered outlets nationwide`}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={handleDetectLocation}
                                                    disabled={isDetectingLocation}
                                                    className="px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#FF5A1F] border border-orange-200 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                                                >
                                                    <Navigation size={13} />
                                                    <span>GPS</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setIsLocationPickerOpen(true)}
                                                    className="px-3.5 py-1.5 rounded-xl bg-[#FF5A1F] hover:bg-[#e04f1a] text-white text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
                                                >
                                                    <MapPin size={13} />
                                                    <span>Change Location</span>
                                                </button>
                                            </div>
                                        </div>

                                        {/* Outlet Search & Filter Bar */}
                                        <div className="flex flex-col sm:flex-row items-center gap-3">
                                            <div className="relative flex-1 w-full">
                                                <input
                                                    type="text"
                                                    placeholder="Search outlets by name, city, or address..."
                                                    value={outletSearchFilter}
                                                    onChange={(e) => setOutletSearchFilter(e.target.value)}
                                                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#FF5A1F]"
                                                />
                                            </div>
                                            {userLocation && (
                                                <button
                                                    type="button"
                                                    onClick={() => setShowOnlyLocalOutlets(!showOnlyLocalOutlets)}
                                                    className={`px-3 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${showOnlyLocalOutlets
                                                        ? 'bg-[#FF5A1F] text-white shadow-xs'
                                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                                        }`}
                                                >
                                                    {showOnlyLocalOutlets ? `In ${userLocation.split(',')[0]} Only` : 'All Cities'}
                                                </button>
                                            )}
                                        </div>

                                        {/* Outlets Grid */}
                                        {(() => {
                                            const hasLocalMatches = showOnlyLocalOutlets && userLocation && locationFilteredRestaurants.length > 0;
                                            let list = hasLocalMatches ? locationFilteredRestaurants : registeredRestaurants;

                                            if (outletSearchFilter.trim()) {
                                                const q = outletSearchFilter.toLowerCase();
                                                list = list.filter(r =>
                                                    (r.name || '').toLowerCase().includes(q) ||
                                                    (r.city || '').toLowerCase().includes(q) ||
                                                    (r.address || '').toLowerCase().includes(q) ||
                                                    (r.cuisines || '').toLowerCase().includes(q)
                                                );
                                            }

                                            return (
                                                <div className="space-y-4 pt-1">
                                                    {/* Fallback Banner when user's specific location has no local outlets */}
                                                    {showOnlyLocalOutlets && userLocation && locationFilteredRestaurants.length === 0 && registeredRestaurants.length > 0 && (
                                                        <div className="p-3.5 bg-amber-50 border border-amber-200/90 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-900 font-semibold shadow-2xs">
                                                            <div className="flex items-center gap-2">
                                                                <MapPin size={16} className="text-[#FF5A1F] shrink-0" />
                                                                <span>No outlets located directly in <strong>{userLocation.split(',')[0]}</strong>. Showing all <strong>{registeredRestaurants.length} verified partner outlets</strong> available nationwide:</span>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowOnlyLocalOutlets(false)}
                                                                className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold rounded-lg shrink-0 cursor-pointer"
                                                            >
                                                                Show All Outlets
                                                            </button>
                                                        </div>
                                                    )}

                                                    {list.length === 0 ? (
                                                        <div className="text-center py-12 bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-3">
                                                            <Store size={32} className="mx-auto text-slate-400" />
                                                            <h4 className="text-sm font-bold text-slate-700">No outlets found</h4>
                                                            <p className="text-xs text-slate-500 max-w-sm mx-auto">
                                                                No registered outlets matched your current filter keyword. You can clear your search to explore all outlets.
                                                            </p>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setShowOnlyLocalOutlets(false);
                                                                    setOutletSearchFilter('');
                                                                }}
                                                                className="px-4 py-2 bg-[#FF5A1F] text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer"
                                                            >
                                                                View All Registered Outlets
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                            {list.map((outlet) => {
                                                                const branchList = Array.isArray(outlet.branches) ? outlet.branches : [];
                                                                const primaryBranch = branchList[0];
                                                                const branchCity = primaryBranch?.location?.city || outlet.city || '';
                                                                const branchAddr = primaryBranch?.location?.address || outlet.address || 'Central Kitchen';

                                                                return (
                                                                    <div
                                                                        key={outlet._id}
                                                                        className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs hover:shadow-md transition-all flex flex-col justify-between space-y-3 group"
                                                                    >
                                                                        <div className="space-y-2.5">
                                                                            <div className="flex items-start justify-between gap-2">
                                                                                <div className="min-w-0">
                                                                                    <h4 className="font-bold text-slate-900 text-sm group-hover:text-[#FF5A1F] transition-colors truncate">
                                                                                        {outlet.name}
                                                                                    </h4>
                                                                                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                                                                                        <MapPin size={11} className="text-[#FF5A1F] shrink-0" />
                                                                                        <span className="truncate">{branchCity || branchAddr}</span>
                                                                                    </div>
                                                                                </div>
                                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                                                    Verified
                                                                                </span>
                                                                            </div>
                                                                            <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                                                                                {outlet.address || 'Verified Dining & Kitchen Outlet'}
                                                                            </p>
                                                                        </div>

                                                                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                                                                            <span className="text-[11px] text-slate-400 font-semibold">
                                                                                {branchList.length > 0 ? `${branchList.length} Branches` : 'Main Outlet'}
                                                                            </span>
                                                                            <Link
                                                                                to={`/menu?restaurantId=${outlet._id}`}
                                                                                className="px-3.5 py-1.5 bg-[#FF5A1F] hover:bg-[#e04f1a] text-white text-xs font-bold rounded-xl transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                                                                            >
                                                                                <span>View Menu</span>
                                                                                <ChevronRight size={13} />
                                                                            </Link>
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>
                            )}

                            {/* Tab: Overview */}
                            {activeTab === 'overview' && (
                                <div className="space-y-5 min-w-0 pr-0.5 flex-1 text-left">
                                    {/* 1. Top Compact Cards Grid (Loyalty Points & Customer Wallet) */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
                                        {/* Loyalty Points Card */}
                                        <div className="bg-gradient-to-br from-[#181818] via-[#1f1f1f] to-[#111111] rounded-2xl p-3 sm:p-3.5 text-white shadow-xs border border-[#d4af37]/30 flex flex-col justify-between relative overflow-hidden group">
                                            <div className="absolute top-0 right-0 w-24 h-24 bg-[#d4af37]/10 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2 pointer-events-none" />
                                            <div className="relative z-10 flex items-center justify-between">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-6 h-6 rounded-lg bg-gradient-to-tr from-[#ffe07d] to-[#f3c056] text-black flex items-center justify-center shrink-0 shadow-xs">
                                                        <Crown size={12} className="fill-black" />
                                                    </div>
                                                    <div>
                                                        <span className="block font-black text-xs text-[#ffe07d] tracking-wide leading-tight">{tierName}</span>
                                                        <span className="block text-[8px] text-gray-400 uppercase tracking-wider font-bold">Loyalty Points</span>
                                                    </div>
                                                </div>
                                                <span className="inline-flex items-center gap-1 text-[9px] font-bold text-[#ffe07d] bg-[#ffe07d]/10 px-2 py-0.5 rounded-full border border-[#ffe07d]/20">
                                                    <Sparkles size={11} className="text-[#ffe07d] animate-pulse" />
                                                    VIP Tier
                                                </span>
                                            </div>

                                            <div className="relative z-10 my-2">
                                                <span className="text-[9px] text-gray-400 font-bold uppercase tracking-wider block">Points Balance</span>
                                                <div className="flex items-baseline gap-1.5 mt-0.5">
                                                    <h2 className="text-xl sm:text-2xl font-black font-sans text-white tracking-tight">{userPoints.toLocaleString()}</h2>
                                                    <span className="text-[10px] text-[#ffe07d] font-bold">pts</span>
                                                </div>
                                                <p className="text-gray-400 text-[10px] mt-0.5 truncate">Convert points to cash discounts at checkout</p>
                                            </div>

                                            <div className="relative z-10 pt-1 flex items-center justify-between gap-2 border-t border-white/5">
                                                <div className="flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden">
                                                    <div className="h-full bg-gradient-to-r from-[#f3c056] to-[#ffe07d] w-[80%] rounded-full shadow-xs" />
                                                </div>
                                                <span className="text-[9px] font-bold text-[#ffe07d] shrink-0">Redeemable</span>
                                            </div>
                                        </div>

                                        {/* Customer Wallet Card */}
                                        <div className="bg-white rounded-2xl p-3 sm:p-3.5 shadow-xs border border-slate-200/90 flex flex-col justify-between relative overflow-hidden group">
                                            <div className="absolute top-0 right-0 w-24 h-24 bg-orange-100/40 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2 pointer-events-none" />
                                            <div className="relative z-10 flex items-center justify-between">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-6 h-6 rounded-lg bg-orange-50 border border-orange-200 text-[#FF5A1F] flex items-center justify-center shrink-0 shadow-xs">
                                                        <Wallet size={12} />
                                                    </div>
                                                    <div>
                                                        <h3 className="font-bold text-slate-900 text-xs leading-tight">Customer Wallet</h3>
                                                        <p className="text-[8px] font-semibold text-slate-400 uppercase tracking-wider">Fast &amp; Secure Payments</p>
                                                    </div>
                                                </div>
                                                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">Active</span>
                                            </div>

                                            <div className="relative z-10 my-2">
                                                <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider block">Wallet Balance</span>
                                                <div className="flex items-baseline gap-1.5 mt-0.5">
                                                    <h2 className="text-xl sm:text-2xl font-black font-sans text-slate-900 tracking-tight">₹{walletBalance.toFixed(2)}</h2>
                                                </div>
                                                <p className="text-slate-500 text-[10px] mt-0.5 truncate">Skip cards &amp; settle food orders in 1-click</p>
                                            </div>

                                            <div className="relative z-10 pt-1 flex items-center justify-end border-t border-slate-100">
                                                <button
                                                    type="button"
                                                    onClick={handleAddFunds}
                                                    className="px-3.5 py-1 bg-[#FF5A1F] hover:bg-[#e04f1a] active:scale-98 text-white font-bold text-xs rounded-lg shadow-xs transition-all flex items-center gap-1 cursor-pointer"
                                                >
                                                    <Plus size={12} /> Add Funds
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Quick Services & Account Hub */}
                                    <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-xs border border-slate-200/90 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <h4 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
                                                <User className="text-[#FF5A1F]" size={16} /> Account &amp; Services
                                            </h4>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActiveTab('profile');
                                                    navigate('/profile?tab=profile');
                                                }}
                                                className="text-xs font-bold text-[#FF5A1F] hover:underline flex items-center gap-1 cursor-pointer"
                                            >
                                                <span>My Profile</span>
                                                <ChevronRight size={13} />
                                            </button>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActiveTab('orders');
                                                    navigate('/profile?tab=orders');
                                                }}
                                                className="flex flex-col items-center justify-center p-3 rounded-xl bg-slate-50 hover:bg-orange-50/70 border border-slate-200/80 hover:border-orange-200 transition-all text-center group cursor-pointer"
                                            >
                                                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-700 group-hover:text-[#FF5A1F] flex items-center justify-center mb-1.5 shadow-2xs">
                                                    <ShoppingBag size={16} />
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-800 leading-tight">My Orders</span>
                                                <span className="text-[9px] text-slate-400 mt-0.5">{orders.length} orders</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActiveTab('favorites');
                                                    navigate('/profile?tab=favorites');
                                                }}
                                                className="flex flex-col items-center justify-center p-3 rounded-xl bg-slate-50 hover:bg-pink-50/70 border border-slate-200/80 hover:border-pink-200 transition-all text-center group cursor-pointer"
                                            >
                                                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-rose-500 flex items-center justify-center mb-1.5 shadow-2xs">
                                                    <Heart size={16} />
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-800 leading-tight">Wishlist</span>
                                                <span className="text-[9px] text-slate-400 mt-0.5">{wishlist.length} items</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setIsAddressesModalOpen(true)}
                                                className="flex flex-col items-center justify-center p-3 rounded-xl bg-slate-50 hover:bg-blue-50/70 border border-slate-200/80 hover:border-blue-200 transition-all text-center group cursor-pointer"
                                            >
                                                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-blue-600 flex items-center justify-center mb-1.5 shadow-2xs">
                                                    <MapPin size={16} />
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-800 leading-tight">Saved Addresses</span>
                                                <span className="text-[9px] text-slate-400 mt-0.5">Delivery</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActiveTab('wallet');
                                                    navigate('/profile?tab=wallet');
                                                }}
                                                className="flex flex-col items-center justify-center p-3 rounded-xl bg-slate-50 hover:bg-amber-50/70 border border-slate-200/80 hover:border-amber-200 transition-all text-center group cursor-pointer"
                                            >
                                                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-amber-600 flex items-center justify-center mb-1.5 shadow-2xs">
                                                    <Wallet size={16} />
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-800 leading-tight">Connect Wallet</span>
                                                <span className="text-[9px] font-black text-amber-700 bg-amber-100/80 px-1.5 py-0.2 rounded-full mt-0.5">₹{Math.round(walletBalance || 0)}</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setIsPaymentMethodsModalOpen(true)}
                                                className="flex flex-col items-center justify-center p-3 rounded-xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-200/80 hover:border-indigo-200 transition-all text-center group cursor-pointer"
                                            >
                                                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-indigo-600 flex items-center justify-center mb-1.5 shadow-2xs">
                                                    <CreditCard size={16} />
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-800 leading-tight">Payment Methods</span>
                                                <span className="text-[9px] text-slate-400 mt-0.5">UPI &amp; Cards</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setActiveTab('reservations');
                                                    navigate('/profile?tab=reservations');
                                                }}
                                                className="flex flex-col items-center justify-center p-3 rounded-xl bg-slate-50 hover:bg-orange-50/70 border border-slate-200/80 hover:border-orange-200 transition-all text-center group cursor-pointer"
                                            >
                                                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-700 group-hover:text-[#FF5A1F] flex items-center justify-center mb-1.5 shadow-2xs">
                                                    <Calendar size={16} />
                                                </div>
                                                <span className="text-[11px] font-bold text-slate-800 leading-tight">My Bookings</span>
                                                <span className="text-[9px] text-slate-400 mt-0.5">{reservations.length} tables</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* 2. Active Promo Codes & Discounts Section */}
                                    {liveOffers.length > 0 && (
                                        <div className="bg-gradient-to-r from-orange-500/10 via-amber-500/10 to-orange-500/5 border border-orange-200/90 rounded-2xl p-3.5 sm:p-4 shadow-xs space-y-2.5">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-7 h-7 rounded-lg bg-[#FF5A1F] text-white flex items-center justify-center shadow-xs shrink-0">
                                                        <Gift size={15} />
                                                    </div>
                                                    <div>
                                                        <h4 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight flex items-center gap-1.5">
                                                            Special Promo Codes &amp; Live Offers
                                                            <span className="text-[9px] font-bold text-white bg-[#FF5A1F] px-1.5 py-0.5 rounded-full uppercase tracking-wider">
                                                                {liveOffers.length} Active
                                                            </span>
                                                        </h4>
                                                        <p className="text-[10px] text-slate-500 font-medium">
                                                            Click any code to copy and apply directly at checkout for instant discounts!
                                                        </p>
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveTab('offers')}
                                                    className="text-xs font-bold text-[#FF5A1F] hover:text-orange-700 hover:underline flex items-center gap-1 self-start sm:self-auto cursor-pointer"
                                                >
                                                    <span>View All Deals</span>
                                                    <ChevronRight size={13} />
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-0.5">
                                                {liveOffers.map((offer) => (
                                                    <div
                                                        key={offer._id || offer.code}
                                                        onClick={() => {
                                                            navigator.clipboard.writeText(offer.code);
                                                            toast.success(`Promo code ${offer.code} copied to clipboard!`);
                                                        }}
                                                        className="bg-white border border-orange-200/80 hover:border-[#FF5A1F] p-2.5 rounded-xl shadow-2xs hover:shadow-xs transition-all flex items-center justify-between group cursor-pointer"
                                                        title="Click to copy code"
                                                    >
                                                        <div className="min-w-0 pr-2">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="font-black text-xs text-slate-900 tracking-wide font-mono group-hover:text-[#FF5A1F] transition-colors">
                                                                    {offer.code}
                                                                </span>
                                                                <span className="text-[9px] font-black text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200">
                                                                    {offer.type === 'Percentage' ? `${offer.discountValue}% OFF` : `₹${offer.discountValue} OFF`}
                                                                </span>
                                                            </div>
                                                            <p className="text-[9px] text-slate-500 font-medium mt-0.5 truncate">
                                                                {offer.minSpend > 0 ? `Min order ₹${offer.minSpend}` : 'No min order'}
                                                            </p>
                                                        </div>
                                                        <span className="text-[9px] font-bold text-orange-600 bg-orange-50 group-hover:bg-[#FF5A1F] group-hover:text-white px-2 py-0.5 rounded-md transition-colors shrink-0">
                                                            Copy
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* 3. Verified Kitchen Outlets & Restaurants Showcase */}
                                    <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-xs border border-slate-200/90 space-y-3.5">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                            <div>
                                                <h4 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight flex items-center gap-1.5">
                                                    <Store size={16} className="text-[#FF5A1F]" /> Verified Kitchen Outlets &amp; Restaurants
                                                </h4>
                                                <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                                                    Select an outlet to filter dishes, or click Explore to see its location and branches
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] font-bold text-[#FF5A1F] bg-orange-50 px-2.5 py-0.5 rounded-full border border-orange-200">
                                                    {registeredRestaurants.length} Outlets
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setActiveTab('outlets')}
                                                    className="text-xs font-bold text-[#FF5A1F] hover:underline flex items-center gap-0.5 cursor-pointer"
                                                >
                                                    <span>View Details</span>
                                                    <ChevronRight size={13} />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Outlet Filter Pills */}
                                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                                            <button
                                                type="button"
                                                onClick={() => setSelectedRestaurantFilter('All')}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${selectedRestaurantFilter === 'All'
                                                    ? 'bg-[#FF5A1F] text-white shadow-xs'
                                                    : 'bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-[#FF5A1F]'
                                                    }`}
                                            >
                                                All Registered Places
                                            </button>
                                            {registeredRestaurants.map((rest) => {
                                                const isSelected = selectedRestaurantFilter === rest.name || selectedRestaurantFilter === rest._id;
                                                return (
                                                    <button
                                                        key={rest._id}
                                                        type="button"
                                                        onClick={() => setSelectedRestaurantFilter(isSelected ? 'All' : rest.name)}
                                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${isSelected
                                                            ? 'bg-[#FF5A1F] text-white shadow-xs'
                                                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-orange-50/70'
                                                            }`}
                                                    >
                                                        <Store size={12} className={isSelected ? 'text-white' : 'text-[#FF5A1F]'} />
                                                        <span>{rest.name}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {/* Registered Outlets Grid Cards */}
                                        {registeredRestaurants.length > 0 && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                                                {registeredRestaurants.map((outlet) => {
                                                    const branchList = Array.isArray(outlet.branches) ? outlet.branches : [];
                                                    const primaryBranch = branchList[0];
                                                    const branchCity = primaryBranch?.location?.city || outlet.city || '';
                                                    const branchAddr = primaryBranch?.location?.address || outlet.address || 'Central Kitchen';
                                                    const isFilterActive = selectedRestaurantFilter === outlet.name || selectedRestaurantFilter === outlet._id;

                                                    return (
                                                        <div
                                                            key={outlet._id}
                                                            onClick={() => setSelectedRestaurantFilter(isFilterActive ? 'All' : outlet.name)}
                                                            className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between space-y-2 group ${isFilterActive
                                                                ? 'border-[#FF5A1F] bg-orange-50/40 shadow-xs'
                                                                : 'border-slate-200/80 bg-[#FCF9F5]/50 hover:bg-white hover:border-[#FF5A1F] hover:shadow-xs'
                                                                }`}
                                                        >
                                                            <div className="flex items-start justify-between gap-2">
                                                                <div className="min-w-0">
                                                                    <h5 className="font-bold text-slate-900 text-xs sm:text-sm group-hover:text-[#FF5A1F] transition-colors truncate">
                                                                        {outlet.name}
                                                                    </h5>
                                                                    <div className="flex items-center gap-1 text-[11px] text-slate-500 mt-0.5 truncate">
                                                                        <MapPin size={11} className="text-[#FF5A1F] shrink-0" />
                                                                        <span className="truncate">{branchCity || branchAddr}</span>
                                                                    </div>
                                                                </div>
                                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                                    Verified
                                                                </span>
                                                            </div>

                                                            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-[10px]">
                                                                <span className="text-slate-400 font-medium">
                                                                    {branchList.length > 0 ? `${branchList.length} Branches` : 'Main Outlet'}
                                                                </span>
                                                                <span className={`font-bold transition-colors ${isFilterActive ? 'text-[#FF5A1F]' : 'text-slate-600 group-hover:text-[#FF5A1F]'}`}>
                                                                    {isFilterActive ? 'Showing Dishes ✓' : 'Filter Dishes →'}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    {/* 4. Quick Order Section (Browse Menu & Place Order) */}
                                    <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-xs border border-slate-200/90 space-y-4">
                                        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
                                            <div className="text-left">
                                                <div className="flex items-center gap-2">
                                                    <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">Quick Order Menu Items</h3>
                                                    {selectedRestaurantFilter !== 'All' && (
                                                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#FF5A1F] bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-full">
                                                            <span>Filtered: {selectedRestaurantFilter}</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => setSelectedRestaurantFilter('All')}
                                                                className="text-slate-400 hover:text-red-500 ml-0.5 cursor-pointer"
                                                            >
                                                                ✕
                                                            </button>
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-slate-500 text-xs mt-0.5">Order fresh food directly from verified restaurants</p>
                                            </div>

                                            {/* Categories Row */}
                                            <div className="flex flex-wrap gap-1 select-none">
                                                {['All', 'Mains & Meals', 'Starters', 'Salads', 'Desserts', 'Beverages'].map(cat => {
                                                    const isActive = selectedCategory === cat;
                                                    return (
                                                        <button
                                                            key={cat}
                                                            type="button"
                                                            onClick={() => setSelectedCategory(cat)}
                                                            className={`px-2.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${isActive
                                                                ? 'bg-[#FF5A1F] text-white shadow-xs'
                                                                : 'bg-slate-100 hover:bg-orange-50 text-slate-700 hover:text-[#FF5A1F]'
                                                                }`}
                                                        >
                                                            {cat}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Foods Grid */}
                                        {loadingMenuItems ? (
                                            <div className="flex justify-center items-center py-12">
                                                <div className="w-6 h-6 border-2 border-[#FF5A1F] border-t-transparent rounded-full animate-spin" />
                                            </div>
                                        ) : liveMenuItems.length === 0 ? (
                                            <div className="text-center py-10 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200 space-y-2">
                                                <p className="text-xs font-semibold text-slate-500">No menu items loaded right now.</p>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setLoadingMenuItems(true);
                                                        const client = api || defaultApi;
                                                        client.get('/menu').then(res => {
                                                            if (Array.isArray(res.data)) setLiveMenuItems(res.data);
                                                        }).finally(() => setLoadingMenuItems(false));
                                                    }}
                                                    className="px-3.5 py-1.5 bg-[#FF5A1F] text-white text-xs font-bold rounded-lg cursor-pointer"
                                                >
                                                    Refresh Menu
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3.5 pt-1">
                                                {liveMenuItems
                                                    .filter(food => {
                                                        const foodCat = (food.category || '').toLowerCase().trim();
                                                        const foodName = (food.name || '').toLowerCase();
                                                        const matchesCat = selectedCategory === 'All' ||
                                                            (selectedCategory === 'Starters' && ['starters', 'starter', 'sides', 'bbq', 'appetizer', 'snacks'].includes(foodCat)) ||
                                                            (selectedCategory === 'Salads' && ['salads', 'salad', 'soup', 'soups'].includes(foodCat)) ||
                                                            ((selectedCategory === 'Mains & Meals' || selectedCategory === 'Mains') && [
                                                                'mains', 'main', 'meal', 'meals', 'pizza', 'pizzas', 'burger', 'burgers',
                                                                'rice', 'biryani', 'biriyani', 'briyani', 'curry', 'curries', 'roti',
                                                                'bread', 'breads', 'chinese', 'south indian', 'north indian', 'dosa', 'idily'
                                                            ].includes(foodCat)) ||
                                                            (selectedCategory === 'Desserts' && ['desserts', 'dessert', 'sweets', 'sweet', 'cake'].includes(foodCat)) ||
                                                            (selectedCategory === 'Beverages' && ['beverages', 'beverage', 'drinks', 'drink', 'juice', 'shake'].includes(foodCat)) ||
                                                            foodCat === selectedCategory.toLowerCase();

                                                        const restName = (food.restaurantId?.name || food.restaurantName || '').trim().toLowerCase();
                                                        const filterName = selectedRestaurantFilter.trim().toLowerCase();
                                                        const restId = (food.restaurantId?._id || food.restaurantId || '').toString();
                                                        const matchesRest = selectedRestaurantFilter === 'All' || restName === filterName || restId === selectedRestaurantFilter;

                                                        return matchesCat && matchesRest;
                                                    })
                                                    .map(food => {
                                                        const foodImg = getItemImage(food);
                                                        const restName = (food.restaurantId?.name || food.restaurantName || registeredRestaurants[0]?.name || 'Partner Outlet').trim();
                                                        const isFav = wishlist?.some(w => (w._id || w.id) === (food._id || food.id));

                                                        return (
                                                            <div
                                                                key={food._id || food.id}
                                                                onClick={() => setSelectedDish({ ...food, restaurantName: restName })}
                                                                className="bg-white border border-slate-200/80 rounded-xl p-2.5 sm:p-3 shadow-[0_1px_3px_rgba(0,0,0,0.03)] hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between text-left group cursor-pointer"
                                                            >
                                                                <div>
                                                                    <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-slate-50 mb-2 flex items-center justify-center">
                                                                        {foodImg ? (
                                                                            <img
                                                                                src={foodImg}
                                                                                onError={(e) => { e.target.style.display = 'none'; }}
                                                                                alt={food.name}
                                                                                className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-300"
                                                                            />
                                                                        ) : (
                                                                            <div className="w-full h-full flex flex-col items-center justify-center bg-orange-50/50 text-[#FF5A1F]">
                                                                                <ShoppingBag size={24} className="opacity-40" />
                                                                                <span className="text-[9px] font-bold text-slate-400 mt-0.5">{food.category || 'Dish'}</span>
                                                                            </div>
                                                                        )}
                                                                        {food.category && (
                                                                            <span className="absolute top-1.5 left-1.5 bg-white/95 backdrop-blur-xs text-[9px] font-bold text-slate-800 px-1.5 py-0.5 rounded shadow-xs uppercase tracking-wider">
                                                                                {food.category}
                                                                            </span>
                                                                        )}
                                                                        <button
                                                                            type="button"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation();
                                                                                toggleWishlist(food);
                                                                                toast.success(isFav ? 'Removed from wishlist' : 'Added to wishlist!');
                                                                            }}
                                                                            className={`absolute top-1.5 right-1.5 p-1 rounded-full backdrop-blur-xs transition-colors cursor-pointer ${isFav
                                                                                ? 'bg-rose-500 text-white shadow-xs'
                                                                                : 'bg-white/90 text-slate-600 hover:text-rose-500 shadow-xs'
                                                                                }`}
                                                                            aria-label="Wishlist"
                                                                            title="Save to Wishlist"
                                                                        >
                                                                            <Heart size={12} className={isFav ? 'fill-white' : ''} />
                                                                        </button>
                                                                    </div>

                                                                    <div className="space-y-0.5">
                                                                        <span className="inline-flex items-center gap-1 text-[9px] font-bold text-[#FF5A1F] bg-orange-50 px-1.5 py-0.5 rounded border border-orange-100 truncate max-w-full">
                                                                            <Store size={10} className="shrink-0" /> <span className="truncate">{restName}</span>
                                                                        </span>
                                                                        <h4 className="font-bold text-slate-900 text-xs sm:text-sm line-clamp-1 group-hover:text-[#FF5A1F] transition-colors mt-0.5">
                                                                            {food.name}
                                                                        </h4>
                                                                    </div>
                                                                </div>

                                                                <div className="flex justify-between items-center pt-2 mt-1.5 border-t border-slate-100">
                                                                    <span className="font-black text-slate-900 text-xs sm:text-sm">₹{food.price}</span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            addToCart(food, 1);
                                                                            toast.success(`Added ${food.name} to cart!`);
                                                                        }}
                                                                        className="px-2.5 py-1 bg-[#FF5A1F] hover:bg-[#e04f1a] active:scale-98 text-white text-[11px] font-bold rounded-lg transition-colors shadow-xs cursor-pointer flex items-center gap-1"
                                                                    >
                                                                        <ShoppingBag size={11} />
                                                                        <span>Add</span>
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                                                                            {/* Tab: Orders & Tracking */}
                                                                            {activeTab === 'orders' && (
                                                                                <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 space-y-4 sm:space-y-6">
                                                                                    <div className="flex justify-between items-center border-b border-gray-100 pb-3 sm:pb-4 gap-2">
                                                                                        <h3 className="text-sm sm:text-lg font-bold text-gray-900 truncate">Your Order History &amp; Tracking</h3>
                                                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                                                            <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">Delivery</span>
                                                                                            <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-100">Pickup</span>
                                                                                        </div>
                                                                                    </div>

                                                                                    <div className="space-y-3 sm:space-y-4 min-w-0 pr-0.5 sm:pr-1.5 flex-1">
                                                                                        {loadingOrders ? (
                                                                                            <p className="text-center text-gray-400 py-6 text-xs">Loading orders...</p>
                                                                                        ) : safeOrders.length === 0 ? (
                                                                                            <p className="text-center text-gray-400 py-10 text-xs">No orders found. Settle a new order from the Menu!</p>
                                                                                        ) : (
                                                                                            safeOrders.map(order => (
                                                                                                <div key={order._id} className="border border-gray-100 hover:border-orange-100 p-3.5 sm:p-5 rounded-xl sm:rounded-2xl transition-all space-y-3 sm:space-y-4 bg-white shadow-xs">
                                                                                                    <div className="flex justify-between items-center flex-wrap gap-2 border-b border-gray-50 pb-2.5 sm:pb-3">
                                                                                                        <div className="flex items-center gap-2 flex-wrap">
                                                                                                            <span className="font-extrabold text-xs sm:text-sm text-gray-900 font-mono">#{getShortId(order._id)}</span>
                                                                                                            {order.createdAt && (
                                                                                                                <span className="inline-flex items-center gap-1 text-[10px] sm:text-xs font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-lg">
                                                                                                                    <Calendar size={11} className="text-slate-500" />
                                                                                                                    {new Date(order.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                                                                                                                </span>
                                                                                                            )}
                                                                                                            {(() => {
                                                                                                                const isSelfPickupOrder = order.orderType === 'Self-Pickup' || order.orderType === 'Takeaway' || order.source === 'Self-Pickup' || String(order.orderType || '').toLowerCase().includes('pickup');
                                                                                                                const isSelfDineInOrder = !isSelfPickupOrder && (order.serviceType === 'Self Dine-In (KFC Style)' || String(order.serviceType || '').toLowerCase().includes('self dine-in'));
                                                                                                                const isDeliveryOrder = order.orderType === 'Delivery';

                                                                                                                const badgeText = isDeliveryOrder
                                                                                                                    ? 'Home Delivery'
                                                                                                                    : isSelfPickupOrder
                                                                                                                        ? 'Self-Pickup'
                                                                                                                        : isSelfDineInOrder
                                                                                                                            ? 'Self Dine-In'
                                                                                                                            : 'Waiter Service';

                                                                                                                const badgeStyle = isDeliveryOrder
                                                                                                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                                                                                                    : isSelfPickupOrder
                                                                                                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                                                                                        : isSelfDineInOrder
                                                                                                                            ? 'bg-orange-50 text-orange-800 border-orange-200'
                                                                                                                            : 'bg-emerald-50 text-emerald-800 border-emerald-200';

                                                                                                                return (
                                                                                                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeStyle}`}>
                                                                                                                        {badgeText} {order.tableNumber && !isSelfPickupOrder && !isDeliveryOrder && order.tableNumber !== 'Any' ? `(T-${order.tableNumber})` : ''}
                                                                                                                    </span>
                                                                                                                );
                                                                                                            })()}
                                                                                                        </div>
                                                                                                        <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${(order.status === 'Delivered' || order.status === 'Completed' || order.deliveryStatus === 'Delivered')
                                                                                                            ? 'bg-green-50 text-green-700 border border-green-200'
                                                                                                            : (order.status === 'Out for Delivery' || order.deliveryStatus === 'On the Way' || order.deliveryStatus === 'Picked Up')
                                                                                                                ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                                                                                                : (order.status === 'Preparing' || order.status === 'Ready' || order.status === 'Accepted')
                                                                                                                    ? 'bg-orange-50 text-orange-700 border border-orange-200'
                                                                                                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                                                                                                            }`}>
                                                                                                            {order.orderType === 'Delivery' ? (
                                                                                                                (order.status === 'Delivered' || order.status === 'Completed' || order.deliveryStatus === 'Delivered') ? 'Delivered' :
                                                                                                                    (order.status === 'Out for Delivery' || order.deliveryStatus === 'On the Way' || order.deliveryStatus === 'Picked Up') ? 'Out for Delivery' :
                                                                                                                        (order.status === 'Preparing' || order.status === 'Ready') ? 'Kitchen Preparing' :
                                                                                                                            (order.status === 'Accepted') ? 'Order Accepted' : 'Order Placed (Pending)'
                                                                                                            ) : order.status}
                                                                                                        </span>
                                                                                                    </div>

                                                                                                    {/* Order Ready Time & ETA Display */}
                                                                                                    {(() => {
                                                                                                        const readyInfo = getOrderReadyTimeInfo(order);
                                                                                                        if (!readyInfo) return null;
                                                                                                        return (
                                                                                                            <div className={`px-2.5 py-2 rounded-xl border flex items-center justify-between gap-2 text-[11px] ${readyInfo.isReady
                                                                                                                ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold'
                                                                                                                : readyInfo.isPreparing
                                                                                                                    ? 'bg-amber-50/90 border-amber-300/90 text-amber-950 font-medium'
                                                                                                                    : readyInfo.isCompleted
                                                                                                                        ? 'bg-gray-50 border-gray-200 text-gray-600'
                                                                                                                        : 'bg-red-50 border-red-200 text-red-700'
                                                                                                                }`}>
                                                                                                                <div className="flex items-center gap-2 min-w-0">
                                                                                                                    <Clock size={14} className={readyInfo.isPreparing ? 'text-amber-600 animate-spin shrink-0' : readyInfo.isReady ? 'text-emerald-600 shrink-0' : 'text-gray-400 shrink-0'} />
                                                                                                                    <span className="font-bold truncate">
                                                                                                                        {readyInfo.isReady
                                                                                                                            ? 'Food is Ready Now for Pickup'
                                                                                                                            : readyInfo.isPreparing
                                                                                                                                ? `${readyInfo.label} (Ready by ${readyInfo.exactReadyTime})`
                                                                                                                                : readyInfo.label}
                                                                                                                    </span>
                                                                                                                </div>
                                                                                                            </div>
                                                                                                        );
                                                                                                    })()}

                                                                                                    <div className="flex justify-between items-center flex-wrap gap-4 text-xs">
                                                                                                        <div>
                                                                                                            <p className="font-bold text-gray-900">{order.orderItems?.map(i => `${i.qty}x ${i.name}`).join(', ') || ''}</p>
                                                                                                            <p className="text-[10px] text-gray-400 mt-1">{order.createdAt ? new Date(order.createdAt).toLocaleString() : ''}</p>
                                                                                                        </div>
                                                                                                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
                                                                                                            <span className="font-extrabold text-gray-950 dark:text-white text-sm">₹{order.totalPrice ? order.totalPrice.toFixed(2) : '0.00'}</span>

                                                                                                            {/* Tracking button */}
                                                                                                            {(order.status !== 'Delivered' && order.deliveryStatus !== 'Delivered' && order.status !== 'Completed' && order.status !== 'Cancelled') && (
                                                                                                                <Link
                                                                                                                    to={`/track/${order._id}?restaurantId=${order.restaurantId?._id || order.restaurantId}&branchId=${order.branchId?._id || order.branchId || ''}`}
                                                                                                                    className="px-3 py-1.5 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-lg transition-colors text-xs shadow-sm"
                                                                                                                >
                                                                                                                    Track Live
                                                                                                                </Link>
                                                                                                            )}

                                                                                                            <button
                                                                                                                onClick={() => handleReorder(order.orderItems?.map(i => ({ _id: i.product, name: i.name, price: i.price, quantity: i.qty })) || [])}
                                                                                                                className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg transition-colors text-xs"
                                                                                                            >
                                                                                                                Reorder
                                                                                                            </button>
                                                                                                        </div>
                                                                                                    </div>

                                                                                                    {/* Delivery OTP Badge for Active Home Deliveries */}
                                                                                                    {order.orderType === 'Delivery' && order.status !== 'Delivered' && order.status !== 'Completed' && order.status !== 'Cancelled' && (
                                                                                                        <div className="px-2.5 py-2 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-center justify-between text-[11px]">
                                                                                                            <div className="flex items-center gap-2">
                                                                                                                <ShieldAlert size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                                                                                                                <span className="font-extrabold text-amber-900 dark:text-amber-200">Delivery OTP</span>
                                                                                                            </div>
                                                                                                            {order.deliveryOtp && (
                                                                                                                <span className="font-mono font-black text-sm text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-lg border border-amber-300 dark:border-amber-700 shadow-sm tracking-[0.2em]">
                                                                                                                    {order.deliveryOtp}
                                                                                                                </span>
                                                                                                            )}
                                                                                                        </div>
                                                                                                    )}

                                                                                                    {/* Compact Delivery Pickup & Destination Route Details Card */}
                                                                                                    {order.orderType === 'Delivery' && (
                                                                                                        <div className="bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white p-3.5 rounded-xl space-y-2.5 border border-slate-200 dark:border-slate-800 shadow-2xs">
                                                                                                            {/* Pickup & Delivery Addresses */}
                                                                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] border-b border-slate-200 dark:border-slate-800 pb-2.5">
                                                                                                                <div className="flex items-start gap-2 bg-white dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                                                                                                                    <Store size={14} className="text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
                                                                                                                    <div className="min-w-0">
                                                                                                                        <span className="text-[9px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider block">Pickup</span>
                                                                                                                        <p className="font-bold text-slate-900 dark:text-white truncate">
                                                                                                                            {order.restaurantId?.name || 'Restaurant'}
                                                                                                                        </p>
                                                                                                                    </div>
                                                                                                                </div>

                                                                                                                <div className="flex items-start gap-2 bg-white dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                                                                                                                    <MapPin size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                                                                                                    <div className="min-w-0">
                                                                                                                        <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Drop-off</span>
                                                                                                                        <p className="font-bold text-slate-900 dark:text-white truncate">
                                                                                                                            {typeof order.shippingAddress === 'object'
                                                                                                                                ? (order.shippingAddress?.address || 'Customer Home Location')
                                                                                                                                : (order.shippingAddress || 'Customer Home Location')}
                                                                                                                        </p>
                                                                                                                    </div>
                                                                                                                </div>
                                                                                                            </div>

                                                                                                            {/* Delivery Partner Executive Details */}
                                                                                                            <div className="flex justify-between items-center flex-wrap gap-2">
                                                                                                                <div className="flex items-center gap-2.5">
                                                                                                                    <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-500/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                                                                                                        <Bike size={16} />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                        <span className="text-[9px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider block">Rider</span>
                                                                                                                        <p className="font-bold text-slate-900 dark:text-white text-xs">
                                                                                                                            {(order.deliveryPartner && typeof order.deliveryPartner === 'object') ? (order.deliveryPartner.name || 'Assigned Executive') : (order.deliveryPartner ? 'Assigned Executive' : 'Assigning nearest rider...')}
                                                                                                                        </p>
                                                                                                                    </div>
                                                                                                                </div>

                                                                                                                {order.deliveryPartner && typeof order.deliveryPartner === 'object' && order.deliveryPartner.phoneNumber && (
                                                                                                                    <a
                                                                                                                        href={`tel:${order.deliveryPartner.phoneNumber}`}
                                                                                                                        className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-lg flex items-center gap-1 transition-all shadow-2xs"
                                                                                                                    >
                                                                                                                        <Phone size={12} /> Call Rider
                                                                                                                    </a>
                                                                                                                )}
                                                                                                            </div>

                                                                                                            {/* Live Rider Support Updates Banner */}
                                                                                                            {Array.isArray(order.supportMessages) && order.supportMessages.length > 0 && (
                                                                                                                <div className="bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-500/30 p-3.5 rounded-xl space-y-2 animate-in fade-in">
                                                                                                                    <div className="flex items-center gap-2 text-purple-700 dark:text-purple-400 font-black text-xs uppercase tracking-wider">
                                                                                                                        <MessageSquare size={14} className="text-purple-600 dark:text-purple-400 animate-pulse" />
                                                                                                                        <span>Rider Live Updates</span>
                                                                                                                    </div>
                                                                                                                    <div className="space-y-1.5 pl-5 border-l-2 border-purple-300 dark:border-purple-500/40">
                                                                                                                        {order.supportMessages.map((msg, mIdx) => (
                                                                                                                            <div key={mIdx} className="text-xs">
                                                                                                                                <p className="font-bold text-slate-900 dark:text-white">{msg.message}</p>
                                                                                                                                <span className="text-[9px] text-purple-600 dark:text-purple-300 font-mono">
                                                                                                                                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                                                                                                </span>
                                                                                                                            </div>
                                                                                                                        ))}
                                                                                                                    </div>
                                                                                                                </div>
                                                                                                            )}

                                                                                                            {/* Mini Zomato-Style Live Route Tracking Progress */}
                                                                                                            <div className="bg-white dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                                                                                                                <div className="flex justify-between items-center text-[10px] font-extrabold text-slate-500 dark:text-slate-400">
                                                                                                                    <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                                                                                                                        <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-ping"></span> Live Route Progress (Zomato Style)
                                                                                                                    </span>
                                                                                                                    <span className="text-slate-900 dark:text-white font-mono uppercase">
                                                                                                                        {(order.status === 'Delivered' || order.status === 'Completed' || order.deliveryStatus === 'Delivered') ? 'Delivered' :
                                                                                                                            (order.status === 'Out for Delivery' || order.deliveryStatus === 'On the Way' || order.deliveryStatus === 'Picked Up') ? 'Out for Delivery' :
                                                                                                                                (order.status === 'Preparing' || order.status === 'Ready') ? 'Kitchen Preparing' :
                                                                                                                                    (order.status === 'Accepted') ? 'Order Accepted' : 'Order Placed (Pending)'}
                                                                                                                    </span>
                                                                                                                </div>

                                                                                                                <div className="relative h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                                                                                                                    <div
                                                                                                                        className="absolute h-full bg-gradient-to-r from-amber-500 via-orange-500 to-emerald-500 rounded-full transition-all duration-1000"
                                                                                                                        style={{
                                                                                                                            width: (order.status === 'Delivered' || order.status === 'Completed' || order.deliveryStatus === 'Delivered') ? '100%' :
                                                                                                                                (order.status === 'Out for Delivery' || order.deliveryStatus === 'On the Way' || order.deliveryStatus === 'Picked Up') ? '66%' :
                                                                                                                                    (order.status === 'Preparing' || order.status === 'Ready' || order.status === 'Accepted') ? '35%' : '0%'
                                                                                                                        }}
                                                                                                                    ></div>
                                                                                                                </div>
                                                                                                            </div>

                                                                                                            {/* View Full Route Map Button */}
                                                                                                            <Link
                                                                                                                to={`/track/${order._id}?restaurantId=${order.restaurantId?._id || order.restaurantId || ''}`}
                                                                                                                className="w-full py-2.5 bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-orange-500/20 transition-all uppercase tracking-wider"
                                                                                                            >
                                                                                                                <Bike size={16} className="animate-bounce" /> Open Live Zomato Map Route ➔
                                                                                                            </Link>
                                                                                                        </div>
                                                                                                    )}
                                                                                                </div>
                                                                                            ))
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* Tab: Reservations */}
                                                                            {activeTab === 'reservations' && (
                                                                                <div className="space-y-6 sm:space-y-8 min-w-0 pr-0.5 sm:pr-1.5 flex-1">
                                                                                    {/* Book Table Form */}
                                                                                    <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 space-y-4 sm:space-y-6">
                                                                                        <div>
                                                                                            <h3 className="text-base sm:text-lg font-bold text-gray-900">Book A Table Reservation</h3>
                                                                                            <p className="text-gray-500 text-xs mt-0.5">Pick table, schedule date, and book instant tables</p>
                                                                                        </div>

                                                                                        <form onSubmit={handleBookReservation} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 max-w-xl">
                                                                                            <div className="space-y-0.5 min-w-0">
                                                                                                <label className="text-[9px] sm:text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Reservation Date</label>
                                                                                                <input
                                                                                                    type="date"
                                                                                                    value={resDate}
                                                                                                    onChange={(e) => setResDate(e.target.value)}
                                                                                                    className="w-full bg-gray-50/80 hover:bg-gray-50 border border-gray-200 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-orange-500 focus:bg-white transition-all"
                                                                                                />
                                                                                            </div>
                                                                                            <div className="space-y-0.5 min-w-0">
                                                                                                <label className="text-[9px] sm:text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Time Slot</label>
                                                                                                <input
                                                                                                    type="time"
                                                                                                    value={resTime}
                                                                                                    onChange={(e) => setResTime(e.target.value)}
                                                                                                    className="w-full bg-gray-50/80 hover:bg-gray-50 border border-gray-200 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-orange-500 focus:bg-white transition-all"
                                                                                                />
                                                                                            </div>
                                                                                            <div className="space-y-0.5 min-w-0">
                                                                                                <label className="text-[9px] sm:text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Guests Count</label>
                                                                                                <select
                                                                                                    value={resGuests}
                                                                                                    onChange={(e) => setResGuests(e.target.value)}
                                                                                                    className="w-full bg-gray-50/80 hover:bg-gray-50 border border-gray-200 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-orange-500 focus:bg-white transition-all cursor-pointer"
                                                                                                >
                                                                                                    {[1, 2, 3, 4, 5, 6, 8, 10].map(n => (
                                                                                                        <option key={n} value={n}>{n} Guests</option>
                                                                                                    ))}
                                                                                                </select>
                                                                                            </div>
                                                                                            <div className="space-y-0.5 min-w-0">
                                                                                                <label className="text-[9px] sm:text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Seating Preference</label>
                                                                                                <select
                                                                                                    value={resType}
                                                                                                    onChange={(e) => setResType(e.target.value)}
                                                                                                    className="w-full bg-gray-50/80 hover:bg-gray-50 border border-gray-200 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-orange-500 focus:bg-white transition-all cursor-pointer"
                                                                                                >
                                                                                                    <option value="Dine In">Dine-In Dining Hall</option>
                                                                                                    <option value="Rooftop">Rooftop Sky Lounge</option>
                                                                                                    <option value="Window Seat">Window view booth</option>
                                                                                                    <option value="Private Cabin">Private family cabin</option>
                                                                                                </select>
                                                                                            </div>
                                                                                            <button
                                                                                                type="submit"
                                                                                                className="col-span-full py-2 sm:py-2.5 bg-[#FF5A1F] hover:bg-[#e04f1a] text-white font-extrabold text-xs sm:text-sm rounded-lg shadow-sm shadow-[#FF5A1F]/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer mt-0.5"
                                                                                            >
                                                                                                <Calendar size={14} /> Confirm Reservation Table
                                                                                            </button>
                                                                                        </form>
                                                                                    </div>

                                                                                    {/* Reservation History List */}
                                                                                    <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 space-y-4">
                                                                                        <h3 className="font-bold text-base sm:text-lg text-gray-900">Your Booking History</h3>
                                                                                        <div className="space-y-3 min-w-0">
                                                                                            {reservations.length === 0 ? (
                                                                                                <p className="text-center py-6 text-xs text-gray-400 bg-gray-50 rounded-2xl border border-dashed border-gray-200">No table bookings scheduled.</p>
                                                                                            ) : (
                                                                                                reservations.map((res, i) => (
                                                                                                    <div key={i} className="border border-gray-100 p-3.5 sm:p-4 rounded-xl flex flex-col xs:flex-row xs:items-center justify-between gap-2.5 bg-gray-50/50 text-xs sm:text-sm">
                                                                                                        <div className="min-w-0">
                                                                                                            <p className="font-extrabold text-gray-900 text-xs sm:text-sm">{res.date} • {res.time}</p>
                                                                                                            <p className="text-[11px] text-gray-500 mt-0.5">Table for {res.guests} ({res.type})</p>
                                                                                                        </div>
                                                                                                        <span className={`self-start xs:self-auto px-2.5 py-0.5 rounded-lg text-[10px] sm:text-xs font-bold border shrink-0 ${res.statusColor}`}>{res.status}</span>
                                                                                                    </div>
                                                                                                ))
                                                                                            )}
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* Tab: Favorite Items */}
                                                                            {activeTab === 'favorites' && (
                                                                                <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 space-y-6">
                                                                                    <div>
                                                                                        <h3 className="text-lg font-bold text-gray-900">Your Favorite Items</h3>
                                                                                        <p className="text-gray-500 text-xs mt-0.5">Quick order your saved favorites</p>
                                                                                    </div>

                                                                                    {wishlist.length === 0 ? (
                                                                                        <div className="text-center py-12 text-gray-400 bg-gray-50 rounded-3xl border border-dashed border-gray-200 flex flex-col items-center justify-center gap-2">
                                                                                            <Heart size={32} className="text-gray-300" />
                                                                                            <p className="text-xs font-semibold">No favorite items saved.</p>
                                                                                            <p className="text-[10px] text-gray-500">Go to Menu and heart foods to add them here!</p>
                                                                                        </div>
                                                                                    ) : (
                                                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                                                                                            {wishlist.map(item => (
                                                                                                <div key={item._id || item.id} className="border border-gray-100 hover:border-orange-200 p-4 rounded-2xl transition-all flex items-center justify-between gap-4 bg-white shadow-sm">
                                                                                                    <div className="flex items-center gap-3">
                                                                                                        <div className="w-14 h-14 bg-gray-50 rounded-xl overflow-hidden border border-gray-100 shrink-0 flex items-center justify-center">
                                                                                                            {getItemImage(item) ? (
                                                                                                                <img
                                                                                                                    src={getItemImage(item)}
                                                                                                                    alt={item.name}
                                                                                                                    onError={(e) => { e.target.style.display = 'none'; }}
                                                                                                                    className="w-full h-full object-cover"
                                                                                                                />
                                                                                                            ) : (
                                                                                                                <div className="w-full h-full flex items-center justify-center bg-orange-50/60 text-[#FF5A1F]">
                                                                                                                    <ShoppingBag size={20} className="opacity-50" />
                                                                                                                </div>
                                                                                                            )}
                                                                                                        </div>
                                                                                                        <div>
                                                                                                            <h4 className="font-extrabold text-sm text-gray-900">{item.name}</h4>
                                                                                                            <span className="font-black text-xs text-orange-600 block mt-1">₹{item.price}</span>
                                                                                                        </div>
                                                                                                    </div>
                                                                                                    <div className="flex items-center gap-2">
                                                                                                        <button
                                                                                                            onClick={() => { addToCart(item); toast.success(`${item.name} added to cart!`); }}
                                                                                                            className="px-3 py-1.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-xl shadow-sm transition-all"
                                                                                                        >
                                                                                                            Add
                                                                                                        </button>
                                                                                                        <button
                                                                                                            onClick={() => { toggleWishlist(item); toast.success('Removed from favorites'); }}
                                                                                                            className="p-2 hover:bg-red-50 text-red-500 hover:text-red-600 rounded-xl transition-all border border-transparent hover:border-red-100"
                                                                                                            title="Remove"
                                                                                                        >
                                                                                                            <Trash2 size={16} />
                                                                                                        </button>
                                                                                                    </div>
                                                                                                </div>
                                                                                            ))}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            )}

                                                                            {/* Tab: Loyalty & Rewards */}
                                                                            {activeTab === 'loyalty' && (
                                                                                <div className="bg-white dark:bg-[#0f172a] rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 dark:border-slate-800 space-y-4 sm:space-y-6 transition-colors">
                                                                                    <div>
                                                                                        <h3 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white font-sans">Loyalty & Rewards Program</h3>
                                                                                        <p className="text-gray-500 dark:text-slate-400 text-[11px] sm:text-xs mt-0.5">Track your points, redeem rewards, and view membership tiers</p>
                                                                                    </div>

                                                                                    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-300">
                                                                                        {/* Loyalty Tier Card */}
                                                                                        <div className="loyalty-tier-card bg-gradient-to-br from-amber-50/90 via-orange-50/40 to-amber-100/40 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 rounded-2xl sm:rounded-3xl p-5 sm:p-7 text-slate-900 dark:text-white shadow-xs dark:shadow-[0_8px_30px_rgba(0,0,0,0.5)] relative overflow-hidden border border-amber-200/90 dark:border-amber-500/30 transition-colors">
                                                                                            <div className="absolute top-0 right-0 w-32 h-32 bg-amber-400/10 dark:bg-amber-400/10 rounded-full blur-2xl pointer-events-none"></div>
                                                                                            <div className="flex items-center justify-between relative z-10">
                                                                                                <div className="flex items-center gap-2.5">
                                                                                                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-tr from-[#FF5A1F] to-amber-500 text-white flex items-center justify-center shadow-md shadow-[#FF5A1F]/30 shrink-0">
                                                                                                        <Crown size={18} className="fill-white" />
                                                                                                    </div>
                                                                                                    <div>
                                                                                                        <span className="block font-black tracking-wider text-xs sm:text-sm text-slate-900 dark:text-white uppercase">{tierName} Member</span>
                                                                                                        <span className="block text-[10px] sm:text-xs text-slate-500 dark:text-slate-300 font-medium">FoodNest Rewards & VIP Club</span>
                                                                                                    </div>
                                                                                                </div>
                                                                                                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-900 dark:text-amber-300 text-xs font-black border border-amber-200 dark:border-amber-700/60 shadow-2xs">
                                                                                                    <Sparkles size={13} className="text-amber-600 dark:text-amber-400 animate-pulse" />
                                                                                                    <span>Active Tier</span>
                                                                                                </div>
                                                                                            </div>

                                                                                            <div className="mt-5 sm:mt-6 space-y-1 relative z-10">
                                                                                                <span className="text-[10px] sm:text-xs text-slate-500 dark:text-amber-400 font-black uppercase tracking-wider block">Available Balance</span>
                                                                                                <h2 className="text-3xl sm:text-5xl font-black font-sans text-slate-900 dark:text-white">
                                                                                                    {userPoints.toLocaleString()} <span className="text-lg sm:text-2xl font-bold text-[#FF5A1F] dark:text-[#ff7844]">Pts</span>
                                                                                                </h2>
                                                                                                <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">Value: ₹{(userPoints * 0.1).toFixed(2)} (Instant discount applicable at checkout)</p>
                                                                                            </div>

                                                                                            <div className="mt-5 sm:mt-6 pt-4 border-t border-amber-200/60 dark:border-slate-700/60 space-y-2 relative z-10">
                                                                                                <div className="flex justify-between text-xs font-bold">
                                                                                                    <span className="text-slate-600 dark:text-slate-200">Resto Platinum Tier Progress</span>
                                                                                                    <span className="text-[#FF5A1F] dark:text-[#ff7844] font-black">80% Complete</span>
                                                                                                </div>
                                                                                                <div className="h-2.5 bg-slate-100 dark:bg-slate-800/90 rounded-full overflow-hidden border border-amber-200/60 dark:border-slate-700/80">
                                                                                                    <div className="h-full bg-gradient-to-r from-[#FF5A1F] to-amber-500 w-[80%] rounded-full shadow-xs"></div>
                                                                                                </div>
                                                                                            </div>
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* Tab: Wallet */}
                                                                            {activeTab === 'wallet' && (
                                                                                <div className="bg-white dark:bg-[#0f172a] rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 dark:border-slate-800 space-y-4 sm:space-y-6 transition-colors">
                                                                                    <div>
                                                                                        <h3 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white font-sans">Customer Wallet</h3>
                                                                                        <p className="text-gray-500 dark:text-slate-400 text-[11px] sm:text-xs mt-0.5">Add credits, check transactions, and manage 1-click checkout options</p>
                                                                                    </div>

                                                                                    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-300">
                                                                                        {/* Wallet Card */}
                                                                                        <div className="bg-white dark:bg-[#0a0f1d] rounded-2xl sm:rounded-3xl p-4 sm:p-6 border border-gray-100 dark:border-slate-800 shadow-sm relative overflow-hidden flex flex-col justify-between transition-colors">
                                                                                            <div className="absolute top-0 right-0 w-28 h-28 bg-orange-50 dark:bg-orange-950/20 rounded-full blur-2xl pointer-events-none"></div>
                                                                                            <div className="flex justify-between items-center relative z-10">
                                                                                                <div className="flex items-center gap-2">
                                                                                                    <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-orange-100 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                                                                                                        <Wallet size={16} />
                                                                                                    </div>
                                                                                                    <span className="font-extrabold text-xs sm:text-sm text-gray-900 dark:text-white">FoodNest Secure Wallet</span>
                                                                                                </div>
                                                                                                <span className="text-[9px] sm:text-[10px] font-black text-green-700 dark:text-emerald-400 bg-green-50 dark:bg-emerald-950/50 border border-green-100 dark:border-emerald-800/60 px-2 py-0.5 rounded-full">ACTIVE</span>
                                                                                            </div>

                                                                                            <div className="relative z-10 space-y-0.5 sm:space-y-1 my-4 sm:my-5">
                                                                                                <span className="text-[9px] sm:text-[10px] text-gray-400 dark:text-slate-400 font-extrabold uppercase tracking-wider block">Wallet Balance</span>
                                                                                                <h2 className="text-3xl sm:text-5xl font-black font-sans text-gray-950 dark:text-white">₹{walletBalance.toFixed(2)}</h2>
                                                                                            </div>

                                                                                            <div className="flex gap-2 sm:gap-3 relative z-10">
                                                                                                <button
                                                                                                    onClick={handleAddFunds}
                                                                                                    className="px-4 py-2 sm:px-6 sm:py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                                                                                                >
                                                                                                    <Plus size={15} /> Add Funds
                                                                                                </button>
                                                                                            </div>
                                                                                        </div>

                                                                                        {/* Ledger records */}
                                                                                        <div className="space-y-2.5 min-w-0 pr-0.5 flex-1">
                                                                                            <h4 className="font-extrabold text-xs sm:text-sm text-gray-900 dark:text-white">Recent Transactions</h4>
                                                                                            {walletTransactions.length === 0 ? (
                                                                                                <div className="border border-dashed border-gray-200 dark:border-slate-800 rounded-xl sm:rounded-2xl p-4 sm:p-6 bg-gray-50/50 dark:bg-[#0a0f1d] text-center">
                                                                                                    <p className="text-xs font-semibold text-gray-500 dark:text-slate-400">No wallet transactions recorded yet.</p>
                                                                                                    <p className="text-[11px] text-gray-400 dark:text-slate-500 mt-0.5">Deposits and refunds will appear here in real-time.</p>
                                                                                                </div>
                                                                                            ) : (
                                                                                                walletTransactions.map(tx => (
                                                                                                    <div key={tx.id} className="border border-gray-100 dark:border-slate-800 rounded-xl sm:rounded-2xl p-3 sm:p-4 bg-gray-50/60 dark:bg-[#0a0f1d] flex justify-between items-center text-xs transition-colors">
                                                                                                        <div>
                                                                                                            <p className="font-bold text-gray-900 dark:text-white text-xs sm:text-sm">{tx.description}</p>
                                                                                                            <p className="text-[10px] text-gray-400 dark:text-slate-400 mt-0.5">{tx.date} • Ref #{tx.ref}</p>
                                                                                                        </div>
                                                                                                        <span className={`font-black text-xs sm:text-sm ${tx.type === 'credit' ? 'text-green-600 dark:text-emerald-400' : 'text-red-600 dark:text-rose-400'}`}>
                                                                                                            {tx.type === 'credit' ? `+₹${tx.amount.toFixed(2)}` : `-₹${tx.amount.toFixed(2)}`}
                                                                                                        </span>
                                                                                                    </div>
                                                                                                ))
                                                                                            )}
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* Tab: Offers & Coupons */}
                                                                            {activeTab === 'offers' && (
                                                                                <div className="bg-white dark:bg-[#0f172a] rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 dark:border-slate-800 space-y-4 sm:space-y-6 transition-colors">
                                                                                    <div>
                                                                                        <h3 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white font-sans">Offers & Coupons</h3>
                                                                                        <p className="text-gray-500 dark:text-slate-400 text-[11px] sm:text-xs mt-0.5">Apply coupons at checkout for discounts and complimentary delivery</p>
                                                                                    </div>

                                                                                    {loadingOffers ? (
                                                                                        <div className="text-center py-8">
                                                                                            <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-orange-600 mx-auto"></div>
                                                                                        </div>
                                                                                    ) : liveOffers.length === 0 ? (
                                                                                        <div className="text-center py-8 sm:py-12 text-gray-400 dark:text-slate-400 bg-gray-50 dark:bg-[#0a0f1d] rounded-2xl sm:rounded-3xl border border-dashed border-gray-200 dark:border-slate-800 p-4">
                                                                                            <p className="text-xs sm:text-sm font-bold text-gray-700 dark:text-slate-200">No active coupons available right now.</p>
                                                                                            <p className="text-[11px] sm:text-xs text-gray-500 dark:text-slate-400 mt-0.5">Check back soon when new restaurant offers are released!</p>
                                                                                        </div>
                                                                                    ) : (
                                                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-5 animate-in fade-in duration-300">
                                                                                            {liveOffers.map((offer) => (
                                                                                                <div key={offer._id || offer.code} className="border border-orange-200/80 dark:border-orange-800/60 bg-orange-50/40 dark:bg-[#0a0f1d] p-3.5 sm:p-5 rounded-xl sm:rounded-2xl space-y-3 border-dashed relative overflow-hidden flex flex-col justify-between shadow-2xs transition-colors">
                                                                                                    <div className="absolute top-0 right-0 w-20 h-20 bg-orange-500/5 rounded-full blur-xl pointer-events-none"></div>
                                                                                                    <div>
                                                                                                        <div className="flex justify-between items-center gap-2">
                                                                                                            <span className="bg-orange-600 text-white font-extrabold text-[8px] sm:text-[9px] px-2 py-0.5 rounded tracking-wide uppercase">Active Promo</span>
                                                                                                            {offer.expiresAt && (
                                                                                                                <span className="text-[9px] sm:text-[10px] font-bold text-gray-500 dark:text-slate-400">
                                                                                                                    Exp: {new Date(offer.expiresAt).toLocaleDateString()}
                                                                                                                </span>
                                                                                                            )}
                                                                                                        </div>
                                                                                                        <h4 className="font-black text-gray-900 dark:text-white text-base sm:text-xl mt-2 tracking-tight">{offer.code}</h4>
                                                                                                        <p className="text-xs sm:text-sm font-bold text-orange-600 dark:text-[#ff7844] mt-0.5">
                                                                                                            {offer.type === 'Percentage' ? `${offer.discountValue}% OFF Total Bill` :
                                                                                                                offer.type === 'Fixed Amount' ? `₹${offer.discountValue.toFixed(2)} Flat Discount` :
                                                                                                                    'FREE SHIPPING ON ORDER'}
                                                                                                        </p>
                                                                                                        {offer.minSpend > 0 && (
                                                                                                            <p className="text-[11px] sm:text-xs text-gray-600 dark:text-slate-400 mt-0.5 font-medium">Valid on orders above ₹{offer.minSpend}.</p>
                                                                                                        )}
                                                                                                    </div>
                                                                                                    <div className="flex justify-between items-center pt-2.5 border-t border-orange-100 dark:border-slate-800 text-xs gap-2">
                                                                                                        <span className="font-extrabold text-orange-950 dark:text-orange-300 font-mono tracking-wider bg-orange-100/80 dark:bg-orange-950/60 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-lg text-xs sm:text-sm border border-orange-200 dark:border-orange-800/60">
                                                                                                            {offer.code}
                                                                                                        </span>
                                                                                                        <button
                                                                                                            onClick={() => { navigator.clipboard.writeText(offer.code); toast.success(`Coupon code ${offer.code} copied!`); }}
                                                                                                            className="text-[11px] sm:text-xs font-bold bg-white dark:bg-[#131d33] hover:bg-orange-50 dark:hover:bg-orange-950/50 text-orange-600 dark:text-orange-400 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg border border-orange-200 dark:border-orange-800/60 transition-colors shadow-2xs cursor-pointer shrink-0"
                                                                                                        >
                                                                                                            Copy Code
                                                                                                        </button>
                                                                                                    </div>
                                                                                                </div>
                                                                                            ))}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            )}

                                                                            {/* Tab: Feedback & Inquiries */}
                                                                            {activeTab === 'feedback' && (
                                                                                <div className="space-y-4 sm:space-y-6">
                                                                                    <div className="bg-white dark:bg-[#0f172a] rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 dark:border-slate-800 space-y-4 sm:space-y-6 transition-colors">
                                                                                        <div>
                                                                                            <h3 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white font-sans">Feedback & Inquiries</h3>
                                                                                            <p className="text-gray-500 dark:text-slate-400 text-[11px] sm:text-xs mt-0.5">Submit inquiries, complaints, or restaurant feedback directly to administration & branch managers</p>
                                                                                        </div>

                                                                                        <form onSubmit={handleSubmitFeedback} className="space-y-3 sm:space-y-4 min-w-0 pr-0.5 flex-1">
                                                                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                                                                                <div className="space-y-1 min-w-0 flex-1">
                                                                                                    <label className="text-[10px] font-bold text-gray-400 dark:text-slate-400 uppercase tracking-wider block">Submission Type</label>
                                                                                                    <select
                                                                                                        value={feedbackType}
                                                                                                        onChange={(e) => setFeedbackType(e.target.value)}
                                                                                                        className="w-full bg-gray-50 dark:bg-[#0a0f1d] border border-gray-100 dark:border-slate-700 text-gray-900 dark:text-white rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 text-xs focus:outline-none focus:border-orange-500"
                                                                                                    >
                                                                                                        <option value="Feedback">General Feedback & Reviews</option>
                                                                                                        <option value="Complaint">Complaint / Bug Report</option>
                                                                                                        <option value="Support">Support Ticket inquiry</option>
                                                                                                        <option value="Franchise">Franchise request</option>
                                                                                                    </select>
                                                                                                </div>
                                                                                                <div className="space-y-1 min-w-0 flex-1">
                                                                                                    <label className="text-[10px] font-bold text-gray-400 dark:text-slate-400 uppercase tracking-wider block">Restaurant / Outlet (Optional)</label>
                                                                                                    <select
                                                                                                        value={feedbackRestaurantId}
                                                                                                        onChange={(e) => setFeedbackRestaurantId(e.target.value)}
                                                                                                        className="w-full bg-gray-50 dark:bg-[#0a0f1d] border border-gray-100 dark:border-slate-700 text-gray-900 dark:text-white rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 text-xs focus:outline-none focus:border-orange-500"
                                                                                                    >
                                                                                                        <option value="">General / All Outlets</option>
                                                                                                        {registeredRestaurants.map(rest => (
                                                                                                            <option key={rest._id} value={rest._id}>{rest.name}</option>
                                                                                                        ))}
                                                                                                    </select>
                                                                                                </div>
                                                                                                <div className="space-y-1 min-w-0 flex-1">
                                                                                                    <label className="text-[10px] font-bold text-gray-400 dark:text-slate-400 uppercase tracking-wider block">Subject Summary</label>
                                                                                                    <input
                                                                                                        type="text"
                                                                                                        placeholder="E.g. Food quality, delivery delay..."
                                                                                                        value={feedbackSubject}
                                                                                                        onChange={(e) => setFeedbackSubject(e.target.value)}
                                                                                                        className="w-full bg-gray-50 dark:bg-[#0a0f1d] border border-gray-100 dark:border-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 rounded-xl px-3 py-2 sm:px-4 sm:py-2.5 text-xs focus:outline-none focus:border-orange-500"
                                                                                                    />
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="space-y-1 min-w-0 flex-1">
                                                                                                <label className="text-[10px] font-bold text-gray-400 dark:text-slate-400 uppercase tracking-wider block">Message Details</label>
                                                                                                <textarea
                                                                                                    rows={3}
                                                                                                    placeholder="Write your review, support question, or complaint detail here..."
                                                                                                    value={feedbackMessage}
                                                                                                    onChange={(e) => setFeedbackMessage(e.target.value)}
                                                                                                    className="w-full bg-gray-50 dark:bg-[#0a0f1d] border border-gray-100 dark:border-slate-700 text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 rounded-xl p-3 text-xs focus:outline-none focus:border-orange-500 resize-none"
                                                                                                />
                                                                                            </div>
                                                                                            <button
                                                                                                type="submit"
                                                                                                disabled={submittingFeedback}
                                                                                                className="px-5 py-2.5 bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white font-extrabold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
                                                                                            >
                                                                                                {submittingFeedback ? 'Submitting...' : 'Submit Ticket'}
                                                                                            </button>
                                                                                        </form>
                                                                                    </div>

                                                                                    {/* My Submitted Tickets */}
                                                                                    <div className="bg-white dark:bg-[#0f172a] rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm border border-gray-100 dark:border-slate-800 space-y-3 transition-colors">
                                                                                        <h4 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">My Submitted Tickets & Inquiries</h4>
                                                                                        {loadingInquiries ? (
                                                                                            <p className="text-xs text-gray-400 dark:text-slate-400 py-3">Loading tickets...</p>
                                                                                        ) : myInquiries.length === 0 ? (
                                                                                            <p className="text-xs text-gray-400 dark:text-slate-400 py-3">No tickets submitted yet.</p>
                                                                                        ) : (
                                                                                            <div className="space-y-2.5">
                                                                                                {myInquiries.map((inq) => (
                                                                                                    <div key={inq._id} className="p-3 rounded-xl border border-gray-100 dark:border-slate-800 bg-gray-50/60 dark:bg-[#0a0f1d] flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors">
                                                                                                        <div className="min-w-0">
                                                                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                                                                <span className="font-bold text-xs text-gray-900 dark:text-white">{inq.subject}</span>
                                                                                                                {inq.restaurantName && inq.restaurantName !== 'General' && (
                                                                                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-400">{inq.restaurantName}</span>
                                                                                                                )}
                                                                                                            </div>
                                                                                                            <p className="text-xs text-gray-600 dark:text-slate-300 mt-0.5">{inq.message}</p>
                                                                                                            <p className="text-[10px] text-gray-400 dark:text-slate-400 mt-1">{new Date(inq.createdAt).toLocaleString()}</p>
                                                                                                        </div>
                                                                                                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0 self-start sm:self-center border ${inq.status === 'Resolved' ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-800/60' :
                                                                                                            inq.status === 'In Progress' ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/60 dark:border-amber-800/60' :
                                                                                                                'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200/60 dark:border-blue-800/60'
                                                                                                            }`}>
                                                                                                            {inq.status || 'New'}
                                                                                                        </span>
                                                                                                    </div>
                                                                                                ))}
                                                                                            </div>
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* Tab: My Reviews & Landing Page Testimonials */}
                                                                            {activeTab === 'reviews' && (
                                                                                <div className="space-y-4 sm:space-y-6">
                                                                                    {/* Review Submission Card */}
                                                                                    <div className="bg-white dark:bg-[#0f172a] rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 dark:border-slate-800 space-y-4 sm:space-y-6 transition-colors">
                                                                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 dark:border-slate-800 pb-3">
                                                                                            <div>
                                                                                                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-950/40 text-[#FF5A1F] dark:text-[#ff7844] text-[9px] sm:text-[10px] font-black uppercase tracking-wider mb-1">
                                                                                                    <Sparkles size={11} />
                                                                                                    <span>Landing Page Testimonials</span>
                                                                                                </div>
                                                                                                <h3 className="text-lg sm:text-xl font-black text-gray-900 dark:text-white tracking-tight font-sans">Share Your FoodNest Story</h3>
                                                                                                <p className="text-gray-500 dark:text-slate-400 text-[11px] sm:text-xs mt-0.5">
                                                                                                    Submitted reviews are verified by our team and featured under <strong>"What Our Customers Say"</strong> once approved!
                                                                                                </p>
                                                                                            </div>
                                                                                            <Link
                                                                                                to="/"
                                                                                                target="_blank"
                                                                                                className="text-xs font-bold text-[#FF5A1F] hover:underline flex items-center gap-1 self-start sm:self-auto"
                                                                                            >
                                                                                                <span>Preview Landing Page</span>
                                                                                                <ChevronRight size={14} />
                                                                                            </Link>
                                                                                        </div>

                                                                                        <form onSubmit={handleSubmitCustomerReview} className="space-y-3.5 sm:space-y-4">
                                                                                            {/* Star Rating Picker */}
                                                                                            <div className="space-y-1.5">
                                                                                                <div className="flex items-center justify-between">
                                                                                                    <label className="text-[10px] sm:text-[11px] font-bold text-gray-500 dark:text-slate-400 uppercase tracking-wider block">
                                                                                                        Your Overall Rating
                                                                                                    </label>
                                                                                                    <span className="text-[11px] sm:text-xs font-black text-amber-950 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/60 px-2 py-0.5 rounded-full">
                                                                                                        {reviewRating === 5 ? '5.0 ★ Exceptional!' : reviewRating === 4 ? '4.0 ★ Great!' : reviewRating === 3 ? '3.0 ★ Good' : reviewRating === 2 ? '2.0 ★ Fair' : '1.0 ★ Poor'}
                                                                                                    </span>
                                                                                                </div>
                                                                                                <div className="flex items-center gap-1">
                                                                                                    {[1, 2, 3, 4, 5].map((star) => (
                                                                                                        <button
                                                                                                            key={star}
                                                                                                            type="button"
                                                                                                            onClick={() => setReviewRating(star)}
                                                                                                            className="p-1 -ml-1 first:ml-0 transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                                                                                                            aria-label={`Rate ${star} star`}
                                                                                                        >
                                                                                                            <Star
                                                                                                                size={24}
                                                                                                                className={reviewRating >= star ? 'fill-amber-400 text-amber-400' : 'text-gray-200 dark:text-slate-700'}
                                                                                                            />
                                                                                                        </button>
                                                                                                    ))}
                                                                                                </div>
                                                                                            </div>

                                                                                            {/* Review Text Area */}
                                                                                            <div>
                                                                                                <label className="text-[10px] sm:text-[11px] font-bold text-gray-500 dark:text-slate-400 uppercase tracking-wider block mb-1">
                                                                                                    Your Review / Feedback
                                                                                                </label>
                                                                                                <textarea
                                                                                                    rows={3}
                                                                                                    value={reviewText}
                                                                                                    onChange={(e) => setReviewText(e.target.value)}
                                                                                                    placeholder="Write your experience... What dishes did you love? How was the service?"
                                                                                                    required
                                                                                                    className="w-full bg-gray-50 dark:bg-[#0a0f1d] border border-gray-200 dark:border-slate-700 focus:border-[#FF5A1F] dark:focus:border-[#FF5A1F] focus:bg-white dark:focus:bg-[#0f172a] rounded-xl p-3 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none transition-all resize-none"
                                                                                                />
                                                                                            </div>

                                                                                            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 pt-1">
                                                                                                <p className="text-[10px] sm:text-[11px] text-slate-400 dark:text-slate-400">
                                                                                                    Posting as <strong className="text-slate-700 dark:text-slate-200">{user?.name || 'Customer'}</strong>
                                                                                                </p>
                                                                                                <button
                                                                                                    type="submit"
                                                                                                    disabled={submittingReview}
                                                                                                    className="w-full sm:w-auto px-4 py-2.5 sm:px-5 sm:py-2.5 bg-[#FF5A1F] hover:bg-[#e04f1a] text-white font-bold text-xs rounded-xl shadow-xs hover:shadow-sm transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                                                                                                >
                                                                                                    {submittingReview ? (
                                                                                                        <span>Submitting...</span>
                                                                                                    ) : (
                                                                                                        <>
                                                                                                            <Sparkles size={14} />
                                                                                                            <span>Submit Review for Approval</span>
                                                                                                        </>
                                                                                                    )}
                                                                                                </button>
                                                                                            </div>
                                                                                        </form>
                                                                                    </div>

                                                                                    {/* My Previously Submitted Reviews */}
                                                                                    <div className="bg-white dark:bg-[#0f172a] rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-8 shadow-sm border border-gray-100 dark:border-slate-800 space-y-3 sm:space-y-4 transition-colors">
                                                                                        <h4 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">Your Submitted Reviews ({myReviews.length})</h4>
                                                                                        {loadingMyReviews ? (
                                                                                            <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-400">Loading your reviews...</div>
                                                                                        ) : myReviews.length === 0 ? (
                                                                                            <div className="py-6 text-center bg-slate-50 dark:bg-[#0a0f1d] rounded-xl sm:rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-4">
                                                                                                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">You haven't posted any reviews yet.</p>
                                                                                                <p className="text-[10px] sm:text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">Submit your first review above and see it featured live on the front page!</p>
                                                                                            </div>
                                                                                        ) : (
                                                                                            <div className="space-y-2.5">
                                                                                                {myReviews.map((rev) => (
                                                                                                    <div key={rev._id} className="submitted-review-item p-3.5 sm:p-4 rounded-xl sm:rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start sm:items-center justify-between gap-3 transition-colors">
                                                                                                        <div className="space-y-1 flex-1 min-w-0">
                                                                                                            <div className="flex items-center gap-1.5 flex-wrap">
                                                                                                                <div className="flex items-center gap-0.5 text-amber-400">
                                                                                                                    {[...Array(Number(rev.rating) || 5)].map((_, i) => (
                                                                                                                        <Star key={i} size={11} className="fill-amber-400" />
                                                                                                                    ))}
                                                                                                                </div>
                                                                                                                <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${
                                                                                                                    rev.status === 'Approved'
                                                                                                                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-800/60'
                                                                                                                        : rev.status === 'Rejected'
                                                                                                                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200/60 dark:border-rose-800/60'
                                                                                                                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200/60 dark:border-amber-800/60'
                                                                                                                }`}>
                                                                                                                    {rev.status === 'Approved' ? 'Approved (Live)' : rev.status === 'Rejected' ? 'Rejected' : 'Pending Approval'}
                                                                                                                </span>
                                                                                                                <span className="text-[9px] text-slate-400 dark:text-slate-400">
                                                                                                                    {new Date(rev.createdAt).toLocaleDateString()}
                                                                                                                </span>
                                                                                                            </div>
                                                                                                            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 font-medium italic break-words mt-1">
                                                                                                                "{rev.reviewText}"
                                                                                                            </p>
                                                                                                        </div>
                                                                                                        <button
                                                                                                            onClick={() => handleDeleteCustomerReview(rev._id)}
                                                                                                            className="p-1.5 text-slate-400 dark:text-slate-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer shrink-0"
                                                                                                            title="Delete Review"
                                                                                                        >
                                                                                                            <Trash2 size={15} />
                                                                                                        </button>
                                                                                                    </div>
                                                                                                ))}
                                                                                            </div>
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* Tab: Profile & Settings - Placed First */}
                                                                            {activeTab === 'profile' && (
                                                                                <div className="space-y-6 min-w-0 pr-1.5 flex-1 text-left">
                                                                                    {/* Profile Header Summary Card */}
                                                                                    <div className="bg-white rounded-3xl p-5 sm:p-7 shadow-xs border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                                                                        <div className="flex items-center gap-4 min-w-0">
                                                                                            <div className="relative shrink-0">
                                                                                                <div
                                                                                                    onClick={() => !uploadingPhoto && profilePhotoInputRef.current?.click()}
                                                                                                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-slate-950 text-white flex items-center justify-center font-black text-2xl sm:text-3xl ring-3 ring-amber-400 shadow-md overflow-hidden cursor-pointer"
                                                                                                    title="Click to upload profile photo"
                                                                                                >
                                                                                                    {user?.profileImage ? (
                                                                                                        <img src={user.profileImage} alt={user?.name || 'Profile'} className="w-full h-full object-cover" />
                                                                                                    ) : (
                                                                                                        <span>{user?.name ? user.name.charAt(0).toUpperCase() : 'U'}</span>
                                                                                                    )}
                                                                                                </div>
                                                                                                <input
                                                                                                    ref={profilePhotoInputRef}
                                                                                                    type="file"
                                                                                                    accept="image/*"
                                                                                                    onChange={handleProfilePhotoChange}
                                                                                                    className="hidden"
                                                                                                />
                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={uploadingPhoto}
                                                                                                    onClick={() => profilePhotoInputRef.current?.click()}
                                                                                                    className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 flex items-center justify-center border-2 border-white shadow-xs cursor-pointer transition-colors disabled:opacity-60"
                                                                                                    title="Change Photo"
                                                                                                    aria-label="Change Photo"
                                                                                                >
                                                                                                    <Camera size={13} strokeWidth={2.5} />
                                                                                                </button>
                                                                                            </div>
                                                                                            <div className="min-w-0 text-left">
                                                                                                <h2 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight leading-tight truncate">
                                                                                                    {user?.name || profileName || 'Customer'}
                                                                                                </h2>
                                                                                                <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
                                                                                                    {user?.email || 'customer@example.com'}
                                                                                                </p>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={uploadingPhoto}
                                                                                                    onClick={() => profilePhotoInputRef.current?.click()}
                                                                                                    className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-[#FF5A1F] hover:text-[#e04810] cursor-pointer disabled:opacity-60"
                                                                                                >
                                                                                                    <Camera size={12} />
                                                                                                    <span>{uploadingPhoto ? 'Uploading...' : 'Change Photo'}</span>
                                                                                                </button>
                                                                                            </div>
                                                                                        </div>

                                                                                        <div className="flex items-center gap-2 self-start sm:self-center">
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() => setIsEditProfileOpen(prev => !prev)}
                                                                                                className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 hover:border-orange-200 bg-white hover:bg-orange-50/70 text-slate-700 hover:text-[#FF5A1F] text-xs font-bold shadow-2xs transition-all cursor-pointer"
                                                                                            >
                                                                                                <Edit2 size={13} />
                                                                                                <span>{isEditProfileOpen ? 'Cancel Edit' : 'Edit Profile'}</span>
                                                                                            </button>
                                                                                        </div>
                                                                                    </div>

                                                                                    {/* Profile Details (View Mode vs Edit Mode) */}
                                                                                    {!isEditProfileOpen ? (
                                                                                        <div className="space-y-6">
                                                                                            {/* ACCOUNT Navigation Section (Matches Image 3) */}
                                                                                            <div className="space-y-2">
                                                                                                <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 pl-1 text-left">ACCOUNT</h3>
                                                                                                <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs divide-y divide-slate-100 overflow-hidden">
                                                                                                    {/* My Orders */}
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => {
                                                                                                            setActiveTab('orders');
                                                                                                            navigate('/profile?tab=orders', { replace: true });
                                                                                                        }}
                                                                                                        className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition-colors text-left cursor-pointer group"
                                                                                                    >
                                                                                                        <div className="flex items-center gap-3.5">
                                                                                                            <div className="w-10 h-10 rounded-2xl bg-orange-50 text-[#FF5A1F] flex items-center justify-center group-hover:scale-105 transition-transform">
                                                                                                                <ShoppingBag size={18} />
                                                                                                            </div>
                                                                                                            <div>
                                                                                                                <span className="text-sm font-bold text-slate-800 group-hover:text-[#FF5A1F] transition-colors">My Orders</span>
                                                                                                                <p className="text-[11px] text-slate-400 font-medium">Track active orders & order history</p>
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <ChevronRight size={16} className="text-slate-400 group-hover:text-[#FF5A1F] group-hover:translate-x-0.5 transition-all" />
                                                                                                    </button>

                                                                                                    {/* Wishlist */}
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => setIsWishlistOpen ? setIsWishlistOpen(true) : null}
                                                                                                        className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition-colors text-left cursor-pointer group"
                                                                                                    >
                                                                                                        <div className="flex items-center gap-3.5">
                                                                                                            <div className="w-10 h-10 rounded-2xl bg-pink-50 text-pink-500 flex items-center justify-center group-hover:scale-105 transition-transform">
                                                                                                                <Heart size={18} />
                                                                                                            </div>
                                                                                                            <div>
                                                                                                                <span className="text-sm font-bold text-slate-800 group-hover:text-pink-600 transition-colors">Wishlist</span>
                                                                                                                <p className="text-[11px] text-slate-400 font-medium">{wishlist?.length || 0} saved favorite dishes</p>
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <ChevronRight size={16} className="text-slate-400 group-hover:text-pink-500 group-hover:translate-x-0.5 transition-all" />
                                                                                                    </button>

                                                                                                    {/* Saved Addresses */}
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => setIsAddressesModalOpen(true)}
                                                                                                        className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition-colors text-left cursor-pointer group"
                                                                                                    >
                                                                                                        <div className="flex items-center gap-3.5">
                                                                                                            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-500 flex items-center justify-center group-hover:scale-105 transition-transform">
                                                                                                                <MapPin size={18} />
                                                                                                            </div>
                                                                                                            <div>
                                                                                                                <span className="text-sm font-bold text-slate-800 group-hover:text-blue-600 transition-colors">Saved Addresses</span>
                                                                                                                <p className="text-[11px] text-slate-400 font-medium truncate max-w-xs sm:max-w-md">{profileAddress || user?.address || 'Manage home, office & delivery addresses'}</p>
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <ChevronRight size={16} className="text-slate-400 group-hover:text-blue-500 group-hover:translate-x-0.5 transition-all" />
                                                                                                    </button>

                                                                                                    {/* Connect Wallet & Balance */}
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => {
                                                                                                            setActiveTab('wallet');
                                                                                                            navigate('/profile?tab=wallet', { replace: true });
                                                                                                        }}
                                                                                                        className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition-colors text-left cursor-pointer group"
                                                                                                    >
                                                                                                        <div className="flex items-center gap-3.5">
                                                                                                            <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                                                                                                                <Wallet size={18} />
                                                                                                            </div>
                                                                                                            <div>
                                                                                                                <span className="text-sm font-bold text-slate-800 group-hover:text-amber-600 transition-colors">Connect Wallet & Balance</span>
                                                                                                                <p className="text-[11px] text-slate-400 font-medium">Digital food wallet & transaction credits</p>
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <div className="flex items-center gap-2">
                                                                                                            <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-black">
                                                                                                                ₹{walletBalance.toFixed(0)}
                                                                                                            </span>
                                                                                                            <ChevronRight size={16} className="text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all" />
                                                                                                        </div>
                                                                                                    </button>

                                                                                                    {/* Payment Methods */}
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => setIsPaymentMethodsModalOpen(true)}
                                                                                                        className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition-colors text-left cursor-pointer group"
                                                                                                    >
                                                                                                        <div className="flex items-center gap-3.5">
                                                                                                            <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                                                                                                                <CreditCard size={18} />
                                                                                                            </div>
                                                                                                            <div>
                                                                                                                <span className="text-sm font-bold text-slate-800 group-hover:text-emerald-600 transition-colors">Payment Methods</span>
                                                                                                                <p className="text-[11px] text-slate-400 font-medium">UPI, Cards & NetBanking options</p>
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <ChevronRight size={16} className="text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all" />
                                                                                                    </button>

                                                                                                    {/* My Bookings */}
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => {
                                                                                                            setActiveTab('reservations');
                                                                                                            navigate('/profile?tab=reservations', { replace: true });
                                                                                                        }}
                                                                                                        className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition-colors text-left cursor-pointer group"
                                                                                                    >
                                                                                                        <div className="flex items-center gap-3.5">
                                                                                                            <div className="w-10 h-10 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                                                                                                                <Calendar size={18} />
                                                                                                            </div>
                                                                                                            <div>
                                                                                                                <span className="text-sm font-bold text-slate-800 group-hover:text-purple-600 transition-colors">My Bookings</span>
                                                                                                                <p className="text-[11px] text-slate-400 font-medium">Reserved dining tables & confirmations</p>
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <ChevronRight size={16} className="text-slate-400 group-hover:text-purple-600 group-hover:translate-x-0.5 transition-all" />
                                                                                                    </button>
                                                                                                </div>
                                                                                            </div>

                                                                                            {/* MY ACTIVITY Section (Matches Image 3) */}
                                                                                            <div className="space-y-2">
                                                                                                <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 pl-1 text-left">MY ACTIVITY</h3>
                                                                                                <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5">
                                                                                                    <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                                                                                                        <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                                                                                                            <Eye size={17} />
                                                                                                        </div>
                                                                                                        <h4 className="text-sm font-bold text-slate-800">Recently Viewed</h4>
                                                                                                    </div>
                                                                                                    <div className="py-6 flex flex-col items-center justify-center text-center space-y-2">
                                                                                                        <div className="w-12 h-12 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-300">
                                                                                                            <Clock size={20} />
                                                                                                        </div>
                                                                                                        <p className="text-xs font-bold text-slate-500">No recently viewed items</p>
                                                                                                        <p className="text-[11px] text-slate-400">Items you explore on the menu will show up here</p>
                                                                                                    </div>
                                                                                                </div>
                                                                                            </div>

                                                                                            {/* Personal Details Information */}
                                                                                            <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-xs border border-slate-200/90 space-y-6">
                                                                                                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                                                                                                    <div>
                                                                                                        <h3 className="text-base sm:text-lg font-bold text-slate-900">Personal Information</h3>
                                                                                                        <p className="text-slate-500 text-xs mt-0.5">Your contact details and default delivery address</p>
                                                                                                    </div>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => setIsEditProfileOpen(true)}
                                                                                                        className="flex items-center gap-1.5 text-xs font-bold text-[#FF5A1F] hover:underline cursor-pointer"
                                                                                                    >
                                                                                                        <Edit2 size={12} />
                                                                                                        <span>Edit Details</span>
                                                                                                    </button>
                                                                                                </div>

                                                                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                                                                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
                                                                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                                                                                            <User size={12} className="text-slate-400" /> Full Name
                                                                                                        </span>
                                                                                                        <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                                                                                                            {profileName || user?.name || 'Not provided'}
                                                                                                        </p>
                                                                                                    </div>

                                                                                                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
                                                                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                                                                                            <Phone size={12} className="text-slate-400" /> Mobile Number
                                                                                                        </span>
                                                                                                        <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                                                                                                            {profilePhone || user?.phoneNumber || user?.phone || 'No phone number added'}
                                                                                                        </p>
                                                                                                    </div>

                                                                                                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
                                                                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                                                                                            <Mail size={12} className="text-slate-400" /> Email Address
                                                                                                        </span>
                                                                                                        <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                                                                                                            {user?.email || 'Not provided'}
                                                                                                        </p>
                                                                                                    </div>

                                                                                                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
                                                                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                                                                                            <Lock size={12} className="text-slate-400" /> Account Security
                                                                                                        </span>
                                                                                                        <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                                                                                                            •••••••• (Protected)
                                                                                                        </p>
                                                                                                    </div>

                                                                                                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1 col-span-full">
                                                                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                                                                                            <MapPin size={12} className="text-slate-400" /> Default Delivery Address
                                                                                                        </span>
                                                                                                        <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                                                                                                            {profileAddress || user?.address || 'No default delivery address set yet'}
                                                                                                        </p>
                                                                                                    </div>
                                                                                                </div>

                                                                                                <div className="pt-2 flex justify-end">
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => setIsEditProfileOpen(true)}
                                                                                                        className="px-5 py-2.5 bg-[#FF5A1F] hover:bg-orange-600 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                                                                                                    >
                                                                                                        <Edit2 size={13} />
                                                                                                        <span>Edit Profile</span>
                                                                                                    </button>
                                                                                                </div>
                                                                                            </div>
                                                                                        </div>
                                                                                    ) : (
                                                                                        <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-orange-200/90 space-y-6 animate-in fade-in duration-200">
                                                                                            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                                                                                                <div>
                                                                                                    <h3 className="text-base sm:text-lg font-bold text-slate-900">Edit Profile &amp; Settings</h3>
                                                                                                    <p className="text-slate-500 text-xs mt-0.5">Update your contact name, phone, address, and password settings</p>
                                                                                                </div>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    onClick={() => setIsEditProfileOpen(false)}
                                                                                                    className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                                                                                                >
                                                                                                    <X size={16} />
                                                                                                </button>
                                                                                            </div>

                                                                                            <form onSubmit={handleUpdateProfile} className="space-y-4 min-w-0 pr-1.5 flex-1">
                                                                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                                                                    <div className="space-y-1 min-w-0 pr-1.5 flex-1">
                                                                                                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Full Name</label>
                                                                                                        <div className="relative">
                                                                                                            <span className="absolute left-3.5 top-3 text-slate-400"><User size={14} /></span>
                                                                                                            <input
                                                                                                                type="text"
                                                                                                                value={profileName}
                                                                                                                onChange={(e) => setProfileName(e.target.value)}
                                                                                                                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs focus:bg-white focus:outline-none focus:border-[#FF5A1F] font-bold"
                                                                                                                placeholder="Your full name"
                                                                                                            />
                                                                                                        </div>
                                                                                                    </div>
                                                                                                    <div className="space-y-1 min-w-0 pr-1.5 flex-1">
                                                                                                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Phone Number</label>
                                                                                                        <div className="relative">
                                                                                                            <span className="absolute left-3.5 top-3 text-slate-400"><Phone size={14} /></span>
                                                                                                            <input
                                                                                                                type="tel"
                                                                                                                inputMode="numeric"
                                                                                                                maxLength={10}
                                                                                                                pattern="[6-9][0-9]{9}"
                                                                                                                value={profilePhone}
                                                                                                                onChange={(e) => setProfilePhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                                                                                                                placeholder="10-digit mobile number"
                                                                                                                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs focus:bg-white focus:outline-none focus:border-[#FF5A1F]"
                                                                                                            />
                                                                                                        </div>
                                                                                                    </div>
                                                                                                    <div className="space-y-1 col-span-full">
                                                                                                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Default Delivery Address</label>
                                                                                                        <div className="relative">
                                                                                                            <span className="absolute left-3.5 top-3 text-slate-400"><MapPin size={14} /></span>
                                                                                                            <input
                                                                                                                type="text"
                                                                                                                placeholder="Street name, floor, city, postal code..."
                                                                                                                value={profileAddress}
                                                                                                                onChange={(e) => setProfileAddress(e.target.value)}
                                                                                                                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs focus:bg-white focus:outline-none focus:border-[#FF5A1F]"
                                                                                                            />
                                                                                                        </div>
                                                                                                    </div>
                                                                                                </div>

                                                                                                <div className="border-t border-slate-100 pt-5 space-y-4">
                                                                                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Security Update (Optional)</p>
                                                                                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                                                                        <div className="space-y-1 min-w-0 flex-1">
                                                                                                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Current Password</label>
                                                                                                            <div className="relative">
                                                                                                                <span className="absolute left-3.5 top-3 text-slate-400"><Lock size={14} /></span>
                                                                                                                <input
                                                                                                                    type="password"
                                                                                                                    value={currentPassword}
                                                                                                                    onChange={(e) => setCurrentPassword(e.target.value)}
                                                                                                                    placeholder="••••••••"
                                                                                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs focus:bg-white focus:outline-none focus:border-[#FF5A1F]"
                                                                                                                />
                                                                                                            </div>
                                                                                                        </div>
                                                                                                        <div className="space-y-1 min-w-0 flex-1">
                                                                                                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">New Password</label>
                                                                                                            <div className="relative">
                                                                                                                <span className="absolute left-3.5 top-3 text-slate-400"><Lock size={14} /></span>
                                                                                                                <input
                                                                                                                    type="password"
                                                                                                                    value={newPassword}
                                                                                                                    onChange={(e) => setNewPassword(e.target.value)}
                                                                                                                    placeholder="Minimum 8 characters"
                                                                                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs focus:bg-white focus:outline-none focus:border-[#FF5A1F]"
                                                                                                                />
                                                                                                            </div>
                                                                                                            <PasswordStrengthMeter password={newPassword} className="mt-2" />
                                                                                                        </div>
                                                                                                        <div className="space-y-1 min-w-0 flex-1">
                                                                                                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Confirm Password</label>
                                                                                                            <div className="relative">
                                                                                                                <span className="absolute left-3.5 top-3 text-slate-400"><Lock size={14} /></span>
                                                                                                                <input
                                                                                                                    type={showConfirmNewPassword ? 'text' : 'password'}
                                                                                                                    value={confirmNewPassword}
                                                                                                                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                                                                                                                    placeholder="Re-enter new password"
                                                                                                                    className={`w-full bg-slate-50 border rounded-xl pl-10 pr-9 py-2.5 text-xs focus:bg-white focus:outline-none ${
                                                                                                                        confirmNewPassword && newPassword !== confirmNewPassword
                                                                                                                            ? 'border-red-400 focus:border-red-500'
                                                                                                                            : 'border-slate-200 focus:border-[#FF5A1F]'
                                                                                                                    }`}
                                                                                                                />
                                                                                                                <button
                                                                                                                    type="button"
                                                                                                                    onClick={() => setShowConfirmNewPassword(prev => !prev)}
                                                                                                                    aria-label={showConfirmNewPassword ? 'Hide password' : 'Show password'}
                                                                                                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                                                                                                >
                                                                                                                    {showConfirmNewPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                                                                                                                </button>
                                                                                                            </div>
                                                                                                            {confirmNewPassword && newPassword !== confirmNewPassword && (
                                                                                                                <p className="text-[11px] text-red-500 font-semibold mt-1">Passwords do not match</p>
                                                                                                            )}
                                                                                                        </div>
                                                                                                    </div>
                                                                                                </div>

                                                                                                <div className="flex justify-end gap-3 pt-2">
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={() => setIsEditProfileOpen(false)}
                                                                                                        className="px-5 py-2.5 border border-slate-200 text-slate-700 text-xs font-bold rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
                                                                                                    >
                                                                                                        Cancel
                                                                                                    </button>
                                                                                                    <button
                                                                                                        type="submit"
                                                                                                        disabled={Boolean(newPassword && newPassword !== confirmNewPassword)}
                                                                                                        className="px-6 py-2.5 bg-[#FF5A1F] hover:bg-orange-600 text-white font-extrabold text-xs rounded-xl shadow-md shadow-[#FF5A1F]/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                                                                                    >
                                                                                                        Save Profile Changes
                                                                                                    </button>
                                                                                                </div>
                                                                                            </form>
                                                                                        </div>
                                                                                    )}

                                                                                    <ThemeSettingCard />
                                                                                    <div className="flex justify-center pt-1">
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={logout}
                                                                                            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 transition-colors cursor-pointer"
                                                                                        >
                                                                                            <LogOut size={14} />
                                                                                            <span>Sign Out of Account</span>
                                                                                        </button>
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                        </div>

                                                                    </div>
                                                                </div>

                                                                {/* Beautiful Custom Add Funds Modal */}
                                                                {isAddFundsOpen && (
                                                                    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                                                                        <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-sm w-full border border-gray-100 shadow-2xl space-y-6 animate-in zoom-in-95 duration-200 text-left">
                                                                            <div className="flex justify-between items-center">
                                                                                <div className="flex items-center gap-3">
                                                                                    <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center">
                                                                                        <Wallet size={20} />
                                                                                    </div>
                                                                                    <div>
                                                                                        <h3 className="font-extrabold text-gray-950 text-base">Add Funds to Wallet</h3>
                                                                                        <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Fast & Secure Deposit</p>
                                                                                    </div>
                                                                                </div>
                                                                            </div>

                                                                            <div className="space-y-4 min-w-0 pr-1.5 flex-1">
                                                                                <div className="space-y-1 min-w-0 pr-1.5 flex-1">
                                                                                    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Deposit Amount (₹)</label>
                                                                                    <div className="relative">
                                                                                        <span className="absolute left-4 top-3 text-gray-400 font-bold text-sm">₹</span>
                                                                                        <input
                                                                                            type="number"
                                                                                            value={addFundsAmount}
                                                                                            onChange={(e) => setAddFundsAmount(e.target.value)}
                                                                                            className="w-full bg-gray-50 border border-gray-100 rounded-xl pl-8 pr-4 py-2.5 text-sm font-bold focus:outline-none focus:border-orange-500"
                                                                                            placeholder="500"
                                                                                            autoFocus
                                                                                        />
                                                                                    </div>
                                                                                </div>

                                                                                {/* Quick Amount Suggestion Tags */}
                                                                                <div className="flex gap-2">
                                                                                    {[100, 200, 500, 1000].map(amt => (
                                                                                        <button
                                                                                            key={amt}
                                                                                            type="button"
                                                                                            onClick={() => setAddFundsAmount(amt.toString())}
                                                                                            className={`flex-1 py-1.5 text-xs font-bold rounded-lg border transition-all ${addFundsAmount === amt.toString()
                                                                                                ? 'bg-orange-50 text-orange-600 border-orange-200 shadow-sm'
                                                                                                : 'bg-gray-50 text-gray-600 border-gray-100 hover:bg-gray-100'
                                                                                                }`}
                                                                                        >
                                                                                            +₹{amt}
                                                                                        </button>
                                                                                    ))}
                                                                                </div>
                                                                            </div>

                                                                            <div className="flex gap-3 pt-2">
                                                                                <button
                                                                                    onClick={() => setIsAddFundsOpen(false)}
                                                                                    className="flex-1 py-2.5 border border-gray-200 text-gray-700 font-bold text-xs rounded-xl hover:bg-gray-50 transition-all cursor-pointer text-center"
                                                                                >
                                                                                    Cancel
                                                                                </button>
                                                                                <button
                                                                                    onClick={async () => {
                                                                                        const val = parseFloat(addFundsAmount);
                                                                                        if (val > 0) {
                                                                                            try {
                                                                                                const client = api || defaultApi;
                                                                                                const { data } = await client.post('/users/wallet/deposit', { amount: val });
                                                                                                setWalletBalance(Number(data.walletBalance || 0));
                                                                                                setWalletTransactions(Array.isArray(data.walletTransactions) ? data.walletTransactions : []);
                                                                                                if (typeof updateUser === 'function') {
                                                                                                    updateUser({ walletBalance: data.walletBalance, walletTransactions: data.walletTransactions });
                                                                                                }
                                                                                                toast.success(`₹${val.toFixed(2)} added to your wallet!`);
                                                                                                setIsAddFundsOpen(false);
                                                                                            } catch (err) {
                                                                                                toast.error(err?.response?.data?.message || 'Failed to deposit funds to wallet');
                                                                                            }
                                                                                        } else {
                                                                                            toast.error("Please enter a valid positive amount");
                                                                                        }
                                                                                    }}
                                                                                    className="flex-1 py-2.5 bg-orange-600 hover:bg-orange-700 text-white font-extrabold text-xs rounded-xl shadow-md shadow-orange-600/10 transition-all cursor-pointer text-center"
                                                                                >
                                                                                    Deposit
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                {/* Saved Addresses Modal */}
                                                                {isAddressesModalOpen && (
                                                                    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                                                                        <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-gray-100 shadow-2xl space-y-5 animate-in zoom-in-95 duration-200 text-left">
                                                                            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                                                                                <div className="flex items-center gap-3">
                                                                                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                                                                                        <MapPin size={20} />
                                                                                    </div>
                                                                                    <div>
                                                                                        <h3 className="font-extrabold text-slate-900 text-base">Saved Addresses</h3>
                                                                                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Manage Delivery Locations</p>
                                                                                    </div>
                                                                                </div>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setIsAddressesModalOpen(false)}
                                                                                    className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                                                                                >
                                                                                    <X size={16} />
                                                                                </button>
                                                                            </div>

                                                                            <div className="space-y-3">
                                                                                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-1.5">
                                                                                    <div className="flex items-center justify-between">
                                                                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Current Default Address</span>
                                                                                        <span className="text-[9px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">Active</span>
                                                                                    </div>
                                                                                    <p className="text-xs font-bold text-slate-800">
                                                                                        {profileAddress || user?.address || 'No default address saved yet'}
                                                                                    </p>
                                                                                </div>

                                                                                <div className="space-y-1">
                                                                                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Update Delivery Address</label>
                                                                                    <input
                                                                                        type="text"
                                                                                        placeholder="House / Flat No, Street, Landmark, City..."
                                                                                        value={profileAddress}
                                                                                        onChange={(e) => setProfileAddress(e.target.value)}
                                                                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-medium focus:bg-white focus:outline-none focus:border-[#FF5A1F]"
                                                                                    />
                                                                                </div>

                                                                                <div className="flex items-center justify-between pt-1">
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={handleDetectModalAddress}
                                                                                        disabled={isDetectingLocation}
                                                                                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FF5A1F] hover:underline cursor-pointer disabled:opacity-50"
                                                                                    >
                                                                                        <Navigation size={13} />
                                                                                        <span>{isDetectingLocation ? 'Detecting GPS...' : 'Use Current GPS Location'}</span>
                                                                                    </button>
                                                                                </div>
                                                                            </div>

                                                                            <div className="flex gap-2.5 pt-2">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setIsAddressesModalOpen(false)}
                                                                                    className="flex-1 py-2.5 border border-slate-200 text-slate-700 font-bold text-xs rounded-xl hover:bg-slate-50 transition-all cursor-pointer text-center"
                                                                                >
                                                                                    Close
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={async (e) => {
                                                                                        await handleUpdateProfile(e);
                                                                                        setIsAddressesModalOpen(false);
                                                                                    }}
                                                                                    className="flex-1 py-2.5 bg-[#FF5A1F] hover:bg-orange-600 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer text-center"
                                                                                >
                                                                                    Save Address
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                {/* Payment Methods Modal */}
                                                                {isPaymentMethodsModalOpen && (
                                                                    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                                                                        <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-gray-100 shadow-2xl space-y-5 animate-in zoom-in-95 duration-200 text-left">
                                                                            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                                                                                <div className="flex items-center gap-3">
                                                                                    <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                                                                                        <CreditCard size={20} />
                                                                                    </div>
                                                                                    <div>
                                                                                        <h3 className="font-extrabold text-slate-900 text-base">Payment Methods</h3>
                                                                                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Accepted Gateways &amp; Options</p>
                                                                                    </div>
                                                                                </div>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setIsPaymentMethodsModalOpen(false)}
                                                                                    className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                                                                                >
                                                                                    <X size={16} />
                                                                                </button>
                                                                            </div>

                                                                            <div className="space-y-2.5">
                                                                                {/* 1. UPI */}
                                                                                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 flex items-center justify-between">
                                                                                    <div className="flex items-center gap-3">
                                                                                        <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-emerald-600 flex items-center justify-center font-black text-xs shadow-2xs">
                                                                                            UPI
                                                                                        </div>
                                                                                        <div>
                                                                                            <h5 className="text-xs font-bold text-slate-900">UPI Payments</h5>
                                                                                            <p className="text-[10px] text-slate-400">Google Pay, PhonePe, Paytm, BHIM</p>
                                                                                        </div>
                                                                                    </div>
                                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                                        Instant
                                                                                    </span>
                                                                                </div>

                                                                                {/* 2. Customer Wallet */}
                                                                                <div className="p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200/90 flex items-center justify-between">
                                                                                    <div className="flex items-center gap-3">
                                                                                        <div className="w-9 h-9 rounded-xl bg-white border border-amber-200 text-amber-600 flex items-center justify-center shadow-2xs">
                                                                                            <Wallet size={16} />
                                                                                        </div>
                                                                                        <div>
                                                                                            <h5 className="text-xs font-bold text-slate-900">RestoSys Wallet</h5>
                                                                                            <p className="text-[10px] text-amber-800 font-bold">Balance: ₹{walletBalance.toFixed(2)}</p>
                                                                                        </div>
                                                                                    </div>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => {
                                                                                            setIsPaymentMethodsModalOpen(false);
                                                                                            setIsAddFundsOpen(true);
                                                                                        }}
                                                                                        className="px-2.5 py-1 rounded-lg bg-[#FF5A1F] text-white text-[10px] font-bold shadow-2xs hover:bg-orange-600 cursor-pointer"
                                                                                    >
                                                                                        Top Up
                                                                                    </button>
                                                                                </div>

                                                                                {/* 3. Cards */}
                                                                                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 flex items-center justify-between">
                                                                                    <div className="flex items-center gap-3">
                                                                                        <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-blue-600 flex items-center justify-center shadow-2xs">
                                                                                            <CreditCard size={16} />
                                                                                        </div>
                                                                                        <div>
                                                                                            <h5 className="text-xs font-bold text-slate-900">Credit &amp; Debit Cards</h5>
                                                                                            <p className="text-[10px] text-slate-400">Visa, Mastercard, RuPay, Maestro</p>
                                                                                        </div>
                                                                                    </div>
                                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
                                                                                        Supported
                                                                                    </span>
                                                                                </div>

                                                                                {/* 4. Cash on Delivery / Pay at Counter */}
                                                                                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 flex items-center justify-between">
                                                                                    <div className="flex items-center gap-3">
                                                                                        <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center shadow-2xs font-bold text-xs">
                                                                                            COD
                                                                                        </div>
                                                                                        <div>
                                                                                            <h5 className="text-xs font-bold text-slate-900">Cash on Delivery / Counter</h5>
                                                                                            <p className="text-[10px] text-slate-400">Pay cash upon delivery or dine-in</p>
                                                                                        </div>
                                                                                    </div>
                                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-700 border border-slate-200">
                                                                                        Available
                                                                                    </span>
                                                                                </div>
                                                                            </div>

                                                                            <div className="pt-2">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => setIsPaymentMethodsModalOpen(false)}
                                                                                    className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-all cursor-pointer text-center"
                                                                                >
                                                                                    Done
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                <LocationPickerModal
                                                                    isOpen={isLocationPickerOpen}
                                                                    onClose={() => setIsLocationPickerOpen(false)}
                                                                    currentLocation={userLocation}
                                                                    onSelectLocation={(loc) => setUserLocation(loc)}
                                                                    restaurants={registeredRestaurants}
                                                                />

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
                                                                        toast.success(isFavNow ? 'Removed from wishlist' : 'Added to wishlist!');
                                                                    }}
                                                                />
                                                            </div>
                                                            );
};

                                                            export default CustomerDashboard;
