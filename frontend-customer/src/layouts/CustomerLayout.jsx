import { useState, useEffect, useRef } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
    ArrowLeft, User, UtensilsCrossed, Heart, CalendarDays,
    ShoppingBag, MapPin, ChevronDown, Clock, ChevronRight,
    Navigation, Menu, Store
} from 'lucide-react';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import { useCart } from '../context/CartContext';
import CartDrawer from '../components/CartDrawer';
import WishlistDrawer from '../components/WishlistDrawer';
import CustomerNavDrawer, { CUSTOMER_DASHBOARD_TABS } from '../components/CustomerNavDrawer';
import LocationPickerModal from '../components/LocationPickerModal';
import ThemeToggle from '../components/ThemeToggle';
import { getSavedLocation, EVENT_LOCATION_UPDATED } from '../utils/locationHelper';
import defaultApi from '../utils/axiosInstance';
import { Capacitor } from '@capacitor/core';
import { isMobileApp } from '../utils/platformHelper';

const CustomerLayout = () => {
    const { user, api } = useCustomerAuth();
    const { cartCount, setIsCartOpen, wishlist, setIsWishlistOpen } = useCart();
    const [userLocation, setUserLocation] = useState(() => getSavedLocation());
    const [isLocationPickerOpen, setIsLocationPickerOpen] = useState(false);
    const [isNavDrawerOpen, setIsNavDrawerOpen] = useState(false);
    const [restaurants, setRestaurants] = useState([]);
    const [activeOrders, setActiveOrders] = useState([]);
    const [showTrackDropdown, setShowTrackDropdown] = useState(false);
    const trackRef = useRef(null);

    const location = useLocation();
    const navigate = useNavigate();
    const isMobile = isMobileApp();
    const isAuthRoute = ['/login', '/register', '/customer/login', '/customer/register'].some(p => location.pathname.startsWith(p));
    const shouldHideNav = isAuthRoute || (isMobile && !user);
    const isLandingPage = !isMobile && (location.pathname === '/' || location.pathname === '/explore');
    const isTopLevelTab = ['/', '/explore', '/menu', '/restaurants', '/outlets', '/reservations', '/profile', '/dashboard'].includes(location.pathname);

    // Current section title for top header breadcrumb
    const currentTab = new URLSearchParams(location.search).get('tab') || 'profile';
    const activeSectionTitle = location.pathname.startsWith('/profile') || location.pathname.startsWith('/dashboard')
        ? (CUSTOMER_DASHBOARD_TABS.find(t => t.id === currentTab)?.name || 'Dashboard')
        : location.pathname.startsWith('/menu')
            ? 'Food Menu'
            : location.pathname.startsWith('/reservations')
                ? 'Table Reservations'
                : null;

    useEffect(() => {
        if (!user || !api) {
            setActiveOrders([]);
            return;
        }
        let cancelled = false;
        const fetchActiveOrders = async () => {
            try {
                const res = await api.get('/orders/myorders');
                if (cancelled) return;
                const list = Array.isArray(res.data) ? res.data : [];
                const live = list.filter(o => !['Completed', 'Cancelled', 'Delivered', 'Served', 'Picked Up', 'Refunded'].includes(o.status));
                setActiveOrders(live);
            } catch (_) { }
        };
        fetchActiveOrders();
        const interval = setInterval(fetchActiveOrders, 20000);
        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [user, api, location.pathname]);

    useEffect(() => {
        const handleOutside = (e) => {
            if (trackRef.current && !trackRef.current.contains(e.target)) {
                setShowTrackDropdown(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, []);

    // Synchronize location across dashboards
    useEffect(() => {
        const handleLocationUpdate = (e) => {
            if (e?.detail?.location !== undefined) {
                setUserLocation(e.detail.location);
            } else {
                setUserLocation(getSavedLocation());
            }
        };

        window.addEventListener(EVENT_LOCATION_UPDATED, handleLocationUpdate);
        window.addEventListener('storage', handleLocationUpdate);
        return () => {
            window.removeEventListener(EVENT_LOCATION_UPDATED, handleLocationUpdate);
            window.removeEventListener('storage', handleLocationUpdate);
        };
    }, []);

    // Load restaurant cities once when component mounts or location picker is opened
    useEffect(() => {
        if (restaurants.length > 0) return;
        const client = api || defaultApi;
        client.get('/restaurants').then(res => {
            if (Array.isArray(res.data)) setRestaurants(res.data);
        }).catch(() => { });
    }, [restaurants.length, api]);

    return (
        <div className="min-h-screen flex flex-col font-sans relative bg-white dark:bg-[#070b14] text-slate-800 dark:text-slate-100 transition-colors duration-200">
            <CartDrawer />
            <WishlistDrawer />
            <CustomerNavDrawer
                isOpen={isNavDrawerOpen}
                onClose={() => setIsNavDrawerOpen(false)}
            />

            <LocationPickerModal
                isOpen={isLocationPickerOpen}
                onClose={() => setIsLocationPickerOpen(false)}
                currentLocation={userLocation}
                onSelectLocation={(loc) => setUserLocation(loc)}
                restaurants={restaurants}
            />

            {!shouldHideNav && !isLandingPage && (
                <header className="bg-white/95 dark:bg-[#0d1527]/95 backdrop-blur-md border-b border-slate-100 dark:border-slate-800 fixed top-0 left-0 right-0 z-50 shadow-[0_2px_12px_rgba(0,0,0,0.03)] transition-colors duration-200 pt-[env(safe-area-inset-top,0px)] max-w-full">
                    <div className="max-w-[1600px] mx-auto px-2.5 sm:px-5 lg:px-6 h-14 sm:h-[76px] flex items-center justify-between gap-1.5 sm:gap-4 w-full">
                        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 min-w-0">
                            {/* Back Button - shown only on detail/sub-pages, never on top-level tabs or auth */}
                            {!isTopLevelTab && (
                                <button
                                    type="button"
                                    onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(isMobile ? '/menu' : '/'))}
                                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:bg-slate-300 text-slate-700 dark:text-slate-200 transition-colors shrink-0 flex items-center justify-center border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer"
                                    aria-label="Go Back"
                                    title="Go Back"
                                >
                                    <ArrowLeft size={16} className="text-slate-700 dark:text-slate-200 stroke-[2.2]" />
                                </button>
                            )}

                            <Link to={isMobile ? "/menu" : "/"} className="flex items-center gap-1.5 sm:gap-2 shrink-0 group">
                                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#FF5A1F] text-white flex items-center justify-center shadow-md shadow-[#FF5A1F]/25 group-hover:scale-105 transition-transform shrink-0">
                                    <UtensilsCrossed size={16} className="stroke-[2.2]" />
                                </div>
                                <span className="text-[17px] sm:text-[22px] font-black tracking-tight text-slate-900 dark:text-white leading-none whitespace-nowrap">
                                    Food<span className="text-[#FF5A1F]">Nest</span>
                                </span>
                            </Link>

                            {/* Active Page / Section Breadcrumb Title (Desktop/Tablet) */}
                            {activeSectionTitle && (
                                <div className="hidden md:flex items-center gap-1.5 min-w-0 text-left">
                                    <span className="text-slate-300 dark:text-slate-600">/</span>
                                    <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 truncate max-w-[140px]">
                                        {activeSectionTitle}
                                    </span>
                                </div>
                            )}

                            {/* Location Detect & Change Pill - Visible on md+ screens */}
                            <button
                                type="button"
                                onClick={() => setIsLocationPickerOpen(true)}
                                className="hidden md:flex items-center gap-1 sm:gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-orange-200 bg-slate-50 dark:bg-slate-800/80 hover:bg-orange-50/70 text-slate-700 dark:text-slate-200 hover:text-[#FF5A1F] text-xs font-bold transition-all shadow-xs cursor-pointer max-w-[180px] shrink truncate ml-1"
                                title="Click to detect or change delivery location"
                            >
                                <MapPin size={12} className="text-[#FF5A1F] shrink-0" />
                                <span className="truncate">{userLocation ? userLocation.split(',')[0] : 'Location'}</span>
                                <ChevronDown size={11} className="text-slate-400 shrink-0" />
                            </button>
                        </div>

                        <nav className="hidden lg:flex items-center gap-7 text-[15px] font-semibold">
                            <Link to="/explore" className={`relative py-1.5 transition-colors ${location.pathname === '/' || location.pathname === '/explore' ? 'text-[#FF5A1F] font-bold after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-[#FF5A1F] after:rounded-full' : 'text-slate-600 dark:text-slate-300 hover:text-[#FF5A1F]'}`}>Home</Link>
                            <Link to="/explore#featured-restaurants" className="text-slate-600 dark:text-slate-300 hover:text-[#FF5A1F] transition-colors py-1.5">Restaurants</Link>
                            <Link to="/menu" className={`relative py-1.5 transition-colors ${location.pathname.startsWith('/menu') ? 'text-[#FF5A1F] font-bold after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-[#FF5A1F] after:rounded-full' : 'text-slate-600 dark:text-slate-300 hover:text-[#FF5A1F]'}`}>Menu</Link>
                        </nav>

                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
                            {/* Top Navbar Live Order Tracking Button */}
                            {user && activeOrders.length > 0 && (
                                <div className="relative shrink-0" ref={trackRef}>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (activeOrders.length === 1) {
                                                const o = activeOrders[0];
                                                navigate(`/track/${o._id}?restaurantId=${o.restaurantId?._id || o.restaurantId}&branchId=${o.branchId?._id || o.branchId || ''}`);
                                            } else if (activeOrders.length > 1) {
                                                setShowTrackDropdown(prev => !prev);
                                            } else {
                                                navigate('/profile?tab=orders');
                                            }
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 sm:px-3 sm:py-1.5 rounded-full text-[11px] sm:text-xs font-extrabold transition-all cursor-pointer shrink-0 border bg-orange-50 hover:bg-orange-100 text-[#FF5A1F] border-orange-200 shadow-xs"
                                        title="Track Live Order"
                                    >
                                        <span className="relative flex h-2 w-2 shrink-0">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#FF5A1F] opacity-75"></span>
                                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#FF5A1F]"></span>
                                        </span>
                                        <span className="hidden sm:inline">Track</span>
                                        <span>({activeOrders.length})</span>
                                        {activeOrders.length > 1 && <ChevronDown size={11} />}
                                    </button>

                                    {showTrackDropdown && activeOrders.length > 1 && (
                                        <div className="absolute left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-0 top-full mt-2.5 w-[min(19rem,calc(100vw-1.5rem))] sm:w-80 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 z-[100] overflow-hidden">
                                            <div className="px-4 py-2.5 bg-orange-50/80 dark:bg-orange-950/40 border-b border-orange-100 dark:border-orange-900/40 flex items-center justify-between">
                                                <span className="text-xs font-black text-slate-900 dark:text-white">Active Orders ({activeOrders.length})</span>
                                                <Link
                                                    to="/profile?tab=orders"
                                                    onClick={() => setShowTrackDropdown(false)}
                                                    className="text-[11px] font-bold text-[#FF5A1F] hover:underline"
                                                >
                                                    View All
                                                </Link>
                                            </div>
                                            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                                                {activeOrders.slice(0, 6).map(o => {
                                                    const tUrl = `/track/${o._id}?restaurantId=${o.restaurantId?._id || o.restaurantId}&branchId=${o.branchId?._id || o.branchId || ''}`;
                                                    return (
                                                        <Link
                                                            key={o._id}
                                                            to={tUrl}
                                                            onClick={() => setShowTrackDropdown(false)}
                                                            className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-orange-50/40 dark:hover:bg-slate-800/70 transition-colors"
                                                        >
                                                            <div className="min-w-0">
                                                                <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                                                                    #{String(o._id).slice(-6).toUpperCase()} · {o.restaurantId?.name || 'Outlet'}
                                                                </p>
                                                                <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                                                                    <Clock size={10} /> {o.status || 'Preparing'}
                                                                </p>
                                                            </div>
                                                            <span className="px-2.5 py-1 rounded-lg bg-[#FF5A1F] text-white text-[10px] font-black shrink-0 flex items-center gap-0.5">
                                                                Track <ChevronRight size={11} />
                                                            </span>
                                                        </Link>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsWishlistOpen(true)}
                                    className="relative w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#FF5A1F] transition-colors cursor-pointer shrink-0"
                                    title="Wishlist"
                                    aria-label="Wishlist"
                                >
                                    <Heart size={17} />
                                    {wishlist && wishlist.length > 0 && (
                                        <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-red-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center shadow-xs">
                                            {wishlist.length}
                                        </span>
                                    )}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setIsCartOpen(true)}
                                    className="relative w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#FF5A1F] transition-colors cursor-pointer shrink-0"
                                    title="Cart / Orders"
                                    aria-label="Cart"
                                >
                                    <ShoppingBag size={17} />
                                    {cartCount > 0 && (
                                        <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-[#FF5A1F] text-white text-[10px] font-black rounded-full flex items-center justify-center shadow-xs">
                                            {cartCount}
                                        </span>
                                    )}
                                </button>
                                <ThemeToggle iconSize={16} className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" />
                            </div>

                            {/* Profile Avatar or User Icon - Guaranteed 100% Visible on Mobile View */}
                            {user ? (
                                <Link
                                    to="/profile?tab=profile"
                                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#FF5A1F] text-white flex items-center justify-center text-xs font-black shadow-xs ring-2 ring-orange-200 dark:ring-orange-900/60 shrink-0 hover:opacity-95 transition-all"
                                    title={'Profile: ' + (user.name || 'User')}
                                    aria-label="Profile"
                                >
                                    {user.name ? user.name.charAt(0).toUpperCase() : <User size={15} />}
                                </Link>
                            ) : (
                                <Link
                                    to="/customer/login"
                                    className="w-8 h-8 sm:w-auto sm:px-2.5 sm:py-1.5 rounded-full sm:rounded-xl bg-orange-50 hover:bg-orange-100 text-[#FF5A1F] border border-orange-200 flex items-center justify-center transition-colors shrink-0 shadow-xs"
                                    title="Sign In / Profile"
                                    aria-label="Sign In / Profile"
                                >
                                    <User size={15} className="shrink-0" />
                                    <span className="hidden sm:inline text-xs font-bold ml-1">Login</span>
                                </Link>
                            )}
                        </div>
                    </div>

                    {/* Mobile Current Location Bar - Always visible in mobile navbar */}
                    <button
                        type="button"
                        onClick={() => setIsLocationPickerOpen(true)}
                        className="md:hidden w-full h-[34px] px-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/90 dark:bg-slate-900/70 flex items-center justify-between gap-2 text-left cursor-pointer active:bg-orange-50/60 dark:active:bg-slate-800 transition-colors"
                        title="Detect or change current location"
                    >
                        <span className="flex items-center gap-1.5 min-w-0">
                            <MapPin size={13} className="text-[#FF5A1F] shrink-0" />
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                                {userLocation || 'Detect current location'}
                            </span>
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-extrabold text-[#FF5A1F] shrink-0">
                            {userLocation ? 'Change' : 'Detect GPS'}
                            <ChevronDown size={11} />
                        </span>
                    </button>
                </header>
            )}

            <main className={`flex-grow ${shouldHideNav ? 'pt-0 pb-0' : isLandingPage ? 'pt-0 pb-[calc(68px+env(safe-area-inset-bottom,0px))] md:pb-0' : 'pt-[calc(90px+env(safe-area-inset-top,0px))] sm:pt-[110px] md:pt-[76px] pb-[calc(68px+env(safe-area-inset-bottom,0px))] md:pb-8'}`}>
                <Outlet />
            </main>

            {/* Mobile Bottom Navigation (Zomato-style: Food, Dining, Dine In, Orders, Profile) */}
            {!shouldHideNav && (
                <nav
                    aria-label="Mobile Navigation"
                    className="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 dark:bg-[#0d1527]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pt-2 px-1 grid grid-cols-5 items-center z-40 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] transition-colors duration-200 w-full max-w-full"
                >
                    <Link
                        to="/menu"
                        className={`flex flex-col items-center justify-center py-0.5 min-w-0 transition-colors ${location.pathname.startsWith('/menu') || (isMobile && (location.pathname === '/' || location.pathname === '/explore'))
                            ? 'text-[#FF5A1F]'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                            }`}
                    >
                        <UtensilsCrossed size={19} className="stroke-[2.2] shrink-0" />
                        <span className="text-[10px] leading-tight font-bold mt-1 truncate max-w-full">Food</span>
                    </Link>
                    <Link
                        to="/restaurants"
                        className={`flex flex-col items-center justify-center py-0.5 min-w-0 transition-colors ${location.pathname.startsWith('/restaurants') || location.pathname.startsWith('/outlets')
                            ? 'text-[#FF5A1F]'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                            }`}
                    >
                        <Store size={19} className="stroke-[2.2] shrink-0" />
                        <span className="text-[10px] leading-tight font-bold mt-1 truncate max-w-full">Dining</span>
                    </Link>
                    <Link
                        to="/reservations"
                        className={`flex flex-col items-center justify-center py-0.5 min-w-0 transition-colors ${location.pathname.startsWith('/reservations')
                            ? 'text-[#FF5A1F]'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                            }`}
                    >
                        <CalendarDays size={19} className="stroke-[2.2] shrink-0" />
                        <span className="text-[10px] leading-tight font-bold mt-1 truncate max-w-full">Dine In</span>
                    </Link>
                    <Link
                        to="/profile?tab=orders"
                        className={`flex flex-col items-center justify-center py-0.5 min-w-0 transition-colors ${location.pathname.startsWith('/profile') && currentTab === 'orders'
                            ? 'text-[#FF5A1F]'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                            }`}
                    >
                        <Clock size={19} className="stroke-[2.2] shrink-0" />
                        <span className="text-[10px] leading-tight font-bold mt-1 truncate max-w-full">Orders</span>
                    </Link>
                    <Link
                        to="/profile?tab=profile"
                        className={`flex flex-col items-center justify-center py-0.5 min-w-0 transition-colors ${location.pathname.startsWith('/profile') && currentTab !== 'orders'
                            ? 'text-[#FF5A1F]'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100'
                            }`}
                    >
                        <User size={19} className="stroke-[2.2] shrink-0" />
                        <span className="text-[10px] leading-tight font-bold mt-1 truncate max-w-full">Profile</span>
                    </Link>
                </nav>
            )}

            {!isMobile && !isLandingPage && !location.pathname.startsWith('/profile') && !location.pathname.startsWith('/dashboard') && (
                <footer className="bg-slate-950 text-slate-300 py-12 border-t border-slate-800">
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 md:grid-cols-4 gap-8">
                        <div className="space-y-3.5">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-[#FF5A1F] text-white flex items-center justify-center">
                                    <UtensilsCrossed size={19} />
                                </div>
                                <div className="flex flex-col text-left">
                                    <span className="text-xl font-black text-white tracking-tight leading-none">
                                        Food<span className="text-[#FF5A1F]">Nest</span>
                                    </span>
                                    <span className="text-[10px] text-slate-400 font-medium mt-1">
                                        Good Food, Better Mood
                                    </span>
                                </div>
                            </div>
                            <p className="text-xs text-slate-400 leading-relaxed max-w-xs">
                                Your favourite dishes and restaurants delivered fast, fresh, and hot right to your doorstep.
                            </p>
                        </div>

                        <div>
                            <h4 className="text-xs font-bold text-white mb-3.5 tracking-wider uppercase">Quick Links</h4>
                            <ul className="space-y-2 text-xs font-medium">
                                <li><Link to="/explore" className="hover:text-[#FF5A1F] transition-colors">Home</Link></li>
                                <li><Link to="/explore#featured-restaurants" className="hover:text-[#FF5A1F] transition-colors">Restaurants</Link></li>
                                <li><Link to="/menu" className="hover:text-[#FF5A1F] transition-colors">Menu</Link></li>
                            </ul>
                        </div>

                        <div>
                            <h4 className="text-xs font-bold text-white mb-3.5 tracking-wider uppercase">Help</h4>
                            <ul className="space-y-2 text-xs font-medium">
                                <li>
                                    <Link
                                        to="/explore#how-it-works"
                                        onClick={() => {
                                            setTimeout(() => {
                                                const el = document.getElementById('how-it-works');
                                                if (el) el.scrollIntoView({ behavior: 'smooth' });
                                            }, 100);
                                        }}
                                        className="hover:text-[#FF5A1F] transition-colors no-underline outline-none"
                                    >
                                        How It Works
                                    </Link>
                                </li>
                                <li><Link to="/reservations" className="hover:text-[#FF5A1F] transition-colors no-underline">Book a Table</Link></li>
                            </ul>
                        </div>

                        <div>
                            <h4 className="text-xs font-bold text-white mb-3.5 tracking-wider uppercase">Download Our App</h4>
                            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2">
                                <a
                                    href="https://play.google.com/store"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer hover:bg-slate-700 transition-colors shadow-2xs"
                                >
                                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none">
                                        <path d="M3.609 1.814L13.793 12 3.61 22.186c-.305-.205-.5-.544-.5-.956V2.77c0-.412.195-.751.5-.956z" fill="#00C1A6" />
                                        <path d="M14.847 13.054l2.585 2.586-11.75 6.67 9.165-9.256z" fill="#FF3333" />
                                        <path d="M14.847 10.946L5.682 1.69l11.75 6.67-2.585 2.586z" fill="#0086F0" />
                                        <path d="M17.432 12l2.07 1.176c.72.408.72 1.076 0 1.485L17.432 15.837 15.54 13.882 17.432 12z" fill="#FFBA00" />
                                    </svg>
                                    <span>Google Play</span>
                                </a>
                            </div>
                        </div>
                    </div>
                </footer>
            )}
        </div>
    );
};

export default CustomerLayout;
