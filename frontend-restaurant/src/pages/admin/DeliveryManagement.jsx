import { useState, useEffect } from 'react';
import {
    Truck, Plus, Search, Check, X, ShieldAlert, Ban, User, MapPin,
    DollarSign, Clock, CheckCircle2, AlertTriangle, Star, Navigation,
    Award, Shield, FileText, ToggleLeft, ToggleRight, Store, Bike
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { filterIndianMobile } from '../../utils/phoneValidator';
import LiveOrderMap from '../../components/LiveOrderMap';
import RadiusPickerMap from '../../components/RadiusPickerMap';

const DeliveryManagement = () => {
    const { api, restaurant } = useAuth();
    const [activeTab, setActiveTab] = useState('settings');
    const [partners, setPartners] = useState([]);
    const [withdrawals, setWithdrawals] = useState([]);
    const [analytics, setAnalytics] = useState(null);
    const [activeOrders, setActiveOrders] = useState([]);
    const [selectedTrackingOrder, setSelectedTrackingOrder] = useState(null);
    const [totalOrdersCount, setTotalOrdersCount] = useState(0);
    const [riderProgress, setRiderProgress] = useState(0);
    const [loading, setLoading] = useState(true);

    // Modal state
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [newPartner, setNewPartner] = useState({
        name: '',
        email: '',
        phoneNumber: '',
        vehicleType: 'Bike',
        vehicleModel: '',
        rcNumber: '',
        licenseNumber: '',
        profilePhoto: '',
        drivingLicense: '',
        idProof: ''
    });

    // Settings state
    const [settings, setSettings] = useState({
        deliveryType: 'Both',
        enabled: false,
        radius: 5,
        freeRadius: 2,
        baseFee: 30,
        perKmCharge: 10,
        peakHourFee: 15,
        rainSurcharge: 20,
        minOrderAmountForFreeDelivery: 300,
        minOrderAmountForDelivery: 0,
        deliveryOperatingHours: { start: '09:00', end: '22:00' },
        location: { latitude: 13.0475, longitude: 80.2090 }
    });

    const fetchPartners = async () => {
        try {
            const res = await api.get('/delivery/partners');
            setPartners(res.data);
        } catch (error) {
            console.error('Failed to fetch delivery partners', error);
        }
    };

    const fetchAnalytics = async () => {
        try {
            const res = await api.get('/delivery/analytics');
            setAnalytics(res.data);
        } catch (error) {
            console.error('Failed to fetch analytics', error);
        }
    };

    const fetchSettings = async () => {
        try {
            const res = await api.get('/delivery/settings');
            if (res.data && Object.keys(res.data).length > 0) {
                setSettings(prev => ({
                    ...prev,
                    ...res.data,
                    deliveryOperatingHours: res.data.deliveryOperatingHours || prev.deliveryOperatingHours || { start: '09:00', end: '22:00' }
                }));
            }
        } catch (err) {
            console.error('Failed to fetch delivery settings', err);
        }
    };

    const fetchActiveOrders = async () => {
        try {
            const res = await api.get('/orders');
            setTotalOrdersCount(res.data.length);
            // Filter only delivery orders that are actively in progress (not delivered/completed/cancelled)
            const active = res.data.filter(o =>
                o.orderType === 'Delivery' &&
                o.status !== 'Cancelled' &&
                o.status !== 'Delivered' &&
                o.status !== 'Completed' &&
                o.deliveryStatus !== 'Delivered'
            );
            setActiveOrders(active);

            // Set default or update tracking order state
            setSelectedTrackingOrder(prev => {
                if (!prev && active.length > 0) return active[0];
                if (prev) {
                    const stillActive = active.find(o => o._id === prev._id);
                    return stillActive || (active.length > 0 ? active[0] : null);
                }
                return null;
            });
        } catch (error) {
            console.error('Failed to fetch active orders', error);
        }
    };

    const getTrackingPartnerDetails = () => {
        if (!selectedTrackingOrder || !selectedTrackingOrder.deliveryPartner) return null;
        const partnerId = typeof selectedTrackingOrder.deliveryPartner === 'object'
            ? (selectedTrackingOrder.deliveryPartner._id || selectedTrackingOrder.deliveryPartner.id)
            : selectedTrackingOrder.deliveryPartner;
        return partners.find(p => {
            const pUserId = p.userId?._id || p.userId?.id || p.userId;
            return String(pUserId) === String(partnerId) || String(p._id) === String(partnerId);
        });
    };

    const trackingPartner = getTrackingPartnerDetails();

    const fetchWithdrawals = async () => {
        try {
            const { data } = await api.get('/delivery/partners/withdrawals');
            setWithdrawals(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error('Failed to fetch withdrawals', error);
        }
    };

    const handleReviewWithdrawal = async (id, status) => {
        let extra = {};
        if (status === 'Rejected') {
            const reason = window.prompt('Rejection reason:', 'Account verification failed / invalid payout request');
            if (reason === null) return;
            extra.rejectionReason = reason;
        } else if (status === 'Paid') {
            const ref = window.prompt('Payout UTR / Transaction Reference:', `UTR-${Date.now().toString().slice(-6)}`);
            if (ref === null) return;
            extra.transactionReference = ref;
        }
        try {
            await api.put(`/delivery/partners/withdrawals/${id}/review`, { status, ...extra });
            toast.success(`Withdrawal marked as ${status}`);
            fetchWithdrawals();
            fetchPartners();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to update withdrawal');
        }
    };

    const initData = async (isInitialLoading = false) => {
        if (isInitialLoading) setLoading(true);
        if (restaurant && restaurant.deliverySettings) {
            setSettings(prev => ({
                ...prev,
                ...restaurant.deliverySettings,
                deliveryOperatingHours: restaurant.deliverySettings.deliveryOperatingHours || prev.deliveryOperatingHours,
                location: restaurant.deliverySettings.location || prev.location
            }));
        }
        await Promise.all([
            fetchPartners(),
            fetchWithdrawals(),
            fetchAnalytics(),
            fetchActiveOrders()
        ]);
        if (isInitialLoading) setLoading(false);
    };

    useEffect(() => {
        initData(true);

        // Silent background polling every 30 seconds for live order status without UI restarts
        const pollInterval = setInterval(() => {
            fetchPartners();
            fetchAnalytics();
            fetchActiveOrders();
        }, 30000);

        return () => clearInterval(pollInterval);
    }, []);


    useEffect(() => {
        if (!selectedTrackingOrder) return;

        const isDelivered = selectedTrackingOrder.status === 'Delivered' || selectedTrackingOrder.deliveryStatus === 'Delivered';
        const isMoving = ['Picked Up', 'On the Way', 'Out for Delivery'].includes(selectedTrackingOrder.status) ||
            ['Picked Up', 'On the Way'].includes(selectedTrackingOrder.deliveryStatus);

        if (isDelivered) {
            setRiderProgress(100);
        } else if (isMoving) {
            setRiderProgress(65);
        } else if (selectedTrackingOrder.deliveryPartner || selectedTrackingOrder.deliveryStatus === 'Accepted') {
            setRiderProgress(25);
        } else {
            setRiderProgress(0);
        }
    }, [selectedTrackingOrder]);

    const handleSaveSettings = async (e) => {
        e.preventDefault();
        try {
            await api.put('/delivery/settings', settings);
            toast.success('Delivery operating hours and settings saved successfully!');
            fetchSettings();
            if (typeof fetchRestaurant === 'function') fetchRestaurant();
        } catch (error) {
            toast.error('Failed to save settings');
        }
    };

    const handleAddPartner = async (e) => {
        e.preventDefault();
        try {
            await api.post('/delivery/partners', newPartner);
            toast.success('Delivery partner registered successfully!');
            setIsAddModalOpen(false);
            setNewPartner({
                name: '',
                email: '',
                phoneNumber: '',
                vehicleType: 'Bike',
                vehicleModel: '',
                rcNumber: '',
                licenseNumber: '',
                profilePhoto: '',
                drivingLicense: '',
                idProof: ''
            });
            fetchPartners();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to add delivery partner');
        }
    };

    const handleUpdateStatus = async (id, verificationStatus) => {
        try {
            await api.put(`/delivery/partners/${id}/status`, { verificationStatus });
            toast.success(`Partner status updated to ${verificationStatus}`);
            fetchPartners();
        } catch (error) {
            toast.error('Failed to update status');
        }
    };

    const handleBankReview = async (id, status) => {
        const reason = status === 'Rejected' ? window.prompt('Reason for rejecting bank details:') : '';
        if (status === 'Rejected' && reason === null) return;
        try {
            await api.put(`/delivery/partners/${id}/bank-review`, { status, reason });
            toast.success(`Partner bank details ${status.toLowerCase()}`);
            fetchPartners();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to review bank details');
        }
    };

    const handleToggleActive = async (id) => {
        try {
            const res = await api.put(`/delivery/partners/${id}/toggle-active`);
            toast.success(res.data.message || 'Status updated successfully');
            fetchPartners();
        } catch (error) {
            toast.error('Failed to toggle active status');
        }
    };

    const handleAutoAssign = async (orderId) => {
        try {
            await api.put(`/delivery/orders/${orderId}/auto-assign`);
            toast.success('Nearest delivery partner assigned automatically!');
            fetchActiveOrders();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Auto-assignment failed');
        }
    };

    const handleManualAssign = async (orderId, partnerUserId) => {
        try {
            await api.put(`/delivery/orders/${orderId}/assign`, { partnerUserId });
            toast.success('Delivery partner assigned successfully!');
            fetchActiveOrders();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Assignment failed');
        }
    };

    if (loading) {
        return (
            <div className="flex h-screen items-center justify-center bg-gray-50">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600"></div>
            </div>
        );
    }

    return (
        <div className="space-y-6 pb-20">
            {/* Header */}
            <div>
                <h2 className="text-2xl font-black text-gray-900" style={{ fontFamily: 'Poppins, sans-serif' }}>Delivery Partner Management</h2>
                <p className="text-gray-500 text-sm mt-1">Configure settings, register delivery staff, monitor live order tracking, and view analytics reports.</p>
            </div>

            {/* Navigation Tabs */}
            <div className="flex gap-1 sm:gap-2 border-b border-gray-200 pb-px overflow-x-auto no-scrollbar max-w-full min-w-0 flex-nowrap">
                {['settings', 'partners', 'payouts', 'tracking', 'analytics'].map(tab => (
                    <button
                        key={tab}
                        onClick={() => setActiveTab(tab)}
                        className={`px-3.5 sm:px-6 py-2.5 sm:py-3 font-bold text-xs sm:text-sm capitalize transition-all border-b-2 -mb-px whitespace-nowrap shrink-0 ${activeTab === tab
                            ? 'border-green-600 text-green-600'
                            : 'border-transparent text-gray-400 hover:text-gray-600'
                            }`}
                    >
                        {tab === 'tracking' ? 'Live Tracking' : tab === 'payouts' ? `Payouts (${withdrawals.filter(w => w.status === 'Pending').length})` : tab}
                    </button>
                ))}
            </div>

            {/* TABS CONTAINER */}
            <div className="mt-6">

                {/* ─── TAB 1: SETTINGS ────────────────────────────────────── */}
                {activeTab === 'settings' && (
                    <form onSubmit={handleSaveSettings} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 space-y-6">
                            {/* Availability Card */}
                            <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-4">
                                <div className="flex justify-between items-center">
                                    <div>
                                        <h3 className="text-lg font-black text-gray-900">Delivery Status</h3>
                                        <p className="text-xs text-gray-400">Toggle whether your restaurant currently takes delivery orders.</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setSettings(prev => ({ ...prev, enabled: !prev.enabled }))}
                                        className="text-green-600 hover:scale-105 active:scale-95 transition-transform"
                                    >
                                        {settings.enabled ? (
                                            <ToggleRight size={44} className="stroke-[1.5]" />
                                        ) : (
                                            <ToggleLeft size={44} className="text-gray-300 stroke-[1.5]" />
                                        )}
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-gray-50">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Delivery Type</label>
                                        <select
                                            value={settings.deliveryType}
                                            onChange={(e) => setSettings(prev => ({ ...prev, deliveryType: e.target.value }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                        >
                                            <option value="Self">Self Delivery (Own Staff)</option>
                                            <option value="Third-Party">Third-Party (Uber, Dunzo, etc.)</option>
                                            <option value="Both">Both Methods</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Delivery Radius (km)</label>
                                        <div className="flex items-center gap-4">
                                            <input
                                                type="range"
                                                min="1"
                                                max="30"
                                                value={settings.radius}
                                                onChange={(e) => setSettings(prev => ({ ...prev, radius: Number(e.target.value) }))}
                                                className="w-full h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-green-600"
                                            />
                                            <span className="font-extrabold text-sm text-gray-700 whitespace-nowrap">{settings.radius} km</span>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Charges & Fees Card */}
                            <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
                                <div>
                                    <h3 className="text-lg font-black text-gray-900">Rates & Surcharges</h3>
                                    <p className="text-xs text-gray-400">Configure delivery charges, limits, and extra multipliers.</p>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Free Delivery Radius (km)</label>
                                        <input
                                            type="number"
                                            value={settings.freeRadius}
                                            onChange={(e) => setSettings(prev => ({ ...prev, freeRadius: Number(e.target.value) }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                            min="0"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Min Order Value for Free Delivery</label>
                                        <input
                                            type="number"
                                            value={settings.minOrderAmountForFreeDelivery}
                                            onChange={(e) => setSettings(prev => ({ ...prev, minOrderAmountForFreeDelivery: Number(e.target.value) }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                            min="0"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Base Delivery Fee (₹)</label>
                                        <input
                                            type="number"
                                            value={settings.baseFee}
                                            onChange={(e) => setSettings(prev => ({ ...prev, baseFee: Number(e.target.value) }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                            min="0"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Per KM Surcharge (₹)</label>
                                        <input
                                            type="number"
                                            value={settings.perKmCharge}
                                            onChange={(e) => setSettings(prev => ({ ...prev, perKmCharge: Number(e.target.value) }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                            min="0"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Peak Hour Fee (₹)</label>
                                        <input
                                            type="number"
                                            value={settings.peakHourFee}
                                            onChange={(e) => setSettings(prev => ({ ...prev, peakHourFee: Number(e.target.value) }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                            min="0"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Rain Surcharge (₹)</label>
                                        <input
                                            type="number"
                                            value={settings.rainSurcharge}
                                            onChange={(e) => setSettings(prev => ({ ...prev, rainSurcharge: Number(e.target.value) }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                            min="0"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Min Order Amount for Delivery (₹)</label>
                                        <input
                                            type="number"
                                            value={settings.minOrderAmountForDelivery || 0}
                                            onChange={(e) => setSettings(prev => ({ ...prev, minOrderAmountForDelivery: Number(e.target.value) }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                            min="0"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Delivery Start Hour</label>
                                        <input
                                            type="time"
                                            value={settings.deliveryOperatingHours?.start || '09:00'}
                                            onChange={(e) => setSettings(prev => ({
                                                ...prev,
                                                deliveryOperatingHours: {
                                                    ...(prev.deliveryOperatingHours || {}),
                                                    start: e.target.value
                                                }
                                            }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Delivery End Hour</label>
                                        <input
                                            type="time"
                                            value={settings.deliveryOperatingHours?.end || '22:00'}
                                            onChange={(e) => setSettings(prev => ({
                                                ...prev,
                                                deliveryOperatingHours: {
                                                    ...(prev.deliveryOperatingHours || {}),
                                                    end: e.target.value
                                                }
                                            }))}
                                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-green-500"
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Real Interactive Google / Leaflet Radius Map */}
                        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex flex-col h-full space-y-4">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <h3 className="text-lg font-black text-gray-900">Map Bounding Area</h3>
                                    <p className="text-xs text-gray-400">Interactive Google Maps style view enforcing the {settings.radius} km order constraint.</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!('geolocation' in navigator)) {
                                            toast.error('Browser geolocation is not supported');
                                            return;
                                        }
                                        navigator.geolocation.getCurrentPosition(
                                            (pos) => {
                                                setSettings(prev => ({
                                                    ...prev,
                                                    location: {
                                                        latitude: Number(pos.coords.latitude.toFixed(6)),
                                                        longitude: Number(pos.coords.longitude.toFixed(6))
                                                    }
                                                }));
                                                toast.success('Restaurant GPS updated! Click Save Configuration to apply.');
                                            },
                                            () => toast.error('Unable to read current GPS. Drag the pin on the map instead.'),
                                            { enableHighAccuracy: true, timeout: 8000 }
                                        );
                                    }}
                                    className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold shrink-0 cursor-pointer"
                                >
                                    📍 Use Current GPS
                                </button>
                            </div>

                            <RadiusPickerMap
                                latitude={settings.location?.latitude || 13.0475}
                                longitude={settings.location?.longitude || 80.2090}
                                radiusKm={settings.radius || 5}
                                onLocationChange={(newCoords) => setSettings(prev => ({
                                    ...prev,
                                    location: newCoords
                                }))}
                                height="280px"
                            />

                            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded-2xl border border-slate-100">
                                <div>
                                    <span className="text-slate-400 block font-bold text-[10px] uppercase">Latitude</span>
                                    <span className="font-mono text-slate-800 font-semibold">{settings.location?.latitude || 13.0475}</span>
                                </div>
                                <div>
                                    <span className="text-slate-400 block font-bold text-[10px] uppercase">Longitude</span>
                                    <span className="font-mono text-slate-800 font-semibold">{settings.location?.longitude || 80.2090}</span>
                                </div>
                            </div>

                            <button
                                type="submit"
                                className="w-full py-3 bg-green-600 hover:bg-green-700 text-white font-bold rounded-2xl shadow-lg shadow-green-600/15 text-sm transition-all"
                            >
                                Save Configuration
                            </button>
                        </div>
                    </form>
                )}

                {/* ─── TAB 2: PARTNERS ────────────────────────────────────── */}
                {activeTab === 'partners' && (
                    <div className="space-y-6 min-w-0 pr-1.5 flex-1">
                        {/* Title and Add Button */}
                        <div className="flex justify-between items-center">
                            <h3 className="text-lg font-black text-gray-900">Registered Delivery Staff</h3>
                            <button
                                onClick={() => setIsAddModalOpen(true)}
                                className="bg-green-600 hover:bg-green-700 text-white px-4 py-2.5 rounded-2xl font-bold text-xs flex items-center gap-1.5 shadow-sm shadow-green-600/15"
                            >
                                <Plus size={16} /> Register Partner
                            </button>
                        </div>

                        {/* Pending Bank Details Review Queue (Restaurant-Registered Partners) */}
                        {partners.some(p => p.bankReviewStatus === 'Pending Review' && p.registeredByRole !== 'SuperAdmin' && p.partnerType !== 'Independent') && (
                            <div className="bg-amber-50 border border-amber-200 rounded-3xl p-5 space-y-3">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-sm font-black text-amber-900">Pending Bank Details Review (Company Partners)</h3>
                                    <span className="px-2.5 py-0.5 rounded-full bg-amber-200/70 text-amber-900 text-xs font-bold">
                                        {partners.filter(p => p.bankReviewStatus === 'Pending Review' && p.registeredByRole !== 'SuperAdmin' && p.partnerType !== 'Independent').length} Pending
                                    </span>
                                </div>
                                <div className="space-y-2.5">
                                    {partners
                                        .filter(p => p.bankReviewStatus === 'Pending Review' && p.registeredByRole !== 'SuperAdmin' && p.partnerType !== 'Independent')
                                        .map(p => (
                                            <div key={p._id} className="bg-white rounded-2xl border border-amber-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                                <div className="text-xs space-y-1">
                                                    <p className="font-black text-gray-900 text-sm">{p.userId?.name || 'Partner'} ({p.userId?.phoneNumber || '—'})</p>
                                                    <p className="text-gray-600">
                                                        Holder: <strong>{p.pendingBankDetails?.accountHolderName || '—'}</strong> • Bank: <strong>{p.pendingBankDetails?.bankName || '—'}</strong>
                                                    </p>
                                                    <p className="text-gray-600">
                                                        Account: <strong>{p.pendingBankDetails?.accountNumber || '—'}</strong> • IFSC: <strong>{p.pendingBankDetails?.ifscCode || '—'}</strong> • UPI: <strong>{p.pendingBankDetails?.upiId || '—'}</strong>
                                                    </p>
                                                </div>
                                                <div className="flex items-center gap-2 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleBankReview(p._id, 'Approved')}
                                                        className="px-3.5 py-2 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-bold cursor-pointer"
                                                    >
                                                        Approve Bank
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleBankReview(p._id, 'Rejected')}
                                                        className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                                                    >
                                                        Reject
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                </div>
                            </div>
                        )}

                        {/* List */}
                        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="bg-gray-50 border-b border-gray-100 text-xs font-bold text-gray-400 uppercase tracking-wider">
                                            <th className="py-4 px-6">Partner Name</th>
                                            <th className="py-4 px-6">Phone Number</th>
                                            <th className="py-4 px-6">Vehicle Details</th>
                                            <th className="py-4 px-6 text-center">Status</th>
                                            <th className="py-4 px-6 text-center">Verification</th>
                                            <th className="py-4 px-6 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100 text-sm">
                                        {partners.length === 0 ? (
                                            <tr>
                                                <td colSpan="6" className="py-12 text-center text-gray-400 font-bold">
                                                    No delivery partners registered yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            partners.map(p => (
                                                <tr key={p._id} className="hover:bg-gray-50/50">
                                                    <td className="py-4 px-6 font-bold text-gray-900 flex items-center gap-3">
                                                        <div className="w-9 h-9 rounded-xl bg-green-50 text-green-700 flex items-center justify-center font-bold text-xs">
                                                            {p.userId?.name?.slice(0, 2).toUpperCase()}
                                                        </div>
                                                        <div>
                                                            <p className="font-extrabold flex items-center gap-1.5">
                                                                {p.userId?.name}
                                                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase border ${p.partnerType === 'Independent' ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-blue-50 text-blue-700 border-blue-200'}`}>
                                                                    {p.partnerType || 'Restaurant'}
                                                                </span>
                                                                {p.userId?.isActive === false && (
                                                                    <span className="px-1.5 py-0.5 rounded text-[8px] bg-red-105 text-red-700 font-extrabold uppercase border border-red-200">Inactive</span>
                                                                )}
                                                            </p>
                                                            <p className="text-[10px] text-gray-400">{p.userId?.email} • Wallet: ₹{Number(p.walletBalance || 0).toFixed(0)} | Earned: ₹{Number(p.earnings || 0).toFixed(0)}</p>
                                                        </div>
                                                    </td>
                                                    <td className="py-4 px-6 text-gray-600">{p.userId?.phoneNumber || '—'}</td>
                                                    <td className="py-4 px-6">
                                                        <span className="font-semibold text-gray-800">{p.vehicleDetails?.type}</span>
                                                        <p className="text-[10px] text-gray-400">{p.vehicleDetails?.model || 'No model specified'}</p>
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${p.status === 'Online'
                                                            ? 'bg-green-50 text-green-700 border border-green-200'
                                                            : 'bg-gray-100 text-gray-500'
                                                            }`}>
                                                            {p.status}
                                                        </span>
                                                        <p className={`text-[10px] font-bold mt-1 ${p.distanceFromRestaurantKm != null && p.distanceFromRestaurantKm > (settings.radius || 5) ? 'text-amber-600' : 'text-emerald-700'}`}>
                                                            {p.distanceFromRestaurantKm != null ? `📍 ${p.distanceFromRestaurantKm} km from restaurant` : 'GPS pending'}
                                                        </p>
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${p.verificationStatus === 'Approved' ? 'bg-green-100 text-green-700' :
                                                            p.verificationStatus === 'Rejected' ? 'bg-red-100 text-red-700' :
                                                                p.verificationStatus === 'Suspended' ? 'bg-orange-100 text-orange-700' :
                                                                    'bg-yellow-100 text-yellow-700'
                                                            }`}>
                                                            {p.verificationStatus}
                                                        </span>
                                                    </td>
                                                    <td className="py-4 px-6 text-right space-x-1 whitespace-nowrap">
                                                        {p.verificationStatus !== 'Approved' && (
                                                            <button
                                                                onClick={() => handleUpdateStatus(p._id, 'Approved')}
                                                                className="p-1.5 bg-green-50 text-green-600 rounded-lg hover:bg-green-100 inline-flex items-center"
                                                                title="Approve Partner"
                                                            >
                                                                <Check size={14} />
                                                            </button>
                                                        )}
                                                        {p.verificationStatus !== 'Suspended' && (
                                                            <button
                                                                onClick={() => handleUpdateStatus(p._id, 'Suspended')}
                                                                className="p-1.5 bg-orange-50 text-orange-600 rounded-lg hover:bg-orange-100 inline-flex items-center"
                                                                title="Suspend Partner"
                                                            >
                                                                <Ban size={14} />
                                                            </button>
                                                        )}
                                                        {p.verificationStatus !== 'Rejected' && (
                                                            <button
                                                                onClick={() => handleUpdateStatus(p._id, 'Rejected')}
                                                                className="p-1.5 bg-red-50 text-red-600 rounded-lg hover:bg-red-100 inline-flex items-center"
                                                                title="Reject Partner"
                                                            >
                                                                <X size={14} />
                                                            </button>
                                                        )}
                                                        <button
                                                            onClick={() => handleToggleActive(p._id)}
                                                            className={`p-1.5 rounded-lg inline-flex items-center transition-all ${p.userId?.isActive !== false
                                                                ? 'bg-blue-50 text-blue-600 hover:bg-blue-100'
                                                                : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                                                                }`}
                                                            title={p.userId?.isActive !== false ? "Deactivate Partner" : "Activate Partner"}
                                                        >
                                                            {p.userId?.isActive !== false ? <ToggleRight size={14} /> : <ToggleLeft size={14} />}
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* ─── TAB 3: PAYOUTS & WITHDRAWALS ───────────────────────── */}
                {activeTab === 'payouts' && (
                    <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                        <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                            <div>
                                <h2 className="text-lg font-black text-gray-900">Delivery Partner Withdrawal Requests</h2>
                                <p className="text-xs text-gray-400">Approve, mark paid, or reject payout requests from your restaurant's delivery partners.</p>
                            </div>
                            <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-700 text-xs font-bold border border-amber-200">
                                {withdrawals.filter(w => w.status === 'Pending').length} Pending
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-100 font-bold text-gray-400 uppercase tracking-wider">
                                        <th className="py-4 px-6">Partner</th>
                                        <th className="py-4 px-6">Payout / Bank Details</th>
                                        <th className="py-4 px-6">Amount</th>
                                        <th className="py-4 px-6">Requested</th>
                                        <th className="py-4 px-6">Status</th>
                                        <th className="py-4 px-6 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {withdrawals.length === 0 ? (
                                        <tr><td colSpan="6" className="py-12 text-center text-gray-400 font-bold">No withdrawal requests yet.</td></tr>
                                    ) : withdrawals.map(w => (
                                        <tr key={w._id} className="hover:bg-gray-50/50">
                                            <td className="py-4 px-6 font-bold text-gray-900">
                                                {w.partnerId?.userId?.name || 'Partner'}
                                                <span className="block text-[10px] text-gray-400 font-normal">{w.partnerId?.userId?.phoneNumber || w.partnerId?.userId?.email || ''}</span>
                                            </td>
                                            <td className="py-4 px-6 text-gray-600">{w.payoutDetails}</td>
                                            <td className="py-4 px-6 font-black text-gray-900">₹{w.amount}</td>
                                            <td className="py-4 px-6 text-gray-500">{new Date(w.createdAt).toLocaleString()}</td>
                                            <td className="py-4 px-6">
                                                <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                                                    w.status === 'Paid' ? 'bg-emerald-100 text-emerald-700' :
                                                    w.status === 'Approved' ? 'bg-blue-100 text-blue-700' :
                                                    w.status === 'Rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                                                }`}>{w.status}</span>
                                            </td>
                                            <td className="py-4 px-6 text-right space-x-2 whitespace-nowrap">
                                                {w.status === 'Pending' && (
                                                    <>
                                                        <button type="button" onClick={() => handleReviewWithdrawal(w._id, 'Approved')} className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold cursor-pointer">Approve</button>
                                                        <button type="button" onClick={() => handleReviewWithdrawal(w._id, 'Paid')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Mark Paid</button>
                                                        <button type="button" onClick={() => handleReviewWithdrawal(w._id, 'Rejected')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer">Reject</button>
                                                    </>
                                                )}
                                                {w.status === 'Approved' && (
                                                    <button type="button" onClick={() => handleReviewWithdrawal(w._id, 'Paid')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Mark Paid</button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* ─── TAB 3: LIVE TRACKING ───────────────────────────────── */}
                {activeTab === 'tracking' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Active Orders List */}
                        <div className="lg:col-span-1 bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-4">
                            <div>
                                <h3 className="text-lg font-black text-gray-900">Active Delivery Orders</h3>
                                <p className="text-xs text-gray-400">List of orders currently out for delivery or pending assign.</p>
                            </div>

                            <div className="space-y-3 overflow-y-auto max-h-[500px]">
                                {activeOrders.length === 0 ? (
                                    <div className="py-12 text-center text-gray-400 font-bold text-sm">
                                        No active delivery orders{totalOrdersCount > 0 ? ` (out of ${totalOrdersCount} total branch orders)` : ''}.
                                    </div>
                                ) : (
                                    activeOrders.map(o => (
                                        <div
                                            key={o._id}
                                            onClick={() => setSelectedTrackingOrder(o)}
                                            className={`p-4 rounded-2xl border cursor-pointer transition-all space-y-3 ${selectedTrackingOrder?._id === o._id
                                                ? 'bg-blue-50/70 border-blue-400 shadow-md ring-2 ring-blue-400/10'
                                                : 'bg-gray-50 border-gray-200 hover:bg-gray-100/75'
                                                }`}
                                        >
                                            <div className="flex justify-between items-center">
                                                <span className="text-xs font-black text-gray-900">#{o._id.substring(o._id.length - 4).toUpperCase()}</span>
                                                <span className="text-[10px] bg-green-100 text-green-700 font-bold px-2 py-0.5 rounded-full uppercase">{o.status}</span>
                                            </div>

                                            <div className="text-xs text-gray-500 space-y-1">
                                                <p>Address: <strong>{o.shippingAddress?.address || 'Any'}</strong></p>
                                                <p>Distance: <strong>{o.deliveryDistance || 0} km</strong></p>
                                                {o.deliveryPartner ? (
                                                    <div className="space-y-1 mt-2 pt-2 border-t border-gray-200/60 text-[10px] font-semibold text-gray-600">
                                                        <div className="flex justify-between">
                                                            <span>Partner:</span>
                                                            <strong className="text-emerald-700">{(o.deliveryPartner && typeof o.deliveryPartner === 'object') ? (o.deliveryPartner.name || 'Assigned') : 'Assigned'}</strong>
                                                        </div>
                                                        <div className="flex justify-between items-center">
                                                            <span>Delivery Status:</span>
                                                            <span className="text-[9px] font-extrabold uppercase bg-blue-50 text-blue-600 border border-blue-100 px-2 py-0.5 rounded-full">{o.deliveryStatus || 'Pending'}</span>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <p className="text-orange-500 font-bold">Awaiting Assignment</p>
                                                )}
                                            </div>

                                            {!o.deliveryPartner && (
                                                <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                                                    <button
                                                        onClick={() => handleAutoAssign(o._id)}
                                                        className="flex-1 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-[10px] font-black tracking-wider uppercase transition-colors"
                                                    >
                                                        Auto Assign
                                                    </button>
                                                    <select
                                                        onChange={(e) => handleManualAssign(o._id, e.target.value)}
                                                        className="bg-white border border-gray-200 rounded-lg text-[10px] font-bold px-2 py-1"
                                                    >
                                                        <option value="">Manual Assign</option>
                                                        {partners.filter(p => p.status === 'Online' && p.verificationStatus === 'Approved').map(p => (
                                                            <option key={p.userId?._id} value={p.userId?._id}>{p.userId?.name}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>

                        {/* Interactive Tracking Map Visualizer */}
                        <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex flex-col h-[580px] space-y-4">
                            <div className="flex justify-between items-start">
                                <div>
                                    <h3 className="text-lg font-black text-gray-900">Live Delivery Route Tracker</h3>
                                    <p className="text-xs text-gray-400">Map simulation of active delivery partner coordinates.</p>
                                </div>
                                {selectedTrackingOrder && (
                                    <span className="text-[10px] font-extrabold uppercase bg-emerald-50 text-emerald-600 border border-emerald-100 px-2.5 py-1 rounded-full">
                                        Status: {selectedTrackingOrder.status}
                                    </span>
                                )}
                            </div>

                            {/* Stepper Milestones (Zomato/Swiggy Style) */}
                            {selectedTrackingOrder ? (
                                <div className="grid grid-cols-4 gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-100 text-center text-[10px] font-bold text-gray-500">
                                    {[
                                        { label: 'Accepted', active: ['Accepted', 'Preparing', 'Ready', 'Out for Delivery', 'Delivered'].includes(selectedTrackingOrder.status) },
                                        { label: 'Preparing', active: ['Preparing', 'Ready', 'Out for Delivery', 'Delivered'].includes(selectedTrackingOrder.status) },
                                        { label: 'Ready', active: ['Ready', 'Out for Delivery', 'Delivered'].includes(selectedTrackingOrder.status) },
                                        { label: 'Out for Delivery', active: ['Out for Delivery', 'Delivered'].includes(selectedTrackingOrder.status) }
                                    ].map((step, index) => (
                                        <div key={index} className="flex flex-col items-center gap-1">
                                            <div className={`w-4 h-4 rounded-full flex items-center justify-center border text-[8px] font-black ${step.active
                                                ? 'bg-emerald-500 border-emerald-600 text-white shadow-sm shadow-emerald-500/20'
                                                : 'bg-white border-gray-200 text-gray-300'
                                                }`}>
                                                {step.active ? '✓' : index + 1}
                                            </div>
                                            <span className={step.active ? 'text-emerald-700 font-extrabold' : 'text-gray-400'}>{step.label}</span>
                                        </div>
                                    ))}
                                </div>
                            ) : null}

                            <div className="relative flex-1 rounded-2xl overflow-hidden border border-slate-200 shadow-inner flex flex-col min-h-[380px] bg-slate-50">
                                <LiveOrderMap
                                    customerLocation={selectedTrackingOrder ? (selectedTrackingOrder.customerLocation || selectedTrackingOrder.shippingAddress) : null}
                                    restaurantLocation={selectedTrackingOrder ? selectedTrackingOrder.restaurantLocation : (settings.location || { latitude: 13.0475, longitude: 80.2090 })}
                                    deliveryPartnerLocation={selectedTrackingOrder ? selectedTrackingOrder.deliveryPartnerLocation : null}
                                    orderStatus={selectedTrackingOrder ? selectedTrackingOrder.status : 'Pending'}
                                    deliveryStatus={selectedTrackingOrder ? selectedTrackingOrder.deliveryStatus : 'None'}
                                    deliveryPartnerName={(selectedTrackingOrder && selectedTrackingOrder.deliveryPartner && typeof selectedTrackingOrder.deliveryPartner === 'object') ? (selectedTrackingOrder.deliveryPartner.name || 'Rider') : 'Rider'}
                                    height="440px"
                                />

                                {!selectedTrackingOrder && (
                                    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 bg-white/95 backdrop-blur px-5 py-2.5 rounded-2xl border border-slate-200 shadow-xl text-center">
                                        <p className="text-xs font-extrabold text-slate-800">Showing Branch Map Overview</p>
                                        <p className="text-[10px] font-medium text-slate-400">Select an active delivery order on the left to inspect its live OSRM route & rider location.</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* ─── TAB 4: ANALYTICS ───────────────────────────────────── */}
                {activeTab === 'analytics' && analytics && (
                    <div className="space-y-6 min-w-0 pr-1.5 flex-1">
                        {/* KPI Cards */}
                        <div className="grid grid-cols-2 xl:grid-cols-4 gap-6">
                            {[
                                { title: 'Total Deliveries', value: analytics.totalDeliveries, icon: Truck, color: 'text-green-600 bg-green-50' },
                                { title: 'Success Rate', value: analytics.deliverySuccessRate, icon: CheckCircle2, color: 'text-blue-600 bg-blue-50' },
                                { title: 'Avg. Delivery Time', value: analytics.avgDeliveryTime, icon: Clock, color: 'text-orange-600 bg-orange-50' },
                                { title: 'Total Payout', value: `₹${analytics.totalDeliveryEarnings}`, icon: DollarSign, color: 'text-purple-600 bg-purple-50' }
                            ].map((kpi, idx) => {
                                const Icon = kpi.icon;
                                return (
                                    <div key={idx} className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex items-center gap-4">
                                        <div className={`p-4 rounded-2xl ${kpi.color}`}>
                                            <Icon size={24} />
                                        </div>
                                        <div>
                                            <p className="text-[10px] sm:text-xs font-bold text-gray-400 uppercase tracking-wider block leading-tight break-words">{kpi.title}</p>
                                            <h4 className="text-xl font-black text-gray-900 mt-1">{kpi.value}</h4>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Summary Charts Panel */}
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            {/* Performance statistics */}
                            <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
                                <div>
                                    <h3 className="text-lg font-black text-gray-900">Success Rate Trends</h3>
                                    <p className="text-xs text-gray-400">Proportions of completed deliveries vs cancellations.</p>
                                </div>

                                <div className="space-y-4 min-w-0 pr-1.5 flex-1">
                                    {[
                                        { name: 'Completed Payouts', val: parseInt(analytics.deliverySuccessRate), color: 'bg-green-500' },
                                        { name: 'Cancellations / Late', val: parseInt(analytics.cancellationRate), color: 'bg-red-500' }
                                    ].map((bar, i) => (
                                        <div key={i} className="space-y-1 min-w-0 pr-1.5 flex-1">
                                            <div className="flex justify-between text-xs font-semibold">
                                                <span>{bar.name}</span>
                                                <span>{bar.val}%</span>
                                            </div>
                                            <div className="w-full h-3 bg-gray-50 rounded-full overflow-hidden border border-gray-100">
                                                <div className={`h-full ${bar.color}`} style={{ width: `${bar.val}%` }}></div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Top Partners Leaderboard */}
                            <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
                                <div>
                                    <h3 className="text-lg font-black text-gray-900">Top Deliverers</h3>
                                    <p className="text-xs text-gray-400 dark:text-slate-500">Partners ranked by rating and speed.</p>
                                </div>

                                <div className="space-y-3 min-w-0 pr-1.5 flex-1">
                                    {partners && partners.length > 0 ? (
                                        partners
                                            .slice()
                                            .sort((a, b) => (((b.averageRating || b.rating || 0) * 100) + (b.totalDeliveries || 0)) - (((a.averageRating || a.rating || 0) * 100) + (a.totalDeliveries || 0)))
                                            .slice(0, 5)
                                            .map((pat, i) => {
                                                const deliveries = pat.totalDeliveries || pat.completedOrders || 0;
                                                const ratingVal = deliveries > 0 ? Number(pat.averageRating || pat.rating || 0).toFixed(1) : '0.0';
                                                return (
                                                <div key={pat._id || i} className="flex justify-between items-center p-3 bg-gray-50 rounded-2xl border border-gray-200 dark:bg-slate-950 dark:border-slate-800">
                                                    <div className="flex items-center gap-2.5 min-w-0">
                                                        <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                                                            {i + 1}
                                                        </div>
                                                        <div className="min-w-0">
                                                            <p className="text-xs font-bold text-gray-900 dark:text-white truncate">{pat.userId?.name || pat.name || 'Delivery Partner'}</p>
                                                            <p className="text-[10px] text-gray-400 dark:text-slate-400">{deliveries} deliveries</p>
                                                        </div>
                                                    </div>
                                                    <div className={`flex items-center gap-1 text-xs font-extrabold shrink-0 ${deliveries > 0 && Number(ratingVal) > 0 ? 'text-amber-500' : 'text-slate-400'}`}>
                                                        <Star size={12} className={deliveries > 0 && Number(ratingVal) > 0 ? 'fill-amber-500' : 'text-slate-300'} /> {ratingVal}
                                                    </div>
                                                </div>
                                                );
                                            })
                                    ) : (
                                        <div className="p-8 text-center text-slate-400 dark:text-slate-500 space-y-2">
                                            <Truck size={32} className="mx-auto opacity-40 text-slate-400" />
                                            <p className="text-xs font-bold text-gray-700 dark:text-slate-300">No deliverers registered yet</p>
                                            <p className="text-[11px] text-gray-400 dark:text-slate-500">Registered delivery staff will show performance rankings here.</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* ADD PARTNER MODAL */}
            {isAddModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={() => setIsAddModalOpen(false)}></div>
                    <div className="bg-white rounded-3xl shadow-xl w-full max-w-md relative z-10 overflow-hidden animate-in fade-in zoom-in-95 duration-200 flex flex-col">
                        <div className="px-6 py-5 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <h3 className="font-black text-gray-900 text-lg">Register Delivery Partner</h3>
                            <button onClick={() => setIsAddModalOpen(false)} className="text-gray-400 hover:text-gray-600 transition-colors">
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleAddPartner} className="flex flex-col min-h-0 overflow-hidden">
                            <div className="p-6 space-y-4 overflow-y-auto max-h-[60vh] custom-scrollbar text-left">
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Full Name</label>
                                    <input
                                        type="text"
                                        required
                                        value={newPartner.name}
                                        onChange={(e) => setNewPartner({ ...newPartner, name: e.target.value })}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                        placeholder="e.g. Ramesh Singh"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Email Address</label>
                                    <input
                                        type="email"
                                        required
                                        value={newPartner.email}
                                        onChange={(e) => setNewPartner({ ...newPartner, email: e.target.value })}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                        placeholder="e.g. ramesh@gmail.com"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Phone Number</label>
                                    <input
                                        type="tel"
                                        inputMode="numeric"
                                        maxLength={10}
                                        pattern="[6-9][0-9]{9}"
                                        required
                                        value={newPartner.phoneNumber}
                                        onChange={(e) => {
                                            const clean = filterIndianMobile(e.target.value);
                                            if (e.target.value && !clean) toast.error('Mobile number must start with 6, 7, 8, or 9');
                                            setNewPartner({ ...newPartner, phoneNumber: clean });
                                        }}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                        placeholder="e.g. 9876543210"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Vehicle Type</label>
                                        <select
                                            value={newPartner.vehicleType}
                                            onChange={(e) => setNewPartner({ ...newPartner, vehicleType: e.target.value })}
                                            className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500"
                                        >
                                            <option value="Bike">Bike</option>
                                            <option value="Scooter">Scooter</option>
                                            <option value="Car">Car</option>
                                            <option value="Bicycle">Bicycle</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Vehicle Model</label>
                                        <input
                                            type="text"
                                            value={newPartner.vehicleModel}
                                            onChange={(e) => setNewPartner({ ...newPartner, vehicleModel: e.target.value })}
                                            className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                            placeholder="e.g. Activa 6G"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">RC Book Number</label>
                                        <input
                                            type="text"
                                            value={newPartner.rcNumber}
                                            onChange={(e) => setNewPartner({ ...newPartner, rcNumber: e.target.value })}
                                            className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                            placeholder="RC-XXXX"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">License Number</label>
                                        <input
                                            type="text"
                                            value={newPartner.licenseNumber}
                                            onChange={(e) => setNewPartner({ ...newPartner, licenseNumber: e.target.value })}
                                            className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                            placeholder="DL-XXXX"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Profile Photo (URL)</label>
                                    <input
                                        type="text"
                                        value={newPartner.profilePhoto}
                                        onChange={(e) => setNewPartner({ ...newPartner, profilePhoto: e.target.value })}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                        placeholder="https://example.com/avatar.jpg"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">Driving License (URL)</label>
                                        <input
                                            type="text"
                                            value={newPartner.drivingLicense}
                                            onChange={(e) => setNewPartner({ ...newPartner, drivingLicense: e.target.value })}
                                            className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                            placeholder="https://example.com/dl.pdf"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">ID Proof (URL)</label>
                                        <input
                                            type="text"
                                            value={newPartner.idProof}
                                            onChange={(e) => setNewPartner({ ...newPartner, idProof: e.target.value })}
                                            className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                                            placeholder="https://example.com/id.pdf"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div className="px-6 py-4 border-t border-gray-100 flex gap-3 bg-gray-50/50 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsAddModalOpen(false)}
                                    className="flex-1 py-2.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 font-bold rounded-xl transition-colors text-sm shadow-sm"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="flex-1 py-2.5 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl shadow-sm shadow-green-600/20 transition-colors text-sm"
                                >
                                    Register Partner
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default DeliveryManagement;
