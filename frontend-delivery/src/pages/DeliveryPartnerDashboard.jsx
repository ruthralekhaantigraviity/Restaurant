import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { 
    Truck, Power, User, MapPin, Phone, MessageSquare, DollarSign, 
    CheckCircle2, Clock, Navigation, AlertTriangle, ArrowUpRight, 
    LogOut, Calendar, Wallet, ListTodo, ShieldCheck, Award, ChevronRight, KeyRound, Lock, X, QrCode
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { getApiUrl } from '../utils/axiosInstance';
import { createReconnectingWebSocket } from '../utils/wsClient';
import StaffShiftClockWidget from '../components/StaffShiftClockWidget';
import LiveOrderMap from '../components/LiveOrderMap';
import SubscriptionFreezeOverlay from '../components/SubscriptionFreezeOverlay';
import StaffMyLeave from '../components/staff/StaffMyLeave';
import StaffMyPayroll from '../components/staff/StaffMyPayroll';

const DeliveryPartnerDashboard = () => {
    const navigate = useNavigate();
    const { logout, subscriptionState } = useAuth();
    const [user, setUser] = useState(null);
    const [profile, setProfile] = useState(null);
    const [assignedOrders, setAssignedOrders] = useState([]);
    const [earnings, setEarnings] = useState(null);
    const [dismissedPopupIds, setDismissedPopupIds] = useState([]);
    const [popupTick, setPopupTick] = useState(Date.now());
    const [bankForm, setBankForm] = useState({ accountHolderName: '', accountNumber: '', bankName: '', ifscCode: '', upiId: '' });
    const [isEditingBank, setIsEditingBank] = useState(false);
    const [savingBank, setSavingBank] = useState(false);
    const [ratingOrder, setRatingOrder] = useState(null);
    const [customerRatingVal, setCustomerRatingVal] = useState(5);
    const [customerRatingReview, setCustomerRatingReview] = useState('');
    const [submittingCustomerRating, setSubmittingCustomerRating] = useState(false);
    const [withdrawals, setWithdrawals] = useState([]);
    const [activeSection, setActiveSection] = useState('tasks'); // tasks, earnings, profile
    const [loading, setLoading] = useState(true);

    // OTP Modal states
    const [showOtpModal, setShowOtpModal] = useState(false);
    const [selectedOtpOrder, setSelectedOtpOrder] = useState(null);
    const [customerOtpInput, setCustomerOtpInput] = useState('');
    const [verifyingOtp, setVerifyingOtp] = useState(false);

    // Withdrawal input
    const [withdrawAmount, setWithdrawAmount] = useState('');
    const [withdrawDetails, setWithdrawDetails] = useState('');
    const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);

    // Modal states for Map, Phone, Support
    const [selectedTrackingOrder, setSelectedTrackingOrder] = useState(null);
    const [showPhoneModal, setShowPhoneModal] = useState(false);
    const [selectedPhoneOrder, setSelectedPhoneOrder] = useState(null);
    const [showSupportModal, setShowSupportModal] = useState(false);
    const [selectedSupportOrder, setSelectedSupportOrder] = useState(null);
    const [supportMessageInput, setSupportMessageInput] = useState('');
    const [sendingSupport, setSendingSupport] = useState(false);

    // Mock maps modal
    const [showNavigationModal, setShowNavigationModal] = useState(false);
    const [isSimulating, setIsSimulating] = useState(false);
    const [simulatedProgress, setSimulatedProgress] = useState(0);
    const [simLat, setSimLat] = useState(13.0827);
    const [simLng, setSimLng] = useState(80.2707);
    const [simEta, setSimEta] = useState(15);
    const [simDistance, setSimDistance] = useState(3.5);

    const API_URL = getApiUrl();

    const { user: authUser, api } = useAuth();
    const client = api;

    const loadData = async () => {
        try {
            const [profileRes, ordersRes, earningsRes, withdrawalsRes] = await Promise.all([
                api.get('/delivery/profile'),
                api.get('/delivery/orders/assigned'),
                api.get('/delivery/earnings'),
                api.get('/delivery/withdrawals')
            ]);
            setProfile(profileRes.data);
            setAssignedOrders(ordersRes.data);
            setEarnings(earningsRes.data);
            setWithdrawals(withdrawalsRes.data);
        } catch (error) {
            console.error('Failed to load dashboard data', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const stored = localStorage.getItem('restosys_staff_user');
        if (!stored && !authUser) {
            navigate('/delivery/login');
            return;
        }
        const resolvedUser = authUser || JSON.parse(stored);
        setUser(resolvedUser);
        loadData();

        const cleanupWs = createReconnectingWebSocket({
            apiUrl: API_URL,
            buildRegistrationPayload: () => {
                const rawRestId = resolvedUser?.restaurantId;
                const cleanRestId = (rawRestId && typeof rawRestId === 'object') ? (rawRestId._id || rawRestId.id) : rawRestId;
                return { restaurantId: cleanRestId || null, role: 'delivery' };
            },
            onMessage: (msg) => {
                if (['order_status_updated', 'new_order', 'delivery_status_updated'].includes(msg.type)) {
                    loadData();
                }
            }
        });

        // 20s fallback polling (real-time updates come over WS)
        const pollInterval = setInterval(() => {
            loadData();
        }, 20000);

        return () => {
            cleanupWs();
            clearInterval(pollInterval);
        };
    }, [authUser]);

    // Live Geolocation watchPosition for active runs & periodic partner location sync while Online
    useEffect(() => {
        if (profile?.status !== 'Online' && (!assignedOrders || !assignedOrders.some(o => ['Accepted', 'Picked Up', 'On the Way'].includes(o.deliveryStatus)))) {
            return;
        }
        const activeOrder = (assignedOrders || []).find(o => ['Accepted', 'Picked Up', 'On the Way'].includes(o.deliveryStatus));

        if ('geolocation' in navigator) {
            let lastOrderUpdate = 0;
            let lastPartnerUpdate = 0;
            const watchId = navigator.geolocation.watchPosition(
                (position) => {
                    const now = Date.now();
                    const { latitude, longitude } = position.coords;

                    if (client && activeOrder && now - lastOrderUpdate >= 4000) {
                        lastOrderUpdate = now;
                        client.put(`/orders/${activeOrder._id}/location`, { latitude, longitude }).catch(() => {});
                    }
                    if (client && profile?.status === 'Online' && now - lastPartnerUpdate >= 20000) {
                        lastPartnerUpdate = now;
                        client.put('/delivery/profile/location', { latitude, longitude }).catch(() => {});
                    }
                },
                (error) => {
                    console.warn('Geolocation tracking warning:', error.message);
                },
                { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
            );

            return () => {
                navigator.geolocation.clearWatch(watchId);
            };
        }
    }, [assignedOrders, profile?.status]);

    // 1-second tick for incoming order acceptance countdown
    useEffect(() => {
        const hasPendingReq = assignedOrders.some(o => o.deliveryStatus === 'Pending Assignment' && !o.deliveryPartner);
        if (!hasPendingReq) return;
        const timer = setInterval(() => setPopupTick(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [assignedOrders]);

    useEffect(() => {
        if (!showNavigationModal) {
            setSimulatedProgress(0);
            setIsSimulating(false);
            return;
        }

        // Initialize simulation coordinates and initial distance
        const baseLat = 13.0827 + (Math.random() - 0.5) * 0.01;
        const baseLng = 80.2707 + (Math.random() - 0.5) * 0.01;
        setSimLat(baseLat);
        setSimLng(baseLng);
        setSimEta(15);
        setSimDistance(3.5);
        setSimulatedProgress(0);
        setIsSimulating(false);
    }, [showNavigationModal]);

    useEffect(() => {
        if (!isSimulating) return;

        const interval = setInterval(() => {
            setSimulatedProgress(prev => {
                if (prev >= 100) {
                    clearInterval(interval);
                    setIsSimulating(false);
                    return 100;
                }
                const next = prev + 5; // 5% progress per second
                
                // Slightly adjust GPS coordinates
                setSimLat(l => l + (Math.random() - 0.2) * 0.0008);
                setSimLng(g => g + (Math.random() - 0.2) * 0.0008);
                
                // Decrement ETA and distance proportionally
                setSimEta(Math.max(1, Math.ceil(15 * (1 - next / 100))));
                setSimDistance(Number((3.5 * (1 - next / 100)).toFixed(1)));

                return next;
            });
        }, 1000);

        return () => clearInterval(interval);
    }, [isSimulating]);

    const resolvePartnerCoordinates = async () => {
        if ('geolocation' in navigator) {
            try {
                const pos = await new Promise((resolve, reject) => {
                    navigator.geolocation.getCurrentPosition(resolve, reject, {
                        enableHighAccuracy: true,
                        timeout: 8000,
                        maximumAge: 60000
                    });
                });
                return { latitude: pos.coords.latitude, longitude: pos.coords.longitude, source: 'gps' };
            } catch (geoErr) {
                if (geoErr?.code === 1) {
                    return { denied: true };
                }
            }
        }
        // Fallback when desktop/OS has no GPS hardware: keep saved partner location or assigned restaurant coordinates
        if (profile?.currentLocation?.latitude != null && profile?.currentLocation?.longitude != null) {
            return { latitude: profile.currentLocation.latitude, longitude: profile.currentLocation.longitude, source: 'saved' };
        }
        const restLoc = profile?.restaurantId?.deliverySettings?.location;
        if (restLoc?.latitude != null && restLoc?.longitude != null) {
            return { latitude: restLoc.latitude, longitude: restLoc.longitude, source: 'restaurant' };
        }
        return null;
    };

    const handleToggleStatus = async () => {
        if (!client || !profile) return;
        const nextStatus = profile.status === 'Online' ? 'Offline' : 'Online';
        let coords = {};
        if (nextStatus === 'Online') {
            const resolved = await resolvePartnerCoordinates();
            if (resolved?.denied) {
                toast.error('Location permission denied — please allow location in browser settings');
            } else if (resolved?.latitude != null && resolved?.longitude != null) {
                coords = { latitude: resolved.latitude, longitude: resolved.longitude };
            }
        }
        try {
            const res = await client.put('/delivery/profile/status', { status: nextStatus, ...coords });
            setProfile(prev => ({ ...prev, status: nextStatus, ...(res.data?.currentLocation ? { currentLocation: res.data.currentLocation, locationUpdatedAt: res.data.locationUpdatedAt } : {}) }));
            toast.success(`You are now ${nextStatus}${coords.latitude ? ' (Location synced)' : ''}`);
            loadData();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to toggle status');
        }
    };

    const [pickupOtpInputs, setPickupOtpInputs] = useState({});

    const handleRequestPickupOtp = async (orderId) => {
        if (!client) return;
        try {
            const res = await client.post(`/delivery/orders/${orderId}/request-pickup-otp`);
            toast.success(res.data?.message || 'Pickup OTP requested! Check with the Cashier.');
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to request Pickup OTP');
        }
    };

    const handleVerifyPickupOtp = async (orderId) => {
        const otp = String(pickupOtpInputs[orderId] || '').trim();
        if (otp.length < 4) {
            toast.error('Enter the 4-digit Pickup OTP shown on Cashier Dashboard');
            return;
        }
        if (!client) return;
        try {
            await client.post(`/orders/${orderId}/verify-pickup-otp`, { otp });
            toast.success('Pickup OTP verified! Order collected.');
            setPickupOtpInputs(prev => ({ ...prev, [orderId]: '' }));
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Invalid Pickup OTP');
        }
    };

    const handleRequestDeliveryOtp = async (orderId) => {
        if (!client) return;
        try {
            const res = await client.post(`/delivery/orders/${orderId}/request-delivery-otp`);
            toast.success(res.data?.message || 'Delivery OTP sent to Customer!');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to request Delivery OTP');
        }
    };

    const isSuperAdminManaged = profile?.registeredByRole === 'SuperAdmin' || profile?.partnerType === 'Independent' || !profile?.restaurantId;
    const bankReviewerLabel = isSuperAdminManaged ? 'Super Admin' : 'Restaurant Owner';

    const handleSaveBankDetails = async (e) => {
        e.preventDefault();
        if (!client || savingBank) return;
        setSavingBank(true);
        try {
            const res = await client.put('/delivery/bank-details', bankForm);
            setProfile(prev => ({ ...prev, ...res.data }));
            setIsEditingBank(false);
            toast.success(`Bank details submitted for ${bankReviewerLabel} review!`);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to submit bank details');
        } finally {
            setSavingBank(false);
        }
    };

    const handleSubmitCustomerRating = async (e) => {
        e.preventDefault();
        if (!client || !ratingOrder || submittingCustomerRating) return;
        setSubmittingCustomerRating(true);
        try {
            await client.post(`/delivery/orders/${ratingOrder._id}/rate-customer`, {
                rating: customerRatingVal,
                behaviour: customerRatingVal,
                review: customerRatingReview
            });
            toast.success('Customer rating submitted!');
            setRatingOrder(null);
            setCustomerRatingReview('');
            loadData();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to submit customer rating');
        } finally {
            setSubmittingCustomerRating(false);
        }
    };

    const handleUpdateOrderStatus = async (orderId, newStatus) => {
        if (!client) return;
        try {
            await client.put(`/delivery/orders/${orderId}/status`, { status: newStatus });
            toast.success(`Order marked as: ${newStatus}`);
            loadData(); // Reload list
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to update status');
        }
    };

    const handleOpenOtpModal = (order) => {
        setSelectedOtpOrder(order);
        setCustomerOtpInput('');
        setShowOtpModal(true);
    };

    const handleVerifyAndDeliver = async (e) => {
        e.preventDefault();
        if (!selectedOtpOrder || !client) return;
        if (!customerOtpInput || customerOtpInput.trim().length < 4) {
            toast.error('Please enter the 4-digit customer OTP');
            return;
        }
        setVerifyingOtp(true);
        try {
            await client.put(`/delivery/orders/${selectedOtpOrder._id}/status`, { 
                status: 'Delivered', 
                otp: customerOtpInput.trim()
            });
            toast.success('🎉 Customer OTP Verified! Delivery Completed Successfully!');
            setShowOtpModal(false);
            setSelectedOtpOrder(null);
            setCustomerOtpInput('');
            loadData();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Invalid Delivery OTP');
        } finally {
            setVerifyingOtp(false);
        }
    };

    const handleRequestWithdrawal = async (e) => {
        e.preventDefault();
        if (!client || !profile) return;
        try {
            await client.post('/delivery/withdrawals', {
                amount: Number(withdrawAmount),
                payoutDetails: withdrawDetails
            });
            toast.success('Withdrawal request submitted successfully!');
            setIsWithdrawOpen(false);
            setWithdrawAmount('');
            setWithdrawDetails('');
            loadData();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Withdrawal failed');
        }
    };

    const handleSendSupportMessage = async (msgText) => {
        const textToSend = msgText || supportMessageInput;
        if (!textToSend || !textToSend.trim() || !selectedSupportOrder || !client) return;
        setSendingSupport(true);
        try {
            await client.post(`/delivery/orders/${selectedSupportOrder._id}/support`, {
                message: textToSend.trim(),
                sender: 'DeliveryPartner'
            });
            toast.success('💬 Live update sent to customer dashboard!');
            setShowSupportModal(false);
            setSupportMessageInput('');
            setSelectedSupportOrder(null);
            loadData();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to send message');
        } finally {
            setSendingSupport(false);
        }
    };

    const handleLogout = () => {
        logout();
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center text-slate-900 dark:text-white gap-4">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-500"></div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-widest animate-pulse">Initializing Portal...</p>
            </div>
        );
    }

    return (
        <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 pb-[calc(76px+env(safe-area-inset-bottom,0px))] flex flex-col selection:bg-emerald-500/20 selection:text-emerald-300 transition-colors">
            {subscriptionState?.isFrozen && <SubscriptionFreezeOverlay />}
            {/* Header */}
            <header className="bg-white/95 dark:bg-slate-900/90 backdrop-blur-md px-4 sm:px-6 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top,0px))] border-b border-slate-200 dark:border-slate-800/80 flex justify-between items-center gap-3 sticky top-0 z-20 shadow-sm dark:shadow-[0_4px_30px_rgba(0,0,0,0.4)] w-full max-w-full overflow-x-hidden">
                <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-400 text-white flex items-center justify-center shadow-lg shadow-emerald-500/10 shrink-0">
                        <Truck size={18} className="sm:w-5 sm:h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <h1 className="text-xs sm:text-sm font-black tracking-wide leading-tight text-slate-900 dark:text-white truncate max-w-[130px] sm:max-w-none">{user?.name || 'Partner'}</h1>
                            <span className="text-[9px] sm:text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 shrink-0">
                                {profile?.partnerCode || profile?._id?.slice(-6)?.toUpperCase() || user?._id?.slice(-6)?.toUpperCase() || 'DP-001'}
                            </span>
                        </div>
                        <div className="flex items-center gap-1 mt-1 min-w-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping shrink-0"></span>
                            <p className="text-[9px] sm:text-[10px] text-slate-500 dark:text-slate-400 font-bold tracking-wider uppercase shrink-0">Agent</p>
                            <span className="text-slate-300 dark:text-slate-700 shrink-0">•</span>
                            <p className="text-[9px] sm:text-[10px] text-emerald-600 dark:text-emerald-400 font-bold truncate">
                                {profile?.restaurantId?.name || user?.restaurantName || 'Assigned Outlet'}
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    {/* Premium Sliding Toggle Switch */}
                    <button
                        onClick={handleToggleStatus}
                        className={`relative flex items-center w-[84px] sm:w-24 h-8 sm:h-9 p-1 rounded-full transition-all duration-300 cursor-pointer border shrink-0 ${
                            profile?.status === 'Online' 
                            ? 'bg-gradient-to-r from-emerald-500 to-teal-500 border-emerald-500/20 shadow-[0_0_15px_rgba(16,185,129,0.25)]' 
                            : 'bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                        }`}
                    >
                        <div className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white shadow-md flex items-center justify-center transform transition-transform duration-300 ${
                            profile?.status === 'Online' ? 'translate-x-[50px] sm:translate-x-14' : 'translate-x-0'
                        }`}>
                            <Power size={11} className={profile?.status === 'Online' ? 'text-emerald-500' : 'text-slate-500 dark:text-slate-400'} />
                        </div>
                        <span className={`absolute text-[8px] sm:text-[9px] font-black uppercase tracking-wider transition-opacity duration-300 ${
                            profile?.status === 'Online' ? 'left-2.5 sm:left-3 text-white' : 'right-2.5 sm:right-3 text-slate-600 dark:text-slate-400'
                        }`}>
                            {profile?.status || 'Offline'}
                        </span>
                    </button>

                    <button 
                        onClick={handleLogout} 
                        className="p-2 sm:p-2.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-red-500/10 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-red-500 dark:hover:text-red-400 rounded-xl transition-all active:scale-95 cursor-pointer shrink-0"
                        title="Logout Session"
                        aria-label="Logout"
                    >
                        <LogOut size={16} />
                    </button>
                </div>
            </header>

            {/* TAB CONTAINER */}
            <main className="flex-1 px-4 sm:px-6 pt-5 pb-24 sm:py-8 w-full max-w-6xl mx-auto space-y-5 sm:space-y-6">

                {/* Sleek Delivery Shift & Fleet Control Strip */}
                <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-4 py-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm border border-slate-200 dark:border-slate-800 shrink-0 w-full">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse shrink-0"></span>
                            <span className="text-[11px] sm:text-xs font-black tracking-wide uppercase text-slate-800 dark:text-slate-200 shrink-0">Delivery Fleet Active</span>
                            <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">|</span>
                            <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium truncate hidden sm:inline">
                                Partner: {user?.name || 'Delivery Partner'} ({profile?.partnerCode || profile?._id?.slice(-6)?.toUpperCase() || user?._id?.slice(-6)?.toUpperCase()}) • {profile?.restaurantId?.name || user?.restaurantName || 'Main Outlet'}
                            </span>
                        </div>
                        <StaffShiftClockWidget compact={true} userRole="Delivery Runner Partner" userName={user?.name || "Delivery Agent"} />
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-2.5">
                        <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800/90 px-3 py-1.5 rounded-xl text-[11px] sm:text-xs border border-slate-200 dark:border-slate-700/60 font-semibold shadow-2xs">
                            <span className="text-slate-500 dark:text-slate-400">Assigned Orders:</span>
                            <span className="font-mono font-black text-emerald-600 dark:text-emerald-400">{assignedOrders.length} Runs</span>
                        </div>
                    </div>
                </div>

                {/* ─── TAB 1: ACTIVE TASKS ────────────────────────────────── */}
                {activeSection === 'tasks' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                        {/* Main deliveries listing */}
                        <div className="lg:col-span-2 space-y-5">
                            <div className="flex justify-between items-center px-1">
                                <h2 className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">Assigned Deliveries</h2>
                                <span className="text-[10px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 py-0.5 rounded-full text-slate-700 dark:text-slate-400 font-extrabold shadow-sm">{assignedOrders.length} Runs</span>
                            </div>

                            {/* Ready Orders Glowing Notifications */}
                            {assignedOrders.filter(o => o.deliveryStatus === 'Accepted' && (o.status === 'Ready' || o.status === 'Ready for Pickup')).map(order => (
                                <div key={`ready-alert-${order._id}`} className="bg-emerald-50 dark:bg-gradient-to-r dark:from-emerald-500/10 dark:to-teal-500/10 border border-emerald-200 dark:border-emerald-500/30 p-4.5 rounded-3xl flex items-center gap-4.5 animate-pulse shadow-lg shadow-emerald-500/5">
                                    <span className="relative flex h-3.5 w-3.5 shrink-0">
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                        <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500"></span>
                                    </span>
                                    <div className="flex-1 text-xs">
                                        <p className="font-extrabold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider text-[9px] flex items-center gap-1">
                                            <Award size={10} /> Kitchen Alert
                                        </p>
                                        <p className="text-slate-800 dark:text-slate-200 mt-1 font-bold">Order <span className="text-emerald-600 dark:text-emerald-400">#{order._id.substring(order._id.length - 4).toUpperCase()}</span> is fully prepared! Please proceed to pickup.</p>
                                    </div>
                                </div>
                            ))}

                            {assignedOrders.length === 0 ? (
                                <div className="bg-white dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 p-8 sm:p-12 rounded-3xl sm:rounded-[2.5rem] text-center text-slate-600 dark:text-slate-400 flex flex-col items-center justify-center gap-3.5 shadow-xl">
                                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-slate-100 dark:bg-slate-950 flex items-center justify-center text-slate-400 dark:text-slate-700 shadow-inner">
                                        <ListTodo size={28} />
                                    </div>
                                    <div className="space-y-1 min-w-0">
                                        <p className="font-black text-slate-900 dark:text-white text-sm">All caught up!</p>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-500 max-w-[240px] mx-auto leading-relaxed">Toggle your status to Online to accept new incoming delivery runs.</p>
                                    </div>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                                    {assignedOrders.map(order => (
                                        <div key={order._id} className="bg-white dark:bg-slate-900/60 backdrop-blur-md p-4 sm:p-6 rounded-3xl sm:rounded-[2.5rem] border border-slate-200 dark:border-slate-800/80 shadow-xl dark:shadow-[0_10px_30px_rgba(0,0,0,0.5)] hover:border-emerald-500/30 transition-all duration-300 space-y-5">
                                            {/* Order Meta Header */}
                                            <div className="flex justify-between items-start border-b border-slate-100 dark:border-slate-800/50 pb-4.5">
                                                <div>
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                                                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-wider">Run Reference</p>
                                                    </div>
                                                    <h3 className="text-lg font-black text-slate-900 dark:text-white mt-1">#{order._id.substring(order._id.length - 4).toUpperCase()}</h3>
                                                    <span className={`inline-flex text-[9px] font-black px-2 py-0.5 rounded-md mt-2 border ${
                                                        order.status === 'Ready' || order.status === 'Ready for Pickup'
                                                        ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20'
                                                        : 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-500/20'
                                                    }`}>
                                                        Kitchen: {order.status}
                                                    </span>
                                                </div>
                                                <div className="text-right">
                                                    <span className="text-[9px] bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-400 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-full font-black uppercase tracking-wider">
                                                        {order.deliveryStatus}
                                                    </span>
                                                    <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-2">₹{order.deliveryCharge}</p>
                                                </div>
                                            </div>

                                            {/* Interactive progress stepper */}
                                            <div className="relative py-2 flex items-center justify-between text-[10px] font-bold text-slate-500">
                                                <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-slate-200 dark:bg-slate-800 -translate-y-1/2 z-0"></div>
                                                <div className="absolute top-1/2 left-0 h-0.5 bg-gradient-to-r from-emerald-500 to-teal-400 -translate-y-1/2 z-0 transition-all duration-500"
                                                    style={{
                                                        width: order.deliveryStatus === 'Pending Assignment' ? '0%' :
                                                               order.deliveryStatus === 'Accepted' ? '33%' :
                                                               order.deliveryStatus === 'Picked Up' ? '66%' :
                                                               order.deliveryStatus === 'On the Way' ? '85%' : '100%'
                                                    }}
                                                ></div>
                                                
                                                {[
                                                    { name: 'Assigned', active: true },
                                                    { name: 'Prepared', active: ['Ready', 'Ready for Pickup', 'Out for Delivery'].includes(order.status) },
                                                    { name: 'Picked Up', active: ['Picked Up', 'On the Way', 'Delivered'].includes(order.deliveryStatus) },
                                                    { name: 'Delivered', active: order.deliveryStatus === 'Delivered' }
                                                ].map((step, idx) => (
                                                    <div key={idx} className="flex flex-col items-center gap-1 z-10 bg-white dark:bg-slate-900 px-1.5 rounded">
                                                        <div className={`w-5 h-5 rounded-full flex items-center justify-center border text-[8px] font-black ${
                                                            step.active 
                                                            ? 'bg-emerald-500 border-emerald-600 text-white shadow-sm' 
                                                            : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-400 dark:text-slate-400'
                                                        }`}>
                                                            {step.active ? '✓' : idx + 1}
                                                        </div>
                                                        <span className={`text-[8px] font-extrabold tracking-wide uppercase ${step.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>{step.name}</span>
                                                    </div>
                                                ))}
                                            </div>

                                            {/* Distance & Info */}
                                            <div className="grid grid-cols-2 gap-4 text-xs font-semibold text-slate-700 dark:text-slate-300 pt-1 text-left">
                                                <div className="space-y-1 min-w-0 pr-1.5 flex-1">
                                                    <span className="text-[9px] text-slate-400 dark:text-slate-500 uppercase tracking-wider block font-bold">Restaurant Pickup</span>
                                                    <p className="truncate text-slate-900 dark:text-white font-extrabold">{order.restaurantId?.name || profile?.restaurantId?.name || order.restaurantName || 'Main Kitchen Outlet'}</p>
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                                                        📍 {order.restaurantDistanceKm != null ? `${order.restaurantDistanceKm} km radius` : 'Enable GPS for radius'}
                                                    </span>
                                                </div>
                                                <div className="space-y-1 text-right">
                                                    <span className="text-[9px] text-slate-400 dark:text-slate-500 uppercase tracking-wider block font-bold">Customer Destination</span>
                                                    <p className="truncate text-slate-900 dark:text-white font-extrabold">{order.shippingAddress?.address || 'Customer Location'}</p>
                                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 dark:text-blue-400">
                                                        🏠 {order.customerDistanceKm ?? order.deliveryDistance ?? 0} km delivery
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Quick Actions Grid */}
                                            <div className="grid grid-cols-3 gap-2 border-t border-slate-100 dark:border-slate-800/60 pt-4">
                                                <button 
                                                    onClick={() => {
                                                        setSelectedTrackingOrder(order);
                                                        setShowNavigationModal(true);
                                                    }}
                                                    className="py-2.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-750 rounded-xl flex items-center justify-center gap-1.5 text-xs font-black transition-all active:scale-95 cursor-pointer shadow-sm"
                                                >
                                                    <Navigation size={14} className="text-emerald-500 dark:text-emerald-400" /> Map
                                                </button>
                                                <button 
                                                    onClick={() => {
                                                        setSelectedPhoneOrder(order);
                                                        setShowPhoneModal(true);
                                                    }}
                                                    className="py-2.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-750 rounded-xl flex items-center justify-center gap-1.5 text-xs font-black transition-all active:scale-95 cursor-pointer shadow-sm"
                                                >
                                                    <Phone size={14} className="text-blue-500 dark:text-blue-400" /> Phone
                                                </button>
                                                <button 
                                                    onClick={() => {
                                                        setSelectedSupportOrder(order);
                                                        setSupportMessageInput('');
                                                        setShowSupportModal(true);
                                                    }}
                                                    className="py-2.5 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-750 rounded-xl flex items-center justify-center gap-1.5 text-xs font-black transition-all active:scale-95 cursor-pointer shadow-sm"
                                                >
                                                    <MessageSquare size={14} className="text-purple-500 dark:text-purple-400" /> Support
                                                </button>
                                            </div>

                                            {/* Status transit controls */}
                                            <div className="pt-2">
                                                {(order.deliveryStatus === 'Pending Assignment' || order.deliveryStatus === 'None' || order.deliveryStatus === 'Pending' || !order.deliveryPartner) && (
                                                    <div className="flex gap-3">
                                                        <button
                                                            onClick={() => handleUpdateOrderStatus(order._id, 'Accepted')}
                                                            className="flex-1 py-3.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-2xl text-xs font-black tracking-wider uppercase transition-all shadow-md shadow-emerald-500/10 cursor-pointer active:scale-98"
                                                        >
                                                            Accept Run
                                                        </button>
                                                        <button
                                                            onClick={() => handleUpdateOrderStatus(order._id, 'Rejected')}
                                                            className="flex-1 py-3.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 dark:text-red-400 border border-red-200 dark:border-red-500/20 rounded-2xl text-xs font-black tracking-wider uppercase transition-all cursor-pointer"
                                                        >
                                                            Reject
                                                        </button>
                                                    </div>
                                                )}

                                                {order.deliveryStatus === 'Accepted' && (
                                                    order.pickupOtpVerified ? (
                                                        <button
                                                            onClick={() => handleUpdateOrderStatus(order._id, 'Picked Up')}
                                                            className="w-full py-3.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-2xl text-xs font-black tracking-wider uppercase transition-all shadow-md shadow-emerald-500/10 cursor-pointer active:scale-98"
                                                        >
                                                            Confirm Food Collected
                                                        </button>
                                                    ) : (
                                                        <div className="space-y-2.5 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 p-3 rounded-2xl">
                                                            <div className="flex gap-2">
                                                                <input
                                                                    type="tel"
                                                                    inputMode="numeric"
                                                                    maxLength={4}
                                                                    placeholder="Enter Cashier OTP"
                                                                    value={pickupOtpInputs[order._id] || ''}
                                                                    onChange={(e) => setPickupOtpInputs(prev => ({ ...prev, [order._id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                                                                    className="flex-1 px-3 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-mono font-black tracking-widest text-center text-indigo-700 dark:text-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                                                                />
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleVerifyPickupOtp(order._id)}
                                                                    className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer active:scale-95 transition-all"
                                                                >
                                                                    Verify &amp; Collect
                                                                </button>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleRequestPickupOtp(order._id)}
                                                                className="w-full py-2 bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-700 dark:text-indigo-300 rounded-xl text-[11px] font-bold tracking-wide uppercase transition-all cursor-pointer flex items-center justify-center gap-1.5"
                                                            >
                                                                <KeyRound size={13} /> Request / Refresh Cashier OTP
                                                            </button>
                                                        </div>
                                                    )
                                                )}

                                                {(order.deliveryStatus === 'Picked Up' || order.deliveryStatus === 'On the Way') && (
                                                    <div className="space-y-2.5 w-full">
                                                        {order.deliveryStatus === 'Picked Up' && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleUpdateOrderStatus(order._id, 'On the Way')}
                                                                className="w-full px-4 py-3 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-2xl text-xs font-extrabold tracking-wide uppercase transition-all cursor-pointer active:scale-98 flex items-center justify-center gap-2"
                                                            >
                                                                <Navigation size={16} className="shrink-0 text-blue-600" />
                                                                <span>Start Transit (On the Way)</span>
                                                            </button>
                                                        )}
                                                        {String(order.paymentMethod || '').toLowerCase().includes('cash') && !order.isPaid && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenOtpModal(order)}
                                                                className="w-full px-4 py-3 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-2xl text-xs font-extrabold tracking-wide uppercase transition-all cursor-pointer active:scale-98 flex items-center justify-center gap-2"
                                                            >
                                                                <QrCode size={16} className="shrink-0 text-amber-600" />
                                                                <span>Show COD QR (₹{Number(order.totalPrice || 0).toFixed(2)})</span>
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenOtpModal(order)}
                                                            className="w-full px-4 py-3.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-2xl text-xs font-extrabold tracking-wide uppercase transition-all cursor-pointer active:scale-98 flex items-center justify-center gap-2"
                                                        >
                                                            <ShieldCheck size={16} className="shrink-0 text-emerald-600" />
                                                            <span>Complete Delivery (Verify OTP)</span>
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Sidebar info columns */}
                        <div className="lg:col-span-1 space-y-6">
                            {/* Shift Summary Cards */}
                            <div className="bg-white dark:bg-slate-900/60 backdrop-blur-md p-6 rounded-[2.5rem] border border-slate-200 dark:border-slate-800/80 shadow-xl space-y-4 text-left">
                                <h3 className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">Shift Summary</h3>
                                <div className="space-y-3.5 pt-2">
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500 dark:text-slate-400 font-medium">Agent Status</span>
                                        <span className={`px-2 py-0.5 rounded-full font-black text-[9px] uppercase ${
                                            profile?.status === 'Online' ? 'bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                        }`}>{profile?.status}</span>
                                    </div>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500 dark:text-slate-400 font-medium">Registered Vehicle</span>
                                        <span className="text-slate-900 dark:text-white font-bold">{profile?.vehicleDetails?.type || 'Bike'}</span>
                                    </div>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500 dark:text-slate-400 font-medium">Current Wallet Balance</span>
                                        <span className="text-emerald-600 dark:text-emerald-400 font-black">₹{earnings?.stats?.walletBalance || 0}</span>
                                    </div>
                                    <div className="flex justify-between items-center text-xs">
                                        <span className="text-slate-500 dark:text-slate-400 font-medium">Total Deliveries Completed</span>
                                        <span className="text-slate-900 dark:text-white font-black">{earnings?.stats?.totalDeliveries || 0}</span>
                                    </div>
                                </div>
                            </div>
                            
                            {/* Rider Guidelines Panel */}
                            <div className="bg-white dark:bg-slate-900/60 backdrop-blur-md p-6 rounded-[2.5rem] border border-slate-200 dark:border-slate-800/80 shadow-xl space-y-4 text-left">
                                <h3 className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">Rider guidelines</h3>
                                <ul className="text-[10px] text-slate-600 dark:text-slate-400 space-y-2 list-disc list-inside leading-relaxed font-semibold">
                                    <li>Wear your helmet at all times during runs.</li>
                                    <li>Verify package contents & receipt before departure.</li>
                                    <li>Contact customer support directly for address issues.</li>
                                </ul>
                            </div>
                        </div>
                    </div>
                )}

                {/* ─── TAB 2: WALLET & EARNINGS ────────────────────────────── */}
                {activeSection === 'earnings' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                        {/* Stats & Actions */}
                        <div className="lg:col-span-1 space-y-6">
                            <h3 className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest pl-1 text-left">Metrics</h3>
                            
                            <div className="grid grid-cols-2 gap-3 sm:gap-4">
                                <div className="bg-white dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 p-3.5 sm:p-4 rounded-3xl flex items-center gap-2.5 shadow-xl text-left min-w-0">
                                    <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                                        <Wallet size={18} />
                                    </div>
                                    <div className="min-w-0">
                                        <span className="text-[9px] text-slate-500 font-black block uppercase tracking-wider">Available</span>
                                        <h3 className="text-base font-black text-slate-900 dark:text-white mt-0.5 truncate">₹{earnings?.stats?.walletBalance || 0}</h3>
                                    </div>
                                </div>
                                <div className="bg-white dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 p-3.5 sm:p-4 rounded-3xl flex items-center gap-2.5 shadow-xl text-left min-w-0">
                                    <div className="p-2.5 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 shrink-0">
                                        <DollarSign size={18} />
                                    </div>
                                    <div className="min-w-0">
                                        <span className="text-[9px] text-slate-500 font-black block uppercase tracking-wider">Total Earned</span>
                                        <h3 className="text-base font-black text-slate-900 dark:text-white mt-0.5 truncate">₹{earnings?.stats?.totalEarnings || 0}</h3>
                                    </div>
                                </div>
                                <div className="bg-white dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 p-3.5 sm:p-4 rounded-3xl flex items-center gap-2.5 shadow-xl text-left min-w-0">
                                    <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
                                        <Clock size={18} />
                                    </div>
                                    <div className="min-w-0">
                                        <span className="text-[9px] text-slate-500 font-black block uppercase tracking-wider">Pending</span>
                                        <h3 className="text-base font-black text-slate-900 dark:text-white mt-0.5 truncate">₹{(earnings?.stats?.pendingEarnings || 0) + (Array.isArray(earnings?.withdrawals) ? earnings.withdrawals.filter(w => w.status === 'Pending').reduce((sum, w) => sum + Number(w.amount || 0), 0) : 0)}</h3>
                                    </div>
                                </div>
                                <div className="bg-white dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 p-3.5 sm:p-4 rounded-3xl flex items-center gap-2.5 shadow-xl text-left min-w-0">
                                    <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 shrink-0">
                                        <ArrowUpRight size={18} />
                                    </div>
                                    <div className="min-w-0">
                                        <span className="text-[9px] text-slate-500 font-black block uppercase tracking-wider">Withdrawn</span>
                                        <h3 className="text-base font-black text-slate-900 dark:text-white mt-0.5 truncate">₹{Math.max(Number(earnings?.stats?.withdrawnAmount || 0), Array.isArray(earnings?.withdrawals) ? earnings.withdrawals.filter(w => ['Approved', 'Paid', 'Completed'].includes(w.status)).reduce((sum, w) => sum + Number(w.amount || 0), 0) : 0)}</h3>
                                    </div>
                                </div>
                            </div>

                            <button
                                onClick={() => setIsWithdrawOpen(true)}
                                className="w-full py-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white rounded-2xl text-xs font-black tracking-wider uppercase transition-all shadow-lg shadow-emerald-500/10 flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer"
                            >
                                <ArrowUpRight size={16} /> Request Withdrawal
                            </button>
                        </div>

                        {/* Delivery History (2 columns wide) */}
                        <div className="lg:col-span-2 space-y-4">
                            <div className="flex justify-between items-center px-1">
                                <h3 className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">Delivery History</h3>
                                <span className="text-[9px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2 py-0.5 rounded-full text-slate-600 dark:text-slate-400 font-bold">{earnings?.history?.length || 0} Runs Completed</span>
                            </div>
                            
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 max-h-[500px] overflow-y-auto pr-1 custom-scrollbar">
                                {earnings?.history?.length === 0 ? (
                                    <div className="col-span-full py-12 bg-white dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 rounded-3xl text-center text-slate-500 font-bold text-xs">
                                        No completed deliveries yet.
                                    </div>
                                ) : (
                                    earnings?.history?.map(h => (
                                        <div key={h._id} className="p-4.5 bg-white dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800/80 flex justify-between items-center hover:border-slate-300 dark:hover:border-slate-700 transition-colors shadow-sm">
                                            <div className="space-y-1 text-left">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                                    <p className="font-extrabold text-slate-900 dark:text-white text-xs">Order #{h._id.substring(h._id.length - 4).toUpperCase()}</p>
                                                </div>
                                                <p className="text-[9px] text-slate-500 font-medium pl-3">{new Date(h.updatedAt).toLocaleString()}</p>
                                            </div>
                                            <div className="text-right space-y-1">
                                                <span className="font-black text-emerald-600 dark:text-emerald-400 text-sm block">₹{h.deliveryCharge}</span>
                                                {!h.partnerRatedCustomer ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => { setRatingOrder(h); setCustomerRatingVal(5); setCustomerRatingReview(''); }}
                                                        className="text-[9px] font-black text-amber-600 hover:underline cursor-pointer"
                                                    >
                                                        ★ Rate Customer
                                                    </button>
                                                ) : (
                                                    <p className="text-[8px] font-black text-slate-400 uppercase tracking-wider">Rated {h.partnerToCustomerRating?.rating || 5}★</p>
                                                )}
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* Withdrawal History */}
                            <div className="pt-4 space-y-3">
                                <h3 className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1 text-left">Withdrawal Requests</h3>
                                {withdrawals.length === 0 ? (
                                    <div className="p-5 bg-white dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 rounded-2xl text-xs text-slate-500 text-center">No withdrawal requests yet.</div>
                                ) : (
                                    <div className="space-y-2">
                                        {withdrawals.map(w => (
                                            <div key={w._id} className="p-3.5 bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center justify-between text-left">
                                                <div>
                                                    <p className="text-xs font-black text-slate-900 dark:text-white">₹{w.amount}</p>
                                                    <p className="text-[10px] text-slate-500">{new Date(w.createdAt).toLocaleString()}</p>
                                                    {w.rejectionReason && <p className="text-[10px] text-rose-500 mt-0.5">{w.rejectionReason}</p>}
                                                </div>
                                                <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                                                    w.status === 'Paid' ? 'bg-emerald-100 text-emerald-700' :
                                                    w.status === 'Approved' ? 'bg-blue-100 text-blue-700' :
                                                    w.status === 'Rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                                                }`}>{w.status}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* ─── TAB 3: PROFILE & SETTINGS ───────────────────────────── */}
                {activeSection === 'profile' && profile && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                        {/* Profile Info */}
                        <div className="lg:col-span-1 bg-white dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 rounded-[2.5rem] p-6 shadow-xl space-y-6">
                            {/* Profile Header */}
                            <div className="flex flex-col items-center text-center space-y-3.5 pb-6 border-b border-slate-100 dark:border-slate-800/60">
                                <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-emerald-500/10 to-teal-400/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center font-black text-2xl shadow-xl">
                                    {profile.userId?.name?.slice(0, 2).toUpperCase()}
                                </div>
                                <div className="space-y-1 min-w-0 pr-1.5 flex-1">
                                    <h3 className="text-lg font-black text-slate-900 dark:text-white leading-none">{profile.userId?.name}</h3>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-500 font-bold uppercase tracking-wider mt-1.5">Verification Status</p>
                                    <span className="inline-block px-2.5 py-0.5 rounded-full text-[9px] font-black bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400 uppercase tracking-widest">
                                        Approved Agent
                                    </span>
                                </div>
                            </div>

                            {/* Verification Stats */}
                            <div className="space-y-4 text-xs font-semibold text-slate-700 dark:text-slate-300 text-left">
                                <div className="p-4 bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center gap-3">
                                    <ShieldCheck className="text-emerald-500 dark:text-emerald-400 shrink-0" size={18} />
                                    <div>
                                        <span className="text-[9px] text-slate-500 uppercase tracking-wider block font-bold">Registered Mobile</span>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">+91 {profile.userId?.phoneNumber || '—'}</p>
                                    </div>
                                </div>

                                <div className="p-4 bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center gap-3">
                                    <Truck className="text-emerald-500 dark:text-emerald-400 shrink-0" size={18} />
                                    <div>
                                        <span className="text-[9px] text-slate-500 uppercase tracking-wider block font-bold">Vehicle Details</span>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">{profile.vehicleDetails?.type || 'Bike'} · {profile.vehicleDetails?.model || 'Activa CG'}</p>
                                    </div>
                                </div>

                                <div className="p-4 bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center gap-3">
                                    <Award className="text-emerald-500 dark:text-emerald-400 shrink-0" size={18} />
                                    <div>
                                        <span className="text-[9px] text-slate-500 uppercase tracking-wider block font-bold">License Number</span>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5 font-mono">{profile.vehicleDetails?.licenseNumber || 'DL-XXXX'}</p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Performance analytics & announcements */}
                        <div className="lg:col-span-2 space-y-6">
                            <h3 className="text-xs font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest pl-1 text-left">Performance Overview</h3>
                            
                            <div className="bg-white dark:bg-slate-900/60 backdrop-blur-md border border-slate-200 dark:border-slate-800/80 rounded-[2.5rem] p-6 shadow-xl space-y-6">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-left">
                                    <div className="p-5 bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-1">
                                        <span className="text-[9px] text-slate-500 uppercase tracking-wider block font-bold">Delivery Success Rate</span>
                                        <h4 className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                                            {(() => {
                                                const completed = (earnings?.history || []).filter(o => o.deliveryStatus === 'Delivered').length;
                                                const cancelled = (earnings?.history || []).filter(o => o.deliveryStatus === 'Cancelled').length;
                                                const total = completed + cancelled;
                                                return total > 0 ? `${Math.round((completed / total) * 100)}%` : '0%';
                                            })()}
                                        </h4>
                                        <p className="text-[9px] text-slate-500">
                                            {(earnings?.history || []).filter(o => o.deliveryStatus === 'Delivered').length} completed deliveries
                                        </p>
                                    </div>

                                    <div className="p-5 bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-1">
                                        <span className="text-[9px] text-slate-500 uppercase tracking-wider block font-bold">Average Ratings</span>
                                        <h4 className="text-2xl font-black text-teal-600 dark:text-teal-400">
                                            {profile?.totalRatings > 0 ? `${Number(profile.averageRating || 0).toFixed(1)} ★` : '0.0 ★'}
                                        </h4>
                                        <p className="text-[9px] text-slate-500">
                                            {profile?.totalRatings > 0 ? `Based on ${profile.totalRatings} customer ratings` : 'No customer ratings yet'}
                                        </p>
                                    </div>
                                </div>

                                <div className="p-5 bg-slate-50 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-3xl text-left space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <h4 className="text-xs font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider">Bank Account &amp; Payout Details</h4>
                                            <p className="text-[10px] text-slate-500 mt-0.5">
                                                Status: <span className="font-bold text-slate-800 dark:text-white">{profile.bankReviewStatus || 'Not Configured'}</span>
                                                {' • '}Reviewed by: <span className="font-bold text-emerald-700 dark:text-emerald-400">{bankReviewerLabel}</span>
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const src = profile.bankDetails || {};
                                                setBankForm({
                                                    accountHolderName: src.accountHolderName || '',
                                                    accountNumber: src.accountNumber || '',
                                                    bankName: src.bankName || '',
                                                    ifscCode: src.ifscCode || '',
                                                    upiId: src.upiId || ''
                                                });
                                                setIsEditingBank(prev => !prev);
                                            }}
                                            className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                                        >
                                            {isEditingBank ? 'Cancel' : (profile.bankDetails?.accountNumber || profile.bankDetails?.upiId ? 'Edit Bank Details' : 'Add Bank Details')}
                                        </button>
                                    </div>
                                    {profile.bankReviewStatus === 'Pending Review' && (
                                        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5 font-semibold">
                                            Your bank detail update is pending {bankReviewerLabel} review. Existing approved details remain active until approved.
                                        </p>
                                    )}
                                    {profile.bankReviewStatus === 'Rejected' && profile.bankRejectionReason && (
                                        <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5 font-semibold">
                                            Rejected: {profile.bankRejectionReason}
                                        </p>
                                    )}
                                    {(profile.bankDetails?.accountNumber || profile.bankDetails?.upiId) && !isEditingBank && (
                                        <div className="grid grid-cols-2 gap-2 text-[11px] bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                                            <div><span className="text-slate-400 block">Holder</span><strong>{profile.bankDetails.accountHolderName}</strong></div>
                                            <div><span className="text-slate-400 block">Bank</span><strong>{profile.bankDetails.bankName || '—'}</strong></div>
                                            <div><span className="text-slate-400 block">Account</span><strong>{profile.bankDetails.accountNumber || '—'}</strong></div>
                                            <div><span className="text-slate-400 block">UPI / IFSC</span><strong>{profile.bankDetails.upiId || profile.bankDetails.ifscCode || '—'}</strong></div>
                                        </div>
                                    )}
                                    {isEditingBank && (
                                        <form onSubmit={handleSaveBankDetails} className="space-y-2.5 pt-1">
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                <div className="relative">
                                                    <input required placeholder="Account Holder Name" value={bankForm.accountHolderName} onChange={e => setBankForm({ ...bankForm, accountHolderName: e.target.value })} className="w-full pl-3 pr-7 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
                                                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                                                </div>
                                                <input placeholder="Bank Name" value={bankForm.bankName} onChange={e => setBankForm({ ...bankForm, bankName: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
                                                <input placeholder="Account Number" value={bankForm.accountNumber} onChange={e => setBankForm({ ...bankForm, accountNumber: e.target.value })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
                                                <input placeholder="IFSC Code" value={bankForm.ifscCode} onChange={e => setBankForm({ ...bankForm, ifscCode: e.target.value.toUpperCase() })} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
                                                <input placeholder="UPI ID (optional)" value={bankForm.upiId} onChange={e => setBankForm({ ...bankForm, upiId: e.target.value })} className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
                                            </div>
                                            <button type="submit" disabled={savingBank} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer">
                                                {savingBank ? 'Submitting...' : `Submit for ${bankReviewerLabel} Review`}
                                            </button>
                                        </form>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {activeSection === 'leave' && (
                    <div className="animate-in fade-in">
                        <StaffMyLeave />
                    </div>
                )}

                {activeSection === 'payroll' && (
                    <div className="animate-in fade-in">
                        <StaffMyPayroll />
                    </div>
                )}

            </main>

            {/* Bottom Navigation Tabs */}
            <nav
                aria-label="Delivery Navigation"
                className="fixed bottom-0 inset-x-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800/80 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom,0px))] px-1 grid grid-cols-5 items-center z-20 shadow-lg dark:shadow-[0_-10px_35px_rgba(0,0,0,0.6)] w-full max-w-full"
            >
                {[
                    { id: 'tasks', label: 'Tasks', icon: ListTodo },
                    { id: 'earnings', label: 'Earnings', icon: Wallet },
                    { id: 'leave', label: 'Leave', icon: Calendar },
                    { id: 'payroll', label: 'Salary', icon: DollarSign },
                    { id: 'profile', label: 'Profile', icon: User }
                ].map(item => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                        <button
                            key={item.id}
                            onClick={() => setActiveSection(item.id)}
                            className={`flex flex-col items-center justify-center py-0.5 min-w-0 transition-all cursor-pointer ${
                                isActive ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                            }`}
                        >
                            <Icon size={19} className="shrink-0" />
                            <span className="text-[10px] leading-tight tracking-wide uppercase font-black mt-1 truncate max-w-full">{item.label}</span>
                        </button>
                    );
                })}
            </nav>

            {/* WITHDRAWAL MODAL */}
            {isWithdrawOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 dark:bg-black/60 backdrop-blur-md animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-[2.5rem] shadow-2xl w-full max-w-sm relative space-y-4">
                        <h3 className="font-black text-slate-900 dark:text-white text-base">Request Payout Withdrawal</h3>
                        <form onSubmit={handleRequestWithdrawal} className="space-y-4 text-left">
                            <div>
                                <label className="block text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">Withdrawal Amount (₹)</label>
                                <input 
                                    type="number"
                                    required
                                    value={withdrawAmount}
                                    onChange={(e) => setWithdrawAmount(e.target.value)}
                                    placeholder="Enter amount to withdraw"
                                    className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                                    max={profile?.walletBalance}
                                />
                                <p className="text-[9px] text-slate-500 mt-1">Available balance: ₹{profile?.walletBalance || 0}</p>
                            </div>

                            <div>
                                <label className="block text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-1">UPI ID or Bank Details</label>
                                <input 
                                    type="text"
                                    required
                                    value={withdrawDetails}
                                    onChange={(e) => setWithdrawDetails(e.target.value)}
                                    placeholder="e.g. upi@okaxis or Account No..."
                                    className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                                />
                            </div>

                            <div className="flex gap-3 pt-4">
                                <button
                                    type="button"
                                    onClick={() => setIsWithdrawOpen(false)}
                                    className="flex-1 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="flex-1 py-3 bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-bold rounded-xl text-xs transition-colors cursor-pointer shadow-md shadow-emerald-500/10"
                                >
                                    Submit Request
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* GOOGLE MAPS DIRECTIONS & OPENSTREETMAP TRACKING MODAL */}
            {showNavigationModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-[2.5rem] shadow-2xl w-full max-w-lg relative text-center space-y-5">
                        
                        {/* Header with GPS Status */}
                        <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-950/60 p-3 rounded-2xl border border-slate-200 dark:border-slate-800">
                            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-extrabold text-[11px] uppercase tracking-widest">
                                <Navigation size={16} className={isSimulating ? "animate-bounce text-emerald-500" : "text-emerald-500"} />
                                <span>OpenStreetMap Live Tracking</span>
                            </div>
                            <button
                                onClick={() => setShowNavigationModal(false)}
                                className="p-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:opacity-80 transition-opacity"
                            >
                                <X size={16} />
                            </button>
                        </div>

                        {/* Leaflet + OpenStreetMap + Real OSRM Road Routing */}
                        <div className="w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-inner">
                            <LiveOrderMap
                                customerLocation={selectedTrackingOrder?.customerLocation}
                                restaurantLocation={selectedTrackingOrder?.restaurantLocation}
                                deliveryPartnerLocation={selectedTrackingOrder?.deliveryPartnerLocation}
                                orderStatus={selectedTrackingOrder?.status}
                                deliveryStatus={selectedTrackingOrder?.deliveryStatus}
                                deliveryPartnerName={user?.name || 'Me'}
                                height="280px"
                            />
                        </div>

                        {/* Google Maps Directions Action Buttons */}
                        <div className="grid grid-cols-2 gap-3 pt-1">
                            <a
                                href={
                                    selectedTrackingOrder?.customerLocation?.latitude && selectedTrackingOrder?.customerLocation?.longitude
                                        ? `https://www.google.com/maps/dir/?api=1&destination=${selectedTrackingOrder.customerLocation.latitude},${selectedTrackingOrder.customerLocation.longitude}`
                                        : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(selectedTrackingOrder?.shippingAddress?.address || assignedOrders[0]?.shippingAddress?.address || 'Customer Destination')}`
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="py-3 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg shadow-blue-500/20 active:scale-95 transition-all cursor-pointer"
                            >
                                <MapPin size={16} /> Google Maps Delivery
                            </a>

                            <a
                                href={
                                    selectedTrackingOrder?.restaurantLocation?.latitude && selectedTrackingOrder?.restaurantLocation?.longitude
                                        ? `https://www.google.com/maps/dir/?api=1&destination=${selectedTrackingOrder.restaurantLocation.latitude},${selectedTrackingOrder.restaurantLocation.longitude}`
                                        : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(selectedTrackingOrder?.restaurantId?.address || selectedTrackingOrder?.restaurantId?.name || 'Restaurant Pickup')}`
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="py-3 px-4 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95 transition-all cursor-pointer"
                            >
                                <Navigation size={16} /> Google Maps Pickup
                            </a>
                        </div>

                        {/* Journey Stats */}
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/60 text-center">
                            <div>
                                <span className="text-[9px] text-slate-500 uppercase tracking-wider block font-bold">Distance</span>
                                <strong className="text-xs font-black text-slate-900 dark:text-slate-200">{selectedTrackingOrder?.customerDistanceKm ?? selectedTrackingOrder?.deliveryDistance ?? 0} km</strong>
                            </div>
                            <div>
                                <span className="text-[9px] text-slate-500 uppercase tracking-wider block font-bold">Earning</span>
                                <strong className="text-xs font-black text-emerald-600">₹{selectedTrackingOrder?.partnerEarning ?? selectedTrackingOrder?.deliveryCharge ?? 30}</strong>
                            </div>
                            <div>
                                <span className="text-[9px] text-slate-500 uppercase tracking-wider block font-bold">Map Engine</span>
                                <strong className="text-xs font-black text-emerald-600 dark:text-emerald-400 font-mono">OSM + Google</strong>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            {/* Customer OTP Verification Modal */}
            {showOtpModal && selectedOtpOrder && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 animate-in fade-in">
                    <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 p-8 max-w-md w-full shadow-2xl relative space-y-6 text-left">
                        <button
                            onClick={() => setShowOtpModal(false)}
                            className="absolute top-6 right-6 p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-full transition-colors cursor-pointer"
                        >
                            <X size={20} />
                        </button>

                        <div className="flex items-center gap-3.5">
                            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center shadow-inner">
                                <KeyRound size={24} />
                            </div>
                            <div>
                                <h3 className="text-lg font-black text-slate-900 dark:text-white leading-tight">Customer OTP Verification</h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-bold">Order #{selectedOtpOrder._id.substring(selectedOtpOrder._id.length - 4).toUpperCase()}</p>
                            </div>
                        </div>

                        {/* Restaurant UPI QR Scanner for Cash on Delivery */}
                        {String(selectedOtpOrder.paymentMethod || '').toLowerCase().includes('cash') && !selectedOtpOrder.isPaid && (() => {
                            const restName = selectedOtpOrder.restaurantId?.name || profile?.restaurantId?.name || 'Restaurant';
                            const fallbackSlug = restName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'restaurant';
                            const upiId = selectedOtpOrder.restaurantId?.restaurantConfig?.upiId || profile?.restaurantId?.restaurantConfig?.upiId || `${fallbackSlug}@upi`;
                            const amount = Number(selectedOtpOrder.totalPrice || 0).toFixed(2);
                            const orderRef = selectedOtpOrder._id.substring(selectedOtpOrder._id.length - 6).toUpperCase();
                            const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(restName)}&am=${amount}&cu=INR&tn=${encodeURIComponent(`Order #${orderRef}`)}`;
                            const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}`;
                            return (
                                <div className="p-4 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex flex-col items-center text-center space-y-2">
                                    <div className="flex items-center gap-1.5 text-xs font-black text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                                        <QrCode size={15} /> Scan &amp; Pay Restaurant (COD)
                                    </div>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                                        Collect <strong className="text-slate-900 dark:text-white">₹{amount}</strong> for <strong>{restName}</strong>
                                    </p>
                                    <img
                                        src={qrUrl}
                                        alt={`UPI QR for ${restName}`}
                                        className="w-40 h-40 rounded-xl border border-emerald-200 bg-white p-1.5 shadow-sm"
                                    />
                                    <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-white dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800">
                                        UPI: {upiId}
                                    </span>
                                </div>
                            );
                        })()}

                        <div className="p-4 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-2xl text-xs text-amber-800 dark:text-amber-300 space-y-2">
                            <p className="font-bold flex items-center gap-1.5">
                                <ShieldCheck size={14} className="text-amber-600 dark:text-amber-400" /> Enter 4-Digit Customer OTP
                            </p>
                            <p className="text-[11px] opacity-90">Please ask the customer for the OTP displayed on their order tracking dashboard before handing over the food package.</p>
                            <button
                                type="button"
                                onClick={() => handleRequestDeliveryOtp(selectedOtpOrder._id)}
                                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-black cursor-pointer"
                            >
                                Request / Resend Delivery OTP to Customer
                            </button>
                        </div>

                        <form onSubmit={handleVerifyAndDeliver} className="space-y-4 min-w-0 pr-1.5 flex-1">
                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">Customer Delivery OTP Code</label>
                                <input
                                    type="text"
                                    maxLength="4"
                                    placeholder="e.g. 4829"
                                    value={customerOtpInput}
                                    onChange={(e) => setCustomerOtpInput(e.target.value.replace(/\D/g, ''))}
                                    autoFocus
                                    className="w-full text-center text-3xl font-black tracking-[0.4em] font-mono py-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 transition-all shadow-inner"
                                />
                            </div>

                            <div className="flex gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowOtpModal(false)}
                                    className="flex-1 py-3.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-2xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={verifyingOtp}
                                    className="flex-1 py-3.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-black rounded-2xl text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/20 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                    {verifyingOtp ? 'Verifying...' : 'Verify & Deliver'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Customer Call / Phone Contact Modal */}
            {showPhoneModal && selectedPhoneOrder && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 animate-in fade-in">
                    <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 p-7 max-w-md w-full shadow-2xl relative space-y-6 text-left">
                        <button
                            onClick={() => setShowPhoneModal(false)}
                            className="absolute top-6 right-6 p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-full transition-colors cursor-pointer"
                        >
                            <X size={20} />
                        </button>

                        <div className="flex items-center gap-3.5">
                            <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-500 flex items-center justify-center shadow-inner">
                                <Phone size={24} />
                            </div>
                            <div>
                                <h3 className="text-lg font-black text-slate-900 dark:text-white leading-tight">Call Customer</h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-bold">Order #{selectedPhoneOrder._id.substring(selectedPhoneOrder._id.length - 4).toUpperCase()}</p>
                            </div>
                        </div>

                        <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3">
                            <div>
                                <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider">Destination Address</span>
                                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                                    {selectedPhoneOrder.shippingAddress?.address || 'Customer Location'}
                                </p>
                            </div>
                            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center">
                                <div>
                                    <span className="text-[9px] font-black uppercase text-slate-400 tracking-wider">Phone Number</span>
                                    <p className="text-base font-black font-mono text-emerald-600 dark:text-emerald-400">
                                        {selectedPhoneOrder.customerPhone || selectedPhoneOrder.shippingAddress?.phone || selectedPhoneOrder.user?.phoneNumber || 'Not available'}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const p = selectedPhoneOrder.customerPhone || selectedPhoneOrder.shippingAddress?.phone || selectedPhoneOrder.user?.phoneNumber || '';
                                        if (p) {
                                            navigator.clipboard.writeText(p);
                                            toast.success('Phone number copied to clipboard!');
                                        }
                                    }}
                                    className="px-3 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 rounded-xl transition-all"
                                >
                                    Copy Number
                                </button>
                            </div>
                        </div>

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setShowPhoneModal(false)}
                                className="flex-1 py-3.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-2xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
                            >
                                Close
                            </button>
                            <a
                                href={`tel:${selectedPhoneOrder.shippingAddress?.phone || selectedPhoneOrder.user?.phoneNumber || selectedPhoneOrder.user?.phone || '9876543210'}`}
                                className="flex-1 py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black rounded-2xl text-xs uppercase tracking-wider shadow-lg shadow-blue-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                                <Phone size={16} /> Call Now
                            </a>
                        </div>
                    </div>
                </div>
            )}

            {/* Rider Support Message Modal (Broadcasts message to Customer Dashboard) */}
            {showSupportModal && selectedSupportOrder && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-md p-4 animate-in fade-in">
                    <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 p-7 max-w-md w-full shadow-2xl relative space-y-5 text-left">
                        <button
                            onClick={() => setShowSupportModal(false)}
                            className="absolute top-6 right-6 p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-full transition-colors cursor-pointer"
                        >
                            <X size={20} />
                        </button>

                        <div className="flex items-center gap-3.5">
                            <div className="w-12 h-12 rounded-2xl bg-purple-500/10 border border-purple-500/20 text-purple-500 flex items-center justify-center shadow-inner">
                                <MessageSquare size={24} />
                            </div>
                            <div>
                                <h3 className="text-lg font-black text-slate-900 dark:text-white leading-tight">Send Rider Live Update</h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-bold">Appears instantly on Customer Dashboard</p>
                            </div>
                        </div>

                        {/* Quick Presets */}
                        <div className="space-y-2 min-w-0 pr-1.5 flex-1">
                            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Quick Preset Updates</label>
                            <div className="grid grid-cols-1 gap-2">
                                {[
                                    "🛵 I am on my way to pick up your food order.",
                                    "🚦 Stuck in heavy traffic, arriving in ~5 mins.",
                                    "📍 I have arrived at your building / gate location.",
                                    "📦 Order collected successfully from kitchen counter!"
                                ].map((preset, pIdx) => (
                                    <button
                                        key={pIdx}
                                        type="button"
                                        onClick={() => handleSendSupportMessage(preset)}
                                        disabled={sendingSupport}
                                        className="w-full text-left p-3 rounded-xl bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800/40 text-purple-900 dark:text-purple-200 text-xs font-bold transition-all cursor-pointer flex items-center justify-between group"
                                    >
                                        <span>{preset}</span>
                                        <ChevronRight size={14} className="text-purple-400 group-hover:translate-x-0.5 transition-transform" />
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Custom Message Input */}
                        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Custom Message</label>
                            <textarea
                                rows={3}
                                placeholder="Type a custom message for the customer..."
                                value={supportMessageInput}
                                onChange={(e) => setSupportMessageInput(e.target.value)}
                                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white font-medium focus:outline-none focus:border-purple-500 transition-all"
                            />
                        </div>

                        <div className="flex gap-3">
                            <button
                                type="button"
                                onClick={() => setShowSupportModal(false)}
                                className="flex-1 py-3.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-2xl text-xs uppercase tracking-wider transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => handleSendSupportMessage()}
                                disabled={sendingSupport || !supportMessageInput.trim()}
                                className="flex-1 py-3.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-black rounded-2xl text-xs uppercase tracking-wider shadow-lg shadow-purple-500/20 transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                            >
                                {sendingSupport ? 'Sending...' : 'Send Message'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* INCOMING DELIVERY REQUEST POPUP */}
            {(() => {
                const incomingOrder = assignedOrders.find(o => o.deliveryStatus === 'Pending Assignment' && !o.deliveryPartner && !dismissedPopupIds.includes(o._id));
                if (!incomingOrder) return null;
                const deadline = incomingOrder.deliveryFallbackAt ? new Date(incomingOrder.deliveryFallbackAt).getTime() : (new Date(incomingOrder.createdAt).getTime() + 5 * 60 * 1000);
                const remainingSec = Math.max(0, Math.floor((deadline - popupTick) / 1000));
                const mins = Math.floor(remainingSec / 60);
                const secs = String(remainingSec % 60).padStart(2, '0');
                return (
                    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
                        <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-emerald-500 p-5 sm:p-6 w-full max-w-md shadow-2xl space-y-4 text-left">
                            <div className="flex items-center justify-between">
                                <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase tracking-wider">New Delivery Request</span>
                                <span className="font-mono text-xs font-black px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800">⏱ {mins}:{secs}</span>
                            </div>
                            <div>
                                <h3 className="text-lg font-black text-slate-900 dark:text-white">{incomingOrder.restaurantId?.name || 'Restaurant'}</h3>
                                <p className="text-xs text-slate-500 mt-0.5">{incomingOrder.restaurantId?.address || 'Pickup Location'}</p>
                            </div>
                            <div className="grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 text-center text-xs">
                                <div><span className="text-[10px] text-slate-400 block">To Restaurant</span><strong>{incomingOrder.restaurantDistanceKm ?? '—'} km</strong></div>
                                <div><span className="text-[10px] text-slate-400 block">To Customer</span><strong>{incomingOrder.customerDistanceKm ?? incomingOrder.deliveryDistance ?? 0} km</strong></div>
                                <div><span className="text-[10px] text-slate-400 block">Earning</span><strong className="text-emerald-600">₹{incomingOrder.partnerEarning ?? incomingOrder.deliveryCharge ?? 30}</strong></div>
                            </div>
                            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 text-xs space-y-1">
                                <p className="font-bold text-slate-900 dark:text-white">Customer: {incomingOrder.customerName || 'Customer'}</p>
                                <p className="text-slate-600 dark:text-slate-300">{incomingOrder.shippingAddress?.address || 'Customer Delivery Address'}</p>
                            </div>
                            <div className="flex gap-3">
                                <button
                                    type="button"
                                    onClick={() => { setDismissedPopupIds(prev => [...prev, incomingOrder._id]); handleUpdateOrderStatus(incomingOrder._id, 'Rejected'); }}
                                    className="flex-1 py-3 rounded-2xl bg-rose-50 text-rose-600 font-black text-xs uppercase cursor-pointer border border-rose-200"
                                >
                                    Reject
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setDismissedPopupIds(prev => [...prev, incomingOrder._id]); handleUpdateOrderStatus(incomingOrder._id, 'Accepted'); }}
                                    className="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase cursor-pointer shadow-lg"
                                >
                                    Accept Order
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* RATE CUSTOMER MODAL */}
            {ratingOrder && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm">
                    <form onSubmit={handleSubmitCustomerRating} className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-4 text-left border border-slate-200 dark:border-slate-800">
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-black text-slate-900 dark:text-white">Rate Customer Experience</h3>
                            <button type="button" onClick={() => setRatingOrder(null)} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
                        </div>
                        <div className="flex items-center justify-center gap-2 py-2">
                            {[1, 2, 3, 4, 5].map(s => (
                                <button key={s} type="button" onClick={() => setCustomerRatingVal(s)} className={`text-2xl cursor-pointer ${customerRatingVal >= s ? 'text-amber-400' : 'text-slate-300'}`}>★</button>
                            ))}
                        </div>
                        <textarea
                            rows={2}
                            value={customerRatingReview}
                            onChange={e => setCustomerRatingReview(e.target.value)}
                            placeholder="Optional feedback about customer..."
                            className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                        />
                        <button type="submit" disabled={submittingCustomerRating} className="w-full py-3 rounded-xl bg-emerald-600 text-white font-black text-xs uppercase cursor-pointer">
                            {submittingCustomerRating ? 'Submitting...' : 'Submit Rating'}
                        </button>
                    </form>
                </div>
            )}
        </div>
    );
};

export default DeliveryPartnerDashboard;
