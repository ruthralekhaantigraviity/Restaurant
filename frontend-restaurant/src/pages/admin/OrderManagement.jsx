import { useState, useEffect, useCallback, useMemo } from 'react';
import { Search, Clock, CheckCircle2, ChefHat, Bike, Eye, Package, X, RefreshCw, UtensilsCrossed, Truck, ShoppingBag, IndianRupee, Activity } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getApiUrl } from '../../utils/axiosInstance';
import { createReconnectingWebSocket } from '../../utils/wsClient';
import toast from 'react-hot-toast';

const getStatusColor = (status) => {
    switch (status) {
        case 'Pending':
        case 'Accepted': return 'bg-blue-100 text-blue-700 border-blue-200';
        case 'Preparing': return 'bg-orange-100 text-orange-700 border-orange-200';
        case 'Ready':
        case 'Ready for Pickup':
        case 'Ready for Dispatch': return 'bg-green-100 text-green-700 border-green-200';
        case 'Out for Delivery':
        case 'Served':
        case 'Picked Up':
        case 'Billing Requested': return 'bg-purple-100 text-purple-700 border-purple-200';
        case 'Delivered':
        case 'Completed': return 'bg-gray-100 text-gray-600 border-gray-200';
        default: return 'bg-gray-100 text-gray-700 border-gray-200';
    }
};

const getNextStatus = (order) => {
    if (!order) return null;
    const { status, orderType } = order;
    if (status === 'Pending' || status === 'Accepted') return 'Preparing';
    if (status === 'Preparing') {
        if (orderType === 'Delivery') return 'Ready for Dispatch';
        if (orderType === 'Takeaway' || orderType === 'Self-Pickup') return 'Ready for Pickup';
        return 'Ready';
    }
    if (['Ready', 'Ready for Pickup', 'Ready for Dispatch'].includes(status)) {
        if (orderType === 'Delivery') return 'Out for Delivery';
        if (orderType === 'Dine In') return 'Served';
        return 'Completed';
    }
    if (status === 'Out for Delivery') return 'Delivered';
    if (['Served', 'Picked Up', 'Billing Requested'].includes(status)) return 'Completed';
    return null;
};

