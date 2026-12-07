import { useState, useEffect } from 'react';
import { Outlet, Link, useLocation, Navigate } from 'react-router-dom';
import { 
    LayoutDashboard, Store, CreditCard, Percent, TrendingUp, 
    Users, MessageSquare, SlidersHorizontal, Settings, 
    Bell, ShieldCheck, LogOut, User, Menu, X, ChevronRight, ArrowLeft,
    CalendarCheck, Receipt, MessageSquareQuote, Sparkles, Sun, Moon, Wallet
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const SuperAdminLayout = () => {
    const { logout, user, api } = useAuth();
    const location = useLocation();
    const [isOpen, setIsOpen] = useState(false);
    const [isDesktopCollapsed, setIsDesktopCollapsed] = useState(() => {
        try { return localStorage.getItem('superadmin_sidebar_collapsed') === 'true'; } catch { return false; }
    });
    const [notifications, setNotifications] = useState([]);
    const [showDropdown, setShowDropdown] = useState(false);
    const [activeNotification, setActiveNotification] = useState(null);
    const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'));

    useEffect(() => {
        const handleThemeToggle = () => {
            setIsDark(document.documentElement.classList.contains('dark'));
        };
        window.addEventListener('toggle-theme', handleThemeToggle);
        return () => window.removeEventListener('toggle-theme', handleThemeToggle);
    }, []);

    const handleToggleTheme = () => {
        const nextTheme = isDark ? 'light' : 'dark';
        try {
            localStorage.setItem('theme', nextTheme);
        } catch (_) {}
        if (nextTheme === 'dark') {
            document.documentElement.classList.add('dark');
            document.documentElement.classList.remove('light');
        } else {
            document.documentElement.classList.remove('dark');
            document.documentElement.classList.add('light');
        }
        setIsDark(nextTheme === 'dark');
        window.dispatchEvent(new CustomEvent('toggle-theme'));
    };

    // Close sidebar & dropdown on route change
    useEffect(() => {
        setIsOpen(false);
        setShowDropdown(false);
    }, [location.pathname]);

    // Close dropdown on outside click
    useEffect(() => {
        const handler = (e) => {
            if (showDropdown && !e.target.closest('[data-notif-trigger]') && !e.target.closest('[data-notif-dropdown]')) {
                setShowDropdown(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [showDropdown]);

    const fetchNotifications = async () => {
        try {
            const res = await api.get('/super-admin/notifications');
            setNotifications(res.data);
        } catch (error) {
            console.error("Failed to fetch notifications", error);
        }
    };

    useEffect(() => {
        if (api && user?.role === 'SuperAdmin') {
            fetchNotifications();
            const interval = setInterval(fetchNotifications, 45000);
            return () => clearInterval(interval);
        }
    }, [api, user?.role]);

    const handleMarkAsRead = async (id) => {
        try {
            await api.put(`/super-admin/notifications/${id}/read`);
            setNotifications(notifications.map(n => n._id === id ? { ...n, read: true } : n));
        } catch (error) {
            console.error("Failed to mark as read", error);
        }
    };

    const handleMarkAllAsRead = async () => {
        try {
            await api.put('/super-admin/notifications/read-all');
            setNotifications(prev => prev.map(n => ({ ...n, read: true })));
        } catch (error) {
            console.error("Failed to mark all as read", error);
        }
    };

    const unreadCount = notifications.filter(n => !n.read).length;

    const getNavigation = () => {
        const fullNavigation = [
            { name: 'Overview',              href: '/super-admin',               icon: LayoutDashboard, roles: ['SuperAdmin'] },
            { name: 'Leads & Billing Demos', href: '/super-admin/billing-demos', icon: CalendarCheck,   roles: ['SuperAdmin'] },
            { name: 'Restaurants',           href: '/super-admin/restaurants',   icon: Store,           roles: ['SuperAdmin'] },
            { name: 'Free Trial Requests', href: '/super-admin/free-trials',   icon: Sparkles,        roles: ['SuperAdmin'] },
            { name: 'Plans',               href: '/super-admin/plans',         icon: CreditCard,      roles: ['SuperAdmin'] },
            { name: 'Commissions',         href: '/super-admin/commissions',   icon: Percent,         roles: ['SuperAdmin'] },
            { name: 'Delivery Partners & Payouts', href: '/super-admin/delivery-payouts', icon: Wallet, roles: ['SuperAdmin'] },
            { name: 'Revenue Analytics',   href: '/super-admin/revenue',       icon: TrendingUp,      roles: ['SuperAdmin'] },
            { name: 'Users',               href: '/super-admin/users',         icon: Users,           roles: ['SuperAdmin'] },
            { name: 'Support Tickets',     href: '/super-admin/support',       icon: MessageSquare,   roles: ['SuperAdmin', 'SupportAgent'] },
            { name: 'Features',            href: '/super-admin/features',      icon: SlidersHorizontal, roles: ['SuperAdmin'] },
            { name: 'System Settings',     href: '/super-admin/settings',      icon: Settings,        roles: ['SuperAdmin'] },
            { name: 'Notifications',       href: '/super-admin/notifications', icon: Bell,            roles: ['SuperAdmin'] },
            { name: 'Verifications',       href: '/super-admin/verifications', icon: ShieldCheck,     roles: ['SuperAdmin'] },
            { name: 'Testimonials',        href: '/super-admin/testimonials',  icon: MessageSquareQuote, roles: ['SuperAdmin'] },
        ];
        return fullNavigation.filter(item => item.roles.includes(user?.role));
    };

    const navigation = getNavigation();

    // Redirect SupportAgent away from SuperAdmin-only overview/routes
    if (user?.role === 'SupportAgent' && !location.pathname.startsWith('/super-admin/support')) {
        return <Navigate to="/super-admin/support" replace />;
    }

    // Build a nice page title from the URL
    const getPageTitle = () => {
        const segments = location.pathname.replace('/super-admin', '').split('/').filter(Boolean);
        if (segments.length === 0) return 'Overview';
        return segments[segments.length - 1].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    };

    return (
        <div className="flex h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans">
            {/* ── Mobile Overlay ─────────────────────────────────── */}
            {isOpen && (
                <div 
                    className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-30 md:hidden" 
                    onClick={() => setIsOpen(false)}
                />
            )}
            
            {/* ── Sidebar ─────────────────────────────────────────── */}
            <aside className={`
                ${isDesktopCollapsed ? 'md:w-0 md:overflow-hidden md:border-r-0' : 'md:w-64'}
                w-64 shrink-0 bg-white dark:bg-slate-900 text-slate-800 dark:text-white border-r border-slate-200 dark:border-slate-800 flex flex-col
                fixed inset-y-0 left-0 z-40
                md:relative md:translate-x-0
                transition-all duration-300 ease-in-out
                ${isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}
            `}>
                {/* Sidebar Header */}
                <div className="h-16 flex items-center justify-between px-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
                    <h1 className="text-lg font-bold tracking-tight truncate text-slate-900 dark:text-white">
                        Food<span className="text-[#FF5A1F]">Nest</span>
                    </h1>
                    <button 
                        onClick={() => setIsOpen(false)} 
                        className="md:hidden p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
                    >
                        <X size={18} />
                    </button>
                </div>
                
                {/* Navigation */}
                <nav className="flex-1 px-3 py-5 overflow-y-auto custom-scrollbar" style={{ scrollbarWidth: 'none' }}>
                    <p className="px-2 text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">
                        Super Admin
                    </p>
                    <div className="space-y-0.5">
                        {navigation.map((item) => {
                            const Icon = item.icon;
                            const isActive = item.href.includes('#')
                                ? (location.pathname + location.hash === item.href)
                                : (location.pathname === item.href && !location.hash) || 
                                  (item.href !== '/super-admin' && location.pathname.startsWith(item.href));
                            return (
                                <Link
                                    key={item.name}
                                    to={item.href}
                                    className={`relative flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium transition-all text-sm group ${
                                        isActive 
                                        ? 'bg-blue-50 dark:bg-blue-600/20 text-blue-700 dark:text-blue-400 border border-blue-200/70 dark:border-blue-500/30 font-semibold shadow-2xs' 
                                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <Icon size={17} className="shrink-0" />
                                    <span className="truncate">{item.name}</span>
                                    {isActive && <ChevronRight size={14} className="ml-auto shrink-0 opacity-80" />}
                                </Link>
                            );
                        })}
                    </div>
                </nav>
                
                {/* Sidebar Footer */}
                <div className="p-3 border-t border-slate-100 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900">
                    <div className="flex items-center gap-3 p-2.5 mb-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60">
                        <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-xs text-white shrink-0 shadow-sm">
                            SA
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{user?.name || 'Super Admin'}</p>
                            <p className="text-[10px] text-blue-600 dark:text-blue-400 truncate font-medium">System Administrator</p>
                        </div>
                    </div>
                    <button 
                        onClick={logout} 
                        className="flex items-center gap-2.5 px-3 py-2 w-full rounded-xl font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors text-xs cursor-pointer"
                    >
                        <LogOut size={16} />
                        Logout
                    </button>
                </div>
            </aside>

            {/* ── Main Content ─────────────────────────────────────── */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-slate-50 dark:bg-slate-950">
                
                {/* ── Header ─────────────────────────────────────── */}
                <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between px-3 sm:px-4 md:px-6 shrink-0 gap-2 sm:gap-3 transition-colors">
                    
                    {/* Left: Hamburger + Page Title */}
                    <div className="flex items-center gap-3 min-w-0">
                        <button 
                            onClick={() => {
                                if (window.innerWidth < 768) {
                                    setIsOpen(!isOpen);
                                } else {
                                    setIsDesktopCollapsed(prev => {
                                        const next = !prev;
                                        try { localStorage.setItem('superadmin_sidebar_collapsed', String(next)); } catch (_) {}
                                        return next;
                                    });
                                }
                            }} 
                            className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors shrink-0 cursor-pointer"
                            aria-label="Toggle menu"
                            title="Toggle Sidebar"
                        >
                            <Menu size={22} />
                        </button>
                        <button
                            onClick={() => window.history.back()}
                            className="md:hidden p-1.5 px-2 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors shrink-0 flex items-center gap-1 text-xs font-bold border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer"
                            aria-label="Go Back"
                            title="Back"
                        >
                            <ArrowLeft size={16} />
                            <span className="text-[11px] font-bold">Back</span>
                        </button>
                        <h2 className="text-base font-bold text-slate-900 dark:text-white capitalize truncate">
                            {getPageTitle()}
                        </h2>
                    </div>

                    {/* Right: Theme Toggle + Notifications + Avatar */}
                    <div className="flex items-center gap-2 md:gap-3 shrink-0">
                        
                        {/* Dark / Light Theme Toggle */}
                        <button
                            type="button"
                            onClick={handleToggleTheme}
                            title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
                            className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-amber-500 dark:hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            aria-label="Toggle Theme"
                        >
                            {isDark ? <Sun size={20} className="text-amber-400" /> : <Moon size={20} className="text-slate-600 dark:text-slate-400" />}
                        </button>

                        {/* Notifications Bell */}
                        <div className="relative">
                            <button 
                                data-notif-trigger="true"
                                onClick={() => setShowDropdown(!showDropdown)}
                                className="p-2 text-slate-400 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-all relative cursor-pointer"
                                aria-label="Notifications"
                            >
                                <Bell size={20} />
                                {unreadCount > 0 && (
                                    <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                                )}
                            </button>
                            
                            {/* Notification Dropdown */}
                            {showDropdown && (
                                <div 
                                    data-notif-dropdown="true"
                                    className="absolute right-0 mt-2 w-72 sm:w-80 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 z-50 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200"
                                    style={{ maxWidth: 'calc(100vw - 2rem)' }}
                                >
                                    <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/60">
                                        <div className="flex items-center gap-2">
                                            <h3 className="font-bold text-slate-900 dark:text-white text-sm">System Notifications</h3>
                                            {unreadCount > 0 && (
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400">
                                                    {unreadCount} New
                                                </span>
                                            )}
                                        </div>
                                        {unreadCount > 0 && (
                                            <button
                                                type="button"
                                                onClick={handleMarkAllAsRead}
                                                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                                            >
                                                Mark all as read
                                            </button>
                                        )}
                                    </div>
                                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                                        {notifications.length === 0 ? (
                                            <div className="px-4 py-8 text-center text-slate-400 text-xs font-medium">
                                                No notifications yet.
                                            </div>
                                        ) : (
                                            notifications.slice(0, 10).map(n => (
                                                <div 
                                                    key={n._id} 
                                                    onClick={() => {
                                                        setActiveNotification(n);
                                                        if (!n.read) handleMarkAsRead(n._id);
                                                        setShowDropdown(false);
                                                    }}
                                                    className={`px-4 py-3 transition-colors flex flex-col gap-0.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                                                        !n.read ? 'bg-blue-50/50 dark:bg-blue-950/20 border-l-2 border-blue-500' : ''
                                                    }`}
                                                >
                                                    <div className="flex justify-between items-start gap-2">
                                                        <span className="font-bold text-slate-900 dark:text-white text-xs leading-normal line-clamp-1">
                                                            {n.title}
                                                        </span>
                                                        {!n.read && (
                                                            <button 
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleMarkAsRead(n._id);
                                                                }}
                                                                className="text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-700 font-bold shrink-0 cursor-pointer"
                                                            >
                                                                Mark read
                                                            </button>
                                                        )}
                                                    </div>
                                                    <p className="text-slate-500 dark:text-slate-400 text-[11px] leading-relaxed line-clamp-2">
                                                        {n.desc}
                                                    </p>
                                                    <div className="flex items-center justify-between mt-1 pt-1 border-t border-slate-100/70 dark:border-slate-800/70">
                                                        <span className="text-[10px] text-slate-400">
                                                            {new Date(n.createdAt).toLocaleString()}
                                                        </span>
                                                        <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:text-blue-800 flex items-center gap-0.5">
                                                            View Details &rarr;
                                                        </span>
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                    <Link 
                                        to="/super-admin/notifications"
                                        onClick={() => setShowDropdown(false)}
                                        className="block text-center text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 py-3 border-t border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                                    >
                                        View All Notifications →
                                    </Link>
                                </div>
                            )}
                        </div>

                        {/* User Avatar */}
                        <div className="flex items-center gap-2.5 pl-3 border-l border-slate-100 dark:border-slate-800">
                            <div className="hidden md:block text-right">
                                <p className="text-sm font-bold text-slate-900 dark:text-white leading-none">{user?.name || 'Admin'}</p>
                                <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 mt-0.5">System Admin</p>
                            </div>
                            <div className="w-9 h-9 bg-gradient-to-br from-blue-500 to-blue-700 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-md shrink-0">
                                {user?.name?.charAt(0)?.toUpperCase() || <User size={16} />}
                            </div>
                        </div>
                    </div>
                </header>
                
                {/* ── Page Content ─────────────────────────────────── */}
                <main className="flex-1 overflow-y-auto overflow-x-hidden p-2.5 sm:p-4 md:p-6 lg:p-8 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 custom-scrollbar">
                    <div className="max-w-[1920px] mx-auto w-full">
                        <Outlet />
                    </div>
                </main>
            </div>

            {/* ── Notification Detail Modal ─────────────────────── */}
            {activeNotification && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                    <div 
                        className="absolute inset-0 bg-gray-900/50 backdrop-blur-sm" 
                        onClick={() => setActiveNotification(null)} 
                    />
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-md relative z-10 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                        <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <h3 className="font-bold text-gray-900 text-base">System Notification</h3>
                            <button 
                                onClick={() => setActiveNotification(null)} 
                                className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="bg-blue-50 p-4 rounded-xl border border-blue-100">
                                <h4 className="text-sm font-bold text-blue-800">{activeNotification.title}</h4>
                                <p className="text-xs text-gray-400 mt-1">{new Date(activeNotification.createdAt).toLocaleString()}</p>
                            </div>
                            <div className="p-4 bg-gray-50 rounded-xl border border-gray-100">
                                <p className="text-sm text-gray-700 leading-relaxed font-medium">
                                    {activeNotification.desc}
                                </p>
                            </div>
                            <button 
                                onClick={() => setActiveNotification(null)}
                                className="w-full py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-xl transition-colors text-sm"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default SuperAdminLayout;
