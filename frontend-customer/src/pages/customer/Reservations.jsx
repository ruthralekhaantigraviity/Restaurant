import { useState, useEffect } from 'react';
import { Calendar, Clock, Users, MapPin, ChevronRight, CheckCircle, Store, AlertTriangle, Armchair, ShieldAlert, CreditCard, QrCode } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useCustomerAuth } from '../../context/CustomerAuthContext';
import defaultApi from '../../utils/axiosInstance';
import toast from 'react-hot-toast';

const SEATING_SETUPS = [
    {
        id: 'corner',
        name: 'Corner Table',
        description: 'Cozy, quiet & secluded corner dining setup',
        icon: '🛋️'
    },
    {
        id: 'middle',
        name: 'Middle / Central Dining',
        description: 'Vibrant main hall central dining setup',
        icon: '🍽️'
    },
    {
        id: 'window',
        name: 'Window Side Table',
        description: 'Scenic outdoor view with natural lighting',
        icon: '🪟'
    },
    {
        id: 'booth',
        name: 'Private Booth / Alcove',
        description: 'Comfortable cushioned booth for intimate family dining',
        icon: '🍷'
    },
    {
        id: 'outdoor',
        name: 'Outdoor Patio / Terrace',
        description: 'Open-air alfresco dining under the sky',
        icon: '🌿'
    },
    {
        id: 'bar',
        name: 'Bar & High-Top Counter',
        description: 'Casual high-top seating near beverage bar',
        icon: '🍸'
    }
];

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

