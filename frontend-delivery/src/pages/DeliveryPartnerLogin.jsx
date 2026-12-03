import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Truck, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import api, { getApiUrl, PROD_API_URL, LOCAL_LAN_API_URL } from '../utils/axiosInstance';

const DeliveryPartnerLogin = () => {
    const navigate = useNavigate();
    const { user, setUser } = useAuth();

    const [phoneNumber, setPhoneNumber] = useState('');
    const [otp, setOtp] = useState('');
    const [step, setStep] = useState('phone'); // 'phone' | 'otp'
    const [loading, setLoading] = useState(false);
    const [activeServer, setActiveServer] = useState(() => {
        return localStorage.getItem('foodnest_api_url') || sessionStorage.getItem('foodnest_api_failover') || PROD_API_URL;
    });

    // Force Light Mode on Auth Pages & redirect if already authenticated
    useEffect(() => {
        document.documentElement.classList.remove('dark');
        try {
            const stored = JSON.parse(localStorage.getItem('restosys_staff_user') || 'null');
            if ((user && user.role === 'DeliveryPartner') || (stored && stored.role === 'DeliveryPartner' && stored.token)) {
                navigate('/delivery/dashboard', { replace: true });
            }
        } catch (_) { }
    }, [user, navigate]);

    const handleSendOtp = async (e) => {
        e.preventDefault();
        if (!phoneNumber || phoneNumber.length < 10) {
            toast.error('Please enter a valid 10-digit mobile number');
            return;
        }
        setLoading(true);
        try {
            const res = await api.post('/delivery/auth/send-otp', { phoneNumber });
            toast.success(res.data?.message || 'OTP sent successfully!');
            setStep('otp');
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to send OTP. Is your mobile registered?');
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        if (!otp || otp.trim().length < 4) {
            toast.error('Please enter the 4-digit OTP');
            return;
        }
        setLoading(true);
        try {
            const res = await api.post('/delivery/auth/verify-otp', { phoneNumber, otp: otp.trim() });
            toast.success('Logged in successfully!');

            const userData = {
                _id: res.data._id,
                name: res.data.name,
                email: res.data.email,
                phoneNumber: res.data.phoneNumber,
                role: res.data.role,
                restaurantId: res.data.restaurantId,
                token: res.data.token
            };

            localStorage.setItem('restosys_staff_user', JSON.stringify(userData));
            if (res.data.token) {
                localStorage.setItem('token', res.data.token);
            }
            setUser(userData);
            navigate('/delivery/dashboard', { replace: true });
        } catch (error) {
            toast.error(error.response?.data?.message || 'Invalid OTP');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-gradient-to-br from-emerald-50/60 via-slate-50 to-emerald-100/40 flex flex-col justify-center items-center px-4 py-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))] text-gray-900 font-sans">
            <div className="w-full max-w-[390px] sm:max-w-sm space-y-6 sm:space-y-7 bg-white p-5 sm:p-8 rounded-3xl sm:rounded-[2.5rem] border border-gray-100 shadow-2xl relative overflow-hidden my-auto">
                {/* Header */}
                <div className="text-center space-y-2.5 sm:space-y-3">
                    <div className="inline-flex p-3.5 sm:p-4 rounded-2xl sm:rounded-3xl bg-emerald-50 text-emerald-600 border border-emerald-100 shadow-sm">
                        <Truck size={30} className="sm:w-8 sm:h-8" />
                    </div>
                    <div>
                        <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-wide">FoodNest Dispatch</h1>
                        <p className="text-xs text-gray-500 mt-1 font-medium">Delivery Partner Login Portal</p>
                    </div>
                </div>

                {/* STEP 1: Phone input */}
                {step === 'phone' && (
                    <form onSubmit={handleSendOtp} className="space-y-5">
                        <div className="space-y-2">
                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest pl-1">Mobile Number</label>
                            <div className="relative">
                                <span className="absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-extrabold">+91</span>
                                <input
                                    type="tel"
                                    inputMode="numeric"
                                    maxLength={10}
                                    pattern="[6-9][0-9]{9}"
                                    required
                                    value={phoneNumber}
                                    onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                                    placeholder="10-digit mobile number"
                                    className="w-full pl-12 pr-4 py-3 sm:py-3.5 bg-gray-50 border border-gray-200 rounded-2xl text-sm focus:outline-none focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-100 transition-all font-semibold"
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 sm:py-4 rounded-2xl transition-all shadow-md shadow-emerald-600/15 flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 text-sm sm:text-base cursor-pointer"
                        >
                            {loading ? 'Requesting OTP...' : 'Send OTP'} <ArrowRight size={16} />
                        </button>
                    </form>
                )}

                {/* STEP 2: OTP input */}
                {step === 'otp' && (
                    <form onSubmit={handleVerifyOtp} className="space-y-5">
                        <div className="space-y-2 text-center">
                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Verification Code</label>
                            <p className="text-xs text-gray-500">Enter the 4-digit code sent to +91 {phoneNumber}</p>
                            <input
                                type="tel"
                                inputMode="numeric"
                                required
                                maxLength={4}
                                value={otp}
                                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                placeholder="••••"
                                autoFocus
                                className="w-36 mx-auto block text-center tracking-[0.8em] pl-3 text-lg font-black py-3.5 bg-gray-50 border border-gray-200 rounded-2xl focus:outline-none focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-100 transition-all text-emerald-600"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 sm:py-4 rounded-2xl transition-all shadow-md shadow-emerald-600/15 flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50 text-sm sm:text-base cursor-pointer"
                        >
                            {loading ? 'Verifying...' : 'Verify & Log In'}
                        </button>

                        <button
                            type="button"
                            onClick={() => { setStep('phone'); setOtp(''); }}
                            className="w-full text-center text-xs text-gray-500 hover:text-gray-900 transition-colors font-semibold py-1 cursor-pointer"
                        >
                            Change Phone Number
                        </button>
                    </form>
                )}

                {/* Server status & switcher for mobile connectivity */}
                <div className="pt-3.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500">
                    <span className="flex items-center gap-1.5 font-medium">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                        <span>Server: <strong className="text-gray-800">{activeServer.includes('172.18.') ? 'Local Wi-Fi' : 'Cloud (Live)'}</strong></span>
                    </span>
                    <button
                        type="button"
                        onClick={() => {
                            const nextUrl = activeServer.includes('172.18.') ? PROD_API_URL : LOCAL_LAN_API_URL;
                            localStorage.setItem('foodnest_api_url', nextUrl);
                            sessionStorage.removeItem('foodnest_api_failover');
                            setActiveServer(nextUrl);
                            toast.success(`Switched backend to ${nextUrl.includes('172.18.') ? 'Local Wi-Fi Server' : 'Cloud Server (Live)'}`);
                        }}
                        className="text-emerald-600 font-bold hover:underline cursor-pointer"
                    >
                        Switch Server
                    </button>
                </div>
            </div>
        </div>
    );
};

export default DeliveryPartnerLogin;
