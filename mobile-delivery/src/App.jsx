import { useState, useEffect } from 'react';
import {
  Truck, Power, Wallet, User, Phone, Navigation, KeyRound, ShieldCheck,
  QrCode, LogOut, ArrowRight, CheckCircle2, X, Clock
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from './utils/api';

export default function App() {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('mobile_delivery_user') || 'null'); } catch { return null; }
  });
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [sentOtp, setSentOtp] = useState('');
  const [loginStep, setLoginStep] = useState('phone');
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState('runs'); // 'runs' | 'wallet' | 'profile'
  const [profile, setProfile] = useState(null);
  const [orders, setOrders] = useState([]);
  const [earnings, setEarnings] = useState(null);
  const [withdrawals, setWithdrawals] = useState([]);
  const [pickupOtpInputs, setPickupOtpInputs] = useState({});
  const [completeOrderModal, setCompleteOrderModal] = useState(null);
  const [customerOtpInput, setCustomerOtpInput] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');

  const [isEditingBank, setIsEditingBank] = useState(false);
  const [bankForm, setBankForm] = useState({ accountHolderName: '', bankName: '', accountNumber: '', ifscCode: '', upiId: '' });

  const loadData = async () => {
    if (!user) return;
    try {
      const [pRes, oRes, eRes, wRes] = await Promise.all([
        api.get('/delivery/profile'),
        api.get('/delivery/orders/assigned'),
        api.get('/delivery/earnings'),
        api.get('/delivery/withdrawals')
      ]);
      setProfile(pRes.data);
      setOrders(Array.isArray(oRes.data) ? oRes.data : []);
      setEarnings(eRes.data);
      setWithdrawals(Array.isArray(wRes.data) ? wRes.data : []);
    } catch {}
  };

  useEffect(() => {
    if (user) {
      loadData();
      const iv = setInterval(loadData, 10000);
      return () => clearInterval(iv);
    }
  }, [user]);

  const handleSendOtp = async (e) => {
    e.preventDefault();
    if (phoneNumber.length < 10) return toast.error('Enter a valid 10-digit mobile number');
    setAuthLoading(true);
    try {
      const { data } = await api.post('/delivery/auth/send-otp', { phoneNumber });
      setSentOtp(String(data?.otp || '1234'));
      setLoginStep('otp');
      toast.success('OTP sent!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send OTP');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    try {
      const { data } = await api.post('/delivery/auth/verify-otp', { phoneNumber, otp: otpInput.trim() });
      localStorage.setItem('mobile_delivery_user', JSON.stringify(data));
      if (data.token) localStorage.setItem('mobile_delivery_token', data.token);
      setUser(data);
      toast.success('Logged in!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Invalid OTP');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleToggleDuty = async () => {
    if (!profile) return;
    const nextStatus = profile.status === 'Online' ? 'Offline' : 'Online';
    let coords = {};
    if (nextStatus === 'Online' && 'geolocation' in navigator) {
      try {
        const pos = await new Promise((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 6000 })
        );
        coords = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      } catch {
        if (profile.currentLocation?.latitude != null) {
          coords = profile.currentLocation;
        }
      }
    }
    try {
      await api.put('/delivery/profile/status', { status: nextStatus, ...coords });
      toast.success(`You are now ${nextStatus}`);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update status');
    }
  };

  const handleOrderAction = async (orderId, deliveryStatus, extra = {}) => {
    try {
      await api.put(`/delivery/orders/${orderId}/status`, { deliveryStatus, ...extra });
      toast.success(`Order ${deliveryStatus}`);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed');
    }
  };

  const handleVerifyPickupOtp = async (orderId) => {
    const otp = String(pickupOtpInputs[orderId] || '').trim();
    if (otp.length < 4) return toast.error('Enter 4-digit Cashier Pickup OTP');
    try {
      await api.post(`/orders/${orderId}/verify-pickup-otp`, { otp });
      toast.success('Pickup verified! Order collected.');
      setPickupOtpInputs(prev => ({ ...prev, [orderId]: '' }));
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Invalid Pickup OTP');
    }
  };

  const handleCompleteDelivery = async (e) => {
    e.preventDefault();
    if (!completeOrderModal) return;
    try {
      await api.put(`/delivery/orders/${completeOrderModal._id}/status`, {
        deliveryStatus: 'Delivered',
        deliveryOtp: customerOtpInput.trim()
      });
      toast.success('Delivery completed!');
      setCompleteOrderModal(null);
      setCustomerOtpInput('');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Invalid Customer OTP');
    }
  };

  const handleWithdraw = async (e) => {
    e.preventDefault();
    try {
      await api.post('/delivery/withdrawals', { amount: Number(withdrawAmount) });
      toast.success('Withdrawal requested!');
      setWithdrawAmount('');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Withdrawal failed');
    }
  };

  const handleSaveBank = async (e) => {
    e.preventDefault();
    try {
      await api.put('/delivery/bank-details', bankForm);
      toast.success('Bank details submitted for review!');
      setIsEditingBank(false);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save bank details');
    }
  };

  const openMaps = (lat, lon, fallbackAddr) => {
    const dest = (lat != null && lon != null) ? `${lat},${lon}` : encodeURIComponent(fallbackAddr || '');
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${dest}`, '_blank');
  };

  const handleLogout = () => {
    localStorage.removeItem('mobile_delivery_user');
    localStorage.removeItem('mobile_delivery_token');
    setUser(null);
    setProfile(null);
    setOrders([]);
  };

  if (!user) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-emerald-50 via-white to-teal-50 flex flex-col justify-center px-5 py-8">
        <div className="max-w-sm w-full mx-auto bg-white rounded-3xl p-6 shadow-xl border border-emerald-100 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md"><Truck size={28} /></div>
            <h1 className="text-2xl font-black text-slate-900">FoodNest Dispatch</h1>
            <p className="text-xs text-slate-500 font-medium">Delivery Partner Mobile App</p>
          </div>
          {loginStep === 'otp' && sentOtp && (
            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-800">Your Login OTP</span>
              <span className="font-mono font-black text-lg tracking-widest text-emerald-700 bg-white px-2.5 py-0.5 rounded-lg border border-emerald-200">{sentOtp}</span>
            </div>
          )}
          {loginStep === 'phone' ? (
            <form onSubmit={handleSendOtp} className="space-y-3 text-xs">
              <input required type="tel" maxLength={10} placeholder="10-Digit Registered Mobile" value={phoneNumber} onChange={e => setPhoneNumber(e.target.value.replace(/\D/g, '').slice(0, 10))} className="w-full px-4 py-3.5 rounded-xl bg-slate-50 border border-slate-200 font-semibold" />
              <button type="submit" disabled={authLoading} className="w-full py-3.5 rounded-xl bg-emerald-600 text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer">
                {authLoading ? 'Sending...' : 'Send OTP'} <ArrowRight size={15} />
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3 text-xs">
              <input required maxLength={4} placeholder="4-Digit OTP" value={otpInput} onChange={e => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4))} className="w-full px-4 py-3.5 rounded-xl bg-slate-50 border border-slate-200 text-center font-mono text-lg font-black tracking-[0.5em]" />
              <button type="submit" disabled={authLoading} className="w-full py-3.5 rounded-xl bg-emerald-600 text-white font-black text-sm cursor-pointer">
                {authLoading ? 'Verifying...' : 'Verify & Log In'}
              </button>
              <button type="button" onClick={() => setLoginStep('phone')} className="w-full text-center font-bold text-slate-500 cursor-pointer">Change Mobile</button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const incomingRequest = orders.find(o => o.deliveryStatus === 'Pending Assignment' && !o.deliveryPartner);
  const isSuperAdminManaged = profile?.registeredByRole === 'SuperAdmin' || profile?.partnerType === 'Independent' || !profile?.restaurantId;
  const reviewerLabel = isSuperAdminManaged ? 'Super Admin' : 'Restaurant Owner';

  return (
    <div className="min-h-[100dvh] bg-slate-50 pb-24 flex flex-col">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center"><Truck size={16} /></div>
          <div>
            <h1 className="text-sm font-black text-slate-900">{profile?.userId?.name || user.name || 'Rider'}</h1>
            <p className="text-[10px] font-bold text-emerald-700">Wallet: ₹{Number(profile?.walletBalance || 0).toFixed(0)}</p>
          </div>
        </div>
        <button onClick={handleToggleDuty} className={`px-3 py-1.5 rounded-full text-xs font-black flex items-center gap-1.5 border cursor-pointer ${profile?.status === 'Online' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
          <Power size={13} /> {profile?.status || 'Offline'}
        </button>
      </header>

      <main className="flex-1 p-4 max-w-lg w-full mx-auto space-y-4">
        {tab === 'runs' && (
          orders.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 text-center border border-slate-200 space-y-2">
              <Truck size={36} className="mx-auto text-slate-300" />
              <p className="text-sm font-bold text-slate-700">{profile?.status === 'Online' ? 'Waiting for delivery requests...' : 'Go Online to receive delivery runs'}</p>
            </div>
          ) : orders.map(o => {
            const isCod = String(o.paymentMethod || '').toLowerCase().includes('cash') && !o.isPaid;
            return (
              <div key={o._id} className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-black text-sm text-slate-900">#{String(o._id).slice(-5).toUpperCase()} • {o.restaurantId?.name || 'Restaurant'}</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-black text-[10px] uppercase">{o.deliveryStatus}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-xl">
                  <div><span className="text-[10px] text-slate-400 block">To Restaurant</span><strong>{o.restaurantDistanceKm != null ? `${o.restaurantDistanceKm} km` : '—'}</strong></div>
                  <div><span className="text-[10px] text-slate-400 block">To Customer</span><strong>{o.customerDistanceKm ?? o.deliveryDistance ?? 0} km</strong></div>
                </div>
                <p className="text-slate-600"><strong>Customer:</strong> {o.customerName} • {o.shippingAddress?.address}</p>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => openMaps(o.deliveryStatus === 'Accepted' ? o.restaurantLocation?.latitude : o.customerLocation?.latitude, o.deliveryStatus === 'Accepted' ? o.restaurantLocation?.longitude : o.customerLocation?.longitude, o.deliveryStatus === 'Accepted' ? o.restaurantId?.address : o.shippingAddress?.address)} className="py-2 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-bold flex items-center justify-center gap-1 cursor-pointer">
                    <Navigation size={13} /> Navigate
                  </button>
                  <a href={`tel:${o.customerPhone}`} className="py-2 rounded-xl bg-slate-100 text-slate-800 font-bold flex items-center justify-center gap-1">
                    <Phone size={13} /> Call Customer
                  </a>
                </div>
                {o.deliveryStatus === 'Pending Assignment' && !o.deliveryPartner && (
                  <div className="flex gap-2">
                    <button onClick={() => handleOrderAction(o._id, 'Accepted')} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">Accept (₹{o.partnerEarning || 30})</button>
                    <button onClick={() => handleOrderAction(o._id, 'Rejected')} className="flex-1 py-2.5 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 font-black cursor-pointer">Reject</button>
                  </div>
                )}
                {o.deliveryStatus === 'Accepted' && !o.pickupOtpVerified && (
                  <div className="flex gap-2">
                    <input maxLength={4} placeholder="Cashier Pickup OTP" value={pickupOtpInputs[o._id] || ''} onChange={e => setPickupOtpInputs(p => ({ ...p, [o._id]: e.target.value.replace(/\D/g, '').slice(0, 4) }))} className="flex-1 px-3 py-2 rounded-xl border border-indigo-200 text-center font-mono font-black tracking-widest" />
                    <button onClick={() => handleVerifyPickupOtp(o._id)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">Collect</button>
                  </div>
                )}
                {(o.deliveryStatus === 'Picked Up' || o.deliveryStatus === 'On the Way') && (
                  <div className="space-y-2">
                    {o.deliveryStatus === 'Picked Up' && (
                      <button onClick={() => handleOrderAction(o._id, 'On the Way')} className="w-full py-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-black cursor-pointer">Start Transit (On the Way)</button>
                    )}
                    <button onClick={() => setCompleteOrderModal(o)} className="w-full py-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-black flex items-center justify-center gap-1.5 cursor-pointer">
                      {isCod ? <QrCode size={15} /> : <ShieldCheck size={15} />}
                      {isCod ? `Show COD QR & Verify OTP (₹${o.totalPrice})` : 'Complete Delivery (Customer OTP)'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}

        {tab === 'wallet' && (
          <div className="space-y-4 text-xs">
            <div className="bg-white rounded-2xl p-4 border border-slate-200 grid grid-cols-3 gap-2 text-center">
              <div><span className="text-[10px] text-slate-400 block">Earned</span><strong className="text-base font-black">₹{Number(earnings?.totalEarnings || 0).toFixed(0)}</strong></div>
              <div><span className="text-[10px] text-emerald-600 block">Wallet</span><strong className="text-base font-black text-emerald-600">₹{Number(earnings?.walletBalance || 0).toFixed(0)}</strong></div>
              <div><span className="text-[10px] text-slate-400 block">Withdrawn</span><strong className="text-base font-black">₹{Number(earnings?.withdrawnAmount || 0).toFixed(0)}</strong></div>
            </div>
            <form onSubmit={handleWithdraw} className="bg-white rounded-2xl p-4 border border-slate-200 flex gap-2">
              <input required type="number" min={1} placeholder="Withdraw Amount (₹)" value={withdrawAmount} onChange={e => setWithdrawAmount(e.target.value)} className="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-bold" />
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">Request</button>
            </form>
            <div className="space-y-2">
              {withdrawals.map(w => (
                <div key={w._id} className="bg-white rounded-xl p-3 border border-slate-200 flex justify-between items-center">
                  <div><strong className="text-slate-900">₹{w.amount}</strong><p className="text-[10px] text-slate-400">{new Date(w.createdAt).toLocaleDateString()}</p></div>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 font-bold text-[10px]">{w.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'profile' && (
          <div className="space-y-4 text-xs">
            <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2">
              <h3 className="text-base font-black text-slate-900">{profile?.userId?.name || user.name}</h3>
              <p className="text-slate-500">+91 {profile?.userId?.phoneNumber || user.phoneNumber} • {profile?.userId?.email}</p>
              <p className="text-slate-500">Vehicle: <strong>{profile?.vehicleDetails?.type || 'Bike'}</strong> ({profile?.vehicleDetails?.model || '—'})</p>
            </div>
            <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-black uppercase text-[11px]">Bank Details</h4>
                  <p className="text-[10px] text-slate-500">Status: <strong>{profile?.bankReviewStatus || 'None'}</strong> • By: <strong className="text-emerald-700">{reviewerLabel}</strong></p>
                </div>
                <button onClick={() => setIsEditingBank(v => !v)} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">{isEditingBank ? 'Cancel' : 'Edit'}</button>
              </div>
              {isEditingBank && (
                <form onSubmit={handleSaveBank} className="space-y-2">
                  <div className="relative"><input required placeholder="Account Holder Name" value={bankForm.accountHolderName} onChange={e => setBankForm({ ...bankForm, accountHolderName: e.target.value })} className="w-full pl-3 pr-6 py-2 rounded-xl border border-slate-200" /><span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-red-500 font-black">*</span></div>
                  <input placeholder="Bank Name" value={bankForm.bankName} onChange={e => setBankForm({ ...bankForm, bankName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
                  <input placeholder="Account Number" value={bankForm.accountNumber} onChange={e => setBankForm({ ...bankForm, accountNumber: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
                  <input placeholder="IFSC Code" value={bankForm.ifscCode} onChange={e => setBankForm({ ...bankForm, ifscCode: e.target.value.toUpperCase() })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
                  <input placeholder="UPI ID" value={bankForm.upiId} onChange={e => setBankForm({ ...bankForm, upiId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">Submit for {reviewerLabel} Review</button>
                </form>
              )}
            </div>
            <button onClick={handleLogout} className="w-full py-3 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 font-black flex items-center justify-center gap-2 cursor-pointer">
              <LogOut size={15} /> Log Out
            </button>
          </div>
        )}
      </main>

      {incomingRequest && (
        <div className="fixed inset-x-3 bottom-20 z-40 bg-white rounded-3xl p-4 shadow-2xl border-2 border-emerald-500 space-y-2 text-xs">
          <div className="flex justify-between items-center">
            <span className="font-black text-emerald-700 uppercase text-[10px] flex items-center gap-1"><Clock size={12} /> Incoming Delivery Request</span>
            <strong className="text-emerald-600">₹{incomingRequest.partnerEarning || 30}</strong>
          </div>
          <p className="font-black text-slate-900">{incomingRequest.restaurantId?.name} → {incomingRequest.customerName}</p>
          <p className="text-slate-500">Restaurant: {incomingRequest.restaurantDistanceKm ?? '—'} km • Customer: {incomingRequest.customerDistanceKm ?? 0} km</p>
          <div className="flex gap-2">
            <button onClick={() => handleOrderAction(incomingRequest._id, 'Accepted')} className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">Accept</button>
            <button onClick={() => handleOrderAction(incomingRequest._id, 'Rejected')} className="flex-1 py-2.5 rounded-xl bg-rose-50 text-rose-600 font-black cursor-pointer">Reject</button>
          </div>
        </div>
      )}

      {completeOrderModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleCompleteDelivery} className="bg-white rounded-3xl p-5 max-w-sm w-full space-y-3 text-xs relative">
            <button type="button" onClick={() => setCompleteOrderModal(null)} className="absolute top-4 right-4 text-slate-400 cursor-pointer"><X size={16} /></button>
            <h3 className="font-black text-base">Complete Delivery</h3>
            {String(completeOrderModal.paymentMethod || '').toLowerCase().includes('cash') && !completeOrderModal.isPaid && (() => {
              const restName = completeOrderModal.restaurantId?.name || 'Restaurant';
              const upi = completeOrderModal.restaurantId?.restaurantConfig?.upiId || `${restName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'restaurant'}@upi`;
              const amt = Number(completeOrderModal.totalPrice || 0).toFixed(2);
              const uri = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(restName)}&am=${amt}&cu=INR`;
              return (
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col items-center gap-1.5">
                  <span className="font-black text-emerald-800">Scan &amp; Pay Restaurant (₹{amt})</span>
                  <img src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(uri)}`} alt="COD QR" className="w-36 h-36 rounded-xl bg-white p-1" />
                  <span className="font-mono text-[10px] text-emerald-700">{upi}</span>
                </div>
              );
            })()}
            <input required maxLength={4} placeholder="Enter 4-Digit Customer OTP" value={customerOtpInput} onChange={e => setCustomerOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4))} className="w-full py-3 rounded-xl border border-slate-200 text-center font-mono text-xl font-black tracking-[0.5em]" />
            <button type="submit" className="w-full py-3 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">Verify &amp; Mark Delivered</button>
          </form>
        </div>
      )}

      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 px-2 py-2 flex justify-around">
        {[
          { id: 'runs', label: 'Runs', icon: Truck },
          { id: 'wallet', label: 'Wallet', icon: Wallet },
          { id: 'profile', label: 'Profile', icon: User }
        ].map(item => {
          const Icon = item.icon;
          return (
            <button key={item.id} onClick={() => setTab(item.id)} className={`flex flex-col items-center gap-0.5 px-4 py-1 rounded-xl text-[10px] font-bold cursor-pointer ${tab === item.id ? 'text-emerald-600' : 'text-slate-400'}`}>
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
