import { useState, useEffect } from 'react';
import { Search, Calendar as CalendarIcon, CalendarCheck, Users, Plus, Check, X, ShieldAlert, CreditCard, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { filterIndianMobile } from '../../utils/phoneValidator';

const getStatusStyle = (status) => {
    switch (status) {
        case 'Confirmed': return 'bg-blue-50 text-blue-700 border-blue-200';
        case 'Seated': return 'bg-green-50 text-green-700 border-green-200';
        case 'Cancelled': return 'bg-red-50 text-red-700 border-red-200';
        case 'Completed': return 'bg-gray-100 text-gray-700 border-gray-300';
        default: return 'bg-gray-50 text-gray-700 border-gray-200';
    }
};

const ReservationManagement = () => {
    const { api } = useAuth();
    const [reservations, setReservations] = useState(() => {
        try {
            const cached = sessionStorage.getItem('restosys_reservations');
            return cached ? JSON.parse(cached) : [];
        } catch { return []; }
    });
    const [branches, setBranches] = useState(() => {
        try {
            const cached = sessionStorage.getItem('restosys_branches');
            return cached ? JSON.parse(cached) : [];
        } catch { return []; }
    });
    const [tables, setTables] = useState([]);
    const [loading, setLoading] = useState(() => !sessionStorage.getItem('restosys_reservations'));
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isPolicyModalOpen, setIsPolicyModalOpen] = useState(false);
    const [policyText, setPolicyText] = useState("If you don't arrive within your reserved time slot, restaurant offers and discounts will not be allowed for extra timing or delayed seating.");
    const [feeAmount, setFeeAmount] = useState(99);
    const [extensionFeeAmount, setExtensionFeeAmount] = useState(99);
    const [savingPolicy, setSavingPolicy] = useState(false);
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [searchQuery, setSearchQuery] = useState('');

    const getDynamicTimings = (bookingDate) => {
        const todayStr = new Date().toISOString().split('T')[0];
        const isToday = bookingDate === todayStr;

        if (isToday) {
            const now = new Date();
            let h = now.getHours();
            let m = now.getMinutes();
            if (m < 30) {
                m = 30;
            } else {
                h += 1;
                m = 0;
            }
            if (h < 11) {
                h = 12;
                m = 0;
            } else if (h >= 22) {
                h = 21;
                m = 0;
            }
            const inH = String(h).padStart(2, '0');
            const inM = String(m).padStart(2, '0');
            const outH = String(Math.min(23, h + 2)).padStart(2, '0');
            return {
                checkIn: `${inH}:${inM}`,
                checkOut: `${outH}:${inM}`
            };
        }

        // Standard dynamic restaurant & hotel dining service hours:
        return {
            checkIn: '12:30',
            checkOut: '14:30'
        };
    };

    const initialTimes = getDynamicTimings(new Date().toISOString().split('T')[0]);

    const [formData, setFormData] = useState({
        guestName: '',
        guestPhone: '',
        date: date,
        checkInTime: initialTimes.checkIn,
        checkOutTime: initialTimes.checkOut,
        timeSlot: `${initialTimes.checkIn} - ${initialTimes.checkOut}`,
        guestCount: 2,
        branch: '',
        table: ''
    });

    const handleBookingDateChange = (newDate) => {
        const times = getDynamicTimings(newDate);
        setFormData(prev => ({
            ...prev,
            date: newDate,
            checkInTime: times.checkIn,
            checkOutTime: times.checkOut,
            timeSlot: `${times.checkIn} - ${times.checkOut}`
        }));
    };

    const handleCheckInChange = (newCheckIn) => {
        if (!newCheckIn) {
            setFormData(prev => ({ ...prev, checkInTime: '', timeSlot: '' }));
            return;
        }
        const [h, m] = newCheckIn.split(':').map(Number);
        const outH = String(Math.min(23, (h + 2) % 24)).padStart(2, '0');
        const outM = String(m).padStart(2, '0');
        const newOut = `${outH}:${outM}`;
        setFormData(prev => ({
            ...prev,
            checkInTime: newCheckIn,
            checkOutTime: newOut,
            timeSlot: `${newCheckIn} - ${newOut}`
        }));
    };

    const handleCheckOutChange = (newCheckOut) => {
        setFormData(prev => ({
            ...prev,
            checkOutTime: newCheckOut,
            timeSlot: `${prev.checkInTime || '12:00'} - ${newCheckOut}`
        }));
    };

    const fetchData = async () => {
        let capTimer = setTimeout(() => setLoading(false), 1200);
        try {
            const [resRes, branchesRes, tablesRes] = await Promise.all([
                api.get('/reservations', { timeout: 3500 }).catch(() => ({ data: [] })),
                api.get('/branches', { timeout: 3500 }).catch(() => ({ data: [] })),
                api.get('/tables', { timeout: 3500 }).catch(() => ({ data: [] }))
            ]);
            const rList = Array.isArray(resRes.data) ? resRes.data : [];
            const bList = Array.isArray(branchesRes.data) ? branchesRes.data : [];
            const tList = Array.isArray(tablesRes.data) ? tablesRes.data : [];

            setReservations(rList);
            setBranches(bList);
            setTables(tList);

            try {
                sessionStorage.setItem('restosys_reservations', JSON.stringify(rList));
                sessionStorage.setItem('restosys_branches', JSON.stringify(bList));
            } catch (_) { }

            if (bList.length > 0 && !formData.branch) {
                setFormData(prev => ({ ...prev, branch: bList[0]._id }));
            }

            // Also load live policy & fee settings
            try {
                const cfgRes = await api.get('/restaurants/mine/config');
                if (cfgRes.data?.restaurantConfig) {
                    if (cfgRes.data.restaurantConfig.reservationPolicy) {
                        setPolicyText(cfgRes.data.restaurantConfig.reservationPolicy);
                    }
                    if (cfgRes.data.restaurantConfig.reservationFee !== undefined) {
                        setFeeAmount(Number(cfgRes.data.restaurantConfig.reservationFee));
                    }
                    if (cfgRes.data.restaurantConfig.reservationExtensionFee !== undefined) {
                        setExtensionFeeAmount(Number(cfgRes.data.restaurantConfig.reservationExtensionFee));
                    }
                }
            } catch (_) { }
        } catch (error) {
            console.error('Failed to fetch data', error);
        } finally {
            clearTimeout(capTimer);
            setLoading(false);
        }
    };

    const handleSavePolicy = async (e) => {
        e.preventDefault();
        setSavingPolicy(true);
        try {
            await api.put('/restaurants/mine/config', {
                reservationPolicy: policyText,
                reservationFee: Number(feeAmount),
                reservationExtensionFee: Number(extensionFeeAmount)
            });
            toast.success('Reservation policy, deposit & extension fees updated successfully!');
            setIsPolicyModalOpen(false);
        } catch (err) {
            toast.error(err?.response?.data?.message || 'Failed to update reservation policy');
        } finally {
            setSavingPolicy(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        const trimmedGuest = String(formData.guestName || '').trim();
        if (!trimmedGuest || trimmedGuest.length > 20) {
            toast.error('Guest name must be between 1 and 20 characters.');
            return;
        }
        if (!/^[6-9]\d{9}$/.test(formData.guestPhone)) {
            toast.error('Please enter a valid 10-digit phone number starting with 6, 7, 8, or 9.');
            return;
        }
        const todayLocal = new Date().toLocaleDateString('en-CA');
        if (formData.date < todayLocal) {
            toast.error('Reservation date cannot be in the past.');
            return;
        }
        if (formData.date === todayLocal && formData.checkInTime) {
            const now = new Date();
            const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            if (formData.checkInTime < currentHHMM) {
                toast.error('Cannot book a past check-in time for today.');
                return;
            }
        }
        try {
            const finalData = {
                ...formData,
                timeSlot: formData.checkInTime && formData.checkOutTime
                    ? `${formData.checkInTime} - ${formData.checkOutTime}`
                    : (formData.checkInTime || formData.timeSlot || '12:00')
            };
            await api.post('/reservations', finalData);
            fetchData();
            setIsModalOpen(false);
            const defaultTimes = getDynamicTimings(date);
            setFormData({
                guestName: '',
                guestPhone: '',
                date: date,
                checkInTime: defaultTimes.checkIn,
                checkOutTime: defaultTimes.checkOut,
                timeSlot: `${defaultTimes.checkIn} - ${defaultTimes.checkOut}`,
                guestCount: 2,
                branch: branches[0]?._id || '',
                table: ''
            });
            toast.success('Booking created successfully');
        } catch (error) {
            console.error('Failed to create booking', error);
            toast.error(error.response?.data?.message || 'Error creating booking');
        }
    };

    const handleUpdateStatus = async (id, status) => {
        try {
            const { data } = await api.patch(`/reservations/${id}/status`, { status });
            setReservations(prev => prev.map(r => (r._id === id ? { ...r, status: data?.status || status } : r)));
            toast.success(`Reservation ${status.toLowerCase()}!`);
            fetchData();
        } catch (error) {
            console.error('Failed to update status', error);
            toast.error(error?.response?.data?.message || 'Failed to update reservation status');
        }
    };

    // Filter reservations by selected date and search query
    const filteredReservations = reservations.filter(r => {
        const rDateStr = r.date ? (typeof r.date === 'string' ? r.date.split('T')[0] : new Date(r.date).toISOString().split('T')[0]) : '';
        const matchesDate = !date || rDateStr === date;
        const matchesSearch = (r.guestName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
            (r.guestPhone || '').includes(searchQuery);
        return matchesDate && matchesSearch;
    });

    // Calculate dynamic stats for the selected date
    const totalGuests = filteredReservations.reduce((sum, r) => sum + r.guestCount, 0);
    const activeBookings = filteredReservations.filter(r => r.status === 'Confirmed' || r.status === 'Seated').length;

    // Filter available tables based on selected branch
    const availableTables = tables.filter(t => {
        const tBranch = t.branchId?._id || t.branchId || t.branch;
        return (!formData.branch || String(tBranch) === String(formData.branch));
    });

    return (
        <div className="p-4 sm:p-6 md:p-8 max-w-[1800px] w-full mx-auto space-y-6 relative">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white" style={{ fontFamily: 'Poppins, sans-serif' }}>Reservations</h2>
                    <p className="text-gray-500 text-sm mt-1 dark:text-slate-400">Manage table bookings, arrival policy, and capacity planning.</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={() => setIsPolicyModalOpen(true)}
                        className="bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700/60 px-4 py-2.5 rounded-xl font-bold transition-colors flex items-center gap-2 text-sm cursor-pointer shadow-xs"
                    >
                        <ShieldAlert size={17} className="text-amber-600 dark:text-amber-400" />
                        <span>Policy & Fee Settings</span>
                    </button>
                    <button
                        onClick={() => {
                            const curTimes = getDynamicTimings(date);
                            setFormData(prev => ({
                                ...prev,
                                date: date,
                                checkInTime: curTimes.checkIn,
                                checkOutTime: curTimes.checkOut,
                                timeSlot: `${curTimes.checkIn} - ${curTimes.checkOut}`
                            }));
                            setIsModalOpen(true);
                        }}
                        className="bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-xl font-bold transition-colors flex items-center gap-2 text-sm shadow-md shadow-green-900/10 cursor-pointer"
                        style={{ fontFamily: 'Outfit, sans-serif' }}
                    >
                        <Plus size={18} /> New Booking
                    </button>
                </div>
            </div>

            {/* Controls - Search First on Left, Date Calendar on Right Corner */}
            <div className="bg-white dark:bg-slate-800 p-3 sm:p-4 rounded-xl shadow-xs border border-gray-100 dark:border-slate-700/60 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1 sm:max-w-md">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={17} />
                    <input
                        type="text"
                        placeholder="Search name or phone..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-gray-50 dark:bg-slate-700/50 border border-gray-200 dark:border-slate-600 rounded-lg text-sm text-gray-800 dark:text-white focus:outline-none focus:border-green-500 transition-all"
                    />
                </div>
                <div className="flex items-center gap-2 bg-gray-50 dark:bg-slate-700/50 px-3 py-2 rounded-lg border border-gray-200 dark:border-slate-600 shrink-0 self-start sm:self-auto">
                    <CalendarCheck size={16} className="text-gray-400 dark:text-slate-400 shrink-0" />
                    <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="bg-transparent text-sm text-gray-800 dark:text-white font-semibold focus:outline-none cursor-pointer"
                    />
                </div>
            </div>

            {/* Main Content Area */}
            {loading ? (
                <div className="flex justify-center p-20">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600"></div>
                </div>
            ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                    {/* Reservation List */}
                    <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden flex flex-col min-h-[600px] dark:bg-slate-900 dark:border-slate-800">
                        <div className="p-5 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 dark:border-slate-800">
                            <h3 className="font-bold text-gray-800 dark:text-slate-100" style={{ fontFamily: 'Poppins, sans-serif' }}>Booking Schedule</h3>
                            <div className="flex gap-2 text-sm">
                                <span className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-blue-500"></div> Confirmed</span>
                                <span className="flex items-center gap-1.5 ml-3"><div className="w-2 h-2 rounded-full bg-green-500"></div> Seated</span>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto divide-y divide-gray-50 dark:divide-slate-800">
                            {filteredReservations.length === 0 ? (
                                <div className="p-8 text-center text-gray-500 dark:text-slate-400">No reservations for this date.</div>
                            ) : (
                                filteredReservations.map((res) => (
                                    <div key={res._id} className="p-4 hover:bg-green-50/30 dark:hover:bg-slate-800/50 transition-colors flex items-center gap-4 group">
                                        <div className="text-center min-w-[95px] shrink-0 border-r border-gray-100 pr-3 dark:border-slate-800">
                                            <p className="font-bold text-gray-900 text-xs sm:text-sm leading-tight dark:text-white">
                                                {res.timeSlot || res.checkInTime || 'Hourly Slot'}
                                            </p>
                                            {res.checkOutTime && (
                                                <p className="text-[11px] font-semibold text-gray-400 mt-0.5">
                                                    Out: {res.checkOutTime}
                                                </p>
                                            )}
                                        </div>

                                        <div className="flex-1 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <h4 className="font-bold text-gray-800 text-base dark:text-slate-100">{res.guestName}</h4>
                                                    {res.seatingSetup && (
                                                        <span className="text-[10px] bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 px-2 py-0.5 rounded-md font-bold border border-purple-200 dark:border-purple-800/60">
                                                            {res.seatingSetup}
                                                        </span>
                                                    )}
                                                    {res.paymentStatus === 'Paid' && (
                                                        <span className="text-[10px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 rounded-md font-black border border-emerald-200 dark:border-emerald-800/60">
                                                            ₹{res.totalAmount || res.paymentAmount || 99} Paid ({res.paymentMethod || 'UPI'})
                                                        </span>
                                                    )}
                                                    {res.extendedHours > 0 && (
                                                        <span className="text-[10px] bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 rounded-md font-black border border-amber-300 dark:border-amber-800/60">
                                                            ⏱️ +{res.extendedHours}h Extended (+₹{res.extensionFee || 0})
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-4 mt-1 text-sm text-gray-500 font-medium dark:text-slate-400">
                                                    <span className="flex items-center gap-1"><Users size={14} className="text-gray-400" /> {res.guestCount} guests</span>
                                                    <span className="flex items-center gap-1">{res.guestPhone}</span>
                                                    {res.guestEmail && <span className="hidden sm:inline text-xs text-gray-400">({res.guestEmail})</span>}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-4">
                                                <div className="text-right">
                                                    <span className={`inline-block px-2.5 py-1 rounded text-xs font-bold uppercase tracking-wide border ${getStatusStyle(res.status)}`}>
                                                        {res.status}
                                                    </span>
                                                    <p className="text-sm font-bold text-gray-700 mt-1 dark:text-slate-200">
                                                        {res.table ? `Table ${res.table.tableNumber || res.table.number || ''}` : 'Unassigned'}
                                                    </p>
                                                </div>

                                                {/* Actions */}
                                                {res.status === 'Pending' && (
                                                    <div className="flex gap-2 transition-opacity">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleUpdateStatus(res._id, 'Confirmed')}
                                                            className="px-2.5 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer" title="Accept Reservation"
                                                        >
                                                            <Check size={14} /> Accept
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleUpdateStatus(res._id, 'Cancelled')}
                                                            className="px-2.5 py-1.5 bg-red-100 text-red-700 hover:bg-red-200 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer" title="Decline Reservation"
                                                        >
                                                            <X size={14} /> Decline
                                                        </button>
                                                    </div>
                                                )}
                                                {res.status === 'Confirmed' && (
                                                    <div className="flex gap-2 transition-opacity">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleUpdateStatus(res._id, 'Seated')}
                                                            className="p-2 bg-green-100 text-green-700 rounded-lg hover:bg-green-200 transition-colors cursor-pointer" title="Seat Guest"
                                                        >
                                                            <Check size={18} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleUpdateStatus(res._id, 'Cancelled')}
                                                            className="p-2 bg-red-100 text-red-700 rounded-lg hover:bg-red-200 transition-colors cursor-pointer" title="Cancel Booking"
                                                        >
                                                            <X size={18} />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>

                    {/* Sidebar Stats */}
                    <div className="space-y-6">
                        {/* Capacity Overview */}
                        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
                            <h3 className="font-bold text-slate-800 dark:text-slate-100 mb-4 text-base" style={{ fontFamily: 'Poppins, sans-serif' }}>Capacity Overview</h3>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/40">
                                    <p className="text-emerald-700 dark:text-emerald-300 text-xs font-bold uppercase tracking-wider">Expected Guests</p>
                                    <p className="text-3xl font-extrabold text-emerald-950 dark:text-emerald-100 mt-1">{totalGuests}</p>
                                </div>
                                <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900/40">
                                    <p className="text-blue-700 dark:text-blue-300 text-xs font-bold uppercase tracking-wider">Active Bookings</p>
                                    <p className="text-3xl font-extrabold text-blue-950 dark:text-blue-100 mt-1">{activeBookings}</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* New Booking Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" onClick={() => setIsModalOpen(false)}></div>
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-md relative z-10 overflow-hidden animate-in fade-in zoom-in-95 duration-200 dark:bg-slate-900">
                        <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50 dark:border-slate-800">
                            <h3 className="font-bold text-gray-900 text-lg dark:text-white">New Reservation</h3>
                            <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-gray-600 transition-colors">
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleSubmit} className="p-6 space-y-4">
                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-200">Guest Name</label>
                                    <span className="text-[11px] text-gray-400">{(formData.guestName || '').length}/20</span>
                                </div>
                                <input
                                    type="text"
                                    required
                                    maxLength={20}
                                    value={formData.guestName}
                                    onChange={(e) => setFormData({ ...formData, guestName: e.target.value.slice(0, 20) })}
                                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                />
                                {formData.guestName.length >= 20 && (
                                    <p className="text-[11px] text-amber-600 mt-1 font-medium">Maximum 20 characters reached.</p>
                                )}
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1 dark:text-slate-200">Phone Number</label>
                                <input
                                    type="tel"
                                    required
                                    maxLength={10}
                                    placeholder="10-digit mobile number"
                                    value={formData.guestPhone}
                                    onChange={(e) => {
                                        const clean = filterIndianMobile(e.target.value);
                                        if (e.target.value && !clean) toast.error('Mobile number must start with 6, 7, 8, or 9');
                                        setFormData({ ...formData, guestPhone: clean });
                                    }}
                                    className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all font-mono dark:bg-slate-950 dark:border-slate-800"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1 dark:text-slate-200">Reservation Date</label>
                                    <input
                                        type="date"
                                        required
                                        min={new Date().toLocaleDateString('en-CA')}
                                        value={formData.date}
                                        onChange={(e) => handleBookingDateChange(e.target.value)}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all font-medium dark:bg-slate-950 dark:border-slate-800"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1 dark:text-slate-200">Party Size</label>
                                    <input
                                        type="number"
                                        min="1"
                                        required
                                        value={formData.guestCount}
                                        onChange={(e) => setFormData({ ...formData, guestCount: Number(e.target.value) })}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1 dark:text-slate-200">
                                        Check-In Time <span className="text-[10px] text-green-600 font-semibold">(Dynamic)</span>
                                    </label>
                                    <input
                                        type="time"
                                        required
                                        min={formData.date === new Date().toLocaleDateString('en-CA')
                                            ? `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`
                                            : undefined}
                                        value={formData.checkInTime}
                                        onChange={(e) => handleCheckInChange(e.target.value)}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all font-mono font-bold dark:bg-slate-950 dark:border-slate-800"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1 dark:text-slate-200">
                                        Check-Out Time <span className="text-[10px] text-gray-500 dark:text-slate-400">(Customizable)</span>
                                    </label>
                                    <input
                                        type="time"
                                        required
                                        value={formData.checkOutTime}
                                        onChange={(e) => handleCheckOutChange(e.target.value)}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all font-mono font-bold dark:bg-slate-950 dark:border-slate-800"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1 dark:text-slate-200">Branch</label>
                                    <select
                                        value={formData.branch}
                                        onChange={(e) => setFormData({ ...formData, branch: e.target.value, table: '' })}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                        required
                                    >
                                        <option value="">Select Branch</option>
                                        {branches.map(b => (
                                            <option key={b._id} value={b._id}>{b.name}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1 dark:text-slate-200">Table (Optional)</label>
                                    <select
                                        value={formData.table}
                                        onChange={(e) => setFormData({ ...formData, table: e.target.value })}
                                        className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500 transition-all dark:bg-slate-950 dark:border-slate-800"
                                        disabled={!formData.branch}
                                    >
                                        <option value="">Unassigned</option>
                                        {availableTables.map(t => (
                                            <option key={t._id} value={t._id}>Table {t.tableNumber || t.number} ({t.capacity} seats)</option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className="pt-4 flex gap-3">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl transition-colors text-sm dark:text-slate-200"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="flex-1 py-2.5 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl shadow-sm shadow-green-600/20 transition-colors text-sm"
                                >
                                    Confirm Booking
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {/* Policy & Advance Deposit Settings Modal */}
            {isPolicyModalOpen && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 dark:border-slate-800 space-y-5 animate-in zoom-in-95 duration-200">
                        <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-3">
                            <div className="flex items-center gap-2.5">
                                <div className="p-2 bg-amber-500 text-white rounded-xl shadow-xs">
                                    <ShieldAlert size={20} />
                                </div>
                                <div>
                                    <h3 className="font-bold text-gray-900 dark:text-white text-base">Reservation Arrival Policy & Fee</h3>
                                    <p className="text-xs text-gray-500 dark:text-slate-400">Configures customer table booking rules & advance fee.</p>
                                </div>
                            </div>
                            <button
                                onClick={() => setIsPolicyModalOpen(false)}
                                className="text-gray-400 hover:text-gray-600 dark:hover:text-white p-1 rounded-lg"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSavePolicy} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 uppercase mb-1.5">
                                    Arrival & Late Timing Policy Disclaimer *
                                </label>
                                <textarea
                                    rows="4"
                                    required
                                    value={policyText}
                                    onChange={(e) => setPolicyText(e.target.value)}
                                    placeholder="Enter arrival policy disclaimer text..."
                                    className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm text-gray-900 dark:text-white outline-none focus:border-amber-500 transition-colors leading-relaxed"
                                />
                                <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-1">
                                    This text is shown in the customer booking checkbox box. Explains that late arrivals forfeit dining offers for extra timing.
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                    <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 uppercase mb-1.5 flex items-center justify-between">
                                        <span>Initial Table Deposit (₹) *</span>
                                    </label>
                                    <div className="relative">
                                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 font-bold">₹</span>
                                        <input
                                            type="number"
                                            min="0"
                                            max="5000"
                                            required
                                            value={feeAmount}
                                            onChange={(e) => setFeeAmount(e.target.value)}
                                            className="w-full pl-8 pr-4 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white outline-none focus:border-amber-500 transition-colors"
                                        />
                                    </div>
                                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold mt-1">100% bill deductible</p>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-gray-700 dark:text-slate-300 uppercase mb-1.5 flex items-center justify-between">
                                        <span>Extension Rate / Extra Hr (₹) *</span>
                                    </label>
                                    <div className="relative">
                                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 font-bold">₹</span>
                                        <input
                                            type="number"
                                            min="0"
                                            max="5000"
                                            required
                                            value={extensionFeeAmount}
                                            onChange={(e) => setExtensionFeeAmount(e.target.value)}
                                            className="w-full pl-8 pr-4 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white outline-none focus:border-amber-500 transition-colors"
                                        />
                                    </div>
                                    <p className="text-[10px] text-orange-600 dark:text-orange-400 font-semibold mt-1">Charged when guest extends time</p>
                                </div>
                            </div>

                            <div className="pt-3 flex gap-3">
                                <button
                                    type="button"
                                    onClick={() => setIsPolicyModalOpen(false)}
                                    className="flex-1 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl transition-colors text-sm dark:bg-slate-800 dark:text-slate-200"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingPolicy}
                                    className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl shadow-md shadow-amber-600/20 transition-colors text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                                >
                                    <Save size={16} />
                                    <span>{savingPolicy ? 'Saving Changes...' : 'Save Policy & Fee'}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ReservationManagement;
