import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { 
    Receipt, CreditCard, Banknote, QrCode, 
    Calculator, Split, Printer, CheckCircle, 
    ArrowLeftRight, Tag, Undo2, Coins, Landmark,
    ChevronDown, ChevronUp, Clock, Utensils, Plus, Sparkles,
    ShoppingBag, History, Settings
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';
import { getApiUrl } from '../../utils/axiosInstance';
import { createReconnectingWebSocket } from '../../utils/wsClient';
import StaffShiftClockWidget from '../../components/StaffShiftClockWidget';
import KOTPrintModal from '../../components/KOTPrintModal';
import CashierSettingsModal from '../../components/CashierSettingsModal';
import { 
    generateThermalReceiptHtml, generateThermalKOTHtml, 
    printReceiptViaIframe, printKOTViaIframe, 
    printReceiptViaWindow, printKOTViaWindow 
} from '../../utils/receiptGenerator';

const CashierDashboard = () => {
    const { api, restaurant } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [openingFloat, setOpeningFloat] = useState(() => Number(localStorage.getItem('cashier_opening_float') || 2000));
    const [closingCashInput, setClosingCashInput] = useState('');
    const [closingRegister, setClosingRegister] = useState(false);
    const [queue, setQueue] = useState([]);
    const [selfPickupQueue, setSelfPickupQueue] = useState([]);
    const [history, setHistory] = useState([]);
    const [activeTab, setActiveTab] = useState('Pending');
    const [activeBill, setActiveBill] = useState(null);
    const [printModalKOT, setPrintModalKOT] = useState(null);
    const [isSummaryOpen, setIsSummaryOpen] = useState(false);
    const [discount, setDiscount] = useState(0);
    const [paymentMethod, setPaymentMethod] = useState('Card');
    const [isSplit, setIsSplit] = useState(false);
    const [splitParts, setSplitParts] = useState(1);
    const [settled, setSettled] = useState(false);
    const [verifyCode, setVerifyCode] = useState('');
    const [isMerging, setIsMerging] = useState(false);
    const [mergeTargetId, setMergeTargetId] = useState('');
    const [autoPrintBillEnabled, setAutoPrintBillEnabled] = useState(() => localStorage.getItem('resto_cashier_autoprint') !== 'false');
    const [autoPrintKOTEnabled, setAutoPrintKOTEnabled] = useState(() => localStorage.getItem('resto_cashier_kot_autoprint') !== 'false');
    const [settingsModalOpen, setSettingsModalOpen] = useState(false);
    const [paperWidth, setPaperWidth] = useState(() => localStorage.getItem('resto_cashier_paper_width') || '80mm');
    const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem('resto_cashier_sound') !== 'false');
    const [readySoundEnabled, setReadySoundEnabled] = useState(() => localStorage.getItem('resto_cashier_ready_sound') !== 'false');
    const [searchQuery, setSearchQuery] = useState('');
    const seenPrintedOrdersRef = useRef(new Set());
    const audioCtxRef = useRef(null);

    useEffect(() => {
        const handleSearch = (e) => {
            setSearchQuery(e.detail || '');
        };
        const handleOpenSettings = () => setSettingsModalOpen(true);
        window.addEventListener('cashier-search', handleSearch);
        window.addEventListener('open-cashier-settings', handleOpenSettings);
        return () => {
            window.removeEventListener('cashier-search', handleSearch);
            window.removeEventListener('open-cashier-settings', handleOpenSettings);
        };
    }, []);

    const pmConfig = restaurant?.restaurantConfig?.paymentMethods || { cash: true, upi: true, card: true, onlineGateway: true };
    const availableMethods = [
        { id: 'Card', icon: <CreditCard size={18} />, enabled: pmConfig.card !== false },
        { id: 'Cash', icon: <Banknote size={18} />, enabled: pmConfig.cash !== false },
        { id: 'UPI', icon: <QrCode size={18} />, enabled: pmConfig.upi !== false },
        { id: 'Online', icon: <Landmark size={18} />, enabled: pmConfig.onlineGateway !== false }
    ].filter(m => m.enabled);

    useEffect(() => {
        if (availableMethods.length > 0 && !availableMethods.some(m => m.id === paymentMethod)) {
            setPaymentMethod(availableMethods[0].id);
        }
    }, [restaurant?.restaurantConfig?.paymentMethods]);

    // Search filter helper
    const filterBills = (list) => {
        if (!searchQuery.trim()) return list;
        const q = searchQuery.toLowerCase().trim();
        return list.filter(b => {
            const id = (b._id || '').toLowerCase();
            const table = String(b.tableNumber || '').toLowerCase();
            const cust = (b.customerName || '').toLowerCase();
            const phone = (b.customerPhone || '').toLowerCase();
            const kot = (b.kotNumbers || []).join(' ').toLowerCase();
            return id.includes(q) || table.includes(q) || cust.includes(q) || phone.includes(q) || kot.includes(q);
        });
    };

    // Helper function for identifying self-pickup / takeout orders
    const isSelfOrder = (o) => {
        if (!o) return false;
        const type = String(o.orderType || '').toLowerCase();
        if (type.includes('delivery')) return false;
        return type.includes('pickup') || type.includes('takeaway') || type.includes('takeout') || type.includes('self') || (!o.tableNumber && type !== 'dine in' && type !== 'dine-in');
    };

    // Fetch orders on load & refresh
    const handleCashierApprove = async (orderId) => {
        try {
            await api.put(`/orders/${orderId}/cashier-approve`);
            toast.success('Order approved and sent to Kitchen!');
            fetchOrders();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to approve order');
        }
    };

    const handleCashierReject = async (orderId) => {
        const reason = window.prompt('Enter rejection reason (optional):', 'Items unavailable / Kitchen busy');
        if (reason === null) return;
        try {
            await api.put(`/orders/${orderId}/cashier-reject`, { reason });
            toast.success('Order rejected and customer notified');
            fetchOrders();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to reject order');
        }
    };

    const handleVerifyPickupOtp = async (orderId) => {
        if (!verifyCode.trim()) {
            toast.error('Please enter the 4-digit Pickup OTP provided by the delivery partner.');
            return;
        }
        try {
            await api.post(`/orders/${orderId}/verify-pickup-otp`, { otp: verifyCode.trim() });
            toast.success('Pickup OTP verified! Food handed over — Order is Out for Delivery.');
            setVerifyCode('');
            fetchOrders();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Invalid Pickup OTP');
        }
    };

    const fetchOrders = async () => {
        try {
            const { data } = await api.get('/orders');
            if (Array.isArray(data)) {
                const READY_TO_BILL_STATUSES = ['Served', 'Billing Requested', 'Delivered', 'Ready', 'Ready for Pickup', 'Picked Up', 'Ready for Dispatch', 'Out for Delivery', 'Billing'];
                const ALL_BILLABLE_STATUSES = [...READY_TO_BILL_STATUSES, 'Preparing', 'Pending', 'Accepted'];
                const pendingOrders = data
                    .filter(o => !isSelfOrder(o) && !['Completed', 'Cancelled', 'Refunded'].includes(o.status) && ALL_BILLABLE_STATUSES.includes(o.status))
                    .sort((a, b) => {
                        const aReady = READY_TO_BILL_STATUSES.includes(a.status) ? 0 : 1;
                        const bReady = READY_TO_BILL_STATUSES.includes(b.status) ? 0 : 1;
                        return aReady - bReady;
                    });
                const pickupOrders = data.filter(o => isSelfOrder(o) && !['Completed', 'Cancelled', 'Refunded'].includes(o.status));
                const paidOrders = data.filter(o => o.status === 'Completed');

                setQueue(pendingOrders);
                setSelfPickupQueue(pickupOrders);
                setHistory(paidOrders);

                // Auto-select active bill so right console is always informative and never blank
                setActiveBill(prev => {
                    if (prev) {
                        const found = data.find(o => o._id === prev._id);
                        if (found) return found;
                    }
                    if (activeTab === 'Pending') return pendingOrders[0] || null;
                    if (activeTab === 'Self-Pickup') return pickupOrders[0] || null;
                    if (activeTab === 'Paid') return paidOrders[0] || null;
                    return null;
                });
            }
        } catch (error) {
            console.error('Failed to fetch orders', error);
        }
    };

    useEffect(() => {
        fetchOrders();
        const interval = setInterval(fetchOrders, 20000);

        const cleanupWS = createReconnectingWebSocket({
            apiUrl: getApiUrl(),
            buildRegistrationPayload: () => ({
                type: 'register',
                role: 'cashier',
                ...(restaurant?._id ? { restaurantId: restaurant._id } : {})
            }),
            onMessage: (msg) => {
                if (['new_order', 'order_updated', 'new_notification', 'order_status_updated'].includes(msg.type)) {
                    fetchOrders();

                            const orderData = msg.data?.orderData || msg.data;
                            if (msg.type === 'new_order' && orderData && orderData._id) {
                                if (!seenPrintedOrdersRef.current.has(orderData._id)) {
                                    seenPrintedOrdersRef.current.add(orderData._id);

                                    // Ensure restaurant context is passed if missing
                                    if (!orderData.restaurantId && restaurant) {
                                        orderData.restaurantId = restaurant;
                                    }

                                    const isKotMode = orderData.kitchenMode === 'KOT_ONLY' || 
                                                      restaurant?.kitchenMode === 'KOT_ONLY' || 
                                                      restaurant?.restaurantConfig?.orderKitchen?.kitchenMode === 'KOT_ONLY' ||
                                                      restaurant?.restaurantConfig?.orderKitchen?.kdsEnabled === false ||
                                                      orderData.isKotEnabled === true ||
                                                      orderData.orderWorkflow === 'KOT';

                                    // Cashier Side: Auto-print Cashier Bill if auto-print bill is ON (Kitchen KOT is handled strictly on kitchen side)
                                    if (autoPrintBillEnabled) {
                                        autoPrintCashierBill(orderData);
                                    }
                                }
                            }

                            if (msg.type === 'order_status_updated' || msg.type === 'new_notification') {
                                const status = orderData?.status;
                                if (status === 'Picked Up' || status === 'Ready for Pickup') {
                                    const ticketNum = orderData?._id ? String(orderData._id).substring(String(orderData._id).length - 5).toUpperCase() : 'ALERT';
                                    
                                    if (readySoundEnabled) {
                                        try {
                                            const AudioCtx = window.AudioContext || window.webkitAudioContext;
                                            if (!audioCtxRef.current && AudioCtx) {
                                                audioCtxRef.current = new AudioCtx();
                                            }
                                            const audioCtx = audioCtxRef.current;
                                            if (audioCtx) {
                                                if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
                                                const osc = audioCtx.createOscillator();
                                                const gain = audioCtx.createGain();
                                                osc.type = 'sine';
                                                osc.frequency.setValueAtTime(880, audioCtx.currentTime);
                                                osc.frequency.exponentialRampToValueAtTime(440, audioCtx.currentTime + 0.4);
                                                gain.gain.setValueAtTime(0.5, audioCtx.currentTime);
                                                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.4);
                                                osc.connect(gain);
                                                gain.connect(audioCtx.destination);
                                                osc.start();
                                                osc.stop(audioCtx.currentTime + 0.4);
                                            }
                                        } catch (e) {}
                                    }

                                    setActiveTab('Self-Pickup');
                                    toast.success(`📦 SELF-PICKUP QUEUE: Order #${ticketNum} arrived at Cashier counter!`, {
                                        id: `cashier-pickup-${orderData?._id || Date.now()}`,
                                        duration: 8000,
                                        position: 'top-right'
                                    });
                                }
                            }
                        }
            }
        });

        return () => {
            clearInterval(interval);
            cleanupWS();
            if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
                audioCtxRef.current.close().catch(() => {});
                audioCtxRef.current = null;
            }
        };
    }, [api, restaurant?._id]);

    // Pathname check to dynamically switch states on sidebar clicks
    useEffect(() => {
        const path = location.pathname;
        if (path.includes('/cashier/history') || path.includes('/cashier/refunds') || path.includes('/cashier/summary')) {
            setActiveTab('Paid');
        } else {
            setActiveTab('Pending');
        }

        if (path.includes('/cashier/split')) {
            setIsSplit(true);
        } else {
            setIsSplit(false);
        }

        if (path.includes('/cashier/merge')) {
            setIsMerging(true);
        } else {
            setIsMerging(false);
        }
    }, [location.pathname]);

    // Calculate subtotal, discount, tax, delivery fee, tip, totals
    const billItems = activeBill && Array.isArray(activeBill.orderItems) ? activeBill.orderItems : [];
    const subtotal = billItems.reduce((acc, item) => {
        const q = Number(item.qty || item.quantity || 1);
        const p = Number(item.price || 0);
        return acc + (q * p);
    }, 0);

    const existingDiscount = Number(activeBill?.discountAmount || activeBill?.discount || 0);
    const manualDiscount = Math.round(subtotal * ((Number(discount) || 0) / 100) * 100) / 100;
    const discountAmount = Number(discount) > 0 ? manualDiscount : existingDiscount;
    const deliveryCharge = Number(activeBill?.deliveryCharge || 0);
    const packagingFee = Number(activeBill?.packagingFee || 0);
    const tipAmount = Number(activeBill?.tipAmount || 0);

    const baseTaxRate = restaurant?.taxRate ? Number(restaurant.taxRate) / 100 : (activeBill?.taxPrice && subtotal > 0 ? Number(activeBill.taxPrice) / subtotal : 0.05);
    const taxAmount = Number(discount) > 0 
        ? Math.round(Math.max(0, subtotal - discountAmount) * baseTaxRate * 100) / 100
        : (activeBill?.taxPrice !== undefined ? Number(activeBill.taxPrice) : Math.round(subtotal * 0.05 * 100) / 100);

    const computedTotal = Math.max(0, Math.round((subtotal - discountAmount + taxAmount + deliveryCharge + packagingFee + tipAmount) * 100) / 100);
    const total = (Number(discount) === 0 && activeBill?.totalPrice != null)
        ? Number(activeBill.totalPrice)
        : computedTotal;

    // Settle payment action
    const handleSelectBill = (bill) => {
        setActiveBill(bill);
        setDiscount(0);
        setPaymentMethod('Card');
        setIsSplit(false);
        setSplitParts(1);
        setSettled(false);
    };

    // Helper to render each high-visibility bill card in the left queue
    const renderBillCard = (bill) => {
        const isSelected = activeBill?._id === bill._id;
        const hasTable = bill.tableNumber && bill.tableNumber !== 'Any' && bill.tableNumber !== 'Takeout';
        const tableTitle = hasTable 
            ? (bill.tableNumber.startsWith('Table') ? bill.tableNumber : `Table ${bill.tableNumber}`) 
            : (isSelfOrder(bill) ? '📦 Self-Pickup Counter' : (bill.orderType === 'Delivery' ? '🛵 Home Delivery' : (bill.orderType || 'Counter')));

        const displayKot = (bill.kotNumbers && bill.kotNumbers.length > 0)
            ? bill.kotNumbers.join(', ')
            : `KOT-${bill._id.substring(bill._id.length - 4).toUpperCase()}`;

        const getStatusBadge = (status) => {
            switch (status) {
                case 'Ready':
                case 'Ready for Pickup':
                    return 'bg-emerald-600 text-white font-black animate-pulse shadow-xs';
                case 'Preparing':
                case 'In Kitchen':
                    return 'bg-blue-600 text-white font-extrabold shadow-xs';
                case 'Served':
                    return 'bg-purple-600 text-white font-extrabold shadow-xs';
                case 'Billing Requested':
                case 'Billing':
                    return 'bg-rose-600 text-white font-black shadow-xs';
                case 'Completed':
                case 'Paid':
                    return 'bg-slate-700 text-white font-bold';
                default: // Pending / Placed
                    return 'bg-amber-500 text-slate-950 font-black shadow-xs';
            }
        };

        const itemCount = bill.orderItems?.reduce((sum, it) => sum + (it.qty || 1), 0) || bill.orderItems?.length || 0;
        const itemsPreview = bill.orderItems?.map(it => `${it.qty}× ${it.name}`).slice(0, 2).join(', ');
        const moreCount = (bill.orderItems?.length || 0) > 2 ? ` +${bill.orderItems.length - 2} more` : '';
        const timeFormatted = bill.createdAt 
            ? new Date(bill.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : '';

        return (
            <button
                key={bill._id}
                type="button"
                onClick={() => handleSelectBill(bill)}
                className={`w-full items-stretch text-left p-3.5 sm:p-4 rounded-2xl border-2 transition-all flex flex-col gap-2.5 cursor-pointer ${
                    isSelected
                    ? 'border-emerald-500 bg-emerald-50/90 dark:bg-emerald-950/40 shadow-md ring-2 ring-emerald-500/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-400 hover:shadow-md'
                }`}
            >
                {/* Top Row: Table Name & Status Badge */}
                <div className="w-full flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                            {tableTitle}
                        </span>
                        {bill.serviceType === 'Self Dine-In (KFC Style)' && (
                            <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                                Self Dine-In
                            </span>
                        )}
                    </div>
                    <span className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wide shrink-0 whitespace-nowrap ${getStatusBadge(bill.status)}`}>
                        {bill.status || 'Pending'}
                    </span>
                </div>

                {/* Second Row: KOT Tag & Order Ref & Customer */}
                <div className="w-full flex items-center justify-between text-xs gap-1.5 flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-black text-[11px] bg-slate-900 dark:bg-slate-800 text-white border border-transparent dark:border-slate-700 px-2 py-0.5 rounded-lg shadow-xs flex items-center gap-1 whitespace-nowrap">
                            <span>🎟️</span>
                            <span>{displayKot}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 font-bold whitespace-nowrap">
                            #{bill._id.substring(bill._id.length - 6).toUpperCase()}
                        </span>
                    </div>
                    {bill.customerName && (
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 truncate max-w-[130px]">
                            👤 {bill.customerName}
                        </span>
                    )}
                </div>

                {/* Items Summary Snippet */}
                {bill.orderItems && bill.orderItems.length > 0 && (
                    <div className="w-full text-[11px] text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-950/70 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 truncate">
                        <span className="font-black text-slate-900 dark:text-white">{itemCount} items: </span>
                        <span>{itemsPreview}{moreCount}</span>
                    </div>
                )}

                {/* Delivery Pickup OTP Badge */}
                {bill.orderType === 'Delivery' && bill.pickupOtp && !bill.pickupOtpVerified && (
                    <div className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[11px]">
                        <span className="font-bold text-indigo-800 dark:text-indigo-300">🔐 Delivery Pickup OTP</span>
                        <span className="font-mono font-black text-indigo-700 dark:text-indigo-200 tracking-widest bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-700">
                            {bill.pickupOtp}
                        </span>
                    </div>
                )}

                {/* Bottom Row: Grand Total & Time */}
                <div className="w-full flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-baseline gap-1.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total:</span>
                        <span className="text-base sm:text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">
                            ₹{(bill.totalPrice || 0).toFixed(2)}
                        </span>
                    </div>
                    {timeFormatted && (
                        <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1 whitespace-nowrap">
                            <Clock size={12} /> {timeFormatted}
                        </span>
                    )}
                </div>
            </button>
        );
    };

    const handleSettle = async () => {
        if (!activeBill) return;
        setSettled(true);
        try {
            const finalMethod = isSplit ? `Split (${splitParts} parts)` : paymentMethod;
            await api.put(`/orders/${activeBill._id}/pay`, {
                paymentMethod: finalMethod,
                taxPrice: taxAmount,
                totalPrice: total,
                discountAmount: discountAmount
            });
            await api.put(`/orders/${activeBill._id}/status`, { status: 'Completed' });
            
            const settledReceipt = {
                ...activeBill,
                paymentMethod: finalMethod,
                taxPrice: taxAmount,
                discountAmount: discountAmount,
                deliveryCharge: deliveryCharge,
                tipAmount: tipAmount,
                totalPrice: total,
                isPaid: true,
                paidAt: new Date()
            };

            handlePrintReceipt(settledReceipt);

            toast.success('Payment successfully processed and bill settled!');
            setTimeout(() => {
                setActiveBill(null);
                setSettled(false);
                fetchOrders();
            }, 2000);
        } catch (error) {
            console.error('Failed to settle bill', error);
            setSettled(false);
            toast.error('Payment failed');
        }
    };

    // Self-pickup counter completion
    const handleCompletePickup = async () => {
        if (!activeBill) return;
        setSettled(true);
        try {
            const finalMethod = activeBill.isPaid ? (activeBill.paymentMethod || 'Online') : paymentMethod;
            if (!activeBill.isPaid) {
                await api.put(`/orders/${activeBill._id}/pay`, {
                    paymentMethod: finalMethod,
                    taxPrice: taxAmount,
                    totalPrice: total,
                    discountAmount: discountAmount
                });
            }
            
            await api.put(`/orders/${activeBill._id}/status`, { status: 'Completed' });

            const settledReceipt = {
                ...activeBill,
                paymentMethod: finalMethod,
                taxPrice: taxAmount,
                discountAmount: discountAmount,
                deliveryCharge: deliveryCharge,
                tipAmount: tipAmount,
                totalPrice: total,
                isPaid: true,
                paidAt: new Date()
            };

            handlePrintReceipt(settledReceipt);

            toast.success('Order completed and handed over.');
            setTimeout(() => {
                setActiveBill(null);
                setSettled(false);
                fetchOrders();
            }, 2000);
        } catch (error) {
            console.error('Failed to complete pickup', error);
            setSettled(false);
            toast.error('Failed to complete handover');
        }
    };

    // Merge active bill with another
    const handleMergeBill = async () => {
        if (!activeBill || !mergeTargetId) return;
        try {
            const res = await api.post(`/orders/merge`, {
                sourceOrderId: activeBill._id,
                targetOrderId: mergeTargetId
            });
            toast.success('Bills merged successfully');
            setIsMerging(false);
            setActiveBill(null);
            fetchOrders();
        } catch (error) {
            console.error('Failed to merge bills', error);
            toast.error(error.response?.data?.message || 'Merge failed. Please verify orders.');
        }
    };


    // Print KOT Ticket Modal Trigger
    const handlePrintKOT = async (bill) => {
        if (!bill) return;
        try {
            const res = await api.get(`/kot?orderId=${bill._id}`).catch(() => null);
            if (res && res.data && res.data.length > 0) {
                setPrintModalKOT(res.data[0]);
                return;
            }
        } catch (e) {}

        const kotNum = bill.kotNumbers?.[0] || `KOT-${bill._id.substring(bill._id.length - 4).toUpperCase()}`;
        setPrintModalKOT({
            _id: bill._id,
            kotNumber: kotNum,
            orderId: bill._id,
            orderNumber: `#${bill._id.substring(bill._id.length - 5).toUpperCase()}`,
            tableNumber: bill.tableNumber || (bill.orderType === 'Delivery' ? 'Delivery' : 'Counter'),
            orderType: bill.orderType || 'Dine In',
            serviceType: bill.serviceType,
            customerName: bill.customerName,
            kitchenStation: 'Main Kitchen',
            items: (bill.orderItems || []).map(i => ({
                name: i.name,
                qty: i.qty || i.quantity || 1,
                price: i.price || 0,
                notes: i.notes || ''
            })),
            totalPrice: bill.totalPrice || 0,
            notes: bill.notes,
            createdAt: bill.createdAt || new Date().toISOString()
        });
    };

    // Refund a previously paid transaction
    const handleRefund = async (id) => {
        try {
            await api.put(`/orders/${id}/refund`);
            toast.success('Refund processed successfully');
            setActiveBill(null);
            fetchOrders();
        } catch (error) {
            console.error('Failed to process refund', error);
            toast.error('Refund failed');
        }
    };

    const toggleAutoPrintBill = () => {
        setAutoPrintBillEnabled(prev => {
            const next = !prev;
            localStorage.setItem('resto_cashier_autoprint', String(next));
            return next;
        });
        const next = !autoPrintBillEnabled;
        toast.success(next ? 'Cashier Bill auto-print enabled' : 'Cashier Bill auto-print disabled', {
            id: 'cashier-autoprint-bill-toggle'
        });
    };

    const toggleAutoPrintKOT = () => {
        setAutoPrintKOTEnabled(prev => {
            const next = !prev;
            localStorage.setItem('resto_cashier_kot_autoprint', String(next));
            return next;
        });
        const next = !autoPrintKOTEnabled;
        toast.success(next ? 'Kitchen KOT auto-print enabled' : 'Kitchen KOT auto-print disabled', {
            id: 'cashier-autoprint-kot-toggle'
        });
    };

    const handlePaperWidthChange = (width) => {
        setPaperWidth(width);
        localStorage.setItem('resto_cashier_paper_width', width);
    };

    // Auto-Print Kitchen KOT Slip via hidden iframe for kitchen side
    const autoPrintKitchenKOT = (orderData) => {
        if (!orderData) return;
        const ticketNum = orderData._id ? String(orderData._id).slice(-5).toUpperCase() : 'NEW';
        const kotNum = orderData.kotNumbers?.[0] || orderData.kots?.[0]?.kotNumber || `KOT-${ticketNum}`;

        toast.success(`👨‍🍳 [Kitchen Side] Auto-Printed KOT ${kotNum}${orderData.tableNumber ? ` (Table ${orderData.tableNumber})` : ''}`, {
            id: `cashier-kot-autoprint-${orderData._id}`,
            duration: 6000,
            icon: '👨‍🍳'
        });

        const html = generateThermalKOTHtml(orderData, restaurant, { paperWidth });
        printKOTViaIframe(html);
    };

    // Auto-Print Cashier Bill via hidden iframe to bypass popup blockers
    const autoPrintCashierBill = (receipt) => {
        if (!receipt) return;
        if (soundEnabled) {
            try {
                const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = 'triangle';
                osc.frequency.setValueAtTime(587.33, audioCtx.currentTime);
                osc.frequency.setValueAtTime(880, audioCtx.currentTime + 0.15);
                gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.35);
                osc.connect(gain);
                gain.connect(audioCtx.destination);
                osc.start();
                osc.stop(audioCtx.currentTime + 0.35);
            } catch (e) {}
        }

        const ticketNum = receipt._id ? String(receipt._id).slice(-5).toUpperCase() : 'NEW';
        toast.success(`🧾 [Cashier Side] Auto-Printed Bill Receipt for Order #${ticketNum}${receipt.tableNumber ? ` (Table ${receipt.tableNumber})` : ''}`, {
            id: `cashier-autoprint-${receipt._id}`,
            duration: 6000,
            icon: '🧾'
        });

        // Generate verified thermal receipt HTML and trigger silent print via iframe
        const html = generateThermalReceiptHtml(receipt, restaurant, { paperWidth });
        printReceiptViaIframe(html);
    };

    // Invoice generator (print receipt window)
    const handlePrintReceipt = (receipt) => {
        if (!receipt) return;
        const html = generateThermalReceiptHtml(receipt, restaurant, { paperWidth });
        printReceiptViaWindow(html);
    };

    // Direct manual thermal KOT print
    const handlePrintDirectKOT = (orderData) => {
        if (!orderData) return;
        const html = generateThermalKOTHtml(orderData, restaurant, { paperWidth });
        printKOTViaWindow(html);
    };

    // Print Both (Kitchen KOT + Cashier Bill)
    const handlePrintBoth = (orderData) => {
        if (!orderData) return;
        const kotHtml = generateThermalKOTHtml(orderData, restaurant, { paperWidth });
        const billHtml = generateThermalReceiptHtml(orderData, restaurant, { paperWidth });
        printKOTViaIframe(kotHtml);
        printReceiptViaIframe(billHtml);
        toast.success(`Queued both Kitchen KOT and Cashier Bill for Order #${String(orderData._id).slice(-5).toUpperCase()}!`);
    };

    // Calculate Cash summaries for the daily drawer
    const cashSummary = history.reduce((acc, curr) => {
        const amt = curr.totalPrice || 0;
        const method = curr.paymentMethod || 'Online';
        if (method.includes('Cash')) acc.cash += amt;
        else if (method.includes('Card')) acc.card += amt;
        else if (method.includes('UPI')) acc.upi += amt;
        else acc.online += amt;
        acc.total += amt;
        return acc;
    }, { cash: 0, card: 0, upi: 0, online: 0, total: 0 });

    const path = location.pathname;
    let currentView = 'billing';
    if (path.includes('/cashier/invoices')) currentView = 'invoices';
    else if (path.includes('/cashier/split')) currentView = 'split';
    else if (path.includes('/cashier/merge')) currentView = 'merge';
    else if (path.includes('/cashier/discounts')) currentView = 'discounts';
    else if (path.includes('/cashier/collection')) currentView = 'collection';
    else if (path.includes('/cashier/refunds')) currentView = 'refunds';
    else if (path.includes('/cashier/summary')) currentView = 'summary';
    else if (path.includes('/cashier/history')) currentView = 'history';
    else if (path.includes('/cashier/settings')) currentView = 'settings';

    if (currentView === 'settings') {
        return (
            <div className="w-full max-w-[1400px] mx-auto space-y-6 pb-16 animate-in fade-in duration-300">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">POS & Terminal Settings</h2>
                        <p className="text-gray-500 dark:text-slate-400 mt-1 text-sm">Configure receipt printing, automatic KOT routing, sound notifications, and display preferences.</p>
                    </div>
                    <Link
                        to="/cashier"
                        className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-200 font-bold text-xs rounded-xl border border-gray-200 dark:border-slate-700 shadow-xs transition-all w-fit cursor-pointer"
                    >
                        <span>← Back to POS Billing</span>
                    </Link>
                </div>
                <CashierSettingsModal
                    isOpen={true}
                    isPageMode={true}
                    onClose={() => navigate('/cashier')}
                    paperWidth={paperWidth}
                    onPaperWidthChange={handlePaperWidthChange}
                    autoPrintBillEnabled={autoPrintBillEnabled}
                    toggleAutoPrintBill={toggleAutoPrintBill}
                    autoPrintKOTEnabled={autoPrintKOTEnabled}
                    toggleAutoPrintKOT={toggleAutoPrintKOT}
                    soundEnabled={soundEnabled}
                    setSoundEnabled={setSoundEnabled}
                    readySoundEnabled={readySoundEnabled}
                    setReadySoundEnabled={setReadySoundEnabled}
                    restaurant={restaurant}
                />
            </div>
        );
    }

    if (currentView === 'split') {
        return (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Split Bill Workspace</h2>
                    <p className="text-gray-500 mt-1">Configure and divide active dine-in table bills among guests.</p>
                </div>

                {!activeBill ? (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div className="md:col-span-3 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-4">
                            <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Select Active Table to Split</h3>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                {queue.map(bill => (
                                    <button
                                        key={bill._id}
                                        onClick={() => { setActiveBill(bill); setSplitParts(2); }}
                                        className="p-5 rounded-2xl border-2 border-gray-100 dark:border-slate-800 hover:border-purple-500 bg-white dark:bg-slate-900 transition-all text-left space-y-2 group hover:scale-[1.02]"
                                    >
                                        <p className="font-bold text-gray-950 dark:text-white group-hover:text-purple-600">Table {bill.tableNumber || 'Any'}</p>
                                        <p className="text-[10px] text-gray-400 font-mono">#{bill._id.substring(bill._id.length - 6).toUpperCase()}</p>
                                        <p className="text-sm font-black text-green-700 dark:text-green-400 mt-2">₹{Number(bill.totalPrice || 0).toFixed(2)}</p>
                                    </button>
                                ))}
                                {queue.length === 0 && (
                                    <div className="col-span-full py-8 text-center text-gray-400 font-semibold">No active dine-in bills to split.</div>
                                )}
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-4">
                            <div className="flex justify-between items-center pb-4 border-b dark:border-slate-800">
                                <h3 className="font-black text-gray-900 dark:text-white font-sans text-base">Table {activeBill.tableNumber || 'Any'} Items</h3>
                                <button onClick={() => setActiveBill(null)} className="text-xs text-purple-600 font-bold hover:underline">← Back to Tables</button>
                            </div>
                            <div className="divide-y divide-gray-100 dark:divide-slate-800 text-xs">
                                {(activeBill.orderItems || []).map((item, idx) => (
                                    <div key={idx} className="py-3 flex justify-between text-gray-900 dark:text-gray-300">
                                        <span className="font-semibold">{item.qty || 1}x {item.name}</span>
                                        <span className="font-extrabold">₹{(Number(item.price || 0) * Number(item.qty || 1)).toFixed(2)}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="border-t dark:border-slate-800 pt-4 flex justify-between font-bold text-sm">
                                <span className="text-gray-800 dark:text-white font-sans">Grand Total</span>
                                <span className="text-green-700 dark:text-green-400">₹{Number(activeBill.totalPrice || 0).toFixed(2)}</span>
                            </div>
                        </div>

                        <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-6">
                            <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Configure Split</h3>
                            
                            <div className="space-y-2 min-w-0 pr-1.5 flex-1">
                                <label className="text-xs text-gray-400 font-bold block">Number of Split Parts</label>
                                <div className="flex items-center gap-3">
                                    <button type="button" onClick={() => setSplitParts(Math.max(1, splitParts - 1))} className="w-10 h-10 border dark:border-slate-700 rounded-xl bg-gray-50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold flex items-center justify-center">-</button>
                                    <span className="font-black text-lg text-gray-900 dark:text-white">{splitParts}</span>
                                    <button type="button" onClick={() => setSplitParts(splitParts + 1)} className="w-10 h-10 border dark:border-slate-700 rounded-xl bg-gray-50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold flex items-center justify-center">+</button>
                                </div>
                            </div>

                            <div className="p-4 bg-purple-50 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900/50 rounded-xl space-y-1">
                                <p className="text-[10px] text-purple-600 dark:text-purple-400 uppercase font-black">Amount per Person</p>
                                <p className="text-2xl font-black text-purple-950 dark:text-purple-100">₹{(Number(activeBill.totalPrice || 0) / Math.max(1, splitParts || 1)).toFixed(2)}</p>
                            </div>

                            <button
                                onClick={handleSettle}
                                className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3.5 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 text-xs"
                            >
                                Settle Split Payment
                            </button>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    if (currentView === 'merge') {
        const sourceBill = activeBill;
        const targetBill = queue.find(q => q._id === mergeTargetId);
        
        return (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Merge Bills & Tables</h2>
                    <p className="text-gray-500 mt-1">Combine two active table bills into a single invoice.</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-6">
                        <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Select Tables to Merge</h3>
                        
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2 min-w-0 pr-1.5 flex-1">
                                <label className="text-xs text-gray-400 font-bold block">Source Table (Bill to merge from)</label>
                                <select 
                                    value={activeBill?._id || ''} 
                                    onChange={(e) => setActiveBill(queue.find(q => q._id === e.target.value) || null)}
                                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white font-semibold focus:outline-none"
                                >
                                    <option value="">Select Table</option>
                                    {queue.map(q => (
                                        <option key={q._id} value={q._id}>Table {q.tableNumber || 'Any'} (₹{Number(q.totalPrice || 0).toFixed(2)})</option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-2 min-w-0 pr-1.5 flex-1">
                                <label className="text-xs text-gray-400 font-bold block">Target Table (Bill to merge into)</label>
                                <select 
                                    value={mergeTargetId} 
                                    onChange={(e) => setMergeTargetId(e.target.value)}
                                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white font-semibold focus:outline-none"
                                >
                                    <option value="">Select Table</option>
                                    {queue.filter(q => q._id !== activeBill?._id).map(q => (
                                        <option key={q._id} value={q._id}>Table {q.tableNumber || 'Any'} (₹{Number(q.totalPrice || 0).toFixed(2)})</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {sourceBill && targetBill && (
                            <div className="p-4 bg-orange-50/50 dark:bg-orange-950/10 border border-orange-200 dark:border-orange-900/50 rounded-xl space-y-4 text-xs">
                                <h4 className="font-bold text-orange-800 dark:text-orange-300">Merge Preview Summary</h4>
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-1 min-w-0 pr-1.5 flex-1">
                                        <p className="font-bold text-gray-400">Source Table {sourceBill.tableNumber}</p>
                                        <p className="font-black text-gray-900 dark:text-white">₹{Number(sourceBill.totalPrice || 0).toFixed(2)}</p>
                                    </div>
                                    <div className="space-y-1 min-w-0 pr-1.5 flex-1">
                                        <p className="font-bold text-gray-400">Target Table {targetBill.tableNumber}</p>
                                        <p className="font-black text-gray-900 dark:text-white">₹{Number(targetBill.totalPrice || 0).toFixed(2)}</p>
                                    </div>
                                </div>
                                <div className="border-t border-orange-200/50 dark:border-orange-900/40 pt-3 flex justify-between font-bold text-sm">
                                    <span>Combined Total Invoice</span>
                                    <span className="text-green-700 dark:text-green-400">₹{(Number(sourceBill.totalPrice || 0) + Number(targetBill.totalPrice || 0)).toFixed(2)}</span>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-4">
                        <div className="space-y-3 min-w-0 pr-1.5 flex-1">
                            <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Confirm Merge</h3>
                            <p className="text-xs text-gray-400 leading-relaxed">Merging combines all items from the Source table into the Target table. The Source table will then be freed up.</p>
                        </div>
                        <button
                            onClick={handleMergeBill}
                            disabled={!activeBill || !mergeTargetId}
                            className="w-full bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-600 hover:to-red-700 text-white font-bold py-3.5 rounded-xl transition-all shadow-md disabled:opacity-50 text-xs"
                        >
                            Merge Tables
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (currentView === 'discounts') {
        return (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Discount & Promotion Center</h2>
                    <p className="text-gray-500 mt-1">Apply percentage deductions or promotional discounts to active table invoices.</p>
                </div>

                {!activeBill ? (
                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-4">
                        <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Select Active Table to Apply Discount</h3>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                            {queue.map(bill => (
                                <button
                                    key={bill._id}
                                    onClick={() => { setActiveBill(bill); setDiscount(10); }}
                                    className="p-5 rounded-2xl border-2 border-gray-100 dark:border-slate-800 hover:border-purple-500 bg-white dark:bg-slate-900 transition-all text-left space-y-2 group hover:scale-[1.02]"
                                >
                                    <p className="font-bold text-gray-950 dark:text-white group-hover:text-purple-600">Table {bill.tableNumber || 'Any'}</p>
                                    <p className="text-xs text-gray-400 font-bold">Subtotal: ₹{Number(bill.totalPrice || 0).toFixed(2)}</p>
                                </button>
                            ))}
                            {queue.length === 0 && (
                                <div className="col-span-full py-8 text-center text-gray-400 font-semibold">No active dine-in bills to discount.</div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-6">
                            <div className="flex justify-between items-center pb-4 border-b dark:border-slate-800">
                                <h3 className="font-black text-gray-900 dark:text-white text-base">Discount Calculator</h3>
                                <button onClick={() => setActiveBill(null)} className="text-xs text-purple-600 font-bold hover:underline">← Back to Tables</button>
                            </div>
                            
                            <div className="space-y-4 min-w-0 pr-1.5 flex-1">
                                <label className="text-xs text-gray-400 font-bold block">Select Discount Percentage</label>
                                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                                    {[5, 10, 15, 20, 25, 30].map(p => (
                                        <button
                                            key={p}
                                            type="button"
                                            onClick={() => setDiscount(p)}
                                            className={`py-3.5 rounded-xl border text-xs font-bold text-center transition-all ${
                                                discount === p
                                                ? 'bg-purple-600 border-purple-700 text-white shadow-sm'
                                                : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100'
                                            }`}
                                        >
                                            {p}% OFF
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="p-4 bg-purple-50 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900/50 rounded-xl text-xs space-y-2">
                                <div className="flex justify-between"><span>Subtotal:</span><span>₹{subtotal.toFixed(2)}</span></div>
                                <div className="flex justify-between text-red-500 font-bold"><span>Discount Amount ({discount}%):</span><span>-₹{discountAmount.toFixed(2)}</span></div>
                                <div className="flex justify-between"><span>Goods Tax (5%):</span><span>₹{taxAmount.toFixed(2)}</span></div>
                                <div className="border-t border-purple-200/50 dark:border-purple-900/30 pt-2 flex justify-between font-bold text-sm">
                                    <span>Updated Total Amount:</span>
                                    <span>₹{total.toFixed(2)}</span>
                                </div>
                            </div>
                        </div>

                        <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-4">
                            <div className="space-y-3 min-w-0 pr-1.5 flex-1">
                                <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Apply and Settle</h3>
                                <p className="text-xs text-gray-400 leading-relaxed">Applying a discount updates the invoice grand total before settling the payment.</p>
                            </div>
                            <button
                                onClick={handleSettle}
                                className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3.5 rounded-xl transition-all shadow-md text-xs"
                            >
                                Apply Discount & Settle Payment
                            </button>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    if (currentView === 'collection') {
        return (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Payment Collection Console</h2>
                    <p className="text-gray-500 mt-1">Select table invoices and record customer payments via physical or digital channels.</p>
                </div>

                {!activeBill ? (
                    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-4">
                        <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Unsettled Table Invoices</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {queue.map(bill => (
                                <div
                                    key={bill._id}
                                    className="p-5 rounded-2xl border border-gray-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex justify-between items-center shadow-sm"
                                >
                                    <div>
                                        <p className="font-bold text-gray-950 dark:text-white">Table {bill.tableNumber || 'Any'}</p>
                                        <p className="text-sm font-black text-green-700 dark:text-green-400 mt-1">₹{Number(bill.totalPrice || 0).toFixed(2)}</p>
                                    </div>
                                    <button
                                        onClick={() => { setActiveBill(bill); setPaymentMethod('Card'); }}
                                        className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white font-bold text-xs rounded-xl shadow-sm transition-all"
                                    >
                                        Collect Payment
                                    </button>
                                </div>
                            ))}
                            {queue.length === 0 && (
                                <div className="col-span-full py-8 text-center text-gray-400 font-semibold">All active table invoices have been settled.</div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-6">
                            <div className="flex justify-between items-center pb-4 border-b dark:border-slate-800">
                                <h3 className="font-black text-gray-900 dark:text-white text-base">Collect Payment: Table {activeBill.tableNumber || 'Any'}</h3>
                                <button onClick={() => setActiveBill(null)} className="text-xs text-purple-600 font-bold hover:underline">← Back to Console</button>
                            </div>
                            
                            <div className="space-y-4 min-w-0 pr-1.5 flex-1">
                                <label className="text-xs text-gray-400 font-bold block">Payment Channel</label>
                                <div className="grid grid-cols-3 gap-3">
                                    {[
                                        { id: 'Card', label: 'Credit/Debit Card', icon: <CreditCard size={18} /> },
                                        { id: 'Cash', label: 'Physical Cash', icon: <Banknote size={18} /> },
                                        { id: 'UPI', label: 'UPI / QR Code', icon: <QrCode size={18} /> }
                                    ].map(m => (
                                        <button
                                            key={m.id}
                                            type="button"
                                            onClick={() => setPaymentMethod(m.id)}
                                            className={`p-5 rounded-2xl border-2 flex flex-col items-center justify-center gap-2 transition-all ${
                                                paymentMethod === m.id
                                                ? 'border-green-500 bg-green-50 dark:bg-green-950/20 text-green-700 dark:text-green-400 font-bold'
                                                : 'border-gray-100 dark:border-slate-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50'
                                            }`}
                                        >
                                            {m.icon}
                                            <span className="text-xs">{m.label}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="p-4 bg-gray-50 dark:bg-slate-800/50 rounded-xl space-y-2 text-xs">
                                <div className="flex justify-between"><span>Dine-in Order Subtotal:</span><span>₹{subtotal.toFixed(2)}</span></div>
                                <div className="flex justify-between"><span>Goods & Services Tax (5%):</span><span>₹{taxAmount.toFixed(2)}</span></div>
                                <div className="border-t border-gray-200 dark:border-slate-700 pt-2 flex justify-between font-bold text-sm">
                                    <span>Total Payment Due:</span>
                                    <span className="text-green-700 dark:text-green-400">₹{total.toFixed(2)}</span>
                                </div>
                            </div>
                        </div>

                        <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-4">
                            <div className="space-y-3 min-w-0 pr-1.5 flex-1">
                                <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Finalize Transaction</h3>
                                <p className="text-xs text-gray-400 leading-relaxed">Ensure payment has been successfully authorized at the card reader or that physical cash is correctly counted before recording register settlement.</p>
                            </div>
                            <button
                                onClick={handleSettle}
                                className="w-full bg-green-600 hover:bg-green-700 text-white font-bold py-3.5 rounded-xl transition-all shadow-md text-xs"
                            >
                                Confirm Payment Settled
                            </button>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    if (currentView === 'summary') {
        return (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Shift Sales & Cash Summary</h2>
                    <p className="text-gray-500 mt-1">Real-time breakdown of cash register collections and payment transactions for this shift.</p>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    {[
                        { label: 'Total Shift Revenue', value: `₹${cashSummary.total.toFixed(2)}`, desc: 'All payment channels combined', color: 'text-purple-600 dark:text-purple-400' },
                        { label: 'Cash Collection', value: `₹${cashSummary.cash.toFixed(2)}`, desc: 'Physical currency in drawer', color: 'text-emerald-600 dark:text-emerald-400' },
                        { label: 'Card Collection', value: `₹${cashSummary.card.toFixed(2)}`, desc: 'Processed via card terminals', color: 'text-blue-600 dark:text-blue-400' },
                        { label: 'UPI & Digital', value: `₹${(cashSummary.upi + cashSummary.online).toFixed(2)}`, desc: 'Direct online transfers', color: 'text-orange-600 dark:text-orange-400' },
                    ].map((stat, idx) => (
                        <div key={idx} className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-2">
                            <p className="text-[10px] sm:text-xs font-bold text-gray-400 uppercase tracking-wider block leading-tight break-words">{stat.label}</p>
                            <p className={`text-2xl font-black ${stat.color}`}>{stat.value}</p>
                            <p className="text-[10px] text-gray-400 font-semibold">{stat.desc}</p>
                        </div>
                    ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-4">
                        <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Shift Drawer Activity Logs</h3>
                        <div className="divide-y divide-gray-100 dark:divide-slate-800 text-xs">
                            <div className="py-3 flex justify-between items-center gap-3">
                                <span className="font-semibold text-gray-600 dark:text-gray-400">Opening Register Float</span>
                                <div className="flex items-center gap-1.5">
                                    <span className="text-gray-400 font-bold">₹</span>
                                    <input
                                        type="number"
                                        min="0"
                                        value={openingFloat}
                                        onChange={(e) => {
                                            const val = Math.max(0, Number(e.target.value) || 0);
                                            setOpeningFloat(val);
                                            localStorage.setItem('cashier_opening_float', String(val));
                                        }}
                                        className="w-24 px-2 py-1 text-right font-bold text-gray-900 dark:text-white bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg"
                                    />
                                </div>
                            </div>
                            <div className="py-3 flex justify-between">
                                <span className="font-semibold text-gray-600 dark:text-gray-400">Total Cash Sales Added</span>
                                <span className="font-bold text-green-600">+₹{cashSummary.cash.toFixed(2)}</span>
                            </div>
                            <div className="py-3 flex justify-between">
                                <span className="font-semibold text-gray-600 dark:text-gray-400">Cash Paid Out / Drops</span>
                                <span className="font-bold text-rose-600">-₹0.00</span>
                            </div>
                            <div className="py-3 flex justify-between border-t dark:border-slate-800 font-bold text-sm">
                                <span className="text-gray-800 dark:text-white">Expected Cash in Drawer</span>
                                <span className="text-green-700 dark:text-green-400">₹{(openingFloat + cashSummary.cash).toFixed(2)}</span>
                            </div>
                        </div>
                    </div>
                    
                    <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-4">
                        <div className="space-y-3">
                            <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Shift Reconciliation</h3>
                            <p className="text-xs text-gray-500 dark:text-slate-400 leading-relaxed">Reconcile physical cash counts with the expected drawer total before closing your register session.</p>
                            <div>
                                <label className="text-[11px] font-bold text-gray-500 uppercase block mb-1">Actual Physical Cash (₹)</label>
                                <input
                                    type="number"
                                    min="0"
                                    placeholder={(openingFloat + cashSummary.cash).toFixed(2)}
                                    value={closingCashInput}
                                    onChange={(e) => setClosingCashInput(e.target.value)}
                                    className="w-full px-3 py-2 text-sm font-bold text-gray-900 dark:text-white bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl"
                                />
                            </div>
                            {closingCashInput !== '' && (
                                <div className="flex justify-between text-xs font-bold">
                                    <span className="text-gray-500">Variance:</span>
                                    <span className={(Number(closingCashInput) - (openingFloat + cashSummary.cash)) >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                                        ₹{(Number(closingCashInput) - (openingFloat + cashSummary.cash)).toFixed(2)}
                                    </span>
                                </div>
                            )}
                        </div>
                        <button
                            type="button"
                            disabled={closingRegister}
                            onClick={async () => {
                                setClosingRegister(true);
                                try {
                                    await api.post('/staff/clock-out').catch(() => {});
                                    const expected = openingFloat + cashSummary.cash;
                                    const counted = closingCashInput !== '' ? Number(closingCashInput) : expected;
                                    localStorage.setItem('cashier_last_close', JSON.stringify({
                                        closedAt: new Date().toISOString(),
                                        openingFloat,
                                        cashSales: cashSummary.cash,
                                        expectedCash: expected,
                                        countedCash: counted,
                                        variance: counted - expected
                                    }));
                                    toast.success(`Register closed! Expected ₹${expected.toFixed(2)} · Counted ₹${counted.toFixed(2)}`);
                                } catch (err) {
                                    toast.error('Failed to close register shift');
                                } finally {
                                    setClosingRegister(false);
                                }
                            }}
                            className="w-full bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white font-bold py-3 rounded-xl transition-all text-xs shadow-md cursor-pointer"
                        >
                            {closingRegister ? 'Closing Register...' : 'Close Register & End Shift'}
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (currentView === 'history') {
        return (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Transaction History Logs</h2>
                    <p className="text-gray-500 mt-1">Audit log of all payments settled or refunded during the current business day.</p>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm overflow-hidden">
                    <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-950/20">
                        <span className="font-bold text-gray-900 dark:text-white">Settled Transactions ({history.length})</span>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                            <thead>
                                <tr className="bg-gray-50 dark:bg-slate-950/40 text-gray-500 border-b border-gray-100 dark:border-slate-800 font-bold uppercase tracking-wider">
                                    <th className="p-4">Invoice ID</th>
                                    <th className="p-4">Time</th>
                                    <th className="p-4">Table / Type</th>
                                    <th className="p-4">Payment Method</th>
                                    <th className="p-4">Amount</th>
                                    <th className="p-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                                {history.map(bill => (
                                    <tr key={bill._id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/30 transition-colors text-gray-900 dark:text-gray-300">
                                        <td className="p-4 font-mono font-bold">#{bill._id.toUpperCase()}</td>
                                        <td className="p-4">{new Date(bill.paidAt || bill.updatedAt).toLocaleString()}</td>
                                        <td className="p-4 font-semibold">{isSelfOrder(bill) ? '📦 Self-Pickup' : (bill.orderType === 'Dine In' ? `Table ${bill.tableNumber || 'Any'}` : bill.orderType)}</td>
                                        <td className="p-4"><span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 rounded-lg font-bold">{bill.paymentMethod}</span></td>
                                        <td className="p-4 font-black text-green-700 dark:text-green-400">₹{Number(bill.totalPrice || 0).toFixed(2)}</td>
                                        <td className="p-4 text-right space-x-2">
                                            <button onClick={() => handlePrintReceipt(bill)} className="px-3 py-1.5 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 font-bold rounded-lg transition-all">Print</button>
                                        </td>
                                    </tr>
                                ))}
                                {history.length === 0 && (
                                    <tr>
                                        <td colSpan="6" className="p-8 text-center text-gray-400 font-bold">No transaction history found for this shift.</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        );
    }

    if (currentView === 'refunds') {
        return (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Refund & Void Manager</h2>
                    <p className="text-gray-500 mt-1">Search settled receipts and process immediate order payment refunds.</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm overflow-hidden">
                        <div className="p-4 border-b border-gray-100 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-950/20 font-bold text-gray-900 dark:text-white">
                            Select Invoice for Refund
                        </div>
                        <div className="overflow-x-auto text-xs">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-gray-50 dark:bg-slate-950/40 text-gray-500 border-b border-gray-100 dark:border-slate-800 font-bold uppercase tracking-wider">
                                        <th className="p-4">Invoice ID</th>
                                        <th className="p-4">Table / Type</th>
                                        <th className="p-4">Payment Method</th>
                                        <th className="p-4">Amount</th>
                                        <th className="p-4 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                                    {history.map(bill => (
                                        <tr key={bill._id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/30 transition-colors text-gray-900 dark:text-gray-300">
                                            <td className="p-4 font-mono font-bold">#{bill._id.toUpperCase()}</td>
                                            <td className="p-4 font-semibold">{bill.orderType === 'Dine In' ? `Table ${bill.tableNumber || 'Any'}` : bill.orderType}</td>
                                            <td className="p-4">{bill.paymentMethod}</td>
                                            <td className="p-4 font-black text-green-700 dark:text-green-400">₹{Number(bill.totalPrice || 0).toFixed(2)}</td>
                                            <td className="p-4 text-right">
                                                {bill.status === 'Refunded' ? (
                                                    <span className="text-red-500 font-bold bg-red-50 dark:bg-red-950/20 px-2.5 py-1 rounded-lg">Refunded</span>
                                                ) : (
                                                    <button onClick={() => handleRefund(bill._id)} className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 font-bold rounded-lg border border-red-100 transition-all">Issue Refund</button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-4">
                        <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Refund Policy & Auditing</h3>
                        <p className="text-xs text-gray-400 leading-relaxed">Processing a refund returns order status to <strong>Refunded</strong> in reports. Ensure drawer float calculations reconcile with physical cash changes before issuing refunds in cash.</p>
                        <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl text-[11px] text-amber-800 dark:text-amber-300 font-semibold">
                            ⚠️ All refund logs are linked directly to your active Cashier user credentials.
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (currentView === 'invoices') {
        return (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 pb-12 animate-in fade-in duration-300">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 dark:text-white tracking-tight">Invoice Generator & Printers</h2>
                    <p className="text-gray-500 mt-1">Generate and print previews or final thermal invoices for active and previous orders.</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm overflow-hidden">
                        <div className="p-4 border-b border-gray-100 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-950/20 font-bold text-gray-900 dark:text-white">
                            All Active Orders
                        </div>
                        <div className="overflow-x-auto text-xs">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-gray-50 dark:bg-slate-950/40 text-gray-500 border-b border-gray-100 dark:border-slate-800 font-bold uppercase tracking-wider">
                                        <th className="p-4">Order ID</th>
                                        <th className="p-4">Type</th>
                                        <th className="p-4">Status</th>
                                        <th className="p-4">Total</th>
                                        <th className="p-4 text-right">Invoice</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                                    {queue.map(bill => (
                                        <tr key={bill._id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/30 transition-colors text-gray-900 dark:text-gray-300">
                                            <td className="p-4 font-mono font-bold">
                                                #{bill._id.substring(bill._id.length - 6).toUpperCase()}
                                                {bill.kotNumbers && bill.kotNumbers.length > 0 && (
                                                    <span className="ml-2 text-[10px] font-black bg-slate-800 text-white px-1.5 py-0.5 rounded">
                                                        {bill.kotNumbers[0]}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="p-4 font-semibold">{bill.orderType} {bill.tableNumber ? `(Table ${bill.tableNumber})` : ''}</td>
                                            <td className="p-4"><span className="px-2 py-0.5 bg-orange-50 dark:bg-orange-950/20 text-orange-700 dark:text-orange-400 rounded font-bold">{bill.status}</span></td>
                                            <td className="p-4 font-black">₹{Number(bill.totalPrice || 0).toFixed(2)}</td>
                                            <td className="p-4 text-right">
                                                <div className="flex items-center justify-end gap-1.5">
                                                    <button onClick={() => handlePrintKOT(bill)} className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold rounded-lg border border-slate-200 dark:border-slate-700 transition-all flex items-center gap-1 text-[11px] cursor-pointer" title="Print Kitchen Order Ticket">
                                                        <Printer size={12} /> KOT
                                                    </button>
                                                    <button onClick={() => handlePrintReceipt(bill)} className="px-3 py-1.5 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-300 font-bold rounded-lg border border-blue-100 dark:border-blue-800 transition-all flex items-center gap-1 text-[11px] cursor-pointer">
                                                        <Printer size={12} /> Receipt
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                    {queue.length === 0 && (
                                        <tr>
                                            <td colSpan="5" className="p-8 text-center text-gray-400 font-bold">No active orders available to invoice.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-gray-100 dark:border-slate-800 shadow-sm space-y-4">
                        <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">Thermal Printer Settings</h3>
                        <p className="text-xs text-gray-400 leading-relaxed">Invoice prints are formatted for standard 80mm POS thermal receipt printers. Use the browser print setup to configure default margins and layouts.</p>
                    </div>
                </div>
            </div>
        );
    }

    const filteredQueue = filterBills(queue);
    const filteredPickup = filterBills(selfPickupQueue);
    const filteredHistory = filterBills(history);

    return (
        <div className="h-full flex flex-col gap-2.5 sm:gap-3 min-h-0 overflow-hidden font-sans">
            
            {/* Space-Efficient Cashier POS Status Bar */}
            <div className="bg-slate-900 text-white px-3 sm:px-4 py-2 rounded-2xl flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shadow-md border border-slate-800 shrink-0">
                <div className="flex items-center gap-2.5 sm:gap-3 flex-wrap">
                    <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
                        <span className="text-xs font-black tracking-wide uppercase text-slate-200">Billing Counter #1</span>
                        <span className="text-slate-600">|</span>
                        <span className="text-xs text-slate-400 font-medium truncate max-w-[160px] sm:max-w-[220px]">Cashier: {restaurant?.name || 'Active Session'}</span>
                    </div>
                </div>
                {/* Compact Shift Attendance Widget */}
                <StaffShiftClockWidget compact={true} userName="Cashier" userRole="POS Cashier / Billing Agent" />
            </div>

            {/* Main POS Interface (Left Queue + Right Billing Console) */}
            <div className="flex-1 flex flex-col lg:flex-row gap-3 sm:gap-4 min-h-0 overflow-y-auto lg:overflow-hidden">
            
                {/* Left Queue View (shown full width on mobile unless bill is opened) */}
                <div className={`w-full lg:w-[295px] xl:w-[320px] 2xl:w-[350px] bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 p-3 sm:p-4 flex flex-col min-h-0 shrink-0 ${activeBill ? 'hidden lg:flex' : 'flex'}`}>
                    <div className="flex items-center justify-between mb-2.5 px-0.5">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                                Orders Queue
                            </span>
                            {searchQuery && (
                                <span className="text-[10px] bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-bold px-1.5 py-0.5 rounded-md">
                                    Filtered
                                </span>
                            )}
                        </div>
                        <span className="text-[11px] font-bold text-slate-400 font-mono">
                            {filteredQueue.length + filteredPickup.length} Active
                        </span>
                    </div>

                    {/* Queue Tabs */}
                    <div className="grid grid-cols-3 bg-slate-100/95 dark:bg-slate-800/95 p-1 rounded-2xl mb-3 shrink-0 gap-1 border border-slate-200 dark:border-slate-700/80 shadow-xs">
                        {[
                            { id: 'Pending', label: 'Billing', count: filteredQueue.length, icon: Receipt },
                            { id: 'Self-Pickup', label: 'Pickup', count: filteredPickup.length, icon: ShoppingBag },
                            { id: 'Paid', label: 'History', count: filteredHistory.length, icon: History }
                        ].map(t => {
                            const IconComponent = t.icon;
                            const isActive = activeTab === t.id;
                            return (
                                <button 
                                    key={t.id}
                                    type="button"
                                    onClick={() => { 
                                        setActiveTab(t.id); 
                                        if (t.id === 'Pending') setActiveBill(filteredQueue[0] || null);
                                        else if (t.id === 'Self-Pickup') setActiveBill(filteredPickup[0] || null);
                                        else if (t.id === 'Paid') setActiveBill(filteredHistory[0] || null);
                                    }}
                                    className={`min-w-0 py-2 px-1.5 text-[11px] sm:text-xs font-black rounded-xl transition-all duration-150 flex items-center justify-center gap-1 cursor-pointer select-none whitespace-nowrap active:scale-95 ${
                                        isActive 
                                        ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm font-black' 
                                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 font-extrabold border border-slate-200 dark:border-slate-700/80'
                                    }`}
                                >
                                    <IconComponent size={13} className={`shrink-0 ${isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`} />
                                    <span className="truncate">{t.label}</span>
                                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold leading-none shrink-0 ${
                                        isActive 
                                        ? 'bg-white text-emerald-700' 
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600'
                                    }`}>
                                        {t.count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Queue Cards List */}
                    <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 custom-scrollbar pr-1 pb-1">
                        {activeTab === 'Pending' && (
                            filteredQueue.length === 0 ? (
                                <div className="text-center py-10 px-4 space-y-3 bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 my-auto">
                                    <Receipt className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto" />
                                    <div>
                                        <p className="text-slate-800 dark:text-slate-200 font-bold text-xs">No Pending Bills</p>
                                        <p className="text-slate-400 text-[11px] mt-0.5">Orders from QR or Waiters will appear here automatically.</p>
                                    </div>
                                </div>
                            ) : (
                                filteredQueue.map(bill => renderBillCard(bill))
                            )
                        )}

                        {activeTab === 'Self-Pickup' && (
                            filteredPickup.length === 0 ? (
                                <div className="text-center py-10 px-4 space-y-2 bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 my-auto">
                                    <p className="text-slate-700 dark:text-slate-300 font-bold text-xs">No Takeout / Pickup Orders</p>
                                    <p className="text-slate-400 text-[11px]">Self-pickup orders marked ready in kitchen will arrive here.</p>
                                </div>
                            ) : (
                                filteredPickup.map(bill => renderBillCard(bill))
                            )
                        )}

                        {activeTab === 'Paid' && (
                            filteredHistory.length === 0 ? (
                                <div className="text-center py-10 px-4 space-y-2 bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 my-auto">
                                    <p className="text-slate-700 dark:text-slate-300 font-bold text-xs">No Settled Invoices Yet</p>
                                    <p className="text-slate-400 text-[11px]">Completed payments from today's shift will appear here.</p>
                                </div>
                            ) : (
                                filteredHistory.map(bill => renderBillCard(bill))
                            )
                        )}
                    </div>

                    {/* Shift Sales Box at Bottom */}
                    <div className="rounded-xl mt-2 border bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 overflow-hidden shrink-0">
                        <button 
                            type="button"
                            onClick={() => setIsSummaryOpen(!isSummaryOpen)}
                            className="w-full p-2.5 flex items-center justify-between text-left hover:bg-slate-100/60 dark:hover:bg-slate-900/60 transition-colors cursor-pointer"
                        >
                            <div className="flex items-center gap-2">
                                <span className="text-xs">📊</span>
                                <div>
                                    <p className="font-extrabold uppercase tracking-wider text-[9px] text-slate-500 dark:text-slate-400 leading-tight">
                                        Shift Sales
                                    </p>
                                    <p className="text-xs font-black text-emerald-600 dark:text-emerald-400 font-mono leading-none mt-0.5">
                                        ₹{cashSummary.total.toFixed(2)}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                <span>{isSummaryOpen ? 'Hide' : 'Details'}</span>
                                {isSummaryOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            </div>
                        </button>

                        {isSummaryOpen && (
                            <div className="px-3 pb-3 pt-1 space-y-1.5 text-xs font-semibold border-t border-slate-200 dark:border-slate-800 animate-in slide-in-from-top-1">
                                <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                                    <span className="flex items-center gap-1">💵 Cash</span>
                                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">₹{cashSummary.cash.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                                    <span className="flex items-center gap-1">💳 Card</span>
                                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">₹{cashSummary.card.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                                    <span className="flex items-center gap-1">📲 UPI / Online</span>
                                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">₹{(cashSummary.upi + cashSummary.online).toFixed(2)}</span>
                                </div>
                                <div className="border-t border-slate-200 dark:border-slate-800 pt-1.5 flex justify-between font-extrabold text-emerald-600 dark:text-emerald-400">
                                    <span>Total Collection</span>
                                    <span className="font-mono text-xs">₹{cashSummary.total.toFixed(2)}</span>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Side Billing Console (full screen on mobile when a bill is active) */}
                <div className={`flex-1 min-w-0 bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 p-3 sm:p-4 lg:p-5 flex flex-col min-h-0 overflow-y-auto xl:overflow-hidden ${!activeBill ? 'hidden lg:flex' : 'flex'}`}>
                    {!activeBill ? (
                        <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-4 my-auto">
                            <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-inner">
                                <Receipt size={32} />
                            </div>
                            <div className="max-w-md space-y-1">
                                <h3 className="text-lg font-black text-slate-900 dark:text-white">Ready for Billing & Checkout</h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                    Select any pending table or customer ticket from the left queue to review items, apply discounts, and print KOT or thermal tax receipts.
                                </p>
                            </div>
                            {filteredQueue.length > 0 ? (
                                <button
                                    type="button"
                                    onClick={() => handleSelectBill(filteredQueue[0])}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-md transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
                                >
                                    <span>Process Next: {filteredQueue[0].tableNumber ? `Table ${filteredQueue[0].tableNumber}` : filteredQueue[0].orderType} (₹{(filteredQueue[0].totalPrice || 0).toFixed(2)})</span>
                                    <span>→</span>
                                </button>
                            ) : null}
                        </div>
                    ) : settled ? (
                        <div className="flex-1 flex flex-col items-center justify-center text-emerald-600 space-y-3 my-auto">
                            <CheckCircle size={48} className="text-emerald-500 animate-bounce" />
                            <h3 className="text-lg font-black text-slate-900 dark:text-white">Payment Successfully Settled!</h3>
                            <p className="text-xs text-slate-500 font-semibold">Printing receipt and updating table status...</p>
                        </div>
                    ) : (
                        <div className="flex flex-col xl:flex-row h-full gap-4 sm:gap-5 min-h-0 overflow-y-auto xl:overflow-hidden">
                            
                            {/* Left Sub-Column: Order Details & Scrollable Items Table */}
                            <div className="flex-1 flex flex-col min-h-0 min-w-0">
                                
                                {/* Mobile Back to Queue Button */}
                                <button
                                    type="button"
                                    onClick={() => setActiveBill(null)}
                                    className="lg:hidden text-xs font-black text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 pb-2 mb-2 border-b border-slate-100 dark:border-slate-800 cursor-pointer self-start active:scale-95 transition-all"
                                >
                                    ← Back to Orders Queue
                                </button>
                                
                                {/* Order Header */}
                                <div className="flex flex-col gap-3 pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
                                    <div className="min-w-0 w-full">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                                                {activeBill.tableNumber && activeBill.tableNumber !== 'Any' && activeBill.tableNumber !== 'Takeout'
                                                    ? (activeBill.tableNumber.startsWith('Table') ? activeBill.tableNumber : `Table ${activeBill.tableNumber}`)
                                                    : (isSelfOrder(activeBill) ? '📦 Self-Pickup Counter' : (activeBill.orderType === 'Delivery' ? '🛵 Home Delivery' : (activeBill.orderType || 'Counter')))
                                                }
                                            </h3>
                                            {activeBill.serviceType === 'Self Dine-In (KFC Style)' && (
                                                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap shrink-0">
                                                    Self Dine-In
                                                </span>
                                            )}
                                            <span className="font-mono font-black text-xs bg-slate-900 dark:bg-slate-800 text-white dark:text-slate-100 border border-transparent dark:border-slate-700 px-2.5 py-1 rounded-lg shadow-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                                                <span>🎟️</span>
                                                <span>
                                                    {activeBill.kotNumbers && activeBill.kotNumbers.length > 0 
                                                        ? `KOT: ${activeBill.kotNumbers.join(', ')}` 
                                                        : `KOT-${activeBill._id.substring(activeBill._id.length - 4).toUpperCase()}`
                                                    }
                                                </span>
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1.5 flex-wrap">
                                            <span className="font-mono font-bold bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md text-[11px] whitespace-nowrap" title={`Full Ref: #${activeBill._id.toUpperCase()}`}>
                                                Ref: #{activeBill._id.substring(activeBill._id.length - 6).toUpperCase()}
                                            </span>
                                            {activeBill.customerName && (
                                                <span className="font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">👤 {activeBill.customerName}</span>
                                            )}
                                            {activeBill.customerPhone && (
                                                <span className="font-semibold text-slate-500 whitespace-nowrap">📞 {activeBill.customerPhone}</span>
                                            )}
                                            {activeBill.createdAt && (
                                                <span className="text-slate-400 inline-flex items-center gap-1 whitespace-nowrap">
                                                    <Clock size={12} className="shrink-0" /> {new Date(activeBill.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Action Buttons Toolbar */}
                                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => handlePrintKOT(activeBill)}
                                            className="text-xs bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold px-2.5 py-1.5 rounded-xl inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-all active:scale-95 whitespace-nowrap"
                                            title="Print Kitchen Order Ticket"
                                        >
                                            <Printer size={13} className="shrink-0" /> Print KOT
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handlePrintReceipt(activeBill)}
                                            className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-black px-3 py-1.5 rounded-xl shadow-md shadow-emerald-700/20 inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 whitespace-nowrap"
                                            title="Generate Official Tax Invoice / Bill"
                                        >
                                            <Receipt size={14} className="shrink-0" /> Generate Invoice
                                        </button>
                                        <button 
                                            type="button"
                                            onClick={() => setIsMerging(!isMerging)}
                                            className="text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 whitespace-nowrap"
                                        >
                                            <ArrowLeftRight size={13} className="shrink-0" /> Merge
                                        </button>
                                    </div>
                                </div>

                                {/* Cashier Online Order Approval Gate */}
                                {activeBill.cashierApproved === false && activeBill.status === 'Pending' && (
                                    <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div>
                                                <span className="text-[10px] font-black uppercase tracking-widest text-amber-700 dark:text-amber-400">Cashier Approval Required</span>
                                                <h4 className="text-sm font-black text-slate-900 dark:text-white">New Incoming Online {activeBill.orderType} Order</h4>
                                            </div>
                                            <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 text-xs font-black text-amber-800 dark:text-amber-300">
                                                {activeBill.paymentMethod} • ₹{Number(activeBill.totalPrice || 0).toFixed(2)}
                                            </span>
                                        </div>
                                        {activeBill.shippingAddress?.address && (
                                            <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                                                <span className="font-bold">Address:</span> {activeBill.shippingAddress.address}
                                            </p>
                                        )}
                                        <div className="flex flex-wrap gap-2">
                                            <button
                                                type="button"
                                                onClick={() => handleCashierApprove(activeBill._id)}
                                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer shadow-xs"
                                            >
                                                ✓ Accept &amp; Send to Kitchen
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleCashierReject(activeBill._id)}
                                                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer shadow-xs"
                                            >
                                                ✕ Reject Order
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Delivery Pickup OTP Verification (Cashier Only) */}
                                {activeBill.orderType === 'Delivery' && activeBill.deliveryPartner && !activeBill.pickupOtpVerified && (
                                    <div className="p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 flex flex-col gap-3 w-full min-w-0">
                                        <div className="min-w-0">
                                            <span className="text-[10px] font-black uppercase tracking-widest text-indigo-700 dark:text-indigo-400">Delivery Handover Verification</span>
                                            <p className="text-xs font-bold text-slate-800 dark:text-slate-200 mt-0.5 flex flex-wrap items-center gap-1.5">
                                                <span>Cashier Pickup OTP:</span>
                                                <span className="font-mono font-black text-base text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 px-2.5 py-0.5 rounded-lg border border-indigo-200 tracking-widest">{activeBill.pickupOtp || 'Pending'}</span>
                                            </p>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 w-full">
                                            <input
                                                type="text"
                                                maxLength={4}
                                                value={verifyCode}
                                                onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                                placeholder="Enter 4-digit OTP"
                                                className="flex-1 min-w-[120px] px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-center"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => handleVerifyPickupOtp(activeBill._id)}
                                                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer whitespace-nowrap shrink-0"
                                            >
                                                Verify &amp; Hand Over
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Merge Selector Overlay */}
                                {isMerging && (
                                    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-2.5 rounded-xl my-2 space-y-1.5 animate-in slide-in-from-top-1 shrink-0">
                                        <p className="text-xs font-bold text-amber-900 dark:text-amber-200">Select target table to merge items into:</p>
                                        <div className="flex gap-2">
                                            <select 
                                                value={mergeTargetId} 
                                                onChange={(e) => setMergeTargetId(e.target.value)}
                                                className="flex-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs"
                                            >
                                                <option value="">Select Order</option>
                                                {queue.filter(q => q._id !== activeBill._id).map(q => (
                                                    <option key={q._id} value={q._id}>Table {q.tableNumber || 'Any'} (Ref: #{q._id.substring(q._id.length - 4).toUpperCase()})</option>
                                                ))}
                                            </select>
                                            <button onClick={handleMergeBill} className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-3 py-1.5 rounded-xl text-xs cursor-pointer">Merge</button>
                                            <button onClick={() => setIsMerging(false)} className="text-slate-500 text-xs cursor-pointer">Cancel</button>
                                        </div>
                                    </div>
                                )}

                                {/* Scrollable Items Table Container */}
                                <div className="flex-1 min-h-0 overflow-auto custom-scrollbar border border-slate-200 dark:border-slate-800 rounded-xl mt-3 bg-slate-50/50 dark:bg-slate-950/40">
                                    <table className="w-full text-xs">
                                        <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900/95 backdrop-blur-sm z-10 border-b border-slate-200 dark:border-slate-800">
                                            <tr className="text-left text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                                                <th className="py-2.5 px-3">Menu Item</th>
                                                <th className="py-2.5 px-2 text-center">Qty</th>
                                                <th className="py-2.5 px-3 text-right">Price</th>
                                                <th className="py-2.5 px-3 text-right">Total</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                                            {(activeBill.orderItems || []).map((item, idx) => (
                                                <tr key={idx} className="hover:bg-slate-100/50 dark:hover:bg-slate-800/40 transition-colors">
                                                    <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-slate-200">
                                                        <div>{item.name}</div>
                                                        {item.notes && (
                                                            <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold italic mt-0.5">
                                                                Note: {item.notes}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-2 text-center">
                                                        <span className="font-extrabold px-2 py-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-md text-xs">
                                                            {item.qty || 1}
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400 font-mono">₹{Number(item.price || 0).toFixed(2)}</td>
                                                    <td className="py-2.5 px-3 text-right font-black font-mono text-slate-900 dark:text-white">₹{(Number(item.price || 0) * Number(item.qty || 1)).toFixed(2)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Items Footer info */}
                                <div className="flex items-center justify-between pt-2 px-1 text-xs text-slate-500 font-medium shrink-0">
                                    <span>{(activeBill.orderItems || []).reduce((s, it) => s + (it.qty || 1), 0)} items ({(activeBill.orderItems || []).length} lines)</span>
                                    <span className="font-mono text-slate-700 dark:text-slate-300 font-bold">Subtotal: ₹{subtotal.toFixed(2)}</span>
                                </div>
                            </div>

                            {/* Right Sub-Column: Dedicated Checkout & Settlement Console */}
                            <div className="w-full xl:w-[305px] 2xl:w-[350px] flex flex-col justify-between shrink-0 bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 min-h-0 mt-2 xl:mt-0">
                                {activeTab === 'Paid' ? (
                                    <div className="space-y-4 flex-1 flex flex-col justify-between">
                                        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 p-4 rounded-2xl text-center space-y-2">
                                            <CheckCircle size={32} className="text-emerald-600 mx-auto" />
                                            <div>
                                                <p className="font-extrabold text-emerald-900 dark:text-emerald-200 text-sm">Payment Settled</p>
                                                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                                                    Paid via {activeBill.paymentMethod || 'Online'}
                                                </p>
                                            </div>
                                            <div className="border-t border-emerald-200 dark:border-emerald-800/60 pt-2 flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                                                <span>Settled Amount:</span>
                                                <span className="font-mono text-emerald-600 dark:text-emerald-400 font-black text-sm">₹{Number(activeBill.totalPrice || 0).toFixed(2)}</span>
                                            </div>
                                        </div>
                                        <div className="space-y-2 mt-auto">
                                            <button 
                                                onClick={() => handlePrintReceipt(activeBill)}
                                                className="w-full bg-slate-900 hover:bg-black text-white font-bold py-3 rounded-xl transition-all flex items-center justify-center gap-2 text-xs shadow-sm cursor-pointer"
                                            >
                                                <Printer size={15} /> Reprint Tax Invoice
                                            </button>
                                            {activeBill.status !== 'Refunded' ? (
                                                <button 
                                                    onClick={() => handleRefund(activeBill._id)}
                                                    className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold py-2.5 rounded-xl border border-rose-200 transition-all flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                                                >
                                                    <Undo2 size={15} /> Refund Transaction
                                                </button>
                                            ) : (
                                                <span className="block text-center text-xs font-bold text-rose-600 bg-rose-50 p-2 rounded-xl border border-rose-200">
                                                    Transaction Refunded
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex-1 flex flex-col justify-between min-h-0 space-y-3 overflow-y-auto custom-scrollbar pr-0.5">
                                        <div className="space-y-3 shrink-0">
                                            {/* Subtotal, Discount & Tax Card */}
                                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2 shadow-xs">
                                                <div className="flex justify-between items-center text-xs font-semibold text-slate-600 dark:text-slate-400">
                                                    <span>Subtotal</span>
                                                    <span className="font-mono font-bold text-slate-900 dark:text-white">₹{subtotal.toFixed(2)}</span>
                                                </div>

                                                {/* Discount Pills */}
                                                <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                                                    <div className="flex justify-between items-center text-xs">
                                                        <span className="text-slate-500 font-semibold">Discount</span>
                                                        <span className={discount > 0 ? 'text-rose-600 font-bold font-mono' : 'font-mono text-slate-400'}>
                                                            -{discount > 0 ? '₹' : ''}{discountAmount.toFixed(2)} ({discount}%)
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-1">
                                                        {[5, 10, 15, 20].map(p => (
                                                            <button 
                                                                key={p} 
                                                                type="button"
                                                                onClick={() => setDiscount(discount === p ? 0 : p)}
                                                                className={`flex-1 py-1 rounded-lg border text-[10px] font-black cursor-pointer transition-all ${
                                                                    discount === p 
                                                                        ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs' 
                                                                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100'
                                                                }`}
                                                            >
                                                                {p}%
                                                            </button>
                                                        ))}
                                                        {discount > 0 && (
                                                            <button 
                                                                type="button"
                                                                onClick={() => setDiscount(0)} 
                                                                className="px-2 py-1 rounded-lg border text-[10px] font-bold bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100 cursor-pointer"
                                                            >
                                                                ✕
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* GST */}
                                                <div className="flex justify-between items-center text-xs font-semibold text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800">
                                                    <span>Tax (5% GST)</span>
                                                    <span className="font-mono font-bold text-slate-900 dark:text-white">₹{taxAmount.toFixed(2)}</span>
                                                </div>

                                                {/* Delivery Fee */}
                                                {deliveryCharge > 0 && (
                                                    <div className="flex justify-between items-center text-xs font-semibold text-slate-600 dark:text-slate-400">
                                                        <span>Delivery Fee</span>
                                                        <span className="font-mono font-bold text-slate-900 dark:text-white">₹{deliveryCharge.toFixed(2)}</span>
                                                    </div>
                                                )}

                                                {/* Existing Order Discount */}
                                                {discountAmount > 0 && Number(discount) === 0 && (
                                                    <div className="flex justify-between items-center text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                                        <span>Order Discount</span>
                                                        <span className="font-mono font-bold">-₹{discountAmount.toFixed(2)}</span>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Invoice Grand Total Hero Card */}
                                            <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-xl p-3 shadow-md flex items-center justify-between">
                                                <div>
                                                    <p className="text-[10px] font-black uppercase tracking-wider text-emerald-100">Total Due</p>
                                                    <p className="text-2xl font-black font-mono tracking-tight text-white leading-tight">₹{total.toFixed(2)}</p>
                                                </div>
                                                <span className="px-2 py-0.5 rounded-lg bg-white/20 text-white text-[11px] font-bold uppercase tracking-wider backdrop-blur-xs">
                                                    {isSplit ? `${splitParts} Splits` : (activeBill?.orderType === 'Delivery' ? 'Delivery' : (isSelfOrder(activeBill) ? 'Takeout' : 'Dine In'))}
                                                </span>
                                            </div>

                                            {/* Payment Method Selector */}
                                            <div className="space-y-1.5">
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                                                    Payment Method
                                                </span>
                                                <div className={`grid gap-1.5 ${availableMethods.length <= 1 ? 'grid-cols-1' : availableMethods.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                                                    {availableMethods.map(m => (
                                                        <button
                                                            key={m.id}
                                                            type="button"
                                                            onClick={() => { setPaymentMethod(m.id); setIsSplit(false); }}
                                                            className={`py-2 rounded-xl border-2 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                                                                paymentMethod === m.id && !isSplit
                                                                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-black shadow-xs ring-1 ring-emerald-500/20'
                                                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50'
                                                            }`}
                                                        >
                                                            {m.icon}
                                                            <span className="text-[11px] font-bold">{m.id}</span>
                                                        </button>
                                                    ))}
                                                </div>

                                                {/* Split Bill Calculator */}
                                                <button
                                                    type="button"
                                                    onClick={() => setIsSplit(!isSplit)}
                                                    className={`w-full py-1.5 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-bold transition-all cursor-pointer ${
                                                        isSplit 
                                                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' 
                                                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50'
                                                    }`}
                                                >
                                                    <Split size={13} /> {isSplit ? 'Disable Bill Split' : 'Configure Split Bill'}
                                                </button>

                                                {isSplit && (
                                                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2.5 rounded-xl space-y-2 text-xs font-semibold text-slate-700 dark:text-slate-300 animate-in slide-in-from-top-1">
                                                        <div className="flex justify-between items-center">
                                                            <span>Split by People:</span>
                                                            <div className="flex items-center gap-2">
                                                                <button type="button" onClick={() => setSplitParts(Math.max(1, splitParts - 1))} className="w-6 h-6 border rounded-lg bg-slate-100 dark:bg-slate-800 font-bold flex items-center justify-center cursor-pointer shadow-xs">-</button>
                                                                <span className="font-extrabold text-sm">{splitParts}</span>
                                                                <button type="button" onClick={() => setSplitParts(splitParts + 1)} className="w-6 h-6 border rounded-lg bg-slate-100 dark:bg-slate-800 font-bold flex items-center justify-center cursor-pointer shadow-xs">+</button>
                                                            </div>
                                                        </div>
                                                        <div className="border-t border-slate-100 dark:border-slate-800 pt-1.5 flex justify-between font-extrabold text-emerald-600 dark:text-emerald-400">
                                                            <span>Per Person</span>
                                                            <span className="font-mono text-sm">₹{(total / splitParts).toFixed(2)}</span>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* Settle Action button (firmly anchored & unclipped) */}
                                        <div className="pt-2 shrink-0">
                                            <button
                                                type="button"
                                                onClick={isSelfOrder(activeBill) ? handleCompletePickup : handleSettle}
                                                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3 rounded-xl shadow-lg shadow-emerald-600/25 active:scale-95 transition-all text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                                            >
                                                <CheckCircle size={16} /> 
                                                <span>
                                                    {isSelfOrder(activeBill) 
                                                        ? `Complete & Handover (₹${total.toFixed(2)})` 
                                                        : `Complete Invoice & Settle (₹${total.toFixed(2)})`
                                                    }
                                                </span>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Thermal KOT Print Modal */}
                <KOTPrintModal
                    isOpen={!!printModalKOT}
                    onClose={() => setPrintModalKOT(null)}
                    kot={printModalKOT}
                />

                {/* Cashier POS Settings Modal */}
                <CashierSettingsModal
                    isOpen={settingsModalOpen}
                    onClose={() => setSettingsModalOpen(false)}
                    paperWidth={paperWidth}
                    onPaperWidthChange={handlePaperWidthChange}
                    autoPrintBillEnabled={autoPrintBillEnabled}
                    toggleAutoPrintBill={toggleAutoPrintBill}
                    autoPrintKOTEnabled={autoPrintKOTEnabled}
                    toggleAutoPrintKOT={toggleAutoPrintKOT}
                    soundEnabled={soundEnabled}
                    setSoundEnabled={setSoundEnabled}
                    readySoundEnabled={readySoundEnabled}
                    setReadySoundEnabled={setReadySoundEnabled}
                    restaurant={restaurant}
                />
            </div>
        </div>
    );
};

export default CashierDashboard;
