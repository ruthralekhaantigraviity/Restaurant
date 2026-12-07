import { useState, useEffect, useMemo } from 'react';
import {
  MapPin, Search, ShoppingBag, User, Clock, Plus, Minus, Trash2,
  Navigation, LogOut, CheckCircle2, Star, UtensilsCrossed, ArrowLeft, ShieldCheck
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { resolveImageUrl } from './utils/api';

const haversineKm = (lat1, lon1, lat2, lon2) => {
  if ([lat1, lon1, lat2, lon2].some(v => v == null || Number.isNaN(Number(v)))) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
};

export default function App() {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('mobile_customer_user') || 'null'); } catch { return null; }
  });
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', phoneNumber: '', password: '' });
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState('explore'); // 'explore' | 'cart' | 'orders' | 'profile'
  const [coords, setCoords] = useState(null);
  const [restaurants, setRestaurants] = useState([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState(null);
  const [menuItems, setMenuItems] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingMenu, setLoadingMenu] = useState(false);

  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem('mobile_customer_cart') || '[]'); } catch { return []; }
  });
  const [orderType, setOrderType] = useState('Delivery');
  const [paymentMethod, setPaymentMethod] = useState('Cash on Delivery');
  const [addressForm, setAddressForm] = useState({
    doorNumber: '', streetName: '', area: '', city: '', state: '', pinCode: '', completeAddress: ''
  });
  const [placingOrder, setPlacingOrder] = useState(false);

  const [orders, setOrders] = useState([]);
  const [ratingModalOrder, setRatingModalOrder] = useState(null);
  const [ratingForm, setRatingForm] = useState({ foodRating: 5, restaurantRating: 5, deliveryRating: 5, review: '' });

  useEffect(() => {
    localStorage.setItem('mobile_customer_cart', JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
        () => {},
        { enableHighAccuracy: true, timeout: 7000 }
      );
    }
  }, []);

  const fetchRestaurants = async () => {
    try {
      const { data } = await api.get('/restaurants/public');
      const list = Array.isArray(data) ? data : (data?.restaurants || []);
      setRestaurants(list);
    } catch {
      try {
        const { data } = await api.get('/restaurants');
        setRestaurants(Array.isArray(data) ? data : []);
      } catch {}
    }
  };

  const fetchOrders = async () => {
    if (!user) return;
    try {
      const { data } = await api.get('/orders/myorders');
      setOrders(Array.isArray(data) ? data : []);
    } catch {}
  };

  useEffect(() => {
    fetchRestaurants();
  }, []);

  useEffect(() => {
    if (user) {
      fetchOrders();
      const iv = setInterval(fetchOrders, 15000);
      return () => clearInterval(iv);
    }
  }, [user]);

  const handleOpenRestaurant = async (rest) => {
    setSelectedRestaurant(rest);
    setLoadingMenu(true);
    try {
      const { data } = await api.get(`/menu?restaurantId=${rest._id}`);
      setMenuItems(Array.isArray(data) ? data : []);
    } catch {
      toast.error('Failed to load menu');
    } finally {
      setLoadingMenu(false);
    }
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    try {
      const endpoint = authMode === 'login' ? '/auth/login' : '/auth/register';
      const payload = authMode === 'login'
        ? { email: authForm.email, password: authForm.password }
        : { ...authForm, role: 'Customer' };
      const { data } = await api.post(endpoint, payload);
      localStorage.setItem('mobile_customer_user', JSON.stringify(data));
      if (data.token) localStorage.setItem('mobile_customer_token', data.token);
      setUser(data);
      toast.success(authMode === 'login' ? 'Welcome back!' : 'Account created!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Authentication failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('mobile_customer_user');
    localStorage.removeItem('mobile_customer_token');
    setUser(null);
    setOrders([]);
  };

  const addToCart = (item) => {
    setCart(prev => {
      if (prev.length > 0 && prev[0].restaurantId && selectedRestaurant?._id && prev[0].restaurantId !== selectedRestaurant._id) {
        toast('Replaced cart items from previous restaurant');
        return [{ ...item, qty: 1, restaurantId: selectedRestaurant._id }];
      }
      const existing = prev.find(i => i._id === item._id);
      if (existing) {
        return prev.map(i => i._id === item._id ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, { ...item, qty: 1, restaurantId: selectedRestaurant?._id || item.restaurantId }];
    });
    toast.success(`Added ${item.name}`);
  };

  const updateCartQty = (id, delta) => {
    setCart(prev => prev
      .map(i => i._id === id ? { ...i, qty: i.qty + delta } : i)
      .filter(i => i.qty > 0));
  };

  const subtotal = useMemo(() => cart.reduce((s, i) => s + Number(i.price || 0) * i.qty, 0), [cart]);
  const activeRestForCart = useMemo(
    () => restaurants.find(r => r._id === cart[0]?.restaurantId) || selectedRestaurant,
    [restaurants, cart, selectedRestaurant]
  );

  const deliveryDistanceKm = useMemo(() => {
    const restLoc = activeRestForCart?.deliverySettings?.location;
    if (!coords || !restLoc?.latitude || !restLoc?.longitude) return 0;
    return haversineKm(coords.latitude, coords.longitude, restLoc.latitude, restLoc.longitude) || 0;
  }, [coords, activeRestForCart]);

  const deliveryFee = useMemo(() => {
    if (orderType !== 'Delivery' || cart.length === 0) return 0;
    const ds = activeRestForCart?.deliverySettings || {};
    let fee = Number(ds.baseFee ?? 30);
    const freeRadius = Number(ds.freeRadius ?? 2);
    if (deliveryDistanceKm > freeRadius) {
      fee += Number(((deliveryDistanceKm - freeRadius) * Number(ds.perKmCharge ?? 10)).toFixed(2));
    }
    return Number(fee.toFixed(2));
  }, [orderType, cart.length, activeRestForCart, deliveryDistanceKm]);

  const taxAmount = useMemo(() => Number((subtotal * 0.05).toFixed(2)), [subtotal]);
  const grandTotal = useMemo(() => Number((subtotal + taxAmount + deliveryFee).toFixed(2)), [subtotal, taxAmount, deliveryFee]);

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    if (!user) {
      toast.error('Please sign in first');
      setTab('profile');
      return;
    }
    if (cart.length === 0) return;
    if (orderType === 'Delivery') {
      const ds = activeRestForCart?.deliverySettings || {};
      const maxRadius = Number(ds.radius || 5);
      if (coords && deliveryDistanceKm > maxRadius) {
        toast.error(`Out of delivery radius (${deliveryDistanceKm} km > ${maxRadius} km limit)`);
        return;
      }
    }
    setPlacingOrder(true);
    try {
      const fullAddress = addressForm.completeAddress.trim() ||
        [addressForm.doorNumber, addressForm.streetName, addressForm.area, addressForm.city, addressForm.state, addressForm.pinCode].filter(Boolean).join(', ');
      await api.post('/orders', {
        restaurantId: cart[0]?.restaurantId,
        orderItems: cart.map(i => ({ name: i.name, qty: i.qty, price: i.price, image: i.image || '', product: i._id })),
        orderType,
        serviceType: orderType,
        source: 'App',
        paymentMethod,
        taxPrice: taxAmount,
        deliveryCharge: deliveryFee,
        totalPrice: grandTotal,
        shippingAddress: orderType === 'Delivery' ? {
          doorNumber: addressForm.doorNumber.trim(),
          streetName: addressForm.streetName.trim(),
          area: addressForm.area.trim(),
          city: addressForm.city.trim(),
          state: addressForm.state.trim(),
          postalCode: addressForm.pinCode.trim(),
          address: fullAddress,
          latitude: coords?.latitude ?? null,
          longitude: coords?.longitude ?? null,
        } : undefined
      });
      toast.success('Order placed!');
      setCart([]);
      setTab('orders');
      fetchOrders();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to place order');
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleSubmitRating = async (e) => {
    e.preventDefault();
    if (!ratingModalOrder) return;
    try {
      await api.put(`/delivery/orders/${ratingModalOrder._id}/rate`, ratingForm);
      toast.success('Thank you for your feedback!');
      setRatingModalOrder(null);
      fetchOrders();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not submit rating');
    }
  };

  const nearbyRestaurants = useMemo(() => {
    return restaurants
      .map(r => {
        const loc = r.deliverySettings?.location;
        const dist = (coords && loc?.latitude && loc?.longitude)
          ? haversineKm(coords.latitude, coords.longitude, loc.latitude, loc.longitude)
          : null;
        return { ...r, distanceKm: dist };
      })
      .filter(r => {
        const q = searchQuery.toLowerCase();
        return !q || (r.name || '').toLowerCase().includes(q) || (r.city || '').toLowerCase().includes(q);
      });
  }, [restaurants, coords, searchQuery]);

  if (!user) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-orange-50 via-white to-amber-50 flex flex-col justify-center px-5 py-8">
        <div className="max-w-sm w-full mx-auto bg-white rounded-3xl p-6 shadow-xl border border-orange-100 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FF5A1F] text-white flex items-center justify-center shadow-md">
              <UtensilsCrossed size={28} />
            </div>
            <h1 className="text-2xl font-black text-slate-900">FoodNest</h1>
            <p className="text-xs text-slate-500 font-medium">Customer Mobile App</p>
          </div>
          <form onSubmit={handleAuth} className="space-y-3 text-xs">
            {authMode === 'register' && (
              <>
                <input required placeholder="Full Name" value={authForm.name} onChange={e => setAuthForm({ ...authForm, name: e.target.value })} className="w-full px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 font-semibold" />
                <input required type="tel" maxLength={10} placeholder="10-Digit Mobile Number" value={authForm.phoneNumber} onChange={e => setAuthForm({ ...authForm, phoneNumber: e.target.value.replace(/\D/g, '').slice(0, 10) })} className="w-full px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 font-semibold" />
              </>
            )}
            <input required type="email" placeholder="Email Address" value={authForm.email} onChange={e => setAuthForm({ ...authForm, email: e.target.value })} className="w-full px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 font-semibold" />
            <input required type="password" placeholder="Password" value={authForm.password} onChange={e => setAuthForm({ ...authForm, password: e.target.value })} className="w-full px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 font-semibold" />
            <button type="submit" disabled={authLoading} className="w-full py-3.5 rounded-xl bg-[#FF5A1F] text-white font-black text-sm shadow-md cursor-pointer">
              {authLoading ? 'Please wait...' : (authMode === 'login' ? 'Sign In' : 'Create Account')}
            </button>
          </form>
          <button type="button" onClick={() => setAuthMode(m => m === 'login' ? 'register' : 'login')} className="w-full text-center text-xs font-bold text-[#FF5A1F] cursor-pointer">
            {authMode === 'login' ? 'New user? Create an account' : 'Already have an account? Sign in'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-slate-50 pb-24 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          {selectedRestaurant && tab === 'explore' ? (
            <button onClick={() => setSelectedRestaurant(null)} className="p-1.5 rounded-xl bg-slate-100 text-slate-700 cursor-pointer"><ArrowLeft size={16} /></button>
          ) : (
            <div className="w-8 h-8 rounded-xl bg-[#FF5A1F] text-white flex items-center justify-center shrink-0"><UtensilsCrossed size={16} /></div>
          )}
          <div className="min-w-0">
            <h1 className="text-sm font-black text-slate-900 truncate">{selectedRestaurant && tab === 'explore' ? selectedRestaurant.name : 'FoodNest'}</h1>
            <p className="text-[10px] text-slate-500 flex items-center gap-1 truncate">
              <MapPin size={10} className="text-[#FF5A1F] shrink-0" />
              {coords ? `${coords.latitude.toFixed(3)}, ${coords.longitude.toFixed(3)}` : 'Detecting GPS...'}
            </p>
          </div>
        </div>
        <button onClick={() => setTab('cart')} className="relative p-2 rounded-xl bg-orange-50 text-[#FF5A1F] cursor-pointer">
          <ShoppingBag size={18} />
          {cart.length > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[#FF5A1F] text-white text-[10px] font-black flex items-center justify-center">
              {cart.reduce((s, i) => s + i.qty, 0)}
            </span>
          )}
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 p-4 max-w-lg w-full mx-auto space-y-4">
        {tab === 'explore' && !selectedRestaurant && (
          <>
            <div className="relative">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search restaurants or city..." className="w-full pl-10 pr-4 py-3 rounded-2xl bg-white border border-slate-200 text-xs font-semibold" />
            </div>
            <div className="space-y-3">
              {nearbyRestaurants.map(r => (
                <button key={r._id} onClick={() => handleOpenRestaurant(r)} className="w-full text-left bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between gap-3 cursor-pointer hover:border-orange-300">
                  <div className="min-w-0">
                    <h3 className="font-black text-sm text-slate-900 truncate">{r.name}</h3>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{r.address || r.city || 'Fresh Kitchen'}</p>
                    <div className="flex items-center gap-2 mt-1.5 text-[10px] font-bold">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Radius: {r.deliverySettings?.radius || 5} km</span>
                      {r.distanceKm != null && <span className="text-orange-600">📍 {r.distanceKm} km away</span>}
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-orange-50 text-[#FF5A1F] text-xs font-black shrink-0">Menu →</span>
                </button>
              ))}
            </div>
          </>
        )}

        {tab === 'explore' && selectedRestaurant && (
          <div className="space-y-3">
            {loadingMenu ? (
              <p className="text-center text-xs text-slate-400 py-10">Loading menu...</p>
            ) : menuItems.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-10">No menu items available.</p>
            ) : menuItems.map(item => {
              const img = resolveImageUrl(item.image);
              const inCart = cart.find(c => c._id === item._id);
              return (
                <div key={item._id} className="bg-white p-3.5 rounded-2xl border border-slate-200 flex items-center gap-3">
                  <div className="w-16 h-16 rounded-xl bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                    {img ? <img src={img} alt={item.name} className="w-full h-full object-cover" /> : <UtensilsCrossed size={20} className="text-slate-300" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-sm text-slate-900 truncate">{item.name}</h4>
                    <p className="text-xs font-black text-[#FF5A1F] mt-0.5">₹{Number(item.price || 0).toFixed(2)}</p>
                  </div>
                  {inCart ? (
                    <div className="flex items-center gap-2 bg-orange-50 border border-orange-200 rounded-xl px-2 py-1">
                      <button onClick={() => updateCartQty(item._id, -1)} className="p-1 text-[#FF5A1F] cursor-pointer"><Minus size={13} /></button>
                      <span className="text-xs font-black">{inCart.qty}</span>
                      <button onClick={() => updateCartQty(item._id, 1)} className="p-1 text-[#FF5A1F] cursor-pointer"><Plus size={13} /></button>
                    </div>
                  ) : (
                    <button onClick={() => addToCart(item)} className="px-3.5 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-black cursor-pointer">Add</button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'cart' && (
          cart.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 text-center border border-slate-200 space-y-3">
              <ShoppingBag size={36} className="mx-auto text-slate-300" />
              <p className="text-sm font-bold text-slate-700">Your cart is empty</p>
              <button onClick={() => setTab('explore')} className="px-4 py-2 rounded-xl bg-[#FF5A1F] text-white text-xs font-black cursor-pointer">Browse Restaurants</button>
            </div>
          ) : (
            <form onSubmit={handlePlaceOrder} className="space-y-4">
              <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
                {cart.map(item => (
                  <div key={item._id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{item.name}</p>
                      <p className="text-slate-500">₹{item.price} × {item.qty}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => updateCartQty(item._id, -1)} className="p-1 rounded-lg bg-slate-100 cursor-pointer"><Minus size={12} /></button>
                      <span className="font-black">{item.qty}</span>
                      <button type="button" onClick={() => updateCartQty(item._id, 1)} className="p-1 rounded-lg bg-slate-100 cursor-pointer"><Plus size={12} /></button>
                      <button type="button" onClick={() => updateCartQty(item._id, -item.qty)} className="p-1 text-rose-500 cursor-pointer"><Trash2 size={13} /></button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {['Delivery', 'Self-Pickup'].map(t => (
                  <button key={t} type="button" onClick={() => setOrderType(t)} className={`py-2.5 rounded-xl text-xs font-black border cursor-pointer ${orderType === t ? 'bg-[#FF5A1F] text-white border-[#FF5A1F]' : 'bg-white text-slate-700 border-slate-200'}`}>
                    {t === 'Delivery' ? '🛵 Home Delivery' : '📦 Self-Pickup'}
                  </button>
                ))}
              </div>

              {orderType === 'Delivery' && (
                <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-slate-800 uppercase text-[10px]">Delivery Address</span>
                    <button type="button" onClick={() => navigator.geolocation?.getCurrentPosition(p => { setCoords({ latitude: p.coords.latitude, longitude: p.coords.longitude }); toast.success('GPS updated'); })} className="text-[#FF5A1F] font-bold flex items-center gap-1 cursor-pointer">
                      <Navigation size={11} /> Use GPS
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="relative"><input required placeholder="Door / Bldg No" value={addressForm.doorNumber} onChange={e => setAddressForm({ ...addressForm, doorNumber: e.target.value })} className="w-full pl-3 pr-6 py-2 rounded-xl bg-slate-50 border border-slate-200" /><span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-red-500 font-black">*</span></div>
                    <div className="relative"><input required placeholder="Street Name" value={addressForm.streetName} onChange={e => setAddressForm({ ...addressForm, streetName: e.target.value })} className="w-full pl-3 pr-6 py-2 rounded-xl bg-slate-50 border border-slate-200" /><span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-red-500 font-black">*</span></div>
                    <div className="relative"><input required placeholder="Area / Locality" value={addressForm.area} onChange={e => setAddressForm({ ...addressForm, area: e.target.value })} className="w-full pl-3 pr-6 py-2 rounded-xl bg-slate-50 border border-slate-200" /><span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-red-500 font-black">*</span></div>
                    <div className="relative"><input required placeholder="City" value={addressForm.city} onChange={e => setAddressForm({ ...addressForm, city: e.target.value })} className="w-full pl-3 pr-6 py-2 rounded-xl bg-slate-50 border border-slate-200" /><span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-red-500 font-black">*</span></div>
                    <div className="relative"><input required placeholder="State" value={addressForm.state} onChange={e => setAddressForm({ ...addressForm, state: e.target.value })} className="w-full pl-3 pr-6 py-2 rounded-xl bg-slate-50 border border-slate-200" /><span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-red-500 font-black">*</span></div>
                    <div className="relative"><input required maxLength={6} placeholder="PIN Code" value={addressForm.pinCode} onChange={e => setAddressForm({ ...addressForm, pinCode: e.target.value.replace(/\D/g, '').slice(0, 6) })} className="w-full pl-3 pr-6 py-2 rounded-xl bg-slate-50 border border-slate-200" /><span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-red-500 font-black">*</span></div>
                  </div>
                  <div className="relative">
                    <textarea required rows={2} placeholder="Complete Delivery Address" value={addressForm.completeAddress} onChange={e => setAddressForm({ ...addressForm, completeAddress: e.target.value })} className="w-full p-2.5 pr-6 rounded-xl bg-slate-50 border border-slate-200 resize-none" />
                    <span className="pointer-events-none absolute right-2.5 top-2.5 text-red-500 font-black">*</span>
                  </div>
                </div>
              )}

              <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2 text-xs">
                <span className="font-black text-slate-800 uppercase text-[10px] block">Payment Method</span>
                <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-bold">
                  <option value="Cash on Delivery">Cash on Delivery</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Wallet">Wallet</option>
                </select>
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <div className="flex justify-between"><span>Subtotal</span><strong>₹{subtotal.toFixed(2)}</strong></div>
                  <div className="flex justify-between"><span>Tax (5%)</span><strong>₹{taxAmount.toFixed(2)}</strong></div>
                  {orderType === 'Delivery' && <div className="flex justify-between"><span>Delivery Fee ({deliveryDistanceKm} km)</span><strong>₹{deliveryFee.toFixed(2)}</strong></div>}
                  <div className="flex justify-between text-sm font-black text-[#FF5A1F] pt-1"><span>Total</span><span>₹{grandTotal.toFixed(2)}</span></div>
                </div>
              </div>

              <button type="submit" disabled={placingOrder} className="w-full py-3.5 rounded-2xl bg-[#FF5A1F] text-white font-black text-sm shadow-lg cursor-pointer disabled:opacity-50">
                {placingOrder ? 'Placing Order...' : `Place Order • ₹${grandTotal.toFixed(2)}`}
              </button>
            </form>
          )
        )}

        {tab === 'orders' && (
          <div className="space-y-3">
            {orders.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 text-center border border-slate-200 text-xs text-slate-400">No orders yet.</div>
            ) : orders.map(o => (
              <div key={o._id} className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-900">#{String(o._id).slice(-6).toUpperCase()} • {o.restaurantId?.name || 'Restaurant'}</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-orange-50 text-[#FF5A1F] font-black text-[10px] uppercase">{o.status}</span>
                </div>
                <p className="text-slate-500">{o.orderItems?.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>
                <div className="flex items-center justify-between pt-1">
                  <span className="font-black text-slate-900">₹{Number(o.totalPrice || 0).toFixed(2)} ({o.paymentMethod})</span>
                  <span className="text-slate-400 flex items-center gap-1"><Clock size={11} /> {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                {o.deliveryOtp && o.status !== 'Delivered' && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                    <span className="font-bold text-emerald-800 flex items-center gap-1"><ShieldCheck size={13} /> Delivery OTP</span>
                    <span className="font-mono font-black text-base tracking-widest text-emerald-700">{o.deliveryOtp}</span>
                  </div>
                )}
                {o.status === 'Delivered' && !o.deliveryRating?.submittedAt && (
                  <button onClick={() => setRatingModalOrder(o)} className="w-full py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-bold flex items-center justify-center gap-1 cursor-pointer">
                    <Star size={13} /> Rate Order &amp; Delivery
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'profile' && (
          <div className="bg-white rounded-2xl p-5 border border-slate-200 space-y-4 text-xs">
            <div>
              <h3 className="text-base font-black text-slate-900">{user.name}</h3>
              <p className="text-slate-500">{user.email} • {user.phoneNumber || '—'}</p>
            </div>
            <button onClick={handleLogout} className="w-full py-3 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 font-black flex items-center justify-center gap-2 cursor-pointer">
              <LogOut size={15} /> Log Out
            </button>
          </div>
        )}
      </main>

      {ratingModalOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitRating} className="bg-white rounded-3xl p-5 max-w-sm w-full space-y-3 text-xs">
            <h3 className="font-black text-base">Rate Order #{String(ratingModalOrder._id).slice(-6).toUpperCase()}</h3>
            <label className="block font-bold">Food Quality (1-5): <input type="number" min={1} max={5} value={ratingForm.foodRating} onChange={e => setRatingForm({ ...ratingForm, foodRating: Number(e.target.value) })} className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-200" /></label>
            <label className="block font-bold">Restaurant (1-5): <input type="number" min={1} max={5} value={ratingForm.restaurantRating} onChange={e => setRatingForm({ ...ratingForm, restaurantRating: Number(e.target.value) })} className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-200" /></label>
            <label className="block font-bold">Delivery Partner (1-5): <input type="number" min={1} max={5} value={ratingForm.deliveryRating} onChange={e => setRatingForm({ ...ratingForm, deliveryRating: Number(e.target.value) })} className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-200" /></label>
            <textarea rows={2} placeholder="Review (optional)" value={ratingForm.review} onChange={e => setRatingForm({ ...ratingForm, review: e.target.value })} className="w-full p-2.5 rounded-xl border border-slate-200" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setRatingModalOrder(null)} className="flex-1 py-2.5 rounded-xl bg-slate-100 font-bold cursor-pointer">Cancel</button>
              <button type="submit" className="flex-1 py-2.5 rounded-xl bg-[#FF5A1F] text-white font-black cursor-pointer">Submit</button>
            </div>
          </form>
        </div>
      )}

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 px-2 py-2 flex justify-around">
        {[
          { id: 'explore', label: 'Explore', icon: UtensilsCrossed },
          { id: 'cart', label: 'Cart', icon: ShoppingBag },
          { id: 'orders', label: 'Orders', icon: CheckCircle2 },
          { id: 'profile', label: 'Profile', icon: User }
        ].map(item => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button key={item.id} onClick={() => setTab(item.id)} className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[10px] font-bold cursor-pointer ${active ? 'text-[#FF5A1F]' : 'text-slate-400'}`}>
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
