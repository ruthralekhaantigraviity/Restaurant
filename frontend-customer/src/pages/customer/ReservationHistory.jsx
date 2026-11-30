import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, Calendar, Clock, Users, MapPin, X, Store, CreditCard, ShieldCheck, CheckCircle2, QrCode } from 'lucide-react';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import api from '../../utils/axiosInstance';
import toast from 'react-hot-toast';

const ReservationHistory = () => {
    const { user } = useCustomerAuth();
    const [reservations, setReservations] = useState([]);
    const [loading, setLoading] = useState(true);

    const fetchReservations = async () => {
        try {
            setLoading(true);
            const localRes = JSON.parse(localStorage.getItem('customerReservations') || '[]');
            let serverRes = [];
            try {
                const res = await api.get('/reservations');
                if (Array.isArray(res.data)) {
                    serverRes = res.data.map(item => {
                        let dateStr = item.date;
                        try {
                            const d = new Date(item.date);
                            dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                        } catch (_) { }

                        return {
                            id: item._id ? ('RES-' + item._id.toString().slice(-6).toUpperCase()) : ('RES-' + Date.now().toString().slice(-6)),
                            rawId: item._id,
                            restaurantId: item.restaurant?._id || item.restaurant,
                            date: dateStr,
                            time: item.timeSlot || `${item.checkInTime || ''} - ${item.checkOutTime || ''}`.trim(),
                            guests: item.guestCount || 2,
                            type: item.seatingSetup || 'Middle / Central Dining',
                            seatingSetup: item.seatingSetup || 'Middle / Central Dining',
                            status: item.status || 'Confirmed',
                            paymentStatus: item.paymentStatus || 'Paid',
                            paymentAmount: item.paymentAmount || 99,
                            extendedHours: item.extendedHours || 0,
                            extensionFee: item.extensionFee || 0,
                            extensionStatus: item.extensionStatus || 'None',
                            totalAmount: item.totalAmount || ((item.paymentAmount || 99) + (item.extensionFee || 0)),
                            paymentMethod: item.paymentMethod || 'UPI Instant',
                            restaurantName: item.restaurant?.name || item.restaurantName || 'Restaurant',
                            branchName: item.branch?.name || '',
                            tableNumber: item.table?.tableNumber || null,
                            policyAccepted: item.policyAccepted !== false
                        };
                    });
                }
            } catch (apiErr) {
                console.warn('Backend reservations fetch skipped/error:', apiErr);
            }

            // Combine backend and local storage reservations, removing duplicate IDs
            const seenIds = new Set();
            const combined = [];
            for (const r of [...localRes, ...serverRes]) {
                const identifier = r.id || r._id || `${r.date}-${r.time}-${r.restaurantName}`;
                if (!seenIds.has(identifier)) {
                    seenIds.add(identifier);
                    combined.push(r);
                }
            }

            setReservations(combined);
        } catch (error) {
            console.error('Failed to load reservations', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchReservations();
    }, []);

    const [isExtendOpen, setIsExtendOpen] = useState(false);
    const [extendTarget, setExtendTarget] = useState(null);
    const [extraHours, setExtraHours] = useState(1);
    const [extendPaymentMethod, setExtendPaymentMethod] = useState('UPI');
    const [extendingLoading, setExtendingLoading] = useState(false);
    const [hourlyRate, setHourlyRate] = useState(99);

    const openExtendModal = async (res) => {
        setExtendTarget(res);
        setExtraHours(1);
        setExtendPaymentMethod('UPI');
        setIsExtendOpen(true);

        const restId = res.restaurantId || (res.restaurant?._id || res.restaurant);
        if (restId) {
            try {
                const rRes = await api.get(`/restaurants/${restId}`);
                const rate = rRes.data?.restaurantConfig?.reservationExtensionFee !== undefined
                    ? Number(rRes.data.restaurantConfig.reservationExtensionFee)
                    : (rRes.data?.restaurantConfig?.reservationFee !== undefined ? Number(rRes.data.restaurantConfig.reservationFee) : 99);
                setHourlyRate(rate);
            } catch (_) {
                setHourlyRate(99);
            }
        } else {
            setHourlyRate(99);
        }
    };

    const handleConfirmExtend = async (e) => {
        if (e && e.preventDefault) e.preventDefault();
        if (!extendTarget) return;

        setExtendingLoading(true);
        try {
            const targetId = extendTarget.rawId || extendTarget._id;
            const calculatedFee = hourlyRate * Number(extraHours);

            if (targetId) {
                await api.post(`/reservations/${targetId}/extend`, {
                    extraHours: Number(extraHours),
                    paymentMethod: extendPaymentMethod
                });
            }

            const shiftSlotString = (timeStr, h) => {
                try {
                    const str = String(timeStr || '').trim();
                    const parts = str.includes('-') ? str.split('-') : [str, str];
                    const start = parts[0].trim();
                    const end = parts[1].trim();
                    let [t, mod] = end.split(' ');
                    let [hrs, mins] = t.split(':').map(Number);
                    if (mod?.toUpperCase() === 'PM' && hrs < 12) hrs += 12;
                    if (mod?.toUpperCase() === 'AM' && hrs === 12) hrs = 0;
                    hrs = (hrs + Number(h)) % 24;
                    const newMod = hrs >= 12 ? 'PM' : 'AM';
                    const displayHrs = hrs % 12 || 12;
                    const newEnd = `${displayHrs}:${String(mins || '00').padStart(2, '0')} ${newMod}`;
                    return `${start} - ${newEnd}`;
                } catch (_) { return timeStr; }
            };

            const updated = reservations.map(r => {
                const isMatch = (targetId && (r.rawId === targetId || r._id === targetId)) || r.id === extendTarget.id;
                if (isMatch) {
                    const newSlot = shiftSlotString(r.time, extraHours);
                    return {
                        ...r,
                        time: newSlot,
                        extendedHours: (r.extendedHours || 0) + Number(extraHours),
                        extensionFee: (r.extensionFee || 0) + calculatedFee,
                        totalAmount: (r.totalAmount || r.paymentAmount || 99) + calculatedFee
                    };
                }
                return r;
            });

            setReservations(updated);
            localStorage.setItem('customerReservations', JSON.stringify(updated));
            toast.success(`Table timing extended by ${extraHours} hr! ₹${calculatedFee} extra amount recorded.`);
            setIsExtendOpen(false);
            fetchReservations();
        } catch (err) {
            console.error('Failed to extend reservation:', err);
            toast.error(err?.response?.data?.message || 'Failed to extend reservation');
        } finally {
            setExtendingLoading(false);
        }
    };

    const [isModifyOpen, setIsModifyOpen] = useState(false);
    const [modifyIdx, setModifyIdx] = useState(null);
    const [modifyDate, setModifyDate] = useState('');
    const [modifyTime, setModifyTime] = useState('');
    const [modifyGuests, setModifyGuests] = useState('2');
    const [modifySeating, setModifySeating] = useState('indoor');

    const openModifyModal = (res, idx) => {
        setModifyIdx(idx);
        
        let rawDate = '';
        try {
            const d = new Date(res.date);
            rawDate = d.toISOString().split('T')[0];
        } catch (e) {}
        setModifyDate(rawDate);

        let rawTime = '';
        if (res.time === '5:00 PM') rawTime = '17:00';
        else if (res.time === '5:30 PM') rawTime = '17:30';
        else if (res.time === '6:00 PM') rawTime = '18:00';
        else if (res.time === '6:30 PM') rawTime = '18:30';
        else if (res.time === '7:00 PM') rawTime = '19:00';
        else if (res.time === '7:30 PM') rawTime = '19:30';
        else if (res.time === '8:00 PM') rawTime = '20:00';
        else if (res.time === '8:30 PM') rawTime = '20:30';
        else if (res.time === '9:00 PM') rawTime = '21:00';
        setModifyTime(rawTime);

        setModifyGuests(res.guests.toString());
        setModifySeating(res.type === 'Indoor' ? 'indoor' : res.type === 'Outdoor' ? 'outdoor' : 'bar');
        setIsModifyOpen(true);
    };

    const handleSaveModify = (e) => {
        e.preventDefault();
        
        let formattedTime = modifyTime;
        if (modifyTime === '17:00') formattedTime = '5:00 PM';
        else if (modifyTime === '17:30') formattedTime = '5:30 PM';
        else if (modifyTime === '18:00') formattedTime = '6:00 PM';
        else if (modifyTime === '18:30') formattedTime = '6:30 PM';
        else if (modifyTime === '19:00') formattedTime = '7:00 PM';
        else if (modifyTime === '19:30') formattedTime = '7:30 PM';
        else if (modifyTime === '20:00') formattedTime = '8:00 PM';
        else if (modifyTime === '20:30') formattedTime = '8:30 PM';
        else if (modifyTime === '21:00') formattedTime = '9:00 PM';

        let formattedDate = modifyDate;
        try {
            const d = new Date(modifyDate);
            formattedDate = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        } catch (err) {}

        const updatedReservations = [...reservations];
        updatedReservations[modifyIdx] = {
            ...updatedReservations[modifyIdx],
            date: formattedDate,
            time: formattedTime,
            guests: parseInt(modifyGuests) || 2,
            type: modifySeating === 'indoor' ? 'Indoor' : modifySeating === 'outdoor' ? 'Outdoor' : 'Bar'
        };

        setReservations(updatedReservations);

        const localRes = JSON.parse(localStorage.getItem('customerReservations') || '[]');
        if (modifyIdx < localRes.length) {
            localRes[modifyIdx] = {
                ...localRes[modifyIdx],
                date: formattedDate,
                time: formattedTime,
                guests: parseInt(modifyGuests) || 2,
                type: modifySeating === 'indoor' ? 'Indoor' : modifySeating === 'outdoor' ? 'Outdoor' : 'Bar'
            };
            localStorage.setItem('customerReservations', JSON.stringify(localRes));
        }

        setIsModifyOpen(false);
    };

    const [isCancelOpen, setIsCancelOpen] = useState(false);
    const [cancelIdx, setCancelIdx] = useState(null);

    const openCancelModal = (idx) => {
        setCancelIdx(idx);
        setIsCancelOpen(true);
    };

    const handleConfirmCancel = () => {
        const updatedReservations = [...reservations];
        updatedReservations[cancelIdx] = {
            ...updatedReservations[cancelIdx],
            status: 'Cancelled',
            statusColor: 'bg-red-50 text-red-700 border-red-100'
        };
        setReservations(updatedReservations);

        const localRes = JSON.parse(localStorage.getItem('customerReservations') || '[]');
        if (cancelIdx < localRes.length) {
            localRes[cancelIdx] = {
                ...localRes[cancelIdx],
                status: 'Cancelled',
                statusColor: 'bg-red-50 text-red-700 border-red-100'
            };
            localStorage.setItem('customerReservations', JSON.stringify(localRes));
        }

        setIsCancelOpen(false);
    };

    return (
        <div className="bg-gray-50 min-h-screen py-10 pb-24">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
                
                {/* Header */}
                <div className="flex items-center gap-4 mb-8">
                    <Link to="/profile" className="p-2 bg-white rounded-xl shadow-sm hover:text-orange-600 transition-colors">
                        <ChevronLeft size={24} />
                    </Link>
                    <div>
                        <h1 className="text-3xl font-bold text-gray-900 font-sans tracking-tight">Table Booking History</h1>
                        <p className="text-gray-500">View your past, active, and upcoming table reservations with deposit receipts.</p>
                    </div>
                </div>

                <div className="space-y-6">
                    {loading ? (
                        <div className="text-center py-20 text-gray-500">Loading reservations...</div>
                    ) : reservations.length === 0 ? (
                        <div className="text-center py-20 bg-white rounded-3xl p-8 border border-gray-100 text-gray-500">
                            <Calendar size={48} className="mx-auto text-gray-300 mb-4" />
                            <h3 className="text-xl font-bold text-gray-900 mb-1">No Bookings Found</h3>
                            <p className="text-gray-500 mb-6">You haven't reserved any tables yet.</p>
                            <Link to="/explore" className="bg-orange-600 hover:bg-orange-700 text-white font-bold px-6 py-3 rounded-xl shadow-md transition-colors">
                                Book a Table
                            </Link>
                        </div>
                    ) : (
                        reservations.map((res, idx) => (
                            <div key={idx} className="bg-white rounded-3xl p-6 md:p-7 shadow-sm border border-gray-100 transition-all hover:border-orange-200 hover:shadow-md space-y-5">
                                {/* Top Header: Restaurant Name, ID & Status */}
                                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100">
                                    <div className="flex items-center gap-3">
                                        <div className="w-11 h-11 bg-orange-50 text-orange-600 rounded-2xl flex items-center justify-center shrink-0">
                                            <Store size={22} />
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2">
                                                <h2 className="text-lg font-black text-gray-900">{res.restaurantName || 'Restaurant'}</h2>
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-gray-100 text-gray-600">
                                                    {res.id || `#RES-${idx + 1}`}
                                                </span>
                                            </div>
                                            {res.branchName && (
                                                <p className="text-xs text-gray-400 font-medium flex items-center gap-1 mt-0.5">
                                                    <MapPin size={12} /> {res.branchName}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2.5 flex-wrap">
                                        {res.extendedHours > 0 && (
                                            <span className="px-2.5 py-1 rounded-full text-xs font-black bg-amber-50 text-amber-800 border border-amber-300 flex items-center gap-1">
                                                ⏱️ +{res.extendedHours}h Extended
                                            </span>
                                        )}
                                        <span className={`px-3 py-1 rounded-full text-xs font-black border flex items-center gap-1.5 ${
                                            res.status === 'Confirmed'
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : res.status === 'Cancelled'
                                                ? 'bg-red-50 text-red-700 border-red-200'
                                                : 'bg-gray-100 text-gray-700 border-gray-200'
                                        }`}>
                                            <CheckCircle2 size={13} /> {res.status}
                                        </span>
                                        {res.status === 'Confirmed' && (
                                            <button 
                                                onClick={() => openExtendModal(res)}
                                                className="text-xs bg-orange-600 hover:bg-orange-700 text-white font-bold px-3 py-1.5 rounded-xl shadow-xs transition-colors flex items-center gap-1 cursor-pointer"
                                                title="Extend table booking timing"
                                            >
                                                <Clock size={13} />
                                                <span>Extend Timing</span>
                                            </button>
                                        )}
                                        {res.status === 'Confirmed' && (
                                            <button 
                                                onClick={() => openCancelModal(idx)}
                                                className="text-xs text-red-600 hover:text-red-700 font-bold px-2.5 py-1.5 rounded-lg border border-red-200 hover:bg-red-50 transition-colors cursor-pointer"
                                                title="Cancel this reservation"
                                            >
                                                Cancel
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Key Details Grid */}
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                                    <div className="bg-gray-50/80 p-3 rounded-2xl border border-gray-100">
                                        <span className="text-[11px] font-bold text-gray-400 uppercase block mb-1 flex items-center gap-1">
                                            <Calendar size={13} className="text-orange-600" /> Date
                                        </span>
                                        <p className="text-sm font-black text-gray-900">{res.date}</p>
                                    </div>

                                    <div className="bg-gray-50/80 p-3 rounded-2xl border border-gray-100">
                                        <span className="text-[11px] font-bold text-gray-400 uppercase block mb-1 flex items-center gap-1">
                                            <Clock size={13} className="text-orange-600" /> Hourly Slot
                                        </span>
                                        <p className="text-sm font-black text-gray-900">{res.time}</p>
                                    </div>

                                    <div className="bg-gray-50/80 p-3 rounded-2xl border border-gray-100">
                                        <span className="text-[11px] font-bold text-gray-400 uppercase block mb-1 flex items-center gap-1">
                                            <Users size={13} className="text-orange-600" /> Party Size
                                        </span>
                                        <p className="text-sm font-black text-gray-900">{res.guests} Guests</p>
                                    </div>

                                    <div className="bg-gray-50/80 p-3 rounded-2xl border border-gray-100">
                                        <span className="text-[11px] font-bold text-gray-400 uppercase block mb-1 flex items-center gap-1">
                                            <MapPin size={13} className="text-orange-600" /> Seating Area
                                        </span>
                                        <p className="text-sm font-black text-gray-900 truncate" title={res.seatingSetup || res.type}>
                                            {res.seatingSetup || res.type || 'Central Dining'}
                                        </p>
                                    </div>
                                </div>

                                {/* Table & Deposit Banner */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                                            <CreditCard size={16} />
                                        </div>
                                        <div>
                                            <p className="text-xs font-black text-emerald-900">
                                                ✓ Advance Deposit ₹{res.totalAmount || res.paymentAmount || 99} Paid {res.extendedHours > 0 ? `(Initial ₹${res.paymentAmount || 99} + Extra ₹${res.extensionFee || 0})` : ''} via {res.paymentMethod || 'UPI Instant'}
                                            </p>
                                            <p className="text-[11px] font-medium text-emerald-700">
                                                100% bill deductible at your restaurant dining counter
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 self-start sm:self-auto">
                                        <span className="text-xs font-bold px-3 py-1 bg-white border border-emerald-300 rounded-xl text-emerald-800 shadow-2xs">
                                            {res.tableNumber ? `Table #${res.tableNumber}` : 'Table: Auto-allocated on arrival'}
                                        </span>
                                    </div>
                                </div>

                                {/* Arrival Policy Disclaimer Notice */}
                                <div className="flex items-start gap-2 pt-1 text-[11px] text-amber-800 bg-amber-50/60 p-2.5 rounded-xl border border-amber-200/60 font-medium">
                                    <ShieldCheck size={15} className="text-amber-600 shrink-0 mt-0.5" />
                                    <span>
                                        <strong>Arrival Window:</strong> Please arrive within your reserved slot ({res.time}). Dining offers and discounts apply exclusively within your scheduled timing.
                                    </span>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* Modify Modal */}
            {isModifyOpen && (
                <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl border border-gray-100 animate-in zoom-in duration-200 relative">
                        <button 
                            onClick={() => setIsModifyOpen(false)}
                            className="absolute right-4 top-4 p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-50 rounded-full transition-colors"
                        >
                            <X size={20} />
                        </button>
                        <h2 className="text-xl font-bold text-gray-900 mb-6">Modify Reservation</h2>
                        <form onSubmit={handleSaveModify} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-1">Date</label>
                                <input 
                                    type="date" 
                                    value={modifyDate}
                                    onChange={(e) => setModifyDate(e.target.value)}
                                    className="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none focus:border-orange-500 text-sm"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-1">Time</label>
                                <select 
                                    value={modifyTime}
                                    onChange={(e) => setModifyTime(e.target.value)}
                                    className="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none focus:border-orange-500 text-sm"
                                    required
                                >
                                    <option value="">Select time...</option>
                                    <option value="17:00">5:00 PM</option>
                                    <option value="17:30">5:30 PM</option>
                                    <option value="18:00">6:00 PM</option>
                                    <option value="18:30">6:30 PM</option>
                                    <option value="19:00">7:00 PM</option>
                                    <option value="19:30">7:30 PM</option>
                                    <option value="20:00">8:00 PM</option>
                                    <option value="20:30">8:30 PM</option>
                                    <option value="21:00">9:00 PM</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-1">Guests</label>
                                <select 
                                    value={modifyGuests}
                                    onChange={(e) => setModifyGuests(e.target.value)}
                                    className="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none focus:border-orange-500 text-sm"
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
                                <label className="block text-xs font-bold text-gray-400 uppercase mb-1">Seating Area</label>
                                <select 
                                    value={modifySeating}
                                    onChange={(e) => setModifySeating(e.target.value)}
                                    className="w-full px-3 py-2 border border-gray-200 rounded-xl outline-none focus:border-orange-500 text-sm"
                                >
                                    <option value="indoor">Indoor Dining</option>
                                    <option value="outdoor">Outdoor Terrace</option>
                                    <option value="bar">Bar Lounge</option>
                                </select>
                            </div>
                            <div className="flex gap-4 pt-2">
                                <button 
                                    type="button"
                                    onClick={() => setIsModifyOpen(false)}
                                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-3 rounded-xl transition-colors text-sm"
                                >
                                    Cancel
                                </button>
                                <button 
                                    type="submit" 
                                    className="flex-1 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded-xl transition-colors text-sm shadow-md"
                                >
                                    Save Changes
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {/* Cancel Modal */}
            {isCancelOpen && (
                <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl p-6 md:p-8 max-w-sm w-full shadow-2xl border border-gray-100 animate-in zoom-in duration-200 text-center">
                        <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4 text-red-600">
                            <X size={32} />
                        </div>
                        <h2 className="text-xl font-bold text-gray-900 mb-2">Cancel Reservation?</h2>
                        <p className="text-sm text-gray-500 mb-6">Are you sure you want to cancel this table reservation? This action cannot be undone.</p>
                        <div className="flex gap-4">
                            <button 
                                type="button"
                                onClick={() => setIsCancelOpen(false)}
                                className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-3 rounded-xl transition-colors text-sm"
                            >
                                Keep Booking
                            </button>
                            <button 
                                type="button"
                                onClick={handleConfirmCancel}
                                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3 rounded-xl transition-colors text-sm shadow-md shadow-red-600/10"
                            >
                                Yes, Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* Extend Timing Modal */}
            {isExtendOpen && extendTarget && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl border border-gray-100 animate-in zoom-in duration-200 relative">
                        <button 
                            onClick={() => setIsExtendOpen(false)}
                            className="absolute right-4 top-4 p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-50 rounded-full transition-colors cursor-pointer"
                        >
                            <X size={20} />
                        </button>

                        <div className="flex items-center gap-2.5 mb-4">
                            <div className="w-10 h-10 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center font-bold">
                                <Clock size={20} />
                            </div>
                            <div>
                                <h2 className="text-lg font-black text-gray-900">Extend Dining Timing</h2>
                                <p className="text-xs text-gray-500 font-medium">{extendTarget.restaurantName} • {extendTarget.seatingSetup}</p>
                            </div>
                        </div>

                        <div className="bg-orange-50/60 border border-orange-200/80 rounded-2xl p-3.5 mb-4 space-y-1">
                            <div className="flex justify-between text-xs">
                                <span className="text-gray-500 font-semibold">Current Reserved Slot:</span>
                                <span className="font-black text-gray-900">{extendTarget.time}</span>
                            </div>
                            <div className="flex justify-between text-xs">
                                <span className="text-gray-500 font-semibold">Extension Hourly Rate:</span>
                                <span className="font-bold text-orange-700">₹{hourlyRate} / extra hour</span>
                            </div>
                        </div>

                        <form onSubmit={handleConfirmExtend} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-600 uppercase mb-2">
                                    Select Additional Dining Hours
                                </label>
                                <div className="grid grid-cols-3 gap-2">
                                    {[1, 2, 3].map(h => (
                                        <button
                                            key={h}
                                            type="button"
                                            onClick={() => setExtraHours(h)}
                                            className={`py-2.5 px-3 rounded-xl border text-xs font-black transition-all cursor-pointer ${
                                                extraHours === h
                                                    ? 'bg-orange-600 text-white border-orange-600 shadow-sm shadow-orange-600/30'
                                                    : 'bg-gray-50 hover:bg-gray-100 text-gray-700 border-gray-200'
                                            }`}
                                        >
                                            +{h} {h === 1 ? 'Hour' : 'Hours'}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Extension Fee Breakdown */}
                            <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-4 space-y-2">
                                <div className="flex justify-between items-center text-xs">
                                    <span className="text-emerald-800 font-semibold">Extra Extension Fee ({extraHours} × ₹{hourlyRate}):</span>
                                    <span className="text-base font-black text-emerald-950">₹{hourlyRate * extraHours}</span>
                                </div>
                                <p className="text-[11px] text-emerald-700 font-medium">
                                    ✓ 100% bill deductible. The table will remain reserved exclusively for your party during this extended duration.
                                </p>
                            </div>

                            {/* Payment Options */}
                            <div>
                                <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                    Payment Method for Extension
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setExtendPaymentMethod('UPI')}
                                        className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                                            extendPaymentMethod === 'UPI'
                                                ? 'bg-emerald-600 text-white border-emerald-600'
                                                : 'bg-white text-gray-700 border-gray-200'
                                        }`}
                                    >
                                        <QrCode size={14} /> UPI Instant
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setExtendPaymentMethod('Card')}
                                        className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                                            extendPaymentMethod === 'Card'
                                                ? 'bg-emerald-600 text-white border-emerald-600'
                                                : 'bg-white text-gray-700 border-gray-200'
                                        }`}
                                    >
                                        <CreditCard size={14} /> Card / NetBanking
                                    </button>
                                </div>
                            </div>

                            <div className="flex gap-3 pt-2">
                                <button 
                                    type="button"
                                    onClick={() => setIsExtendOpen(false)}
                                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-3 rounded-xl transition-colors text-xs cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button 
                                    type="submit"
                                    disabled={extendingLoading}
                                    className="flex-2 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded-xl transition-colors text-xs shadow-md shadow-orange-600/20 cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
                                >
                                    {extendingLoading ? (
                                        <>
                                            <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin"></span>
                                            <span>Processing...</span>
                                        </>
                                    ) : (
                                        <span>Pay ₹{hourlyRate * extraHours} & Extend Table</span>
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ReservationHistory;