/* ── Order Detail Modal ─────────────────────────────────────────── */
const OrderDetailModal = ({ order, onClose, onAdvance, onPickup }) => {
    const nextStatus = getNextStatus(order);
    const customerLabel = order.customerName || order.user?.name || order.customerId?.name || 'Walk-in Guest';
    const customerPhone = order.customerPhone || order.user?.phoneNumber || order.customerId?.phoneNumber || order.shippingAddress?.phone || '';
    const customerEmail = order.user?.email || order.customerId?.email || '';
    const deliveryAddr = order.shippingAddress?.address
        ? [order.shippingAddress.address, order.shippingAddress.city, order.shippingAddress.postalCode].filter(Boolean).join(', ')
        : (order.deliveryAddress || '');
    const formattedDateTime = order.createdAt
        ? new Date(order.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
        : '—';
    const paymentMethod = order.paymentMethod || 'Cash';
    const paymentStatus = order.isPaid ? 'Paid' : 'Unpaid';
    const specialInstructions = order.notes || order.specialInstructions || '';

    return (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div className="absolute inset-0" onClick={onClose}></div>
            <div className="relative z-10 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-700 w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
                {/* Header */}
                <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 dark:border-slate-800 shrink-0">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-bold text-gray-900 dark:text-white text-base sm:text-lg">
                                #{order.orderNumber || order._id?.slice(-6)}
                            </h3>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${getStatusColor(order.status)}`}>
                                {order.status}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${order.isPaid ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                {paymentStatus}
                            </span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                            {formattedDateTime} · {order.orderType || 'Dine In'}
                        </p>
                    </div>
                    <button onClick={onClose} aria-label="Close modal" className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-400 transition-colors cursor-pointer shrink-0">
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <div className="p-5 space-y-4 flex-1 overflow-y-auto custom-scrollbar">
                    {/* Customer & Fulfillment Info */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-gray-50 dark:bg-slate-800/60 border border-gray-100 dark:border-slate-800 text-xs">
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-slate-500">Customer Details</p>
                            <p className="font-bold text-gray-900 dark:text-white mt-0.5">{customerLabel}</p>
                            {customerPhone && <p className="text-gray-600 dark:text-slate-300 mt-0.5">{customerPhone}</p>}
                            {customerEmail && <p className="text-gray-500 dark:text-slate-400 truncate">{customerEmail}</p>}
                        </div>
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-slate-500">
                                {order.orderType === 'Delivery' ? 'Delivery Address' : 'Table / Pickup Info'}
                            </p>
                            <p className="font-semibold text-gray-800 dark:text-slate-200 mt-0.5">
                                {order.orderType === 'Delivery'
                                    ? (deliveryAddr || 'Address not provided')
                                    : (order.tableNumber ? `Table ${order.tableNumber}` : (order.orderType || 'Counter'))}
                            </p>
                            <p className="text-gray-500 dark:text-slate-400 mt-1">
                                Payment: <span className="font-semibold text-gray-700 dark:text-slate-300">{paymentMethod}</span> ({paymentStatus})
                            </p>
                        </div>
                    </div>

                    {/* Items */}
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-slate-500 mb-2">Order Items</p>
                        <div className="divide-y divide-gray-100 dark:divide-slate-800 border border-gray-100 dark:border-slate-800 rounded-xl px-3">
                            {(order.orderItems || []).map((item, i) => {
                                const qty = item.qty || item.quantity || 1;
                                const unitPrice = Number(item.price) || 0;
                                const lineTotal = unitPrice * qty;
                                return (
                                    <div key={i} className="grid grid-cols-12 items-center gap-2 py-2.5">
                                        <div className="col-span-6 min-w-0">
                                            <p className="text-sm font-semibold text-gray-800 dark:text-slate-200 truncate">{item.name}</p>
                                            <p className="text-[11px] text-gray-400 tabular-nums">₹{unitPrice.toFixed(2)} each</p>
                                            {item.addons?.length > 0 && <p className="text-xs text-gray-400 truncate">+{item.addons.join(', ')}</p>}
                                        </div>
                                        <div className="col-span-2 text-center">
                                            <span className="text-xs font-bold text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">×{qty}</span>
                                        </div>
                                        <div className="col-span-4 text-right">
                                            <p className="text-sm font-bold text-green-600 dark:text-green-400 tabular-nums">₹{lineTotal.toFixed(2)}</p>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {specialInstructions && (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300">
                            <span className="font-bold">Special Instructions:</span> {specialInstructions}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-5 py-4 border-t border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/50 shrink-0">
                    <div className="flex items-center justify-between mb-3.5">
                        <span className="text-sm font-semibold text-gray-500 dark:text-slate-400">Total Amount</span>
                        <span className="font-black text-lg text-green-600 dark:text-green-400 tabular-nums">₹{(Number(order.totalPrice) || 0).toFixed(2)}</span>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                        {(order.orderType === 'Takeaway' || order.orderType === 'Self-Pickup') && !['Completed', 'Delivered'].includes(order.status) && (
                            <button
                                onClick={() => { onPickup(order); onClose(); }}
                                className="flex-1 bg-amber-500 hover:bg-amber-600 text-white font-bold py-2.5 px-4 rounded-xl text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                                <Package size={16} /> Mark Picked Up
                            </button>
                        )}
                        {nextStatus && (
                            <button
                                onClick={() => { onAdvance(order, nextStatus); onClose(); }}
                                className="flex-1 bg-green-600 hover:bg-green-700 text-white font-bold py-2.5 px-4 rounded-xl text-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                            >
                                <CheckCircle2 size={16} /> Advance to {nextStatus}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ── Kanban Card ────────────────────────────────────────────────── */
const OrderCard = ({ order, onView }) => {
    return (
        <div
            onClick={() => onView(order)}
            className="relative bg-white dark:bg-slate-800 p-4 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 hover:shadow-md transition-all group cursor-pointer"
        >
            <div className="flex justify-between items-start mb-3">
                <span className="font-bold text-gray-900 dark:text-white text-sm">
                    #{order.orderNumber || (order._id || '').slice(-6)}
                </span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${getStatusColor(order.status)}`}>
                    {order.orderType || 'Dine In'}
                </span>
            </div>

            <div className="space-y-1.5 mb-3">
                <p className="text-sm text-gray-700 dark:text-slate-200 font-semibold">
                    {order.customerName || order.user?.name || order.customerId?.name || 'Walk-in'}
                </p>
                {order.tableNumber && (
                    <p className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1">
                        <ChefHat size={13} /> Table {order.tableNumber}
                    </p>
                )}
                {(order.shippingAddress?.address || order.deliveryAddress) && (
                    <p className="text-xs text-gray-500 dark:text-slate-400 flex items-center gap-1 truncate">
                        <Bike size={13} /> {order.shippingAddress?.address || order.deliveryAddress}
                    </p>
                )}
                <div className="text-xs text-gray-500 dark:text-slate-400 space-y-0.5 pt-1">
                    {(order.orderItems || []).slice(0, 2).map((item, idx) => (
                        <p key={idx} className="truncate">
                            • {item.qty || item.quantity || 1}× {item.name}
                        </p>
                    ))}
                    {(order.orderItems?.length || 0) > 2 && (
                        <p className="text-[11px] text-gray-400">+{order.orderItems.length - 2} more items</p>
                    )}
                </div>
                <p className="text-[11px] text-gray-400 dark:text-slate-500 flex items-center gap-1 pt-0.5">
                    <UtensilsCrossed size={11} /> {(order.orderItems || []).reduce((sum, i) => sum + (i.qty || i.quantity || 1), 0)} qty ({order.orderItems?.length || 0} items)
                </p>
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-gray-50 dark:border-slate-700">
                <span className="text-xs text-gray-400 flex items-center gap-1 font-medium">
                    <Clock size={12} /> {new Date(order.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
                <span className="font-bold text-green-600 text-sm">₹{(order.totalPrice || 0).toFixed(0)}</span>
            </div>
        </div>
    );

};

/* ── Main Component ─────────────────────────────────────────────── */
const OrderManagement = () => {
    const { api, user } = useAuth();
    const [allOrders, setAllOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [view, setView] = useState('kanban');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedOrder, setSelectedOrder] = useState(null);

    const fetchOrders = useCallback(async () => {
        try {
            const res = await api.get('/orders?limit=500');
            const list = Array.isArray(res.data?.orders) ? res.data.orders : (Array.isArray(res.data) ? res.data : []);
            setAllOrders(list);
        } catch (error) {
            console.error('Failed to fetch orders', error);
            toast.error('Failed to load orders');
        } finally {
            setLoading(false);
        }
    }, [api]);

    const orders = useMemo(
        () => allOrders.filter(o => !['Delivered', 'Completed', 'Cancelled', 'Refunded'].includes(o.status)),
        [allOrders]
    );

    const kpiStats = useMemo(() => {
        const totalOrders = allOrders.length;
        const pendingOrders = allOrders.filter(o => ['Pending', 'Accepted'].includes(o.status)).length;
        const preparingOrders = allOrders.filter(o => o.status === 'Preparing').length;
        const readyForDispatchOrders = allOrders.filter(o => ['Ready', 'Ready for Pickup', 'Ready for Dispatch'].includes(o.status)).length;
        const completedOrders = allOrders.filter(o => ['Completed', 'Delivered'].includes(o.status)).length;
        return { totalOrders, pendingOrders, preparingOrders, readyForDispatchOrders, completedOrders };
    }, [allOrders]);

    useEffect(() => {
        fetchOrders();
        const interval = setInterval(fetchOrders, 30000);
        const cleanupWs = createReconnectingWebSocket({
            apiUrl: getApiUrl(),
            buildRegistrationPayload: () => {
                const rawRestId = user?.restaurantId;
                const cleanRestId = (rawRestId && typeof rawRestId === 'object') ? (rawRestId._id || rawRestId.id) : rawRestId;
                return { restaurantId: cleanRestId || null, role: 'admin' };
            },
            onMessage: (msg) => {
                if (['new_order', 'order_updated', 'order_status_updated', 'ready_to_serve'].includes(msg.type)) {
                    const userRestId = user?.restaurantId?._id || user?.restaurantId;
                    const msgRestId = msg?.restaurantId || msg?.order?.restaurantId;
                    if (userRestId && msgRestId && String(userRestId) !== String(msgRestId)) {
                        return;
                    }
                    const isBranchStaff = !['RestaurantAdmin', 'Admin', 'Owner', 'SuperAdmin'].includes(user?.role);
                    const userBranchId = user?.branchId?._id || user?.branchId;
                    const msgBranchId = msg?.branchId || msg?.order?.branchId;
                    if (isBranchStaff && userBranchId && msgBranchId && String(userBranchId) !== String(msgBranchId)) {
                        return;
                    }
                    fetchOrders();
                }
            }
        });
        return () => {
            clearInterval(interval);
            cleanupWs();
        };
    }, [fetchOrders, user]);

    const handleAdvanceStatus = async (order, nextStatus) => {
        try {
            await api.put(`/orders/${order._id}/status`, { status: nextStatus });
            toast.success(`Order moved to "${nextStatus}"`);
            fetchOrders();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to update order status');
        }
    };

    const handlePickup = async (order) => {
        try {
            await api.put(`/orders/${order._id}/status`, { status: 'Completed' });
            toast.success('Order marked as picked up & completed!');
            fetchOrders();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to mark as picked up');
        }
    };

    const filteredOrders = orders.filter(o => {
        const query = searchQuery.toLowerCase();
        return (
            (o._id || '').toLowerCase().includes(query) ||
            (o.orderNumber || '').toLowerCase().includes(query) ||
            (o.customerName || '').toLowerCase().includes(query) ||
            (o.user?.name || '').toLowerCase().includes(query) ||
            (o.customerId?.name || '').toLowerCase().includes(query)
        );
    });

    const getColumn = (statuses) => filteredOrders.filter(o => statuses.includes(o.status));

    const columns = [
        { key: 'Pending', statuses: ['Pending', 'Accepted'], label: 'New Orders', color: 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-100 dark:border-blue-900/30', headerColor: 'text-blue-800 dark:text-blue-300', countBg: 'bg-blue-200 dark:bg-blue-900 text-blue-800 dark:text-blue-200' },
        { key: 'Preparing', statuses: ['Preparing'], label: 'Preparing', color: 'bg-orange-50/30 dark:bg-orange-950/20 border-orange-100/50 dark:border-orange-900/30', headerColor: 'text-orange-800 dark:text-orange-300', countBg: 'bg-orange-200 dark:bg-orange-900 text-orange-800 dark:text-orange-200' },
        { key: 'Ready', statuses: ['Ready', 'Ready for Pickup', 'Ready for Dispatch'], label: 'Ready', color: 'bg-green-50/30 dark:bg-green-950/20 border-green-100/50 dark:border-green-900/30', headerColor: 'text-green-800 dark:text-green-300', countBg: 'bg-green-200 dark:bg-green-900 text-green-800 dark:text-green-200' },
        { key: 'Out for Delivery', statuses: ['Out for Delivery', 'Served', 'Picked Up', 'Billing Requested'], label: 'Serving / Out for Delivery', color: 'bg-purple-50/30 dark:bg-purple-950/20 border-purple-100/50 dark:border-purple-900/30', headerColor: 'text-purple-800 dark:text-purple-300', countBg: 'bg-purple-200 dark:bg-purple-900 text-purple-800 dark:text-purple-200' },
    ];

    return (
        <div className="p-3 sm:p-5 md:p-6 max-w-[1800px] w-full mx-auto space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white" style={{ fontFamily: 'Poppins, sans-serif' }}>Active Orders</h2>
                    <p className="text-gray-500 dark:text-slate-400 text-sm mt-1">Live view — updates every 30 seconds</p>
                </div>
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
                    <button
                        onClick={fetchOrders}
                        className="p-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors"
                        title="Refresh"
                    >
                        <RefreshCw size={17} />
                    </button>
                    <div className="bg-white dark:bg-slate-800 p-1 rounded-lg border border-gray-200 dark:border-slate-700 flex">
                        <button onClick={() => setView('kanban')} className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${view === 'kanban' ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300' : 'text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-700'}`}>Board</button>
                        <button onClick={() => setView('list')} className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${view === 'list' ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300' : 'text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-700'}`}>List</button>
                    </div>
                </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-slate-400">Total Orders</p>
                        <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{kpiStats.totalOrders}</p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <ShoppingBag size={20} />
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600">Pending</p>
                        <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{kpiStats.pendingOrders}</p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <Clock size={20} />
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-orange-500">Preparing</p>
                        <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{kpiStats.preparingOrders}</p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                        <ChefHat size={20} />
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-purple-600">Ready for Dispatch</p>
                        <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{kpiStats.readyForDispatchOrders}</p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                        <Package size={20} />
                    </div>
                </div>
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
                    <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">Completed</p>
                        <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{kpiStats.completedOrders}</p>
                    </div>
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <CheckCircle2 size={20} />
                    </div>
                </div>
            </div>

            {/* Search bar */}
            <div className="bg-white dark:bg-slate-800 p-3.5 sm:p-4 rounded-xl shadow-sm border border-gray-100 dark:border-slate-700 flex flex-col sm:flex-row gap-2.5 sm:gap-4 items-stretch sm:items-center">
                <div className="relative flex-1 w-full max-w-md">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                    <input
                        type="text"
                        placeholder="Search order ID or customer..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-10 pr-4 py-2 bg-gray-50 dark:bg-slate-700 border border-gray-200 dark:border-slate-600 rounded-lg text-sm focus:outline-none focus:border-green-500 transition-all text-gray-900 dark:text-white"
                    />
                </div>
                <span className="text-xs text-gray-500 dark:text-slate-400 font-medium">{filteredOrders.length} active orders</span>
            </div>

            {/* Loading */}
            {loading && (
                <div className="flex items-center justify-center py-16">
                    <div className="animate-spin w-8 h-8 border-4 border-green-500 border-t-transparent rounded-full" />
                </div>
            )}

            {/* Kanban Board */}
            {!loading && view === 'kanban' && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5 items-start">
                    {columns.map(col => {
                        const colOrders = getColumn(col.statuses);
                        return (
                            <div key={col.key} className={`rounded-xl p-4 border min-h-[400px] ${col.color}`}>
                                <h3 className={`font-bold mb-4 flex items-center justify-between uppercase text-xs tracking-wider ${col.headerColor}`}>
                                    {col.label}
                                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${col.countBg}`}>{colOrders.length}</span>
                                </h3>
                                <div className="space-y-4 min-w-0 pr-1.5 flex-1">
                                    {colOrders.length === 0 && (
                                        <p className="text-xs text-gray-400 dark:text-slate-500 text-center py-8">No orders here</p>
                                    )}
                                    {colOrders.map(order => (
                                        <OrderCard
                                            key={order._id}
                                            order={order}
                                            onView={setSelectedOrder}
                                            onAdvance={handleAdvanceStatus}
                                            onPickup={handlePickup}
                                        />
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* List View */}
            {!loading && view === 'list' && (
                <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 overflow-x-auto custom-scrollbar">
                    <table className="w-full text-sm min-w-[700px]">
                        <thead>
                            <tr className="bg-gray-50 dark:bg-slate-900 text-gray-500 dark:text-slate-400 text-xs uppercase tracking-wider">
                                <th className="text-left px-4 py-3 font-semibold w-14">S.No</th>
                                <th className="text-left px-5 py-3 font-semibold">Order</th>
                                <th className="text-left px-5 py-3 font-semibold">Customer</th>
                                <th className="text-left px-5 py-3 font-semibold">Type</th>
                                <th className="text-left px-5 py-3 font-semibold">Status</th>
                                <th className="text-right px-5 py-3 font-semibold">Total</th>
                                <th className="text-right px-5 py-3 font-semibold">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                            {filteredOrders.length === 0 && (
                                <tr><td colSpan={7} className="text-center py-12 text-gray-400 dark:text-slate-500">No active orders found</td></tr>
                            )}
                            {filteredOrders.map((order, index) => {
                                const nextStatus = getNextStatus(order);
                                return (
                                    <tr key={order._id} className="hover:bg-gray-50 dark:hover:bg-slate-700/50 transition-colors">
                                        <td className="px-4 py-3 text-gray-500 dark:text-slate-400 font-medium">{index + 1}</td>
                                        <td className="px-5 py-3 font-bold text-gray-900 dark:text-white">
                                            #{order.orderNumber || (order._id || '').slice(-6)}
                                        </td>
                                        <td className="px-5 py-3 text-gray-700 dark:text-slate-300">
                                            {order.customerName || order.user?.name || order.customerId?.name || 'Walk-in'}
                                        </td>
                                        <td className="px-5 py-3 text-gray-500 dark:text-slate-400">{order.orderType}</td>
                                        <td className="px-5 py-3">
                                            <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${getStatusColor(order.status)}`}>{order.status}</span>
                                        </td>
                                        <td className="px-5 py-3 text-right font-bold text-green-600">₹{(order.totalPrice || 0).toFixed(0)}</td>
                                        <td className="px-5 py-3 text-right">
                                            <div className="flex justify-end gap-2">
                                                <button onClick={() => setSelectedOrder(order)} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-500 dark:text-slate-400 transition-colors" title="View Details">
                                                    <Eye size={15} />
                                                </button>
                                                {nextStatus && (
                                                    <button onClick={() => handleAdvanceStatus(order, nextStatus)} className="px-2.5 py-1 bg-green-600 hover:bg-green-700 text-white rounded-lg text-xs font-bold transition-colors">
                                                        → {nextStatus}
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Order Detail Modal */}
            {selectedOrder && (
                <OrderDetailModal
                    order={selectedOrder}
                    onClose={() => setSelectedOrder(null)}
                    onAdvance={handleAdvanceStatus}
                    onPickup={handlePickup}
                />
            )}
        </div>
    );
};

export default OrderManagement;