const Reservations = () => {
    const { user, api } = useCustomerAuth();
    const routerLocation = useLocation();

    const [step, setStep] = useState(1); // 1: details, 2: success
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [restaurants, setRestaurants] = useState([]);
    const [selectedRestaurantId, setSelectedRestaurantId] = useState('');
    const [branches, setBranches] = useState([]);
    const [selectedBranchId, setSelectedBranchId] = useState('');

    // Form state
    const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
    const [time, setTime] = useState('12:00 PM - 1:00 PM');
    const [guests, setGuests] = useState('2');
    const [seatingSetup, setSeatingSetup] = useState('corner');
    const [firstName, setFirstName] = useState(() => user?.name?.split(' ')[0] || '');
    const [lastName, setLastName] = useState(() => user?.name?.split(' ').slice(1).join(' ') || '');
    const [email, setEmail] = useState(() => user?.email || '');
    const [phone, setPhone] = useState(() => user?.phone || '');
    const [specialRequests, setSpecialRequests] = useState('');
    const [confirmedReservation, setConfirmedReservation] = useState(null);

    // Reservation Policy & Advance Fee state
    const [policyAccepted, setPolicyAccepted] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState('UPI');
    const [restaurantConfig, setRestaurantConfig] = useState(null);
    const [bookedSlots, setBookedSlots] = useState([]);

    useEffect(() => {
        if (!selectedRestaurantId || !date) return;
        const client = api || defaultApi;
        client.get(`/reservations/booked-slots?restaurantId=${selectedRestaurantId}&date=${date}`)
            .then(res => {
                if (Array.isArray(res.data?.bookedSlots)) {
                    setBookedSlots(res.data.bookedSlots);
                }
            })
            .catch(() => setBookedSlots([]));
    }, [api, selectedRestaurantId, date]);

    const isSlotBooked = (slotValue) => {
        const setupName = SEATING_SETUPS.find(s => s.id === seatingSetup)?.name || '';
        return bookedSlots.some(b => 
            b.timeSlot === slotValue && 
            (!setupName || !b.seatingSetup || b.seatingSetup.toLowerCase() === setupName.toLowerCase())
        );
    };

    // Fetch live restaurants to allow customer to choose
    useEffect(() => {
        const client = api || defaultApi;
        client.get('/restaurants').then(res => {
            if (Array.isArray(res.data) && res.data.length > 0) {
                setRestaurants(res.data);
                const queryParams = new URLSearchParams(routerLocation.search);
                const preselectedId = queryParams.get('restaurantId');
                const matched = preselectedId && res.data.find(r => r._id === preselectedId);
                const activeRest = matched || res.data[0];
                setSelectedRestaurantId(activeRest._id);
                if (activeRest.branches && activeRest.branches.length > 0) {
                    setBranches(activeRest.branches);
                    setSelectedBranchId(activeRest.branches[0]._id || activeRest.branches[0]);
                }
            }
        }).catch(err => {
            console.error('Failed to load restaurants for table booking', err);
        });
    }, [api, routerLocation.search]);

    // When selected restaurant changes, fetch its public config (policy + fee) & update branches
    const selectedRestaurant = restaurants.find(r => r._id === selectedRestaurantId);

    useEffect(() => {
        if (!selectedRestaurantId) return;
        const client = api || defaultApi;
        client.get(`/restaurants/${selectedRestaurantId}/public-config`)
            .then(res => {
                if (res?.data) {
                    setRestaurantConfig(res.data);
                }
            })
            .catch(() => { });
    }, [api, selectedRestaurantId]);

    useEffect(() => {
        if (selectedRestaurant?.branches && selectedRestaurant.branches.length > 0) {
            setBranches(selectedRestaurant.branches);
            setSelectedBranchId(selectedRestaurant.branches[0]._id || selectedRestaurant.branches[0]);
        } else {
            setBranches([]);
            setSelectedBranchId('');
        }
    }, [selectedRestaurantId, selectedRestaurant]);

    // Check if table reservations are enabled by the admin for this restaurant
    const isTableBookingAvailable = selectedRestaurant
        ? (selectedRestaurant.features?.tableReservations !== false &&
            selectedRestaurant.posConfig?.tablesEnabled !== false &&
            selectedRestaurant.modules?.reservations !== false)
        : true;

    const currentSeatingObj = SEATING_SETUPS.find(s => s.id === seatingSetup) || SEATING_SETUPS[0];

    const disclaimerText = restaurantConfig?.reservationPolicy ||
        selectedRestaurant?.restaurantConfig?.reservationPolicy ||
        "If you don't arrive within your reserved time slot, restaurant offers and discounts will not be allowed for extra timing or delayed seating.";

    const bookingFee = restaurantConfig?.reservationFee !== undefined
        ? Number(restaurantConfig.reservationFee)
        : (selectedRestaurant?.restaurantConfig?.reservationFee !== undefined ? Number(selectedRestaurant.restaurantConfig.reservationFee) : 99);

    const handleReserve = async (e) => {
        e.preventDefault();

        if (!isTableBookingAvailable) {
            toast.error('Table reservations are currently not available for this restaurant.');
            return;
        }

        if (!time) {
            toast.error('Please choose your hourly dining time slot.');
            return;
        }

        if (!policyAccepted) {
            toast.error('Please accept the arrival timing policy disclaimer before continuing to payment.');
            return;
        }

        if (!phone || phone.length < 10) {
            toast.error('Please enter a valid 10-digit mobile number.');
            return;
        }

        if (isSlotBooked(time)) {
            toast.error(`The slot ${time} is already booked by another guest. Please choose a different time slot.`);
            return;
        }

        setIsSubmitting(true);

        const formattedTime = time;

        let formattedDate = date;
        try {
            const d = new Date(date + 'T00:00:00');
            formattedDate = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
        } catch (_) { }

        const reservationPayload = {
            restaurant: selectedRestaurantId,
            restaurantName: selectedRestaurant?.name || 'Restaurant Outlet',
            branch: selectedBranchId || (selectedRestaurant?.branches?.[0]?._id || selectedRestaurant?.branches?.[0]),
            guestName: `${firstName.trim()} ${lastName.trim()}`.trim() || user?.name || 'Guest',
            guestPhone: phone,
            guestEmail: email,
            date: date,
            timeSlot: formattedTime,
            guestCount: parseInt(guests) || 2,
            seatingSetup: currentSeatingObj.name,
            specialRequests: specialRequests.trim(),
            policyAccepted: true,
            paymentStatus: 'Paid',
            paymentMethod: paymentMethod,
            paymentAmount: bookingFee
        };

        try {
            const client = api || defaultApi;
            // Persist to backend database so Admin and Manager dashboards receive it immediately
            const res = await client.post('/reservations', reservationPayload);

            // Sync with local customer reservations
            const newRes = {
                id: res?.data?._id ? ('RES-' + res.data._id.toString().slice(-6).toUpperCase()) : ('RES-' + Date.now().toString().slice(-6)),
                restaurantName: selectedRestaurant?.name || 'Restaurant Outlet',
                date: formattedDate,
                time: formattedTime,
                guests: parseInt(guests) || 2,
                seatingSetup: currentSeatingObj.name,
                seatingIcon: currentSeatingObj.icon,
                status: 'Confirmed',
                paymentStatus: 'Paid',
                paymentAmount: bookingFee,
                paymentMethod: paymentMethod,
                statusColor: 'bg-emerald-50 text-emerald-700 border-emerald-100'
            };

            const existing = JSON.parse(localStorage.getItem('customerReservations') || '[]');
            localStorage.setItem('customerReservations', JSON.stringify([newRes, ...existing]));

            setConfirmedReservation(newRes);
            setStep(2);
            toast.success(`Table booked & ₹${bookingFee} deposit confirmed!`);
        } catch (err) {
            console.error('Reservation error:', err);
            toast.error(err?.response?.data?.message || 'Failed to complete reservation. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    if (step === 2 && confirmedReservation) {
        return (
            <div className="min-h-[80vh] flex items-center justify-center p-4">
                <div className="bg-white rounded-3xl p-6 sm:p-10 shadow-2xl border border-slate-100 max-w-lg w-full text-center animate-in zoom-in duration-300">
                    <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-5 text-emerald-600">
                        <CheckCircle size={44} />
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mb-1">Table Reserved!</h1>
                    <p className="text-slate-500 mb-6 text-sm">Your dining setup is confirmed. We look forward to hosting you.</p>

                    <div className="bg-slate-50 rounded-2xl p-5 mb-6 text-left border border-slate-200/80 space-y-3.5 text-xs sm:text-sm">
                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 bg-white rounded-xl flex items-center justify-center text-orange-500 shadow-2xs shrink-0">
                                <Store size={18} />
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Restaurant Outlet</p>
                                <p className="font-black text-slate-900">{confirmedReservation.restaurantName}</p>
                            </div>
                        </div>

                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 bg-white rounded-xl flex items-center justify-center text-emerald-600 shadow-2xs shrink-0">
                                <Armchair size={18} />
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Dining Setup & Seating</p>
                                <p className="font-black text-emerald-800">{confirmedReservation.seatingIcon} {confirmedReservation.seatingSetup}</p>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <div className="flex items-center gap-2.5 bg-white p-2.5 rounded-xl border border-slate-200/60">
                                <Calendar size={16} className="text-slate-500 shrink-0" />
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase">Date</p>
                                    <p className="font-bold text-slate-900 text-xs">{confirmedReservation.date}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2.5 bg-white p-2.5 rounded-xl border border-slate-200/60">
                                <Clock size={16} className="text-slate-500 shrink-0" />
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase">Time Slot</p>
                                    <p className="font-bold text-slate-900 text-xs">{confirmedReservation.time}</p>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5 bg-white p-2.5 rounded-xl border border-slate-200/60">
                            <Users size={16} className="text-slate-500 shrink-0" />
                            <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Party Size</p>
                                <p className="font-bold text-slate-900">{confirmedReservation.guests} Guests</p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2.5 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200/80">
                            <CreditCard size={16} className="text-emerald-600 shrink-0" />
                            <div>
                                <p className="text-[10px] font-bold text-emerald-800 uppercase">Advance Deposit Paid</p>
                                <p className="font-bold text-emerald-950 text-xs">₹{confirmedReservation.paymentAmount || 99} via {confirmedReservation.paymentMethod || 'UPI'} (Deductible on bill)</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-center gap-3">
                        <Link
                            to="/profile?tab=reservations"
                            className="w-full bg-[#FF5A1F] hover:bg-[#e04f1a] text-white font-bold py-3 sm:py-3.5 rounded-xl transition-all shadow-md shadow-[#FF5A1F]/20 active:scale-98 text-xs sm:text-sm text-center"
                        >
                            View in Dashboard
                        </Link>
                        <button
                            type="button"
                            onClick={() => {
                                setStep(1);
                                setConfirmedReservation(null);
                            }}
                            className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-3 sm:py-3.5 rounded-xl transition-all text-xs sm:text-sm cursor-pointer"
                        >
                            Book Another Table
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="bg-slate-50 min-h-[85vh] pb-24">
            {/* Header Banner */}
            <div className="bg-slate-950 text-white pt-6 pb-12 sm:py-16 px-4 relative overflow-hidden">
                <img
                    src="https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?q=80&w=2000&auto=format&fit=crop"
                    alt="Restaurant Interior"
                    className="absolute inset-0 w-full h-full object-cover opacity-25"
                />
                <div className="max-w-4xl mx-auto relative z-10 text-center">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-orange-400 text-xs font-bold mb-3 border border-white/10">
                        ✨ Fine Dine & Table Booking
                    </span>
                    <h1 className="text-2xl sm:text-4xl md:text-5xl font-black font-sans tracking-tight mb-2 sm:mb-3">
                        Book Your Table
                    </h1>
                    <p className="text-slate-300 max-w-xl mx-auto text-xs sm:text-base font-medium">
                        Reserve your preferred dining setup — corner tables, window view, or private family booths.
                    </p>
                </div>
            </div>

            <div className="max-w-4xl mx-auto px-3 sm:px-6 lg:px-8 -mt-6 sm:-mt-10 relative z-20">
                <form onSubmit={handleReserve} className="bg-white rounded-3xl p-5 sm:p-8 shadow-xl border border-slate-100">

                    {/* Restaurant Outlet Selection */}
                    <div className="mb-6 pb-6 border-b border-slate-100">
                        <label className="block text-xs font-black uppercase tracking-wider text-slate-700 mb-2 flex items-center gap-1.5">
                            <Store size={15} className="text-[#FF5A1F]" /> Select Restaurant Outlet *
                        </label>
                        {restaurants.length > 0 ? (
                            <select
                                value={selectedRestaurantId}
                                onChange={(e) => setSelectedRestaurantId(e.target.value)}
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 text-sm outline-none focus:border-[#FF5A1F] focus:bg-white transition-colors cursor-pointer"
                                required
                            >
                                {restaurants.map(r => (
                                    <option key={r._id} value={r._id}>
                                        {r.name} {r.city ? `(${r.city})` : ''}
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-500 font-medium">
                                Loading restaurant outlets...
                            </div>
                        )}

                        {/* Admin Availability Check Alert */}
                        {!isTableBookingAvailable ? (
                            <div className="mt-3 p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-2.5 text-xs text-amber-900 font-semibold">
                                <AlertTriangle size={18} className="text-amber-600 shrink-0" />
                                <div>
                                    <strong className="block text-amber-800">Table booking is currently unavailable</strong>
                                    The restaurant management has temporarily paused dine-in table reservations for this outlet.
                                </div>
                            </div>
                        ) : (
                            <div className="mt-2 text-[11px] font-bold text-emerald-600 flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                Table Booking is Available & Enabled by Restaurant Admin
                            </div>
                        )}
                    </div>

                    {/* Dining Setup / Seating Selection */}
                    <div className="mb-6 pb-6 border-b border-slate-100">
                        <div className="flex items-center justify-between mb-3">
                            <label className="block text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                                <Armchair size={15} className="text-[#FF5A1F]" /> Preferred Dining Setup & Seating *
                            </label>
                            <span className="text-[11px] text-slate-400 font-semibold">Select your ideal atmosphere</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {SEATING_SETUPS.map(s => {
                                const isSelected = seatingSetup === s.id;
                                return (
                                    <div
                                        key={s.id}
                                        onClick={() => setSeatingSetup(s.id)}
                                        className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 text-left ${isSelected
                                            ? 'bg-orange-50/70 border-[#FF5A1F] ring-2 ring-[#FF5A1F]/30 shadow-xs scale-101'
                                            : 'bg-white border-slate-200 hover:border-orange-200 hover:bg-slate-50/60'
                                            }`}
                                    >
                                        <span className="text-2xl shrink-0 mt-0.5">{s.icon}</span>
                                        <div className="min-w-0">
                                            <p className={`text-xs font-black ${isSelected ? 'text-[#FF5A1F]' : 'text-slate-900'}`}>
                                                {s.name}
                                            </p>
                                            <p className="text-[11px] text-slate-500 font-medium leading-snug mt-0.5">
                                                {s.description}
                                            </p>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Booking Details (Guests, Date, Time) */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                        {/* Party Size */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider flex items-center gap-1.5">
                                <Users size={14} className="text-[#FF5A1F]" /> Party Size
                            </label>
                            <select
                                value={guests}
                                onChange={(e) => setGuests(e.target.value)}
                                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs sm:text-sm text-slate-900 outline-none focus:border-[#FF5A1F] focus:bg-white transition-colors cursor-pointer"
                                required
                            >
                                {[1, 2, 3, 4, 5, 6, 7, 8, 10, 12, '12+'].map(num => (
                                    <option key={num} value={num}>{num} {num === 1 ? 'Guest' : 'Guests'}</option>
                                ))}
                            </select>
                        </div>

                        {/* Date */}
                        <div className="sm:col-span-2">
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 uppercase tracking-wider flex items-center gap-1.5">
                                <Calendar size={14} className="text-[#FF5A1F]" /> Dining Date
                            </label>
                            <input
                                type="date"
                                value={date}
                                onChange={(e) => {
                                    const todayLocal = new Date().toLocaleDateString('en-CA');
                                    setDate(e.target.value < todayLocal ? todayLocal : e.target.value);
                                }}
                                min={new Date().toLocaleDateString('en-CA')}
                                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl font-bold text-xs sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#FF5A1F] focus:bg-white transition-colors cursor-pointer"
                                required
                            />
                        </div>

                        {/* Hourly Time Slot Selection */}
                        <div className="sm:col-span-2">
                            <div className="flex items-center justify-between mb-2">
                                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                                    <Clock size={14} className="text-[#FF5A1F]" /> Select Hourly Dining Slot *
                                </label>
                                {time && (
                                    <span className="text-[11px] font-black text-[#FF5A1F] bg-orange-50 dark:bg-orange-950/60 px-2.5 py-0.5 rounded-full border border-orange-200 dark:border-orange-800">
                                        Slot: {time}
                                    </span>
                                )}
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                                {HOURLY_TIME_SLOTS.map(slot => {
                                    const isSelected = time === slot.value;
                                    const isBooked = isSlotBooked(slot.value);
                                    const isTodaySelected = date === new Date().toLocaleDateString('en-CA');
                                    const slotStartMatch = String(slot.value || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
                                    let isPastSlot = false;
                                    if (isTodaySelected && slotStartMatch) {
                                        let h = parseInt(slotStartMatch[1], 10);
                                        const m = parseInt(slotStartMatch[2], 10);
                                        const ampm = (slotStartMatch[3] || '').toUpperCase();
                                        if (ampm === 'PM' && h < 12) h += 12;
                                        if (ampm === 'AM' && h === 12) h = 0;
                                        const now = new Date();
                                        if (h * 60 + m <= now.getHours() * 60 + now.getMinutes()) {
                                            isPastSlot = true;
                                        }
                                    }
                                    const isDisabled = isBooked || isPastSlot;
                                    return (
                                        <button
                                            key={slot.value}
                                            type="button"
                                            disabled={isDisabled}
                                            onClick={() => {
                                                if (!isDisabled) setTime(slot.value);
                                            }}
                                            className={`p-2.5 sm:p-3 rounded-xl border text-left transition-all relative ${
                                                isDisabled
                                                    ? 'bg-gray-100 dark:bg-slate-800/60 border-gray-200 dark:border-slate-800 text-gray-400 dark:text-slate-500 cursor-not-allowed opacity-60'
                                                    : isSelected
                                                    ? 'bg-[#FF5A1F] text-white border-[#FF5A1F] shadow-md shadow-[#FF5A1F]/25 scale-[1.02] cursor-pointer'
                                                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-orange-300 dark:hover:border-orange-700 cursor-pointer'
                                            }`}
                                        >
                                            <p className="text-xs font-black tracking-tight leading-tight">
                                                {slot.value}
                                            </p>
                                            <p className={`text-[10px] font-medium mt-0.5 ${
                                                isBooked 
                                                    ? 'text-red-500 font-bold' 
                                                    : isSelected 
                                                    ? 'text-orange-100' 
                                                    : 'text-slate-400'
                                            }`}>
                                                {isBooked ? '❌ Already Booked' : slot.shift}
                                            </p>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Guest Contact Details */}
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-5 mb-6">
                        <h3 className="font-black text-sm text-slate-900 dark:text-white mb-3 uppercase tracking-wider">
                            Guest Contact & Special Requests
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                            <div>
                                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">First Name *</label>
                                <input
                                    type="text"
                                    value={firstName}
                                    onChange={(e) => setFirstName(e.target.value)}
                                    placeholder="e.g. John"
                                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-[#FF5A1F] focus:bg-white text-xs sm:text-sm font-semibold"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Last Name</label>
                                <input
                                    type="text"
                                    value={lastName}
                                    onChange={(e) => setLastName(e.target.value)}
                                    placeholder="e.g. Doe"
                                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-[#FF5A1F] focus:bg-white text-xs sm:text-sm font-semibold"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">10-Digit Mobile Number *</label>
                                <input
                                    type="tel"
                                    inputMode="numeric"
                                    maxLength={10}
                                    value={phone}
                                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                                    placeholder="e.g. 9876543210"
                                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-[#FF5A1F] focus:bg-white text-xs sm:text-sm font-semibold font-mono"
                                    required
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Email Address</label>
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="e.g. john@example.com"
                                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-[#FF5A1F] focus:bg-white text-xs sm:text-sm font-semibold"
                                />
                            </div>
                            <div className="sm:col-span-2">
                                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Special Dining Requests (Optional)</label>
                                <textarea
                                    rows="2"
                                    value={specialRequests}
                                    onChange={(e) => setSpecialRequests(e.target.value)}
                                    placeholder="e.g. Birthday celebration, anniversary, high chair needed, dietary allergies"
                                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl outline-none focus:border-[#FF5A1F] focus:bg-white text-xs sm:text-sm resize-none"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Step A: Dynamic Arrival & Offer Policy Disclaimer Box (Revealed upon selecting slot) */}
                    {time && (
                        <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border-2 border-amber-300 dark:border-amber-700/70 shadow-xs animate-in fade-in slide-in-from-top-2 duration-200">
                            <div className="flex items-start gap-3.5">
                                <div className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0 shadow-xs">
                                    <ShieldAlert size={20} />
                                </div>
                                <div className="space-y-2 flex-1 min-w-0">
                                    <div className="flex items-center justify-between">
                                        <h4 className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-200 uppercase tracking-wide">
                                            Important Arrival & Offer Policy
                                        </h4>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200">
                                            Required
                                        </span>
                                    </div>
                                    <div className="p-3 bg-white/80 dark:bg-slate-900/80 rounded-xl border border-amber-200/80 dark:border-amber-800/50">
                                        <p className="text-xs sm:text-sm text-amber-900 dark:text-amber-100 font-semibold leading-relaxed">
                                            "{disclaimerText}"
                                        </p>
                                    </div>
                                    <label className="flex items-start gap-3 pt-1.5 cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={policyAccepted}
                                            onChange={(e) => setPolicyAccepted(e.target.checked)}
                                            className="mt-0.5 w-5 h-5 rounded border-amber-400 text-[#FF5A1F] focus:ring-[#FF5A1F] cursor-pointer shrink-0"
                                            required
                                        />
                                        <span className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100 leading-snug">
                                            I understand and agree to this policy. If I don't arrive within my reserved slot ({time}), applicable restaurant promotional offers/discounts will not be allowed for extra timing.
                                        </span>
                                    </label>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Step B: Table Reservation Deposit Payment Gate (Revealed after ticking the checkbox) */}
                    {time && policyAccepted && (
                        <div className="mb-6 p-5 sm:p-6 rounded-2xl bg-gradient-to-br from-emerald-50 via-teal-50/40 to-slate-50 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 border-2 border-emerald-400/80 dark:border-emerald-600/60 shadow-md space-y-4 animate-in fade-in slide-in-from-top-3 duration-300">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-emerald-200/60 dark:border-slate-800 pb-3">
                                <div>
                                    <h4 className="text-sm sm:text-base font-black text-emerald-950 dark:text-emerald-200 flex items-center gap-2">
                                        <CreditCard size={18} className="text-emerald-600 dark:text-emerald-400" />
                                        Table Reservation Deposit
                                    </h4>
                                    <p className="text-xs text-emerald-800/90 dark:text-slate-400 font-medium mt-0.5">
                                        Advance booking fee required to secure your table. Fully deducted from your final dining bill.
                                    </p>
                                </div>
                                <div className="sm:text-right bg-emerald-100/70 dark:bg-emerald-950/60 px-3 py-1.5 rounded-xl border border-emerald-300/60 shrink-0">
                                    <span className="text-xl font-black text-emerald-800 dark:text-emerald-300">
                                        ₹{bookingFee}
                                    </span>
                                    <span className="block text-[9px] text-emerald-700 dark:text-emerald-400 font-black uppercase tracking-wider">
                                        100% Bill Deductible
                                    </span>
                                </div>
                            </div>

                            {/* Payment Options Selection */}
                            <div>
                                <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">Select Payment Method:</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setPaymentMethod('UPI')}
                                        className={`p-3.5 rounded-xl border-2 flex items-center gap-3 text-left transition-all cursor-pointer ${paymentMethod === 'UPI'
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/25'
                                            : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-300'
                                            }`}
                                    >
                                        <div className={`p-2 rounded-lg ${paymentMethod === 'UPI' ? 'bg-white/20' : 'bg-emerald-50 text-emerald-600'}`}>
                                            <QrCode size={20} />
                                        </div>
                                        <div>
                                            <p className="text-xs font-black">UPI Instant Payment</p>
                                            <p className={`text-[10px] ${paymentMethod === 'UPI' ? 'text-emerald-100' : 'text-slate-400'}`}>Google Pay, PhonePe, Paytm QR</p>
                                        </div>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setPaymentMethod('Card')}
                                        className={`p-3.5 rounded-xl border-2 flex items-center gap-3 text-left transition-all cursor-pointer ${paymentMethod === 'Card'
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/25'
                                            : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-300'
                                            }`}
                                    >
                                        <div className={`p-2 rounded-lg ${paymentMethod === 'Card' ? 'bg-white/20' : 'bg-emerald-50 text-emerald-600'}`}>
                                            <CreditCard size={20} />
                                        </div>
                                        <div>
                                            <p className="text-xs font-black">Credit / Debit Card</p>
                                            <p className={`text-[10px] ${paymentMethod === 'Card' ? 'text-emerald-100' : 'text-slate-400'}`}>Visa, Mastercard, RuPay</p>
                                        </div>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Submit Button */}
                    <button
                        type="submit"
                        disabled={isSubmitting || !isTableBookingAvailable || !time || !policyAccepted}
                        className="w-full bg-[#FF5A1F] hover:bg-[#e04f1a] text-white font-black py-4 rounded-xl transition-all flex justify-center items-center gap-2 shadow-lg shadow-[#FF5A1F]/25 active:scale-98 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer text-sm"
                    >
                        {isSubmitting ? (
                            <>
                                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                <span>Verifying ₹{bookingFee} Payment & Confirming Reservation...</span>
                            </>
                        ) : !policyAccepted ? (
                            <span>Please Tick the Arrival Policy Checkbox to Proceed</span>
                        ) : (
                            <>
                                <span>Pay ₹{bookingFee} Deposit & Confirm Reservation</span>
                                <ChevronRight size={17} />
                            </>
                        )}
                    </button>

                    <p className="text-center text-xs text-slate-400 mt-4">
                        Instant table confirmation · Deposit auto-adjusted in dining bill · Powered by FoodNest
                    </p>
                </form>
            </div>
        </div>
    );
};

export default Reservations;
