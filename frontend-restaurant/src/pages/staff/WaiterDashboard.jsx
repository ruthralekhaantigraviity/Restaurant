import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
    Coffee, CheckCircle2, Clock, Utensils, AlertTriangle,
    Plus, Minus, X, Send, Receipt, Users, MessageSquare, Bell, Check, Star, RefreshCw,
    Search, Flame, ShieldAlert, Sparkles, UserCheck, DollarSign, ArrowRightLeft,
    HelpCircle, ChevronRight, Award, Layers, TrendingUp, CheckSquare, HeartPulse, Filter, Settings, Printer, Play
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getApiUrl } from '../../utils/axiosInstance';
import { createReconnectingWebSocket } from '../../utils/wsClient';
import toast from 'react-hot-toast';
import StaffShiftClockWidget from '../../components/StaffShiftClockWidget';
import ThemeSettingCard from '../../components/ThemeToggle';
import KOTPrintModal from '../../components/KOTPrintModal';

const WaiterDashboard = () => {
    const location = useLocation();
    const { api, user } = useAuth();
    const [menu, setMenu] = useState([]);
    const [activeOrders, setActiveOrders] = useState([]);
    const [allOrders, setAllOrders] = useState([]);
    const [viewMode, setViewMode] = useState('DineIn'); // 'DineIn' or 'SelfPickup'
    const [dbTables, setDbTables] = useState(() => {
        try {
            const cached = sessionStorage.getItem('restosys_waiter_tables_cache');
            return cached ? JSON.parse(cached) : [];
        } catch (_) {
            return [];
        }
    });
    const [activeTable, setActiveTable] = useState(null);
    const [panelOpen, setPanelOpen] = useState(false);
    const [statusFilter, setStatusFilter] = useState('All');
    const [serviceRequests, setServiceRequests] = useState([]);
    const [searchQuery, setSearchQuery] = useState(() => {
        try { return sessionStorage.getItem('waiter_search_query') || ''; } catch { return ''; }
    });

    useEffect(() => {
        const onWaiterSearch = (e) => setSearchQuery(e.detail || '');
        const onStaffClockOut = () => {
            setIsClockedIn(false);
            try { localStorage.removeItem('waiter_shift_clocked_in'); } catch (_) { }
        };
        window.addEventListener('waiter-search', onWaiterSearch);
        window.addEventListener('staff-clock-out', onStaffClockOut);
        return () => {
            window.removeEventListener('waiter-search', onWaiterSearch);
            window.removeEventListener('staff-clock-out', onStaffClockOut);
        };
    }, []);
    const [fabOpen, setFabOpen] = useState(false);
    const [notificationsOpen, setNotificationsOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);

    // Modals for Quick Action Dropdown
    const [transferModalOpen, setTransferModalOpen] = useState(false);
    const [sourceTableId, setSourceTableId] = useState('');
    const [targetTableId, setTargetTableId] = useState('');
    const [splitModalOpen, setSplitModalOpen] = useState(false);
    const [splitParts, setSplitParts] = useState(2);
    const [managerModalOpen, setManagerModalOpen] = useState(false);
    const [managerReason, setManagerReason] = useState('Table Assistance Needed');
    const [printModalKOT, setPrintModalKOT] = useState(null);
    const [attendance, setAttendance] = useState(null);
    const [todayTips, setTodayTips] = useState(0);
    const [waiterRating, setWaiterRating] = useState('0.0 / 5.0');
    const [isClockedIn, setIsClockedIn] = useState(() => {
        try {
            if (localStorage.getItem('waiter_shift_clocked_in') === 'true') {
                return true;
            }
            const userName = user?.name || 'Staff Member';
            const userStorageKey = `staff_shift_clock_${userName.replace(/\s+/g, '_')}`;
            const saved = localStorage.getItem(userStorageKey);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.status === 'ClockedIn' || parsed.status === 'OnBreak') {
                    return true;
                }
            }
        } catch (_) { }
        return false;
    });

    const handleClockInNow = async () => {
        try {
            setIsClockedIn(true);
            localStorage.setItem('waiter_shift_clocked_in', 'true');
            localStorage.setItem('waiter_shift_clockin_date', new Date().toDateString());

            const userName = user?.name || 'Floor Staff';
            const userStorageKey = `staff_shift_clock_${userName.replace(/\s+/g, '_')}`;
            const now = new Date().toISOString();
            localStorage.setItem(userStorageKey, JSON.stringify({
                status: 'ClockedIn',
                clockInTime: now,
                breakStartTime: null,
                totalBreakSeconds: 0,
                totalShiftSecondsToday: 0,
                lastClockInTime: now,
                lastClockOutTime: null
            }));

            await api.post('/staff/clock-in', { status: 'Present' }).catch(() => { });
            toast.success('Successfully clocked in! Shift is active.');
            fetchData();
        } catch (err) {
            setIsClockedIn(true);
            localStorage.setItem('waiter_shift_clocked_in', 'true');
            toast.success('Shift clock-in recorded! Shift is active.');
            fetchData();
        }
    };

    const audioCtxRef = useRef(null);

    const playWaiterChime = (startFreq, endFreq, duration = 0.35, wave = 'sine') => {
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
                audioCtxRef.current = new Ctx();
            }
            const audioCtx = audioCtxRef.current;
            if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => { });
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = wave;
            osc.frequency.setValueAtTime(startFreq, audioCtx.currentTime);
            if (endFreq !== startFreq) {
                osc.frequency.exponentialRampToValueAtTime(endFreq, audioCtx.currentTime + duration);
            }
            gain.gain.setValueAtTime(0.45, audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start();
            osc.stop(audioCtx.currentTime + duration);
        } catch (e) { }
    };

    // Smooth Scroll to Section Hash
    useEffect(() => {
        if (location.hash) {
            const id = location.hash.replace('#', '');
            const el = document.getElementById(id);
            if (el) {
                setTimeout(() => el.scrollIntoView({ behavior: 'smooth' }), 100);
            }
        }
    }, [location.hash]);

    // Assigned Tables state (stored in localStorage per waiter)
    const [assignedIds, setAssignedIds] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem(`waiter_assigned_tables_${user?._id}`) || '[]');
        } catch (e) {
            return [];
        }
    });
    const [assignedOnly, setAssignedOnly] = useState(false);
    const assignedTablesCount = assignedIds.length;
    const activeOrdersCount = activeOrders.length;
    const foodReadyCount = activeOrders.filter(o => o.status === 'Ready' || o.status === 'Ready for Pickup').length;

    // Checklist Tasks state
    const [tasks, setTasks] = useState([]);

    // Priority Actions state for Priority Action Center
    const [priorityActions, setPriorityActions] = useState([]);

    // Order Panel State
    const [cart, setCart] = useState([]);
    const [partySize, setPartySize] = useState(2);
    const [orderNote, setOrderNote] = useState('');

    // Fetch menu catalog once on mount (orders/tables/requests refresh in fetchData)
    useEffect(() => {
        api.get('/menu').then(res => setMenu(res.data || [])).catch(() => { });
    }, [api]);

    // Fetch live operational data
    const fetchData = async () => {
        try {
            const [ordersRes, tablesRes, requestsRes, attendanceRes, tipsRes] = await Promise.all([
                api.get('/orders').catch(() => ({ data: [] })),
                api.get('/tables').catch(() => ({ data: [] })),
                api.get('/service-requests').catch(() => ({ data: [] })),
                api.get('/staff/my-attendance-today').catch(() => ({ data: null })),
                api.get('/tips/waiter-mine').catch(() => ({ data: null }))
            ]);
            const ords = Array.isArray(ordersRes.data) ? ordersRes.data : [];
            setAllOrders(ords);
            setActiveOrders(ords.filter(o => !['Delivered', 'Completed'].includes(o.status)));
            const tbls = Array.isArray(tablesRes.data) ? tablesRes.data : [];
            setDbTables(tbls);
            try { sessionStorage.setItem('restosys_waiter_tables_cache', JSON.stringify(tbls)); } catch (_) { }
            setServiceRequests(Array.isArray(requestsRes.data) ? requestsRes.data : []);

            if (attendanceRes?.data) {
                setAttendance(attendanceRes.data);
                if (attendanceRes.data.status === 'Present' && attendanceRes.data.checkIn && !attendanceRes.data.checkOut) {
                    setIsClockedIn(true);
                    localStorage.setItem('waiter_shift_clocked_in', 'true');
                } else if (attendanceRes.data.checkOut) {
                    // Only unclock if they explicitly clocked out / checked out
                    setIsClockedIn(false);
                    localStorage.removeItem('waiter_shift_clocked_in');
                }
            }

            if (tipsRes?.data) {
                setTodayTips(tipsRes.data.todayTips || 0);
            }

            // Real waiter rating calculation from actual orders
            const ratedOrders = ords.filter(o => o.rating && Number(o.rating) > 0);
            if (ratedOrders.length > 0) {
                const avgR = (ratedOrders.reduce((sum, o) => sum + Number(o.rating), 0) / ratedOrders.length).toFixed(1);
                setWaiterRating(`${avgR} / 5.0`);
            } else {
                setWaiterRating('0.0 / 5.0');
            }

            // Helper function for identifying self-pickup / takeout orders
            const isSelfOrder = (o) => {
                if (!o) return false;
                const type = String(o.orderType || '').toLowerCase();
                return type.includes('pickup') || type.includes('takeaway') || type.includes('takeout') || type.includes('self') || (!o.tableNumber && type !== 'dine in' && type !== 'dine-in');
            };

            // Generate Priority Actions dynamically from Ready orders and service requests
            const dynamicActions = [];
            ords.forEach(o => {
                const hasTable = o.tableNumber && o.tableNumber !== 'Any' && o.tableNumber !== 'Takeout';
                const tableText = hasTable ? (o.tableNumber.startsWith('Table') ? o.tableNumber : `Table ${o.tableNumber}`) : null;
                const isReady = ['Ready', 'Ready for Pickup'].includes(o.status);

                if (isReady) {
                    const isSelfDineIn = o.serviceType === 'Self Dine-In (KFC Style)';
                    dynamicActions.push({
                        id: `pa-ready-${o._id}`,
                        orderId: o._id,
                        type: 'urgent',
                        table: tableText || 'Self-Pickup Counter',
                        label: hasTable ? (isSelfDineIn ? 'SELF DINE-IN READY' : 'FOOD READY') : 'PICKUP READY',
                        time: 'Just now',
                        title: hasTable
                            ? `Food Ready for ${tableText}${o.customerName ? ` (${o.customerName})` : ''}${o.kotNumbers?.[0] ? ` [${o.kotNumbers[0]}]` : ''}`
                            : `Self-Pickup Counter Transfer${o.kotNumbers?.[0] ? ` [${o.kotNumbers[0]}]` : ''}`,
                        details: o.orderItems?.map(i => `${i.qty}x ${i.name}`).join(', ') || 'Order items',
                        buttonLabel: hasTable ? `Serve to ${tableText}` : 'Collect & Transfer to Cashier',
                        icon: Utensils,
                        color: (isSelfDineIn || !hasTable) ? 'amber' : 'rose',
                        action: async (actionId) => {
                            try {
                                const nextStatus = hasTable ? 'Served' : 'Picked Up';
                                await api.put(`/orders/${o._id}/status`, { status: nextStatus });
                                toast.success(hasTable ? `Order marked served to ${tableText}!` : 'Transferred order to Cashier counter!');
                                fetchData();
                            } catch (err) {
                                toast.error('Failed to update status');
                            }
                        }
                    });
                }
            });
            setPriorityActions(dynamicActions);
        } catch (error) {
            console.error('Failed to fetch data', error);
        }
    };

    useEffect(() => {
        fetchData();

        return createReconnectingWebSocket({
            apiUrl: getApiUrl(),
            buildRegistrationPayload: () => {
                const rawRestId = user?.restaurantId;
                const cleanRestId = (rawRestId && typeof rawRestId === 'object') ? (rawRestId._id || rawRestId.id) : rawRestId;
                return { restaurantId: cleanRestId || null, role: 'waiter' };
            },
            onMessage: (msg) => {
                if (['new_order', 'order_updated', 'order_status_updated', 'ready_to_serve', 'new_notification'].includes(msg.type)) {
                    fetchData();

                    if (msg.type === 'new_order') {
                        const orderData = msg.data?.orderData || msg.data;
                        if (orderData && orderData.tableNumber) {
                            playWaiterChime(784, 523, 0.3, 'sine');
                            toast.success(`🔔 New Order at Table ${orderData.tableNumber}!`, {
                                duration: 6000,
                                position: 'top-right'
                            });
                        }
                    }

                    if ((msg.type === 'order_status_updated' || msg.type === 'ready_to_serve') && msg.data && (msg.data.status === 'Ready' || msg.data.status === 'Ready for Pickup')) {
                        playWaiterChime(880, 587.33, 0.35, 'sine');
                        const hasTable = msg.data.tableNumber && msg.data.tableNumber !== 'Any' && msg.data.tableNumber !== 'Takeout';
                        const ticketNum = String(msg.data._id).substring(String(msg.data._id).length - 5).toUpperCase();
                        const isSelfDineIn = msg.data.serviceType === 'Self Dine-In (KFC Style)';

                        toast.success(
                            hasTable
                                ? `🍽️ Food READY for Table ${msg.data.tableNumber} (Ticket #${ticketNum})${isSelfDineIn ? ' [Self Dine-In]' : ''}!`
                                : `📦 Self-Pickup Ticket #${ticketNum} is READY in Kitchen! Collect & Transfer to Cashier Counter!`, {
                            id: `waiter-ready-${msg.data._id}`,
                            duration: 5000,
                            position: 'top-right'
                        });
                    }
                } else if (msg.type === 'new_service_request') {
                    fetchData();
                    setServiceRequests(prev => {
                        if (prev.some(r => r._id === msg.data._id)) return prev;
                        return [msg.data, ...prev];
                    });
                    playWaiterChime(987.77, 987.77, 0.4, 'triangle');
                    toast(`🔔 Customer Request: ${msg.data.requestType} at Table ${msg.data.tableNumber}!`, {
                        duration: 7000,
                        position: 'top-right'
                    });
                } else if (msg.type === 'service_request_updated') {
                    fetchData();
                    if (msg.data.status === 'Completed') {
                        setServiceRequests(prev => prev.filter(r => r._id !== msg.data._id));
                    }
                } else if (msg.type === 'TABLE_DELETED' || msg.data?.type === 'TABLE_DELETED') {
                    const tableId = msg.tableId || msg.data?.tableId;
                    const tableNum = msg.tableNumber || msg.data?.tableNumber;
                    setDbTables(prev => prev.filter(t => t._id !== tableId && t.tableNumber !== tableNum));
                    try {
                        sessionStorage.removeItem('restosys_tables_cache');
                        localStorage.removeItem('restosys_tables_cache');
                    } catch (_) { }
                }
            }
        });
    }, [api, user]);

    // Handle cross-tab table deletion event
    useEffect(() => {
        const handleTableDeleted = (e) => {
            const deletedId = e.detail;
            if (deletedId) {
                setDbTables(prev => prev.filter(t => t._id !== deletedId));
            }
        };
        window.addEventListener('table-deleted', handleTableDeleted);
        return () => window.removeEventListener('table-deleted', handleTableDeleted);
    }, []);

    const handleToggleAssignment = (tableId) => {
        let updated;
        if (assignedIds.includes(tableId)) {
            updated = assignedIds.filter(id => id !== tableId);
            toast.success(`Unassigned Table ${tableId} from your list`);
        } else {
            updated = [...assignedIds, tableId];
            toast.success(`Assigned Table ${tableId} to you! ⭐`);
        }
        setAssignedIds(updated);
        localStorage.setItem(`waiter_assigned_tables_${user?._id}`, JSON.stringify(updated));
    };

    const handleCompleteRequest = async (requestId) => {
        try {
            await api.put(`/service-requests/${requestId}/complete`);
            setServiceRequests(prev => prev.filter(r => r._id !== requestId));
            toast.success('Assistance request resolved');
        } catch (error) {
            console.error('Failed to complete request', error);
        }
    };

    const handleTableStatusChange = async (newStatus) => {
        if (!activeTable || !activeTable.dbId) {
            toast.error("Table model reference missing");
            return;
        }
        try {
            await api.put(`/tables/${activeTable.dbId}/status`, { status: newStatus });
            toast.success(`Table ${activeTable.id} is now ${newStatus}`);
            setDbTables(prev => {
                const updated = prev.map(tb => tb._id === activeTable.dbId ? { ...tb, status: newStatus } : tb);
                try { sessionStorage.setItem('restosys_waiter_tables_cache', JSON.stringify(updated)); } catch (_) { }
                return updated;
            });
            setActiveTable(prev => ({ ...prev, status: newStatus }));
            fetchData();
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to change table status");
        }
    };

    const toggleTask = (taskId) => {
        setTasks(prev => prev.map(t => t.id === taskId ? { ...t, done: !t.done } : t));
    };

    // Calculate processed tables list strictly from admin-created tables
    const norm = (val) => String(val || '').replace(/^Table\s*/i, '').trim().toLowerCase();
    const tables = dbTables.map(t => {
        const cleanNum = String(t.tableNumber || '').replace(/^Table\s*/i, '').trim();
        const displayId = String(t.tableNumber).toLowerCase().startsWith('table') ? t.tableNumber : `Table ${t.tableNumber}`;
        const order = activeOrders.find(o => norm(o.tableNumber) === norm(t.tableNumber) || String(o.tableNumber) === String(t.tableNumber));
        let displayStatus = t.status || 'Available';
        if (order && (!t.status || t.status === 'Available' || t.status === 'Occupied')) {
            displayStatus = 'Occupied';
            if (order.status === 'Served') displayStatus = 'Billing';
            else if (order.status === 'Ready' || order.status === 'Ready for Pickup') displayStatus = 'Needs Attention';
            else if (order.status === 'In Kitchen' || order.status === 'Preparing') displayStatus = 'Waiting for Food';
        }
        return {
            id: displayId,
            rawId: cleanNum || String(t.tableNumber),
            tableNumber: t.tableNumber,
            status: displayStatus,
            seats: t.capacity || t.seats || 4,
            orders: order,
            dbId: t._id,
            customers: t.customers || (order ? 2 : 0),
            timeAgo: order ? '18m ago' : '5m ago'
        };
    });

    // Auto-open table passed via ?table= query param from Floor Plan
    useEffect(() => {
        const tableParam = new URLSearchParams(location.search).get('table');
        if (!tableParam || tables.length === 0) return;
        const matched = tables.find(t => String(t.rawId) === String(tableParam));
        if (matched && (!activeTable || String(activeTable.rawId) !== String(tableParam))) {
            openTablePanel(matched);
        }
    }, [location.search, dbTables.length]);

    // Apply Filter, Search & Assigned Tables
    let filteredTables = statusFilter === 'All'
        ? tables
        : tables.filter(t => t.status === statusFilter);

    if (assignedOnly) {
        filteredTables = filteredTables.filter(t => assignedIds.includes(t.id) || assignedIds.includes(t.rawId));
    }

    if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        filteredTables = filteredTables.filter(t =>
            t.id.toLowerCase().includes(q) ||
            String(t.rawId || '').toLowerCase().includes(q) ||
            t.status.toLowerCase().includes(q) ||
            (t.orders?._id && t.orders._id.toLowerCase().includes(q)) ||
            (t.orders?.customerName && t.orders.customerName.toLowerCase().includes(q))
        );
    }

    const openTablePanel = (table) => {
        setActiveTable(table);
        setPartySize(table.seats);
        setCart([]);
        setOrderNote('');
        setPanelOpen(true);
    };

    const handleAssignCustomer = async () => {
        if (activeTable?.dbId) {
            try {
                await api.put(`/tables/${activeTable.dbId}/status`, { status: 'Occupied', customers: partySize });
                fetchData();
                setActiveTable({ ...activeTable, status: 'Occupied', customers: partySize });
            } catch (e) {
                console.error(e);
            }
        } else {
            setActiveTable({ ...activeTable, status: 'Occupied', customers: partySize });
        }
    };

    const addToCart = (item) => {
        const existing = cart.find(c => c._id === item._id);
        if (existing) {
            setCart(cart.map(c => c._id === item._id ? { ...c, qty: c.qty + 1 } : c));
        } else {
            setCart([...cart, { ...item, qty: 1 }]);
        }
    };

    const removeFromCart = (id) => {
        const existing = cart.find(c => c._id === id);
        if (!existing) return;
        if (existing.qty === 1) setCart(cart.filter(c => c._id !== id));
        else setCart(cart.map(c => c._id === id ? { ...c, qty: c.qty - 1 } : c));
    };

    const handleSendToKitchen = async () => {
        try {
            const orderData = {
                orderItems: cart.map(item => ({
                    name: item.name,
                    qty: item.qty,
                    image: item.image || 'https://via.placeholder.com/150',
                    price: item.price,
                    product: item._id
                })),
                totalPrice: cart.reduce((acc, curr) => acc + curr.price * curr.qty, 0),
                taxPrice: 0,
                notes: orderNote
            };

            if (activeTable.orders) {
                await api.put(`/orders/${activeTable.orders._id}/items`, orderData);
            } else {
                orderData.orderType = 'Dine In';
                orderData.tableNumber = activeTable.id;
                orderData.paymentMethod = 'Card';
                await api.post('/orders', orderData);

                if (activeTable.dbId) {
                    await api.put(`/tables/${activeTable.dbId}/status`, { status: 'Occupied', customers: partySize });
                }
            }

            setPanelOpen(false);
            setCart([]);
            setOrderNote('');
            fetchData();
            toast.success('Order sent to kitchen successfully!');
        } catch (error) {
            console.error('Failed to send order', error);
            const errorMsg = error.response?.data?.message || error.message || 'Unknown error';
            toast.error(`Failed to send order: ${errorMsg}`);
        }
    };

    const isKotOnlyOrder = (order) => {
        if (!order) return false;
        if (order.kitchenMode === 'KOT_ONLY') return true;
        if (order.restaurantId?.kitchenMode === 'KOT_ONLY') return true;
        if (order.restaurantId?.restaurantConfig?.orderKitchen?.kitchenMode === 'KOT_ONLY') return true;
        if (order.restaurantId?.restaurantConfig?.orderKitchen?.kdsEnabled === false) return true;
        return false;
    };

    const handlePrintOrderKOT = async (order) => {
        if (!order) return;
        try {
            const res = await api.get(`/kot?orderId=${order._id}`).catch(() => null);
            if (res && res.data && res.data.length > 0) {
                setPrintModalKOT(res.data[0]);
                return;
            }
        } catch (e) { }

        const kotNum = order.kotNumbers?.[0] || `KOT-${String(order._id).slice(-4).toUpperCase()}`;
        setPrintModalKOT({
            _id: order._id,
            kotNumber: kotNum,
            orderId: order._id,
            orderNumber: `#${String(order._id).slice(-5).toUpperCase()}`,
            tableNumber: order.tableNumber || (order.orderType === 'Delivery' ? 'Delivery' : 'Counter'),
            orderType: order.orderType || 'Dine In',
            serviceType: order.serviceType,
            customerName: order.customerName,
            kitchenStation: 'Main Kitchen',
            items: (order.orderItems || []).map(i => ({
                name: i.name,
                qty: i.qty || i.quantity || 1,
                price: i.price || 0,
                notes: i.notes || ''
            })),
            totalPrice: order.totalPrice || 0,
            notes: order.notes,
            createdAt: order.createdAt || new Date().toISOString()
        });
    };

    const handleUpdateStatus = async (orderId, status) => {
        try {
            await api.put(`/orders/${orderId}/status`, { status });
            fetchData();
            toast.success(`Order status updated to: ${status}`);
        } catch (error) {
            console.error('Failed to update status', error);
            const errDetail = error.response?.data?.message || 'Failed to update status';
            toast.error(errDetail);
        }
    };

    // Quick Action Handlers
    const handleGenerateBill = async (tableObj) => {
        const tableToUse = tableObj || activeTable;
        if (!tableToUse || !tableToUse.orders) {
            toast.error("No active order found for this table to generate a bill.");
            return;
        }
        try {
            await api.put(`/orders/${tableToUse.orders._id}/status`, { status: 'Served' });
            if (tableToUse.dbId) {
                await api.put(`/tables/${tableToUse.dbId}/status`, { status: 'Billing' });
            }

            // Also notify Cashier via service request notification if needed
            try {
                await api.post('/service-requests', {
                    tableNumber: tableToUse.id || tableToUse.rawId,
                    requestType: 'Bill Request',
                    note: `Bill generated by Waiter for Order #${String(tableToUse.orders._id).substring(String(tableToUse.orders._id).length - 5).toUpperCase()}`
                });
            } catch (srErr) { }

            fetchData();
            toast.success(`🧾 Bill generated for ${tableToUse.id || 'Table'}! Sent to Cashier Dashboard for settlement.`);
        } catch (error) {
            toast.error("Failed to generate bill.");
        }
    };

    const handleExecuteTransfer = async () => {
        const effectiveSourceNum = sourceTableId || activeTable?.id?.replace(/^Table\s+/i, '') || activeTable?.rawId;
        const sourceTableObj = tables.find(t => String(t.id).replace(/^Table\s+/i, '') === String(effectiveSourceNum) || String(t.rawId) === String(effectiveSourceNum)) || activeTable;
        const sourceOrder = sourceTableObj?.orders || activeOrders.find(o => String(o.tableNumber).replace(/^Table\s+/i, '') === String(effectiveSourceNum));

        if (!sourceOrder) {
            toast.error("Please select a table with an active order to transfer.");
            return;
        }
        if (!targetTableId) {
            toast.error("Please select a target destination table.");
            return;
        }
        if (String(effectiveSourceNum) === String(targetTableId)) {
            toast.error("Source and target tables cannot be the same.");
            return;
        }

        try {
            await api.put(`/orders/${sourceOrder._id}/status`, { tableNumber: String(targetTableId) });

            // Clean local table statuses if dbId present
            if (sourceTableObj?.dbId) {
                await api.put(`/tables/${sourceTableObj.dbId}/status`, { status: 'Available', customers: 0 }).catch(() => { });
            }
            const destTable = dbTables.find(t => String(t.tableNumber) === String(targetTableId));
            if (destTable) {
                await api.put(`/tables/${destTable._id}/status`, { status: 'Occupied', customers: sourceTableObj?.customers || 2 }).catch(() => { });
            }

            setTransferModalOpen(false);
            setPanelOpen(false);
            fetchData();
            toast.success(`Transferred order from Table ${effectiveSourceNum} to Table ${targetTableId}!`);
        } catch (error) {
            console.error("Transfer error", error);
            toast.error("Failed to transfer table");
        }
    };

    const handleExecuteSplitBill = async () => {
        const effectiveSourceNum = sourceTableId || activeTable?.id?.replace(/^Table\s+/i, '') || activeTable?.rawId;
        const sourceTableObj = tables.find(t => String(t.id).replace(/^Table\s+/i, '') === String(effectiveSourceNum) || String(t.rawId) === String(effectiveSourceNum)) || activeTable;
        const targetOrder = sourceTableObj?.orders || activeOrders.find(o => String(o.tableNumber).replace(/^Table\s+/i, '') === String(effectiveSourceNum));

        if (!targetOrder) {
            toast.error("Please select an occupied table with an active order.");
            return;
        }
        const total = targetOrder.totalPrice || 0;
        const perPerson = (total / splitParts).toFixed(2);

        try {
            await api.put(`/orders/${targetOrder._id}/items`, {
                orderItems: [],
                totalPrice: 0,
                notes: `[Split Bill (${splitParts} Guests): ₹${perPerson} per guest]`
            }).catch(() => { });
        } catch (e) { }

        toast.success(`Bill for Table ${targetOrder.tableNumber || effectiveSourceNum} split into ${splitParts} parts: ₹${perPerson} per guest!`);
        setSplitModalOpen(false);
    };

    const handleExecuteCallManager = async () => {
        const tableNum = activeTable?.id || (sourceTableId ? `Table ${sourceTableId}` : 'Floor');
        try {
            await api.post('/service-requests', {
                tableNumber: tableNum,
                requestType: 'Manager Alert',
                note: managerReason
            });
            setManagerModalOpen(false);
            toast.success(`Manager alerted for ${tableNum}: ${managerReason}`);
        } catch (error) {
            toast.success(`Manager notified on floor!`);
            setManagerModalOpen(false);
        }
    };

    // Color map for table statuses
    const getTableBadgeStyle = (status) => {
        switch (status) {
            case 'Available':
                return 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/80 text-emerald-700 dark:text-emerald-300 hover:border-emerald-400 dark:hover:border-emerald-500 hover:shadow-emerald-100 dark:hover:shadow-none';
            case 'Waiting for Food':
            case 'Occupied':
                return 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/80 text-amber-800 dark:text-amber-300 hover:border-amber-400 dark:hover:border-amber-500 hover:shadow-amber-100 dark:hover:shadow-none';
            case 'Billing':
                return 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/80 text-blue-800 dark:text-blue-300 hover:border-blue-400 dark:hover:border-blue-500 hover:shadow-blue-100 dark:hover:shadow-none';
            case 'Reserved':
                return 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800/80 text-purple-800 dark:text-purple-300 hover:border-purple-400 dark:hover:border-purple-500 hover:shadow-purple-100 dark:hover:shadow-none';
            case 'Needs Attention':
                return 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-300 hover:border-rose-400 dark:hover:border-rose-500 hover:shadow-rose-100 dark:hover:shadow-none';
            default:
                return 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300';
        }
    };

    const getStatusPill = (status) => {
        switch (status) {
            case 'Available': return <span className="bg-emerald-500 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">Available</span>;
            case 'Waiting for Food': return <span className="bg-amber-500 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">Waiting for Food</span>;
            case 'Billing': return <span className="bg-blue-600 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">Billing</span>;
            case 'Reserved': return <span className="bg-purple-600 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">Reserved</span>;
            case 'Needs Attention': return <span className="bg-rose-600 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider animate-pulse">Needs Attention</span>;
            default: return <span className="bg-slate-600 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider">{status}</span>;
        }
    };

    // Helper for Live Order Stage progress step count (1 to 5)
    const getOrderStageStep = (status) => {
        switch (status) {
            case 'Order Received': case 'Pending': case 'Accepted': return 1;
            case 'Preparing': case 'In Kitchen': return 2;
            case 'Ready': case 'Ready for Pickup': case 'Ready for Dispatch': return 3;
            case 'Picked Up': case 'Out for Delivery': return 4;
            case 'Served': case 'Completed': case 'Delivered': return 5;
            default: return 2;
        }
    };

    // Calculate split bill details for Split Bill Modal
    const splitEffectiveSourceNum = sourceTableId || activeTable?.id?.replace(/^Table\s+/i, '') || activeTable?.rawId;
    const splitSourceTableObj = tables.find(t => String(t.id).replace(/^Table\s+/i, '') === String(splitEffectiveSourceNum) || String(t.rawId) === String(splitEffectiveSourceNum)) || activeTable;
    const splitOrderToSplit = splitSourceTableObj?.orders || activeOrders.find(o => String(o.tableNumber).replace(/^Table\s+/i, '') === String(splitEffectiveSourceNum));
    const splitBillTotal = splitOrderToSplit?.totalPrice || 0;
    const splitPerGuest = splitParts > 0 ? (splitBillTotal / splitParts).toFixed(2) : 0;

    if (!isClockedIn) {
        return (
            <div className="w-full max-w-[1600px] mx-auto min-h-[75vh] flex items-center justify-center p-4 font-sans">
                <div className="bg-white dark:bg-slate-900 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 max-w-lg w-full text-center shadow-xl space-y-5 animate-in zoom-in-95 duration-200">
                    <div className="w-20 h-20 mx-auto rounded-3xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 shadow-inner">
                        <Clock size={40} className="animate-pulse" />
                    </div>
                    <div>
                        <span className="text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 px-3 py-1 rounded-full border border-amber-200">
                            Shift Clock-In Required
                        </span>
                        <h2 className="text-2xl font-black text-slate-900 dark:text-white mt-3" style={{ fontFamily: 'Poppins, sans-serif' }}>
                            Welcome, {user?.name || 'Floor Captain'}!
                        </h2>
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                            To receive table assignments, live kitchen ready alerts, and process customer orders, you must clock in for your shift first.
                        </p>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center justify-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                        Terminal: Waitstaff Station · {user?.role || 'Waiter'}
                    </div>

                    <button
                        onClick={handleClockInNow}
                        className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-black rounded-2xl shadow-lg shadow-emerald-600/25 transition-all text-sm flex items-center justify-center gap-2 cursor-pointer"
                    >
                        <Play size={18} fill="currentColor" /> Clock In for Shift Now
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full max-w-[1700px] mx-auto text-slate-900 dark:text-slate-100 font-sans pb-16 selection:bg-emerald-100 selection:text-emerald-900">
            <div className="space-y-4 sm:space-y-6">

                {/* Sleek Waitstaff Shift & Station Control Strip */}
                <div className="bg-slate-900 text-white px-3 sm:px-4 py-2 sm:py-2.5 rounded-2xl flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shadow-md border border-slate-800 shrink-0">
                    <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
                        <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
                            <span className="text-xs font-black tracking-wide uppercase text-slate-200">Waitstaff Station</span>
                            <span className="text-slate-600">|</span>
                            <span className="text-xs text-slate-400 font-medium truncate max-w-[140px] sm:max-w-[200px]">Staff: {user?.name || 'Floor Captain'}</span>
                        </div>
                        {/* Compact Shift Attendance Widget */}
                        <StaffShiftClockWidget compact={true} userRole="Waitstaff / Floor Captain" userName={user?.name || "Floor Staff"} />
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                        <div className="flex items-center gap-2 bg-slate-800/90 px-3 py-1.5 rounded-xl text-xs border border-slate-700/60 font-semibold shadow-xs">
                            <span className="text-slate-400">Assigned Tables:</span>
                            <span className="font-mono font-black text-emerald-400">{assignedIds.length}</span>
                        </div>
                        <div className="flex items-center gap-2 bg-slate-800/90 px-3 py-1.5 rounded-xl text-xs border border-slate-700/60 font-semibold shadow-xs">
                            <span className="text-slate-400">Active Orders:</span>
                            <span className="font-mono font-black text-amber-400">{activeOrders.length}</span>
                        </div>
                    </div>
                </div>

                {/* -------------------------------------------------- */}
                {/* SHIFT SUMMARY CARDS */}
                {/* -------------------------------------------------- */}
                <section id="shift-status" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-3.5">

                    {/* Card 1: Shift Status */}
                    <div className="min-w-0 bg-white dark:bg-slate-900/90 backdrop-blur-md p-3.5 sm:p-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs hover:shadow-md transition-all duration-300 group hover:-translate-y-0.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">Shift Status</span>
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${isClockedIn ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></span>
                        </div>
                        <div className={`font-extrabold text-sm flex items-center gap-1.5 ${isClockedIn ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                            <UserCheck size={16} className={`shrink-0 ${isClockedIn ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} /> <span className="truncate">{isClockedIn ? 'On Duty' : 'Off Duty'}</span>
                        </div>
                        <div className="mt-2 text-[10px] font-semibold text-slate-400 dark:text-slate-400 flex items-center gap-1 border-t border-slate-100 dark:border-slate-800 pt-2 truncate">
                            <Clock size={11} className="shrink-0" /> <span className="truncate">{attendance?.checkIn ? `In: ${new Date(attendance.checkIn).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : (isClockedIn ? 'Shift Active' : 'Not Clocked In')}</span>
                        </div>
                    </div>

                    {/* Card 2: Tables Assigned */}
                    <div className="min-w-0 bg-white dark:bg-slate-900/90 backdrop-blur-md p-3.5 sm:p-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs hover:shadow-md transition-all duration-300 group hover:-translate-y-0.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">Tables Assigned</span>
                            <div className="p-1.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
                                <Utensils size={14} />
                            </div>
                        </div>
                        <div className="text-xl 2xl:text-2xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                            {assignedTablesCount} <span className="text-xs font-bold text-slate-400">Tables</span>
                        </div>
                        <div className="mt-1.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 truncate">
                            {assignedTablesCount > 0 ? `${assignedTablesCount} active floor stations` : 'No tables assigned'}
                        </div>
                    </div>

                    {/* Card 3: Active Orders */}
                    <div className="min-w-0 bg-white dark:bg-slate-900/90 backdrop-blur-md p-3.5 sm:p-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs hover:shadow-md transition-all duration-300 group hover:-translate-y-0.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">Active Orders</span>
                            <div className="p-1.5 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-xl shrink-0">
                                <Layers size={14} />
                            </div>
                        </div>
                        <div className="text-xl 2xl:text-2xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                            {activeOrdersCount} <span className="text-xs font-bold text-slate-400">Orders</span>
                        </div>
                        <div className="mt-1.5 text-[10px] font-semibold text-blue-600 dark:text-blue-400 truncate">
                            {activeOrders.filter(o => o.status === 'Preparing' || o.status === 'Accepted').length} preparing in kitchen
                        </div>
                    </div>

                    {/* Card 4: Food Ready */}
                    <div className="min-w-0 bg-white dark:bg-slate-900/90 backdrop-blur-md p-3.5 sm:p-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs hover:shadow-md transition-all duration-300 group hover:-translate-y-0.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">Food Ready</span>
                            <div className="p-1.5 bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 rounded-xl shrink-0">
                                <Flame size={14} />
                            </div>
                        </div>
                        <div className="text-xl 2xl:text-2xl font-black text-amber-600 dark:text-amber-400 tracking-tight flex items-center gap-1.5 truncate">
                            {foodReadyCount} <span className="text-xs font-bold text-slate-400">Waiting</span>
                        </div>
                        <div className="mt-1.5 text-[10px] font-extrabold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200/50 dark:border-amber-800/60 px-2 py-0.5 rounded-md w-fit max-w-full truncate">
                            Serve Immediately 🔥
                        </div>
                    </div>

                    {/* Card 5: Customer Rating */}
                    <div className="min-w-0 bg-white dark:bg-slate-900/90 backdrop-blur-md p-3.5 sm:p-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs hover:shadow-md transition-all duration-300 group hover:-translate-y-0.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">Customer Rating</span>
                            <div className="p-1.5 bg-yellow-50 dark:bg-yellow-950/60 text-yellow-600 dark:text-yellow-400 rounded-xl shrink-0">
                                <Star size={14} className="fill-yellow-500" />
                            </div>
                        </div>
                        <div className="text-xl 2xl:text-2xl font-black text-slate-900 dark:text-white tracking-tight truncate">
                            {waiterRating}
                        </div>
                        <div className="mt-1.5 text-[10px] font-semibold text-slate-400 flex items-center gap-1 truncate">
                            <Award size={11} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> <span className="truncate">Customer Service Score</span>
                        </div>
                    </div>

                    {/* Card 6: Today's Tips */}
                    <div className="min-w-0 bg-white dark:bg-slate-900/90 backdrop-blur-md p-3.5 sm:p-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs hover:shadow-md transition-all duration-300 group hover:-translate-y-0.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">Today's Tips</span>
                            <div className="p-1.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
                                <DollarSign size={14} />
                            </div>
                        </div>
                        <div className="text-xl 2xl:text-2xl font-black text-emerald-700 dark:text-emerald-400 tracking-tight truncate">
                            ₹{todayTips}
                        </div>
                        <div className="mt-1.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 truncate">
                            Live shift tip earnings
                        </div>
                    </div>

                </section>

                {/* -------------------------------------------------- */}
                {/* PRIORITY ACTION CENTER */}
                {/* -------------------------------------------------- */}
                <section id="priority-actions" className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-5 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-xl bg-rose-500 text-white flex items-center justify-center shadow-xs shrink-0">
                                <Flame size={18} />
                            </div>
                            <div className="min-w-0">
                                <h2 className="font-extrabold text-base text-slate-900 dark:text-white tracking-tight truncate">Priority Action Center</h2>
                                <p className="text-xs text-slate-400 font-medium truncate">Urgent tasks ranked by priority level</p>
                            </div>
                        </div>
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 px-3 py-1 rounded-full shrink-0 whitespace-nowrap">
                            {priorityActions.length} Critical {priorityActions.length === 1 ? 'Item' : 'Items'}
                        </span>
                    </div>

                    {priorityActions.length === 0 ? (
                        <div className="p-8 text-center bg-slate-50/50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700/80">
                            <CheckCircle2 size={32} className="mx-auto text-emerald-500 mb-2" />
                            <p className="font-bold text-slate-800 dark:text-slate-100 text-sm">All priority actions completed!</p>
                            <p className="text-xs text-slate-400 mt-1">Great job! No pending urgent requests.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                            {priorityActions.map((item) => {
                                const IconComponent = item.icon;
                                const styleConfig = {
                                    rose: {
                                        bg: 'bg-gradient-to-br from-rose-50 to-rose-100/50 dark:from-rose-950/50 dark:to-rose-900/20 border-rose-200/80 dark:border-rose-800/60',
                                        bar: 'bg-rose-500',
                                        badge: 'text-rose-700 dark:text-rose-300 bg-rose-200/60 dark:bg-rose-900/60',
                                        time: 'text-rose-600 dark:text-rose-400',
                                        title: 'text-rose-950 dark:text-rose-100',
                                        sub: 'text-rose-800 dark:text-rose-200',
                                        detail: 'text-rose-700/80 dark:text-rose-300/80',
                                        btn: 'bg-rose-600 hover:bg-rose-700 text-white'
                                    },
                                    amber: {
                                        bg: 'bg-gradient-to-br from-amber-50 to-amber-100/50 dark:from-amber-950/50 dark:to-amber-900/20 border-amber-200/80 dark:border-amber-800/60',
                                        bar: 'bg-amber-500',
                                        badge: 'text-amber-800 dark:text-amber-300 bg-amber-200/60 dark:bg-amber-900/60',
                                        time: 'text-amber-700 dark:text-amber-400',
                                        title: 'text-amber-950 dark:text-amber-100',
                                        sub: 'text-amber-900 dark:text-amber-200',
                                        detail: 'text-amber-800/80 dark:text-amber-300/80',
                                        btn: 'bg-amber-600 hover:bg-amber-700 text-white'
                                    },
                                    blue: {
                                        bg: 'bg-gradient-to-br from-blue-50 to-blue-100/50 dark:from-blue-950/50 dark:to-blue-900/20 border-blue-200/80 dark:border-blue-800/60',
                                        bar: 'bg-blue-500',
                                        badge: 'text-blue-800 dark:text-blue-300 bg-blue-200/60 dark:bg-blue-900/60',
                                        time: 'text-blue-700 dark:text-blue-400',
                                        title: 'text-blue-950 dark:text-blue-100',
                                        sub: 'text-blue-900 dark:text-blue-200',
                                        detail: 'text-blue-800/80 dark:text-blue-300/80',
                                        btn: 'bg-blue-600 hover:bg-blue-700 text-white'
                                    },
                                    emerald: {
                                        bg: 'bg-gradient-to-br from-emerald-50 to-emerald-100/50 dark:from-emerald-950/50 dark:to-emerald-900/20 border-emerald-200/80 dark:border-emerald-800/60',
                                        bar: 'bg-emerald-500',
                                        badge: 'text-emerald-800 dark:text-emerald-300 bg-emerald-200/60 dark:bg-emerald-900/60',
                                        time: 'text-emerald-700 dark:text-emerald-400',
                                        title: 'text-emerald-950 dark:text-emerald-100',
                                        sub: 'text-emerald-900 dark:text-emerald-200',
                                        detail: 'text-emerald-800/80 dark:text-emerald-300/80',
                                        btn: 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    }
                                }[item.color] || {
                                    bg: 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
                                    bar: 'bg-slate-400',
                                    badge: 'text-slate-700 dark:text-slate-300 bg-slate-200 dark:bg-slate-700',
                                    time: 'text-slate-600 dark:text-slate-400',
                                    title: 'text-slate-900 dark:text-white',
                                    sub: 'text-slate-800 dark:text-slate-200',
                                    detail: 'text-slate-600 dark:text-slate-400',
                                    btn: 'bg-slate-800 dark:bg-slate-700 text-white'
                                };

                                return (
                                    <div key={item.id} className={`${styleConfig.bg} border p-4 rounded-2xl flex flex-col justify-between space-y-3 relative overflow-hidden group hover:shadow-md transition-all`}>
                                        <div className={`absolute top-0 left-0 w-1.5 h-full ${styleConfig.bar}`}></div>
                                        <div>
                                            <div className="flex items-center justify-between mb-1.5">
                                                <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md flex items-center gap-1 ${styleConfig.badge}`}>
                                                    {item.type === 'urgent' && <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-ping"></span>}
                                                    {item.label}
                                                </span>
                                                <span className={`text-[10px] font-semibold ${styleConfig.time}`}>{item.time}</span>
                                            </div>
                                            <h3 className={`font-extrabold text-base flex items-center gap-1.5 ${styleConfig.title}`}>
                                                {item.table}
                                            </h3>
                                            <p className={`text-xs font-bold mt-1 ${styleConfig.sub}`}>{item.title}</p>
                                            <p className={`text-[11px] mt-0.5 ${styleConfig.detail}`}>{item.details}</p>
                                        </div>
                                        <button
                                            onClick={() => item.action(item.id)}
                                            className={`w-full ${styleConfig.btn} font-extrabold py-2.5 px-3 rounded-xl text-xs shadow-sm active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer`}
                                        >
                                            <IconComponent size={14} /> {item.buttonLabel}
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>

                {/* -------------------------------------------------- */}
                {/* MAIN LAYOUT: LEFT (70%) & RIGHT (30%) */}
                {/* -------------------------------------------------- */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6">

                    {/* LEFT COLUMN (70%) - Restaurant Floor & Order Tracker */}
                    <div className="xl:col-span-8 space-y-4 sm:space-y-6 min-w-0">

                        {/* Interactive Restaurant Floor Layout */}
                        <div id="floor-plan" className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200/80 dark:border-slate-800 p-3.5 sm:p-6 shadow-xs">

                            {/* Layout Header & Filters */}
                            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 sm:gap-4 mb-4 sm:mb-6 pb-3 sm:pb-4 border-b border-slate-100 dark:border-slate-800">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <h3 className="font-extrabold text-lg text-slate-900 dark:text-white tracking-tight whitespace-nowrap">Interactive Floor Plan</h3>
                                        <span className="text-[10px] font-extrabold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 rounded-full whitespace-nowrap">
                                            {filteredTables.length} Tables
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-400 font-medium mt-0.5">Click any table card to view details, take orders, or alter status</p>
                                </div>

                                {/* Status Filters & Assigned Toggle */}
                                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full pb-1 xl:pb-0 shrink-0">
                                    <button
                                        onClick={() => setAssignedOnly(!assignedOnly)}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all border flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap ${assignedOnly
                                            ? 'bg-amber-500 border-amber-500 text-white shadow-xs'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                                            }`}
                                    >
                                        <Star size={13} className={assignedOnly ? 'fill-white' : ''} />
                                        My Tables ({assignedIds.length})
                                    </button>

                                    <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1 shrink-0">
                                        {['All', 'Available', 'Waiting for Food', 'Billing', 'Needs Attention'].map((st) => (
                                            <button
                                                key={st}
                                                onClick={() => setStatusFilter(st)}
                                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer whitespace-nowrap ${statusFilter === st
                                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                                    }`}
                                            >
                                                {st === 'Waiting for Food' ? 'Waiting' : st}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            {/* Tables Grid */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-5 gap-3 sm:gap-4">
                                {filteredTables.map((t) => {
                                    const isAssigned = assignedIds.includes(t.id) || assignedIds.includes(t.rawId);
                                    return (
                                        <div
                                            key={`table-${t._id || t.rawId || t.id}`}
                                            onClick={() => openTablePanel(t)}
                                            className={`p-3.5 sm:p-4 rounded-2xl border-2 transition-all duration-200 cursor-pointer relative flex flex-col justify-between min-h-[144px] group hover:scale-[1.02] hover:shadow-md min-w-0 ${getTableBadgeStyle(t.status)}`}
                                        >
                                            {/* Top Row: Table Name & Star */}
                                            <div className="flex items-center justify-between gap-1.5">
                                                <span className="font-black text-sm sm:text-base tracking-tight truncate">{t.id}</span>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    {isAssigned && (
                                                        <Star size={14} className="fill-amber-400 text-amber-500" title="Assigned to you" />
                                                    )}
                                                    <span className="text-[10px] font-bold opacity-75 whitespace-nowrap">{t.seats} seats</span>
                                                </div>
                                            </div>

                                            {/* Middle Row: Guest Count & Time */}
                                            <div className="my-auto">
                                                {t.customers > 0 ? (
                                                    <div className="flex items-center gap-1.5 text-xs font-bold">
                                                        <Users size={13} /> {t.customers} Guests seated
                                                    </div>
                                                ) : (
                                                    <span className="text-[11px] font-semibold opacity-70">Ready for Seating</span>
                                                )}
                                                <p className="text-[10px] opacity-75 font-medium mt-0.5">{t.timeAgo}</p>
                                            </div>

                                            {/* Bottom Row: Status Badge */}
                                            <div className="flex items-center justify-between border-t border-black/5 dark:border-white/10 pt-2">
                                                {getStatusPill(t.status)}
                                                <ChevronRight size={14} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {filteredTables.length === 0 && (
                                <div className="text-center py-12 text-slate-400 font-semibold text-xs bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-800">
                                    No floor tables matching current filters.
                                </div>
                            )}

                        </div>

                        {/* Live Order Tracker Section */}
                        <div id="kitchen-tracker" className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-xs">
                            <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                                <div>
                                    <h3 className="font-extrabold text-lg text-slate-900 dark:text-white tracking-tight">Live Kitchen Order Tracker</h3>
                                    <p className="text-xs text-slate-400 font-medium">Real-time status progression of active kitchen orders</p>
                                </div>
                                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-1 rounded-full">
                                    {activeOrders.length} Active Kitchen Tickets
                                </span>
                            </div>

                            <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
                                {activeOrders.length === 0 ? (
                                    <div className="p-8 text-center bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-800 text-slate-400 font-medium text-xs">
                                        All active orders have been served!
                                    </div>
                                ) : (
                                    activeOrders.map((order) => {
                                        const currentStep = getOrderStageStep(order.status);
                                        return (
                                            <div key={order._id} className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all space-y-3">

                                                {/* Header Row */}
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2.5 flex-wrap">
                                                        <span className="font-black text-sm text-slate-900 dark:text-white">
                                                            {order.tableNumber && order.tableNumber !== 'Any' && order.tableNumber !== 'Takeout'
                                                                ? (order.tableNumber.startsWith('Table') ? order.tableNumber : `Table ${order.tableNumber}`)
                                                                : (order.orderType === 'Delivery' ? '🛵 Delivery' : '📦 Self-Pickup Counter')}
                                                        </span>
                                                        {isKotOnlyOrder(order) && (
                                                            <span className="text-[10px] font-black text-orange-700 dark:text-orange-300 bg-orange-100/80 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 px-2 py-0.5 rounded-md flex items-center gap-1">
                                                                <Printer size={10} /> KOT Mode
                                                            </span>
                                                        )}
                                                        {order.tableNumber && order.tableNumber !== 'Any' && order.tableNumber !== 'Takeout' && (
                                                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${order.serviceType === 'Self Dine-In (KFC Style)'
                                                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                                                : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                                                                }`}>
                                                                {order.serviceType === 'Self Dine-In (KFC Style)' ? 'Self Dine-In' : 'Waiter Service'}
                                                            </span>
                                                        )}
                                                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded-md">
                                                            #{order._id.substring(order._id.length - 5).toUpperCase()}
                                                        </span>
                                                        {order.customerName && (
                                                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                                                                👤 {order.customerName}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
                                                        <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                                                            <Clock size={12} /> ETA: 8-12m
                                                        </span>
                                                        <span className={`text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full border ${(order.status === 'Ready' || order.status === 'Ready for Pickup')
                                                            ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 animate-pulse'
                                                            : 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                                                            }`}>
                                                            {order.status}
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* Ordered Items Summary */}
                                                <p className="text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900/80 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-700">
                                                    {order.orderItems?.map(i => `${i.qty}x ${i.name}`).join(' • ')}
                                                </p>

                                                {/* Animated 5-Stage Progress Bar */}
                                                <div className="pt-1">
                                                    <div className="flex items-center justify-between text-[10px] font-extrabold text-slate-400 mb-1.5">
                                                        <span className={currentStep >= 1 ? 'text-emerald-700 dark:text-emerald-400' : ''}>1. Received</span>
                                                        <span className={currentStep >= 2 ? 'text-emerald-700 dark:text-emerald-400' : ''}>2. Preparing</span>
                                                        <span className={currentStep >= 3 ? 'text-emerald-700 dark:text-emerald-400 font-black' : ''}>3. Ready</span>
                                                        <span className={currentStep >= 4 ? 'text-emerald-700 dark:text-emerald-400' : ''}>4. Picked Up</span>
                                                        <span className={currentStep >= 5 ? 'text-emerald-700 dark:text-emerald-400' : ''}>5. Served</span>
                                                    </div>

                                                    {/* Progress Track */}
                                                    <div className="w-full bg-slate-200/80 dark:bg-slate-700 rounded-full h-2 overflow-hidden relative">
                                                        <div
                                                            className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full rounded-full transition-all duration-500 ease-out"
                                                            style={{ width: `${(currentStep / 5) * 100}%` }}
                                                        ></div>
                                                    </div>
                                                </div>

                                                {/* Action Buttons: KOT_ONLY vs KDS Mode */}
                                                {isKotOnlyOrder(order) ? (
                                                    <div className="flex items-center justify-between pt-2 gap-2 flex-wrap border-t border-slate-200/60 dark:border-slate-700">
                                                        {/* Physical KOT Print Trigger (does NOT mark ready/completed) */}
                                                        <button
                                                            type="button"
                                                            onClick={() => handlePrintOrderKOT(order)}
                                                            className="bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 font-bold px-3 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                            title="Print Kitchen Order Ticket (ESC/POS 80mm)"
                                                        >
                                                            <Printer size={13} className="text-orange-600" /> Print KOT
                                                        </button>

                                                        {/* Status Actions based on Order Type & Current Status */}
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            {/* 1. Dine In Workflow */}
                                                            {(order.orderType === 'Dine In' || (!order.orderType && order.tableNumber)) && (
                                                                <>
                                                                    {(order.status === 'Pending' || order.status === 'Accepted') && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Preparing')}
                                                                            className="bg-amber-600 hover:bg-amber-700 text-white font-extrabold px-3 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <Clock size={13} /> Mark Preparing
                                                                        </button>
                                                                    )}
                                                                    {order.status === 'Preparing' && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Ready')}
                                                                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <CheckCircle2 size={13} /> Mark Plated &amp; Ready
                                                                        </button>
                                                                    )}
                                                                    {order.status === 'Ready' && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Served')}
                                                                            className="bg-teal-600 hover:bg-teal-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <CheckCircle2 size={13} /> Serve to {order.tableNumber?.startsWith('Table') ? order.tableNumber : `Table ${order.tableNumber || ''}`}
                                                                        </button>
                                                                    )}
                                                                    {order.status === 'Served' && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Billing Requested')}
                                                                            className="bg-purple-600 hover:bg-purple-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <Receipt size={13} /> Request Bill
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}

                                                            {/* 2. Self-Pickup / Takeaway Workflow */}
                                                            {(order.orderType === 'Self-Pickup' || order.orderType === 'Takeaway') && (
                                                                <>
                                                                    {(order.status === 'Pending' || order.status === 'Accepted') && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Preparing')}
                                                                            className="bg-amber-600 hover:bg-amber-700 text-white font-extrabold px-3 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <Clock size={13} /> Mark Preparing
                                                                        </button>
                                                                    )}
                                                                    {order.status === 'Preparing' && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Ready for Pickup')}
                                                                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <CheckCircle2 size={13} /> Mark Ready for Pickup
                                                                        </button>
                                                                    )}
                                                                    {(order.status === 'Ready' || order.status === 'Ready for Pickup') && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Picked Up')}
                                                                            className="bg-blue-600 hover:bg-blue-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <CheckCircle2 size={13} /> Customer Picked Up
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}

                                                            {/* 3. Delivery Workflow */}
                                                            {order.orderType === 'Delivery' && (
                                                                <>
                                                                    {(order.status === 'Pending' || order.status === 'Accepted') && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Preparing')}
                                                                            className="bg-amber-600 hover:bg-amber-700 text-white font-extrabold px-3 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <Clock size={13} /> Mark Preparing
                                                                        </button>
                                                                    )}
                                                                    {order.status === 'Preparing' && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Ready for Dispatch')}
                                                                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <CheckCircle2 size={13} /> Ready for Dispatch
                                                                        </button>
                                                                    )}
                                                                    {(order.status === 'Ready' || order.status === 'Ready for Pickup') && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Ready for Dispatch')}
                                                                            className="bg-blue-600 hover:bg-blue-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <CheckCircle2 size={13} /> Transfer to Cashier Dispatch
                                                                        </button>
                                                                    )}
                                                                    {(order.status === 'Ready for Dispatch' || order.status === 'Ready') && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Out for Delivery')}
                                                                            className="bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <CheckCircle2 size={13} /> Out for Delivery
                                                                        </button>
                                                                    )}
                                                                    {order.status === 'Out for Delivery' && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Delivered')}
                                                                            className="bg-teal-600 hover:bg-teal-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                        >
                                                                            <CheckCircle2 size={13} /> Mark Delivered
                                                                        </button>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    /* Existing KDS Restaurant Workflow — completely unchanged */
                                                    (order.status === 'Ready' || order.status === 'Ready for Pickup') && (
                                                        <div className="flex justify-end pt-1 gap-2 flex-wrap">
                                                            {order.tableNumber && order.tableNumber !== 'Any' && order.tableNumber !== 'Takeout' ? (
                                                                <>
                                                                    <button
                                                                        onClick={() => handleUpdateStatus(order._id, 'Served')}
                                                                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3.5 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                    >
                                                                        <CheckCircle2 size={14} /> Serve to {order.tableNumber.startsWith('Table') ? order.tableNumber : `Table ${order.tableNumber}`}
                                                                    </button>
                                                                    {order.serviceType === 'Self Dine-In (KFC Style)' && (
                                                                        <button
                                                                            onClick={() => handleUpdateStatus(order._id, 'Picked Up')}
                                                                            className="bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-extrabold px-3 py-1.5 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1 cursor-pointer"
                                                                            title="Customer collected tray directly from counter"
                                                                        >
                                                                            Customer Picked Up
                                                                        </button>
                                                                    )}
                                                                </>
                                                            ) : (
                                                                <button
                                                                    onClick={() => handleUpdateStatus(order._id, 'Picked Up')}
                                                                    className="bg-blue-600 hover:bg-blue-700 text-white font-extrabold px-4 py-2 rounded-xl text-xs shadow-xs active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer"
                                                                >
                                                                    <CheckCircle2 size={14} /> Collect &amp; Transfer to Cashier Counter
                                                                </button>
                                                            )}
                                                        </div>
                                                    )
                                                )}

                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>

                    </div>

                    {/* RIGHT COLUMN (30%) - Notifications, Tasks, Performance */}
                    <div className="xl:col-span-4 space-y-5 sm:space-y-6 min-w-0">

                        {/* Live Notifications Feed */}
                        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-xs">
                            <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                                <div className="flex items-center gap-2">
                                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></div>
                                    <h3 className="font-extrabold text-base text-slate-900 dark:text-white tracking-tight">Live Floor Feed</h3>
                                </div>
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Realtime</span>
                            </div>

                            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                                <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50 rounded-2xl flex items-start gap-2.5">
                                    <Flame size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-extrabold text-xs text-emerald-950 dark:text-emerald-200">Kitchen Order Ready</p>
                                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">Table 5: 2x Grilled Salmon ready for pickup</p>
                                        <span className="text-[9px] text-emerald-500 dark:text-emerald-400 font-semibold mt-1 block">1m ago</span>
                                    </div>
                                </div>

                                <div className="p-3 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50 rounded-2xl flex items-start gap-2.5">
                                    <Receipt size={15} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-extrabold text-xs text-amber-950 dark:text-amber-200">Bill Requested</p>
                                        <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5">Table 7 requested final invoice check</p>
                                        <span className="text-[9px] text-amber-500 dark:text-amber-400 font-semibold mt-1 block">3m ago</span>
                                    </div>
                                </div>

                                <div className="p-3 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 rounded-2xl flex items-start gap-2.5">
                                    <Bell size={15} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-extrabold text-xs text-blue-950 dark:text-blue-200">Water Request</p>
                                        <p className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">Table 3 customer requested refill</p>
                                        <span className="text-[9px] text-blue-500 dark:text-blue-400 font-semibold mt-1 block">5m ago</span>
                                    </div>
                                </div>

                                <div className="p-3 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/50 rounded-2xl flex items-start gap-2.5">
                                    <Users size={15} className="text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-extrabold text-xs text-purple-950 dark:text-purple-200">Reservation Arrived</p>
                                        <p className="text-[11px] text-purple-700 dark:text-purple-300 mt-0.5">Party of 4 for Table 8 arrived at host station</p>
                                        <span className="text-[9px] text-purple-500 dark:text-purple-400 font-semibold mt-1 block">8m ago</span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Today's Tasks Checklist */}
                        <div id="shift-tasks" className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-xs">
                            <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                                <div className="flex items-center gap-2">
                                    <CheckSquare size={18} className="text-emerald-600 dark:text-emerald-400" />
                                    <h3 className="font-extrabold text-base text-slate-900 dark:text-white tracking-tight">Today's Tasks</h3>
                                </div>
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">
                                    {tasks.filter(t => t.done).length}/{tasks.length} Done
                                </span>
                            </div>

                            <div className="space-y-2.5 min-w-0 pr-1.5 flex-1">
                                {tasks.map((task) => (
                                    <div
                                        key={task.id}
                                        onClick={() => toggleTask(task.id)}
                                        className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${task.done
                                            ? 'bg-slate-50 dark:bg-slate-800/40 border-slate-200/60 dark:border-slate-700/60 opacity-65 line-through text-slate-400'
                                            : task.urgent
                                                ? 'bg-rose-50/40 dark:bg-rose-950/30 border-rose-200/60 dark:border-rose-800/60 text-slate-800 dark:text-slate-100 hover:border-rose-300'
                                                : 'bg-white dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-slate-300 dark:hover:border-slate-600'
                                            }`}
                                    >
                                        <div className="flex items-center gap-2.5">
                                            <div className={`w-5 h-5 rounded-lg border flex items-center justify-center transition-all ${task.done
                                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                                                }`}>
                                                {task.done && <Check size={12} strokeWidth={3} />}
                                            </div>
                                            <span className="text-xs font-bold">{task.text}</span>
                                        </div>
                                        {task.urgent && !task.done && (
                                            <span className="text-[9px] font-black uppercase text-rose-600 dark:text-rose-300 bg-rose-100 dark:bg-rose-950/70 px-2 py-0.5 rounded-md">
                                                Urgent
                                            </span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Performance Panel */}
                        <div id="performance" className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-xs">
                            <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
                                <div className="flex items-center gap-2">
                                    <TrendingUp size={18} className="text-emerald-600 dark:text-emerald-400" />
                                    <h3 className="font-extrabold text-base text-slate-900 dark:text-white tracking-tight">Shift Performance</h3>
                                </div>
                                <span className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full">
                                    Top 5%
                                </span>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-center mb-4">
                                <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-700">
                                    <div className="text-xl font-black text-slate-900 dark:text-white">28</div>
                                    <div className="text-[10px] font-bold text-slate-400">Orders Served</div>
                                </div>
                                <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-700">
                                    <div className="text-xl font-black text-slate-900 dark:text-white">14m</div>
                                    <div className="text-[10px] font-bold text-slate-400">Avg Serve Time</div>
                                </div>
                            </div>

                            {/* Circular Ring Metric */}
                            <div className="flex items-center justify-around bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50 p-4 rounded-2xl">
                                <div className="flex items-center gap-3">
                                    {/* SVG Progress Ring */}
                                    <div className="relative w-14 h-14 flex items-center justify-center">
                                        <svg className="w-full h-full transform -rotate-90">
                                            <circle cx="28" cy="28" r="22" stroke="currentColor" strokeWidth="4" className="text-emerald-200 dark:text-emerald-900" fill="transparent" />
                                            <circle cx="28" cy="28" r="22" stroke="currentColor" strokeWidth="4" className="text-emerald-600 dark:text-emerald-400" fill="transparent" strokeDasharray="138" strokeDashoffset="14" strokeLinecap="round" />
                                        </svg>
                                        <span className="absolute font-black text-xs text-emerald-950 dark:text-emerald-200">98%</span>
                                    </div>
                                    <div>
                                        <p className="font-extrabold text-xs text-emerald-950 dark:text-emerald-200">Accuracy Score</p>
                                        <p className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">0 order mistakes today</p>
                                    </div>
                                </div>
                            </div>
                        </div>

                    </div>

                </div>
            </div>

            {/* -------------------------------------------------- */}
            {/* TABLE DETAILS PANEL (Slide-out) */}
            {/* -------------------------------------------------- */}
            <div className={`fixed inset-y-0 right-0 w-full sm:w-[500px] bg-white dark:bg-slate-900 shadow-2xl border-l border-slate-200 dark:border-slate-800 transform transition-transform duration-300 ease-out z-50 flex flex-col ${panelOpen ? 'translate-x-0' : 'translate-x-full'}`}>

                {/* Panel Header */}
                <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/80 flex justify-between items-center shrink-0">
                    <div>
                        <div className="flex items-center gap-3">
                            <h2 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">{activeTable?.id}</h2>
                            <button
                                onClick={() => handleToggleAssignment(activeTable?.id)}
                                className={`text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 px-3 py-1 rounded-xl transition-all border ${assignedIds.includes(activeTable?.id) || assignedIds.includes(activeTable?.rawId)
                                    ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                                    : 'bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 border-slate-300 dark:border-slate-600'
                                    }`}
                            >
                                <Star size={11} className={assignedIds.includes(activeTable?.id) || assignedIds.includes(activeTable?.rawId) ? 'fill-amber-500 text-amber-500' : ''} />
                                {assignedIds.includes(activeTable?.id) || assignedIds.includes(activeTable?.rawId) ? 'Assigned' : 'Assign to Me'}
                            </button>
                        </div>
                        <p className="text-xs text-slate-400 font-semibold mt-1">
                            Status: <span className="font-extrabold text-slate-800 dark:text-slate-200">{activeTable?.status}</span>
                        </p>
                    </div>
                    <button
                        onClick={() => setPanelOpen(false)}
                        className="p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Table Tags / Special Customer Notes */}
                <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-800/40 flex items-center gap-2 overflow-x-auto text-[10px] font-bold">
                    <span className="bg-pink-100 dark:bg-pink-950/60 text-pink-800 dark:text-pink-300 border border-pink-200 dark:border-pink-800 px-2.5 py-1 rounded-lg flex items-center gap-1 shrink-0">
                        🎂 Birthday Celebration
                    </span>
                    <span className="bg-yellow-100 dark:bg-yellow-950/60 text-yellow-800 dark:text-yellow-300 border border-yellow-200 dark:border-yellow-800 px-2.5 py-1 rounded-lg flex items-center gap-1 shrink-0">
                        ⭐ VIP Customer
                    </span>
                    <span className="bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800 px-2.5 py-1 rounded-lg flex items-center gap-1 shrink-0">
                        ⚠️ Allergy: Nuts
                    </span>
                    <span className="bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-lg flex items-center gap-1 shrink-0">
                        🧅 No Onion / Garlic
                    </span>
                </div>

                {/* Panel Scroll Content */}
                <div className="flex-1 overflow-y-auto p-5 space-y-5">

                    {/* Status Adjustment */}
                    <div>
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-2">Set Table Status</label>
                        <div className="flex flex-wrap gap-2">
                            {['Available', 'Occupied', 'Waiting for Food', 'Billing', 'Reserved'].map((st) => (
                                <button
                                    key={st}
                                    onClick={() => handleTableStatusChange(st)}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${activeTable?.status === st
                                        ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600 shadow-xs'
                                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                                        }`}
                                >
                                    {st}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Quick Menu Selection */}
                    <div>
                        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2.5">Menu Quick Add</h3>
                        <div className="grid grid-cols-2 gap-2">
                            {menu.slice(0, 8).map((item) => (
                                <button
                                    key={item._id}
                                    onClick={() => addToCart(item)}
                                    className="p-3 text-left border border-slate-200/80 dark:border-slate-700 rounded-xl hover:border-emerald-500 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/30 transition-all group cursor-pointer"
                                >
                                    <p className="font-extrabold text-xs text-slate-800 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 truncate">{item.name}</p>
                                    <p className="text-emerald-600 dark:text-emerald-400 font-black text-[11px] mt-0.5">₹{item.price}</p>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Cart / Selected Items */}
                    <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-700">
                        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-3">Cart / Draft Order</h3>
                        {cart.length === 0 ? (
                            <p className="text-xs text-slate-400 italic text-center py-4">No items added yet. Click menu items above.</p>
                        ) : (
                            <div className="space-y-2 min-w-0 pr-1.5 flex-1">
                                {cart.map((c) => (
                                    <div key={c._id} className="flex items-center justify-between bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-700">
                                        <div>
                                            <p className="font-bold text-xs text-slate-800 dark:text-slate-100">{c.name}</p>
                                            <p className="text-[10px] text-slate-400">₹{c.price} each</p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button onClick={() => removeFromCart(c._id)} className="w-6 h-6 bg-slate-100 dark:bg-slate-800 rounded-md text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-700">-</button>
                                            <span className="font-bold text-xs w-4 text-center">{c.qty}</span>
                                            <button onClick={() => addToCart(c)} className="w-6 h-6 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 rounded-md font-bold text-xs hover:bg-emerald-200 dark:hover:bg-emerald-900">+</button>
                                        </div>
                                    </div>
                                ))}
                                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between font-black text-xs text-slate-900 dark:text-white">
                                    <span>Total:</span>
                                    <span>₹{cart.reduce((a, b) => a + (b.price * b.qty), 0)}</span>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Action Buttons Grid */}
                    <div className="grid grid-cols-2 gap-2.5 pt-2">
                        <button
                            onClick={handleSendToKitchen}
                            disabled={cart.length === 0}
                            className={`py-3 px-3 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer ${cart.length > 0
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                }`}
                        >
                            <Send size={14} /> Send to Kitchen
                        </button>

                        <button
                            onClick={() => handleGenerateBill(activeTable)}
                            className="py-3 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all cursor-pointer"
                        >
                            <Receipt size={14} /> Generate Bill
                        </button>

                        <button
                            onClick={() => setTransferModalOpen(true)}
                            className="py-3 px-3 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 text-purple-700 dark:text-purple-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-purple-200 dark:border-purple-800"
                        >
                            <ArrowRightLeft size={14} /> Transfer Table
                        </button>

                        <button
                            onClick={() => setManagerModalOpen(true)}
                            className="py-3 px-3 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-rose-200 dark:border-rose-800"
                        >
                            <ShieldAlert size={14} /> Call Manager
                        </button>
                    </div>

                </div>
            </div>

            {/* Backdrop overlay for side panel */}
            {panelOpen && (
                <div
                    onClick={() => setPanelOpen(false)}
                    className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs z-40"
                />
            )}

            {/* -------------------------------------------------- */}
            {/* BOTTOM FLOATING ACTION BUTTON (FAB) */}
            {/* -------------------------------------------------- */}
            <div className="fixed bottom-6 right-6 z-40">

                {/* FAB Quick Action Menu Popover */}
                {fabOpen && (
                    <div className="absolute bottom-16 right-0 w-56 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-2 space-y-1 z-50 animate-in fade-in slide-in-from-bottom-2">
                        <button
                            onClick={() => {
                                setFabOpen(false);
                                const target = activeTable || tables.find(t => t.status === 'Available') || tables[0];
                                if (target) openTablePanel(target);
                            }}
                            className="w-full text-left px-3 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 hover:text-emerald-800 dark:hover:text-emerald-300 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer"
                        >
                            <Plus size={14} className="text-emerald-600 dark:text-emerald-400" /> Take New Order
                        </button>
                        <button
                            onClick={() => {
                                setFabOpen(false);
                                const billingTarget = activeTable?.orders ? activeTable : tables.find(t => t.orders);
                                if (billingTarget) {
                                    handleGenerateBill(billingTarget);
                                } else {
                                    toast.error("No occupied table with active order found.");
                                }
                            }}
                            className="w-full text-left px-3 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-800 dark:hover:text-blue-300 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer"
                        >
                            <Receipt size={14} className="text-blue-600 dark:text-blue-400" /> Generate Bill
                        </button>
                        <button
                            onClick={() => {
                                setFabOpen(false);
                                const occupied = activeTable?.orders ? activeTable : tables.find(t => t.orders);
                                setSourceTableId(occupied ? (occupied.rawId || String(occupied.id).replace(/^Table\s+/i, '')) : '');
                                setTargetTableId('');
                                setTransferModalOpen(true);
                            }}
                            className="w-full text-left px-3 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-purple-50 dark:hover:bg-purple-950/50 hover:text-purple-800 dark:hover:text-purple-300 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer"
                        >
                            <ArrowRightLeft size={14} className="text-purple-600 dark:text-purple-400" /> Transfer Table
                        </button>
                        <button
                            onClick={() => {
                                setFabOpen(false);
                                const occupied = activeTable?.orders ? activeTable : tables.find(t => t.orders);
                                setSourceTableId(occupied ? (occupied.rawId || String(occupied.id).replace(/^Table\s+/i, '')) : '');
                                setSplitParts(2);
                                setSplitModalOpen(true);
                            }}
                            className="w-full text-left px-3 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/50 hover:text-amber-800 dark:hover:text-amber-300 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer"
                        >
                            <DollarSign size={14} className="text-amber-600 dark:text-amber-400" /> Split Bill
                        </button>
                        <button
                            onClick={() => {
                                setFabOpen(false);
                                setManagerModalOpen(true);
                            }}
                            className="w-full text-left px-3 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-800 dark:hover:text-rose-300 rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer"
                        >
                            <ShieldAlert size={14} className="text-rose-600 dark:text-rose-400" /> Call Manager
                        </button>
                        <button
                            onClick={() => { setFabOpen(false); setSettingsOpen(true); }}
                            className="w-full text-left px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white rounded-xl flex items-center gap-2.5 transition-colors cursor-pointer border-t border-slate-100 dark:border-slate-800 mt-1 pt-2"
                        >
                            <Settings size={14} className="text-slate-600 dark:text-slate-400" /> Dashboard Settings
                        </button>
                    </div>
                )}

                {/* FAB Main Button */}
                <button
                    onClick={() => setFabOpen(!fabOpen)}
                    className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center shadow-xl shadow-emerald-500/30 hover:scale-105 active:scale-95 transition-all cursor-pointer"
                    title="Quick Actions"
                >
                    <Plus size={26} className={`transition-transform duration-300 ${fabOpen ? 'rotate-45' : ''}`} />
                </button>
            </div>

            {/* -------------------------------------------------- */}
            {/* SETTINGS MODAL */}
            {/* -------------------------------------------------- */}
            {settingsOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-2xl w-full p-6 space-y-6 animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">

                        {/* Modal Header */}
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400 flex items-center justify-center">
                                    <Settings size={20} />
                                </div>
                                <div>
                                    <h2 className="text-lg font-black text-slate-900 dark:text-white">Waiter Dashboard Settings</h2>
                                    <p className="text-xs text-slate-400">Configure appearance, notifications, theme mode, and POS alerts.</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setSettingsOpen(false)}
                                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 text-slate-500 transition-all cursor-pointer"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {/* Theme & Appearance Card */}
                        <ThemeSettingCard />

                        {/* POS Alerts & Hardware Preferences */}
                        <div className="bg-slate-50 dark:bg-slate-800/60 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 space-y-4">
                            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                                <Bell size={16} className="text-emerald-600" /> Waiter Alert & Audio Preferences
                            </h3>
                            <div className="space-y-3 min-w-0 pr-1.5 flex-1">
                                <label className="flex items-center justify-between cursor-pointer">
                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Play Audio Chime on Food Ready</span>
                                    <input type="checkbox" defaultChecked className="w-4 h-4 accent-emerald-600 cursor-pointer" />
                                </label>
                                <label className="flex items-center justify-between cursor-pointer">
                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Popup Alert for Customer Water / Assistance Calls</span>
                                    <input type="checkbox" defaultChecked className="w-4 h-4 accent-emerald-600 cursor-pointer" />
                                </label>
                                <label className="flex items-center justify-between cursor-pointer">
                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Auto-refresh Live Floor Layout Grid (WebSocket Sync)</span>
                                    <input type="checkbox" defaultChecked className="w-4 h-4 accent-emerald-600 cursor-pointer" />
                                </label>
                            </div>
                        </div>

                        {/* Footer Action */}
                        <div className="flex justify-end pt-2">
                            <button
                                onClick={() => {
                                    toast.success("Waiter Dashboard settings saved!");
                                    setSettingsOpen(false);
                                }}
                                className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl text-xs shadow-md transition-all cursor-pointer"
                            >
                                Save Preferences
                            </button>
                        </div>

                    </div>
                </div>
            )}

            {/* -------------------------------------------------- */}
            {/* TRANSFER TABLE MODAL */}
            {/* -------------------------------------------------- */}
            {transferModalOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-md w-full p-6 space-y-5 animate-in fade-in zoom-in-95">
                        <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-2.5">
                                <ArrowRightLeft className="text-purple-600 dark:text-purple-400" size={20} />
                                <h3 className="font-extrabold text-slate-900 dark:text-white text-lg">Transfer Table</h3>
                            </div>
                            <button onClick={() => setTransferModalOpen(false)} className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700">
                                <X size={16} />
                            </button>
                        </div>

                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                            Move an active order from one occupied table to another available floor table.
                        </p>

                        <div className="space-y-3 min-w-0 pr-1.5 flex-1">
                            <div>
                                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Source Table (Current Order):</label>
                                <select
                                    value={sourceTableId}
                                    onChange={(e) => setSourceTableId(e.target.value)}
                                    className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:border-purple-500"
                                >
                                    <option value="">-- Select Source Table --</option>
                                    {tables.filter(t => t.orders).map(t => (
                                        <option key={`table-${t._id || t.rawId || t.id}`} value={t.rawId || t.id.replace(/^Table\s+/i, '')}>
                                            {t.id} (Order #{String(t.orders._id).slice(-5).toUpperCase()} - ₹{t.orders.totalPrice})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Target Table (Destination):</label>
                                <select
                                    value={targetTableId}
                                    onChange={(e) => setTargetTableId(e.target.value)}
                                    className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:border-purple-500"
                                >
                                    <option value="">-- Select Destination Table --</option>
                                    {dbTables.map(t => (
                                        <option key={t._id} value={t.tableNumber}>
                                            Table {t.tableNumber} ({t.status || 'Available'} - {t.capacity || 4} Seats)
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button onClick={() => setTransferModalOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-xl text-xs">
                                Cancel
                            </button>
                            <button onClick={handleExecuteTransfer} className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white font-extrabold rounded-xl text-xs shadow-md cursor-pointer">
                                Confirm Transfer
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* -------------------------------------------------- */}
            {/* SPLIT BILL MODAL */}
            {/* -------------------------------------------------- */}
            {splitModalOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-md w-full p-6 space-y-5 animate-in fade-in zoom-in-95">
                        <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-2.5">
                                <DollarSign className="text-amber-600 dark:text-amber-400" size={20} />
                                <h3 className="font-extrabold text-slate-900 dark:text-white text-lg">Split Bill Calculation</h3>
                            </div>
                            <button onClick={() => setSplitModalOpen(false)} className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700">
                                <X size={16} />
                            </button>
                        </div>

                        <div>
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">Select Occupied Table:</label>
                            <select
                                value={sourceTableId}
                                onChange={(e) => setSourceTableId(e.target.value)}
                                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:border-amber-500 mb-3"
                            >
                                <option value="">-- Select Table --</option>
                                {tables.filter(t => t.orders).map(t => (
                                    <option key={`table-${t._id || t.rawId || t.id}`} value={t.rawId || t.id.replace(/^Table\s+/i, '')}>
                                        {t.id} (Bill: ₹{t.orders.totalPrice})
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="bg-amber-50 dark:bg-amber-950/50 p-4 rounded-2xl border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-1">
                            <p className="text-xs font-bold">Bill Total for {splitSourceTableObj?.id || 'Selected Table'}:</p>
                            <p className="text-2xl font-black">₹{splitBillTotal}</p>
                        </div>

                        <div>
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Number of Guests / Split Parts:</label>
                            <div className="flex items-center gap-3">
                                <button onClick={() => setSplitParts(Math.max(2, splitParts - 1))} className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-black text-base hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer">-</button>
                                <span className="font-extrabold text-lg text-slate-900 dark:text-white w-8 text-center">{splitParts}</span>
                                <button onClick={() => setSplitParts(splitParts + 1)} className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-black text-base hover:bg-amber-200 dark:hover:bg-amber-900 cursor-pointer">+</button>
                            </div>
                        </div>

                        <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between">
                            <span>Amount Per Guest:</span>
                            <span className="text-amber-700 dark:text-amber-400 font-black">₹{splitPerGuest}</span>
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button onClick={() => setSplitModalOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-xl text-xs">
                                Close
                            </button>
                            <button onClick={handleExecuteSplitBill} className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-extrabold rounded-xl text-xs shadow-md cursor-pointer">
                                Confirm Split
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* -------------------------------------------------- */}
            {/* CALL MANAGER MODAL */}
            {/* -------------------------------------------------- */}
            {managerModalOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-md w-full p-6 space-y-5 animate-in fade-in zoom-in-95">
                        <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-2.5">
                                <ShieldAlert className="text-rose-600 dark:text-rose-400" size={20} />
                                <h3 className="font-extrabold text-slate-900 dark:text-white text-lg">Call Manager Assistance</h3>
                            </div>
                            <button onClick={() => setManagerModalOpen(false)} className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700">
                                <X size={16} />
                            </button>
                        </div>

                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                            Send an urgent notification to Floor Manager for <span className="font-bold text-slate-900 dark:text-white">{activeTable?.id || 'Floor'}</span>.
                        </p>

                        <div>
                            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">Reason for Assistance:</label>
                            <select
                                value={managerReason}
                                onChange={(e) => setManagerReason(e.target.value)}
                                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:border-rose-500"
                            >
                                <option value="Table Assistance Needed">Table Assistance Needed</option>
                                <option value="Bill Correction / Discount Request">Bill Correction / Discount Request</option>
                                <option value="Customer Complaint / Feedback">Customer Complaint / Feedback</option>
                                <option value="POS Hardware / Printer Issue">POS Hardware / Printer Issue</option>
                                <option value="Urgent Floor Support">Urgent Floor Support</option>
                            </select>
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <button onClick={() => setManagerModalOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-xl text-xs">
                                Cancel
                            </button>
                            <button onClick={handleExecuteCallManager} className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-xl text-xs shadow-md">
                                Alert Manager Now
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Thermal KOT Print Modal */}
            <KOTPrintModal
                isOpen={!!printModalKOT}
                onClose={() => setPrintModalKOT(null)}
                kot={printModalKOT}
            />

        </div>
    );
};

export default WaiterDashboard;
