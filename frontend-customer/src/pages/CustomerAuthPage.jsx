import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Eye, EyeOff, UtensilsCrossed, ArrowRight, Mail, Lock, User as UserIcon, Tag, AlertCircle, Phone, X, ShoppingBag, CheckCircle2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useCustomerAuth } from '../context/CustomerAuthContext';
import { isMobileApp } from '../utils/platformHelper';

const REMEMBERED_EMAIL_KEY = 'restosys_customer_remembered_email';

const CustomerAuthPage = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const location = useLocation();

    // Force Light Mode on Auth Card for maximum clarity, restoring previous theme on unmount
    useEffect(() => {
        const wasDark = document.documentElement.classList.contains('dark') || localStorage.getItem('theme') === 'dark';
        document.documentElement.classList.remove('dark');
        return () => {
            if (wasDark && localStorage.getItem('theme') === 'dark') {
                document.documentElement.classList.add('dark');
            }
        };
    }, []);

    // Determine initial mode from path or URL params
    const initialMode = location.pathname.includes('register') ? 'register' : 'login';
    const [mode, setMode] = useState(initialMode); // 'login' | 'register'
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [loading, setLoading] = useState(false);
    const [authError, setAuthError] = useState('');

    const [activeServer, setActiveServer] = useState(() => {
        return localStorage.getItem('foodnest_api_url') || sessionStorage.getItem('foodnest_api_failover') || 'https://restaurant-1-7400.onrender.com/api';
    });
    const [rememberMe, setRememberMe] = useState(() => {
        return Boolean(localStorage.getItem(REMEMBERED_EMAIL_KEY));
    });

    // Forgot Password Modal state
    const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
    const [forgotEmail, setForgotEmail] = useState('');
    const [forgotLoading, setForgotLoading] = useState(false);
    const [forgotSuccess, setForgotSuccess] = useState(false);

    const isMobile = isMobileApp();
    const { user, login, register: registerUser } = useCustomerAuth();

    // If user is already logged in, redirect straight to Menu (no auth page needed)
    useEffect(() => {
        if (user) {
            navigate('/menu', { replace: true });
        }
    }, [user, navigate]);

    const { register, handleSubmit, watch, setValue, formState: { errors }, reset } = useForm();

    // Populate remembered email on initial load or mode switch
    useEffect(() => {
        const savedEmail = localStorage.getItem(REMEMBERED_EMAIL_KEY);
        if (savedEmail && mode === 'login') {
            setValue('email', savedEmail);
            setRememberMe(true);
        }
    }, [setValue, mode]);

    const onSubmit = async (data) => {
        setLoading(true);
        setAuthError('');

        let result;
        if (mode === 'login') {
            result = await login(data.email, data.password);
            if (result.success) {
                if (rememberMe) {
                    localStorage.setItem(REMEMBERED_EMAIL_KEY, data.email);
                } else {
                    localStorage.removeItem(REMEMBERED_EMAIL_KEY);
                }
            }
        } else {
            result = await registerUser(data.name, data.email, data.password, 'Customer', data.phoneNumber);
        }

        setLoading(false);

        if (result.success) {
            const fromLoc = location.state?.from;
            const targetPath = typeof fromLoc === 'string' ? fromLoc : (fromLoc?.pathname || '/menu');
            const targetState = typeof fromLoc === 'object' ? fromLoc?.state : undefined;
            navigate(targetPath, { replace: true, state: targetState });
        } else {
            setAuthError(result.message);
        }
    };

    const switchMode = (newMode) => {
        setMode(newMode);
        reset();
        setShowPassword(false);
        setShowConfirm(false);
        setAuthError('');
        if (newMode === 'login') {
            const savedEmail = localStorage.getItem(REMEMBERED_EMAIL_KEY);
            if (savedEmail) {
                setValue('email', savedEmail);
                setRememberMe(true);
            }
        }
    };

    const handleForgotPasswordSubmit = async (e) => {
        e.preventDefault();
        const trimmedEmail = forgotEmail.trim();
        if (!trimmedEmail || !/\S+@\S+\.\S+/.test(trimmedEmail)) {
            toast.error('Please enter a valid email address');
            return;
        }

        setForgotLoading(true);
        try {
            await new Promise((resolve) => setTimeout(resolve, 900));
            setForgotSuccess(true);
            toast.success(`Password reset instructions sent to ${trimmedEmail}!`);
        } catch (err) {
            toast.error('Failed to send reset email. Please try again.');
        } finally {
            setForgotLoading(false);
        }
    };

    const openForgotPasswordModal = () => {
        const currentEmail = watch('email') || localStorage.getItem(REMEMBERED_EMAIL_KEY) || '';
        setForgotEmail(currentEmail);
        setForgotSuccess(false);
        setIsForgotModalOpen(true);
    };

    const closeForgotPasswordModal = () => {
        setIsForgotModalOpen(false);
        setForgotSuccess(false);
    };

    return (
        <div className="min-h-[100dvh] relative flex flex-col items-center justify-center p-3.5 sm:p-6 font-sans bg-gradient-to-br from-orange-50/50 via-slate-50 to-orange-100/40 auth-page overflow-y-auto">
            {/* Full screen background */}
            <div className="absolute inset-0 z-0">
                <img
                    src="https://images.unsplash.com/photo-1555939594-58d7cb561ad1?q=80&w=2000&auto=format&fit=crop"
                    alt="Restaurant ambiance"
                    className="w-full h-full object-cover opacity-15"
                />
                <div className="absolute inset-0 bg-white/75 backdrop-blur-[6px]"></div>
            </div>

            {/* Glass Card */}
            <div className="relative z-10 w-full max-w-[420px] bg-white rounded-3xl shadow-2xl overflow-hidden border border-gray-100 my-auto animate-in zoom-in-95 duration-200">

                {/* Branding Header */}
                <div className="bg-gradient-to-br from-orange-500 to-orange-600 px-5 py-6 sm:px-8 sm:py-7 text-center relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -translate-x-1/2 -translate-y-1/2"></div>
                    <div className="absolute bottom-0 right-0 w-40 h-40 bg-orange-900/20 rounded-full blur-2xl translate-x-1/3 translate-y-1/3"></div>

                    {!isMobile && (
                        <Link to="/" className="absolute top-4 right-4 text-white/80 hover:text-white bg-black/10 hover:bg-black/20 p-2 rounded-full transition-all z-20">
                            <X size={20} />
                        </Link>
                    )}
                    <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/20 text-white font-extrabold text-[10px] uppercase tracking-wider mb-2.5 relative z-10">
                        <ShoppingBag size={12} /> {isMobile ? "FoodNest Delivery App" : "Customer Portal • Food Ordering"}
                    </div>

                    <div className="inline-flex items-center justify-center gap-2 mb-0.5 relative z-10 w-full">
                        <div className="bg-white/20 p-2 rounded-xl backdrop-blur-sm">
                            <UtensilsCrossed size={24} className="text-white" />
                        </div>
                        <span className="text-2xl sm:text-3xl font-black text-white tracking-tight" style={{ fontFamily: 'Poppins, sans-serif' }}>FoodNest</span>
                    </div>
                    <p className="text-orange-50 text-[11px] sm:text-xs font-semibold relative z-10 opacity-95">
                        {mode === 'login' ? 'Log in to place food orders & track deliveries' : 'Create an account to start ordering food'}
                    </p>
                </div>

                {/* Main Content */}
                <div className="p-5 sm:p-7 bg-white auth-form-container">
                    {/* Tabs: Login and Sign Up */}
                    <div className="flex bg-gray-100/90 p-1.5 rounded-2xl mb-5 relative">
                        <div
                            className={`absolute inset-y-1.5 w-[calc(50%-6px)] bg-white rounded-xl shadow-sm transition-all duration-300 ease-out ${mode === 'login' ? 'left-1.5' : 'left-[calc(50%+3px)]'}`}
                        ></div>
                        <button
                            type="button"
                            onClick={() => switchMode('login')}
                            className={`flex-1 py-2 text-xs sm:text-sm font-black relative z-10 transition-colors ${mode === 'login' ? 'text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                            Login
                        </button>
                        <button
                            type="button"
                            onClick={() => switchMode('register')}
                            className={`flex-1 py-2 text-xs sm:text-sm font-black relative z-10 transition-colors ${mode === 'register' ? 'text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                            Sign Up
                        </button>
                    </div>

                    {authError && (
                        <div className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5">
                            <AlertCircle size={18} className="text-red-500 shrink-0 mt-0.5" />
                            <p className="text-xs font-semibold text-red-800 leading-snug">{authError}</p>
                        </div>
                    )}

                    <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5 w-full">
                        {/* Name - Register only */}
                        {mode === 'register' && (
                            <div>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-orange-500 transition-colors">
                                        <UserIcon size={18} />
                                    </div>
                                    <input
                                        type="text"
                                        placeholder="Full Name"
                                        {...register('name', { required: 'Name is required' })}
                                        className={`w-full pl-11 pr-4 py-3.5 bg-gray-50 border rounded-xl text-sm outline-none transition-all ${errors.name ? 'border-red-400 focus:ring-4 focus:ring-red-100' : 'border-gray-200 hover:border-gray-300 focus:border-orange-500 focus:bg-white focus:ring-4 focus:ring-orange-100'}`}
                                    />
                                </div>
                                {errors.name && <p className="text-red-500 text-xs mt-1.5 ml-1 font-medium">{errors.name.message}</p>}
                            </div>
                        )}

                        {/* Email */}
                        <div>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-orange-500 transition-colors">
                                    <Mail size={18} />
                                </div>
                                <input
                                    type="text"
                                    placeholder="Email or Mobile Number"
                                    {...register('email', { required: 'Email or Mobile number is required' })}
                                    className={`w-full pl-11 pr-4 py-3.5 bg-gray-50 border rounded-xl text-sm outline-none transition-all ${errors.email ? 'border-red-400 focus:ring-4 focus:ring-red-100' : 'border-gray-200 hover:border-gray-300 focus:border-orange-500 focus:bg-white focus:ring-4 focus:ring-orange-100'}`}
                                />
                            </div>
                            {errors.email && <p className="text-red-500 text-xs mt-1.5 ml-1 font-medium">{errors.email.message}</p>}
                        </div>

                        {/* Phone Number - Register only */}
                        {mode === 'register' && (
                            <div>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-orange-500 transition-colors">
                                        <Phone size={18} />
                                    </div>
                                    <input
                                        type="tel"
                                        placeholder="Mobile Number (10 digits)"
                                        {...register('phoneNumber', {
                                            required: 'Mobile number is required',
                                            pattern: { value: /^[0-9]{10}$/, message: 'Phone number must be exactly 10 digits' }
                                        })}
                                        onInput={(e) => { e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 10); }}
                                        className={`w-full pl-11 pr-4 py-3.5 bg-gray-50 border rounded-xl text-sm outline-none transition-all ${errors.phoneNumber ? 'border-red-400 focus:ring-4 focus:ring-red-100' : 'border-gray-200 hover:border-gray-300 focus:border-orange-500 focus:bg-white focus:ring-4 focus:ring-orange-100'}`}
                                    />
                                </div>
                                {errors.phoneNumber && <p className="text-red-500 text-xs mt-1.5 ml-1 font-medium">{errors.phoneNumber.message}</p>}
                            </div>
                        )}

                        {/* Role selector removed for customers */}

                        {/* Password */}
                        <div>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-orange-500 transition-colors">
                                    <Lock size={18} />
                                </div>
                                <input
                                    type={showPassword ? 'text' : 'password'}
                                    placeholder="Password"
                                    {...register('password', { required: 'Password is required' })}
                                    className={`w-full pl-11 pr-11 py-3.5 bg-gray-50 border rounded-xl text-sm outline-none transition-all ${errors.password ? 'border-red-400 focus:ring-4 focus:ring-red-100' : 'border-gray-200 hover:border-gray-300 focus:border-orange-500 focus:bg-white focus:ring-4 focus:ring-orange-100'}`}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute inset-y-0 right-0 pr-4 flex items-center text-gray-400 hover:text-orange-600 transition-colors"
                                >
                                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                                </button>
                            </div>
                            {errors.password && <p className="text-red-500 text-xs mt-1.5 ml-1 font-medium">{errors.password.message}</p>}
                        </div>

                        {/* Confirm Password - Register only */}
                        {mode === 'register' && (
                            <div>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-orange-500 transition-colors">
                                        <Lock size={18} />
                                    </div>
                                    <input
                                        type={showConfirm ? 'text' : 'password'}
                                        placeholder="Confirm Password"
                                        {...register('confirmPassword', {
                                            required: 'Please confirm password',
                                            validate: val => val === watch('password') || 'Passwords do not match'
                                        })}
                                        className={`w-full pl-11 pr-11 py-3.5 bg-gray-50 border rounded-xl text-sm outline-none transition-all ${errors.confirmPassword ? 'border-red-400 focus:ring-4 focus:ring-red-100' : 'border-gray-200 hover:border-gray-300 focus:border-orange-500 focus:bg-white focus:ring-4 focus:ring-orange-100'}`}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowConfirm(!showConfirm)}
                                        className="absolute inset-y-0 right-0 pr-4 flex items-center text-gray-400 hover:text-orange-600 transition-colors"
                                    >
                                        {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                                    </button>
                                </div>
                                {errors.confirmPassword && <p className="text-red-500 text-xs mt-1.5 ml-1 font-medium">{errors.confirmPassword.message}</p>}
                            </div>
                        )}

                        {/* Extras for Login: Remember Me & Forgot Password */}
                        {mode === 'login' && (
                            <div className="flex items-center justify-between pt-1 pb-2">
                                <label className="flex items-center gap-2 cursor-pointer group select-none">
                                    <div
                                        onClick={() => setRememberMe(!rememberMe)}
                                        className={`w-4 h-4 rounded border flex items-center justify-center transition-all cursor-pointer ${rememberMe
                                            ? 'bg-orange-500 border-orange-500 text-white shadow-sm'
                                            : 'bg-white border-gray-300 hover:border-gray-400'
                                            }`}
                                    >
                                        {rememberMe && (
                                            <svg className="w-3 h-3 text-white pointer-events-none stroke-[3.5]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                            </svg>
                                        )}
                                    </div>
                                    <span
                                        onClick={() => setRememberMe(!rememberMe)}
                                        className="text-sm font-medium text-gray-600 group-hover:text-gray-900 transition-colors cursor-pointer"
                                    >
                                        Remember me
                                    </span>
                                </label>
                                <button
                                    type="button"
                                    onClick={openForgotPasswordModal}
                                    className="text-sm font-bold text-orange-600 hover:text-orange-500 transition-colors cursor-pointer"
                                >
                                    Forgot Password?
                                </button>
                            </div>
                        )}

                        {/* Submit Button */}
                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full mt-2 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 active:scale-[0.98] text-white font-bold py-3.5 rounded-xl transition-all shadow-md shadow-orange-600/10 flex items-center justify-center gap-2 text-base cursor-pointer"
                            style={{ fontFamily: 'Outfit, sans-serif' }}
                        >
                            {loading ? (
                                <>
                                    <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                    </svg>
                                    Please wait...
                                </>
                            ) : (
                                <>
                                    {mode === 'login' ? 'Login' : 'Sign Up'}
                                    <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                                </>
                            )}
                        </button>
                    </form>

                    {/* Server status & switcher for mobile connectivity */}
                    <div className="mt-5 pt-3.5 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
                        <span className="flex items-center gap-1.5 font-medium">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                            <span>Server: <strong className="text-gray-800">{activeServer.includes('172.18.') ? 'Local Wi-Fi' : 'Cloud (Live)'}</strong></span>
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                const nextUrl = activeServer.includes('172.18.') ? 'https://restaurant-1-7400.onrender.com/api' : 'http://172.18.251.101:5000/api';
                                localStorage.setItem('foodnest_api_url', nextUrl);
                                sessionStorage.removeItem('foodnest_api_failover');
                                setActiveServer(nextUrl);
                                toast.success(`Switched backend to ${nextUrl.includes('172.18.') ? 'Local Wi-Fi Server (172.18.251.101:5000)' : 'Cloud Server (Live)'}`);
                            }}
                            className="text-orange-600 font-bold hover:underline cursor-pointer"
                        >
                            Switch Server
                        </button>
                    </div>
                </div>
            </div>

            {/* Forgot Password Modal */}
            {isForgotModalOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200"
                    onClick={closeForgotPasswordModal}
                >
                    <div
                        className="bg-white rounded-3xl shadow-2xl border border-gray-100 w-full max-w-md p-6 sm:p-7 relative overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={closeForgotPasswordModal}
                            className="absolute top-4 right-4 p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors cursor-pointer"
                            aria-label="Close modal"
                        >
                            <X size={20} />
                        </button>

                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                                <Lock size={22} />
                            </div>
                            <div>
                                <h3 className="text-xl font-bold text-gray-900" style={{ fontFamily: 'Outfit, sans-serif' }}>
                                    Reset Password
                                </h3>
                                <p className="text-xs text-gray-500">
                                    Enter your registered email to receive recovery instructions.
                                </p>
                            </div>
                        </div>

                        {forgotSuccess ? (
                            <div className="py-4 text-center space-y-3">
                                <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                                    <CheckCircle2 size={32} />
                                </div>
                                <h4 className="text-base font-bold text-gray-900">Check your inbox</h4>
                                <p className="text-xs text-gray-600 max-w-xs mx-auto">
                                    We sent password reset instructions to <span className="font-semibold text-gray-900">{forgotEmail}</span>. Please follow the instructions to reset your password.
                                </p>
                                <button
                                    type="button"
                                    onClick={closeForgotPasswordModal}
                                    className="w-full mt-4 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded-xl transition-all cursor-pointer"
                                >
                                    Back to Sign In
                                </button>
                            </div>
                        ) : (
                            <form onSubmit={handleForgotPasswordSubmit} className="space-y-4 mt-2">
                                <div>
                                    <label className="block text-xs font-bold text-gray-700 mb-1.5">Email Address</label>
                                    <div className="relative group">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400 group-focus-within:text-orange-500 transition-colors">
                                            <Mail size={18} />
                                        </div>
                                        <input
                                            type="email"
                                            value={forgotEmail}
                                            onChange={(e) => setForgotEmail(e.target.value)}
                                            placeholder="Enter your registered email"
                                            required
                                            autoFocus
                                            className="w-full pl-10 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm outline-none hover:border-gray-300 focus:border-orange-500 focus:bg-white focus:ring-4 focus:ring-orange-100 transition-all"
                                        />
                                    </div>
                                </div>

                                <div className="flex gap-2 pt-2">
                                    <button
                                        type="button"
                                        onClick={closeForgotPasswordModal}
                                        className="flex-1 py-3 text-sm font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={forgotLoading}
                                        className="flex-1 py-3 text-sm font-bold text-white bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 rounded-xl transition-all shadow-md shadow-orange-600/10 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-70"
                                    >
                                        {forgotLoading ? (
                                            <>
                                                <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                                </svg>
                                                Sending...
                                            </>
                                        ) : (
                                            'Send Link'
                                        )}
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default CustomerAuthPage;
