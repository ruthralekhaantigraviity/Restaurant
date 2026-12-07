import { useState, useEffect, useMemo } from 'react';
import { Wallet, CheckCircle2, XCircle, Search, Truck, Landmark, RefreshCw, Eye, Plus, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import toast from 'react-hot-toast';

const DeliveryPayoutsManagement = () => {
    const { api } = useAuth();
    const [activeTab, setActiveTab] = useState('withdrawals');
    const [partners, setPartners] = useState([]);
    const [withdrawals, setWithdrawals] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedLedgerPartner, setSelectedLedgerPartner] = useState(null);
    const [selectedPartnerDetails, setSelectedPartnerDetails] = useState(null);
    const [showRegisterModal, setShowRegisterModal] = useState(false);
    const [registering, setRegistering] = useState(false);
    const [partnerForm, setPartnerForm] = useState({
        name: '',
        email: '',
        phoneNumber: '',
        vehicleType: 'Bike',
        vehicleModel: '',
        rcNumber: '',
        licenseNumber: ''
    });

    const fetchData = async () => {
        setLoading(true);
        try {
            const [pRes, wRes] = await Promise.all([
                api.get('/super-admin/delivery-partners'),
                api.get('/super-admin/withdrawals')
            ]);
            setPartners(Array.isArray(pRes.data) ? pRes.data : []);
            setWithdrawals(Array.isArray(wRes.data) ? wRes.data : []);
        } catch (err) {
            toast.error('Failed to load delivery financials');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchData(); }, []);

    const handleReviewWithdrawal = async (id, status) => {
        let extra = {};
        if (status === 'Rejected') {
            const reason = window.prompt('Rejection reason:', 'Account verification failed / invalid payout request');
            if (reason === null) return;
            extra.rejectionReason = reason;
        } else if (status === 'Paid') {
            const ref = window.prompt('Payout UTR / Transaction Reference:', `UTR-${Date.now().toString().slice(-6)}`);
            if (ref === null) return;
            extra.transactionReference = ref;
        }
        try {
            await api.put(`/super-admin/withdrawals/${id}/review`, { status, ...extra });
            toast.success(`Withdrawal marked as ${status}`);
            fetchData();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to update withdrawal');
        }
    };

    const handleBankReview = async (partnerId, status) => {
        let reason = '';
        if (status === 'Rejected') {
            reason = window.prompt('Rejection reason:', 'Mismatch in bank account details');
            if (reason === null) return;
        }
        try {
            await api.put(`/super-admin/delivery-partners/${partnerId}/bank-review`, { status, reason });
            toast.success(`Bank account details ${status}`);
            fetchData();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to review bank details');
        }
    };

    const handleRegisterPartner = async (e) => {
        e.preventDefault();
        if (registering) return;
        setRegistering(true);
        try {
            await api.post('/super-admin/delivery-partners', partnerForm);
            toast.success('Platform delivery partner registered!');
            setShowRegisterModal(false);
            setPartnerForm({ name: '', email: '', phoneNumber: '', vehicleType: 'Bike', vehicleModel: '', rcNumber: '', licenseNumber: '' });
            setActiveTab('partners');
            fetchData();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to register delivery partner');
        } finally {
            setRegistering(false);
        }
    };

    const kpis = useMemo(() => {
        const totalEarnings = partners.reduce((s, p) => s + Number(p.earnings || 0), 0);
        const totalWallet = partners.reduce((s, p) => s + Number(p.walletBalance || 0), 0);
        const pendingWithdrawals = withdrawals.filter(w => w.status === 'Pending').length;
        const pendingBankReviews = partners.filter(
            p => p.bankReviewStatus === 'Pending Review' && (p.registeredByRole === 'SuperAdmin' || p.partnerType === 'Independent' || !p.restaurantId)
        ).length;
        return { totalEarnings, totalWallet, pendingWithdrawals, pendingBankReviews };
    }, [partners, withdrawals]);

    const filteredPartners = partners.filter(p => {
        const q = searchQuery.toLowerCase();
        return !q ||
            (p.userId?.name || '').toLowerCase().includes(q) ||
            (p.userId?.email || '').toLowerCase().includes(q) ||
            (p.userId?.phoneNumber || '').toLowerCase().includes(q);
    });

    const bankReviewQueue = partners.filter(
        p => p.bankReviewStatus === 'Pending Review' && (p.registeredByRole === 'SuperAdmin' || p.partnerType === 'Independent' || !p.restaurantId)
    );

    return (
        <div className="w-full space-y-6 pb-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">Platform Delivery Partners &amp; Payouts</h1>
                    <p className="text-xs text-slate-500 mt-1">Register Super Admin platform delivery partners and manage their payouts and bank approvals.</p>
                </div>
                <div className="flex items-center gap-2 self-start">
                    <button onClick={() => setShowRegisterModal(true)} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                        <Plus size={14} /> Register Partner
                    </button>
                    <button onClick={fetchData} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold flex items-center gap-2 cursor-pointer">
                        <RefreshCw size={14} /> Refresh
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Delivery Earnings</p>
                    <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">₹{kpis.totalEarnings.toLocaleString('en-IN')}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Active Wallet Balances</p>
                    <p className="text-2xl font-black text-emerald-600 mt-1">₹{kpis.totalWallet.toLocaleString('en-IN')}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600">Pending Withdrawals</p>
                    <p className="text-2xl font-black text-amber-600 mt-1">{kpis.pendingWithdrawals}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-blue-600">Bank Reviews Pending</p>
                    <p className="text-2xl font-black text-blue-600 mt-1">{kpis.pendingBankReviews}</p>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                {[
                    { id: 'withdrawals', label: `Withdrawals (${withdrawals.length})`, icon: Wallet },
                    { id: 'bank', label: `Bank Reviews (${bankReviewQueue.length})`, icon: Landmark },
                    { id: 'partners', label: `Platform Partners (${partners.length})`, icon: Truck }
                ].map(t => {
                    const Icon = t.icon;
                    return (
                        <button
                            key={t.id}
                            onClick={() => setActiveTab(t.id)}
                            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer ${activeTab === t.id ? 'bg-blue-600 text-white' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}`}
                        >
                            <Icon size={14} /> {t.label}
                        </button>
                    );
                })}
            </div>

            {loading ? (
                <div className="py-12 text-center text-sm text-slate-400">Loading delivery financial records...</div>
            ) : activeTab === 'withdrawals' ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[850px]">
                        <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase">
                            <tr>
                                <th className="p-4">Partner</th>
                                <th className="p-4">Payout / Bank Details</th>
                                <th className="p-4">Amount</th>
                                <th className="p-4">Requested</th>
                                <th className="p-4">Status</th>
                                <th className="p-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {withdrawals.length === 0 && (
                                <tr><td colSpan={6} className="p-8 text-center text-slate-400">No withdrawal requests found.</td></tr>
                            )}
                            {withdrawals.map(w => (
                                <tr key={w._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                    <td className="p-4 font-bold">
                                        {w.partnerId?.userId?.name || 'Partner'}
                                        <span className="block text-[10px] text-slate-400 font-normal">{w.partnerId?.restaurantId?.name || 'Independent Platform'}</span>
                                    </td>
                                    <td className="p-4">{w.payoutDetails}</td>
                                    <td className="p-4 font-black text-slate-900 dark:text-white">₹{w.amount}</td>
                                    <td className="p-4 text-slate-500">{new Date(w.createdAt).toLocaleString()}</td>
                                    <td className="p-4">
                                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                                            w.status === 'Paid' ? 'bg-emerald-100 text-emerald-700' :
                                            w.status === 'Approved' ? 'bg-blue-100 text-blue-700' :
                                            w.status === 'Rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                                        }`}>{w.status}</span>
                                    </td>
                                    <td className="p-4 text-right space-x-2">
                                        {w.status === 'Pending' && (
                                            <>
                                                <button onClick={() => handleReviewWithdrawal(w._id, 'Approved')} className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-bold cursor-pointer">Approve</button>
                                                <button onClick={() => handleReviewWithdrawal(w._id, 'Paid')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Mark Paid</button>
                                                <button onClick={() => handleReviewWithdrawal(w._id, 'Rejected')} className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer">Reject</button>
                                            </>
                                        )}
                                        {w.status === 'Approved' && (
                                            <button onClick={() => handleReviewWithdrawal(w._id, 'Paid')} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Mark Paid</button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : activeTab === 'bank' ? (
                <div className="space-y-3">
                    {bankReviewQueue.length === 0 ? (
                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-400">No pending bank account review requests.</div>
                    ) : (
                        bankReviewQueue.map(p => (
                            <div key={p._id} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div className="space-y-1 text-xs">
                                    <p className="text-sm font-black text-slate-900 dark:text-white">{p.userId?.name} ({p.partnerType || 'Restaurant'})</p>
                                    <p className="text-slate-500">Holder: <strong>{p.pendingBankDetails?.accountHolderName}</strong> • Bank: <strong>{p.pendingBankDetails?.bankName || '—'}</strong></p>
                                    <p className="text-slate-500">Account: <strong>{p.pendingBankDetails?.accountNumber || '—'}</strong> • IFSC: <strong>{p.pendingBankDetails?.ifscCode || '—'}</strong> • UPI: <strong>{p.pendingBankDetails?.upiId || '—'}</strong></p>
                                </div>
                                <div className="flex gap-2">
                                    <button onClick={() => handleBankReview(p._id, 'Approved')} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><CheckCircle2 size={14} /> Approve</button>
                                    <button onClick={() => handleBankReview(p._id, 'Rejected')} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"><XCircle size={14} /> Reject</button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-wrap gap-3 items-center">
                        <div className="relative flex-1 min-w-[220px] max-w-md">
                            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search partner name, email, or phone..." className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
                        </div>
                    </div>
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
                        <table className="w-full text-left text-xs min-w-[850px]">
                            <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 uppercase">
                                <tr>
                                    <th className="p-4">Partner</th>
                                    <th className="p-4">Phone</th>
                                    <th className="p-4">Vehicle</th>
                                    <th className="p-4">Status</th>
                                    <th className="p-4">Total Earned</th>
                                    <th className="p-4">Wallet Balance</th>
                                    <th className="p-4">Bank Status</th>
                                    <th className="p-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {filteredPartners.length === 0 && (
                                    <tr><td colSpan={8} className="p-8 text-center text-slate-400">No platform delivery partners registered yet.</td></tr>
                                )}
                                {filteredPartners.map(p => (
                                    <tr key={p._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                        <td className="p-4 font-bold">
                                            {p.userId?.name || 'Partner'}
                                            <span className="block text-[10px] text-slate-400 font-normal">{p.userId?.email || '—'}</span>
                                        </td>
                                        <td className="p-4 font-semibold text-slate-700 dark:text-slate-300">{p.userId?.phoneNumber || '—'}</td>
                                        <td className="p-4">
                                            <span className="font-bold text-slate-800 dark:text-slate-200">{p.vehicleDetails?.type || 'Bike'}</span>
                                            <span className="block text-[10px] text-slate-400">{p.vehicleDetails?.model || p.vehicleDetails?.rcNumber || '—'}</span>
                                        </td>
                                        <td className="p-4">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${p.status === 'Online' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{p.status || 'Offline'}</span>
                                            <span className="block text-[10px] text-slate-400 mt-0.5">{p.verificationStatus || 'Approved'}</span>
                                        </td>
                                        <td className="p-4 font-bold">₹{Number(p.earnings || 0).toLocaleString('en-IN')}</td>
                                        <td className="p-4 font-black text-emerald-600">₹{Number(p.walletBalance || 0).toLocaleString('en-IN')}</td>
                                        <td className="p-4">{p.bankReviewStatus || 'None'}</td>
                                        <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                                            <button onClick={() => setSelectedPartnerDetails(p)} className="px-3 py-1 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 font-bold inline-flex items-center gap-1 cursor-pointer"><Eye size={13} /> Details</button>
                                            <button onClick={() => setSelectedLedgerPartner(p)} className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold inline-flex items-center gap-1 cursor-pointer"><Wallet size={13} /> Ledger</button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {showRegisterModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-md w-full space-y-4 border border-slate-200 dark:border-slate-800">
                        <div className="flex items-center justify-between">
                            <h3 className="font-black text-base text-slate-900 dark:text-white">Register Platform Delivery Partner</h3>
                            <button type="button" onClick={() => setShowRegisterModal(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X size={16} /></button>
                        </div>
                        <form onSubmit={handleRegisterPartner} className="space-y-3 text-xs">
                            <div className="relative">
                                <input required placeholder="Full Name" value={partnerForm.name} onChange={e => setPartnerForm({ ...partnerForm, name: e.target.value })} className="w-full pl-3 pr-7 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                            </div>
                            <div className="relative">
                                <input required type="email" placeholder="Email Address" value={partnerForm.email} onChange={e => setPartnerForm({ ...partnerForm, email: e.target.value })} className="w-full pl-3 pr-7 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                            </div>
                            <div className="relative">
                                <input required type="tel" maxLength={10} placeholder="10-digit Mobile Number" value={partnerForm.phoneNumber} onChange={e => setPartnerForm({ ...partnerForm, phoneNumber: e.target.value.replace(/\D/g, '').slice(0, 10) })} className="w-full pl-3 pr-7 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-red-500 font-black text-sm">*</span>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <select value={partnerForm.vehicleType} onChange={e => setPartnerForm({ ...partnerForm, vehicleType: e.target.value })} className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold">
                                    <option value="Bike">Bike</option>
                                    <option value="Scooter">Scooter</option>
                                    <option value="Car">Car</option>
                                    <option value="Bicycle">Bicycle</option>
                                </select>
                                <input placeholder="Vehicle Model" value={partnerForm.vehicleModel} onChange={e => setPartnerForm({ ...partnerForm, vehicleModel: e.target.value })} className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                                <input placeholder="RC Number" value={partnerForm.rcNumber} onChange={e => setPartnerForm({ ...partnerForm, rcNumber: e.target.value })} className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                                <input placeholder="License Number" value={partnerForm.licenseNumber} onChange={e => setPartnerForm({ ...partnerForm, licenseNumber: e.target.value })} className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                            </div>
                            <button type="submit" disabled={registering} className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50">
                                {registering ? 'Registering...' : 'Register Platform Partner'}
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {selectedPartnerDetails && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-xl w-full max-h-[88vh] overflow-y-auto space-y-4 border border-slate-200 dark:border-slate-800 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                            <div>
                                <h3 className="font-black text-base text-slate-900 dark:text-white">{selectedPartnerDetails.userId?.name || 'Delivery Partner'}</h3>
                                <p className="text-[11px] text-slate-500">Platform / Super Admin Registered Delivery Partner</p>
                            </div>
                            <button onClick={() => setSelectedPartnerDetails(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><X size={16} /></button>
                        </div>

                        <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl">
                            <div><span className="text-slate-400 block">Email</span><strong className="text-slate-900 dark:text-white">{selectedPartnerDetails.userId?.email || '—'}</strong></div>
                            <div><span className="text-slate-400 block">Mobile Number</span><strong className="text-slate-900 dark:text-white">{selectedPartnerDetails.userId?.phoneNumber || '—'}</strong></div>
                            <div><span className="text-slate-400 block">Duty Status</span><strong className="text-slate-900 dark:text-white">{selectedPartnerDetails.status || 'Offline'} ({selectedPartnerDetails.verificationStatus || 'Approved'})</strong></div>
                            <div><span className="text-slate-400 block">Registered On</span><strong className="text-slate-900 dark:text-white">{selectedPartnerDetails.createdAt ? new Date(selectedPartnerDetails.createdAt).toLocaleDateString() : '—'}</strong></div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl">
                            <div><span className="text-slate-400 block">Vehicle Type</span><strong className="text-slate-900 dark:text-white">{selectedPartnerDetails.vehicleDetails?.type || '—'}</strong></div>
                            <div><span className="text-slate-400 block">Vehicle Model</span><strong className="text-slate-900 dark:text-white">{selectedPartnerDetails.vehicleDetails?.model || '—'}</strong></div>
                            <div><span className="text-slate-400 block">RC Number</span><strong className="text-slate-900 dark:text-white">{selectedPartnerDetails.vehicleDetails?.rcNumber || '—'}</strong></div>
                            <div><span className="text-slate-400 block">License Number</span><strong className="text-slate-900 dark:text-white">{selectedPartnerDetails.vehicleDetails?.licenseNumber || '—'}</strong></div>
                        </div>

                        <div className="grid grid-cols-3 gap-3 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 p-4 rounded-xl">
                            <div><span className="text-emerald-700 dark:text-emerald-400 block">Total Earned</span><strong className="text-sm font-black">₹{Number(selectedPartnerDetails.earnings || 0).toLocaleString('en-IN')}</strong></div>
                            <div><span className="text-emerald-700 dark:text-emerald-400 block">Wallet Balance</span><strong className="text-sm font-black">₹{Number(selectedPartnerDetails.walletBalance || 0).toLocaleString('en-IN')}</strong></div>
                            <div><span className="text-emerald-700 dark:text-emerald-400 block">Withdrawn</span><strong className="text-sm font-black">₹{Number(selectedPartnerDetails.withdrawnAmount || 0).toLocaleString('en-IN')}</strong></div>
                        </div>

                        <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="font-black text-slate-800 dark:text-slate-200 uppercase text-[11px]">Bank Details</span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">{selectedPartnerDetails.bankReviewStatus || 'None'}</span>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div><span className="text-slate-400 block">Holder</span><strong>{selectedPartnerDetails.bankDetails?.accountHolderName || selectedPartnerDetails.pendingBankDetails?.accountHolderName || '—'}</strong></div>
                                <div><span className="text-slate-400 block">Bank</span><strong>{selectedPartnerDetails.bankDetails?.bankName || selectedPartnerDetails.pendingBankDetails?.bankName || '—'}</strong></div>
                                <div><span className="text-slate-400 block">Account Number</span><strong>{selectedPartnerDetails.bankDetails?.accountNumber || selectedPartnerDetails.pendingBankDetails?.accountNumber || '—'}</strong></div>
                                <div><span className="text-slate-400 block">IFSC / UPI</span><strong>{selectedPartnerDetails.bankDetails?.ifscCode || selectedPartnerDetails.pendingBankDetails?.ifscCode || '—'} / {selectedPartnerDetails.bankDetails?.upiId || selectedPartnerDetails.pendingBankDetails?.upiId || '—'}</strong></div>
                            </div>
                            {selectedPartnerDetails.bankReviewStatus === 'Pending Review' && (
                                <div className="flex gap-2 pt-2">
                                    <button
                                        type="button"
                                        onClick={async () => { await handleBankReview(selectedPartnerDetails._id, 'Approved'); setSelectedPartnerDetails(null); }}
                                        className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                                    >
                                        <CheckCircle2 size={14} /> Approve Bank Details
                                    </button>
                                    <button
                                        type="button"
                                        onClick={async () => { await handleBankReview(selectedPartnerDetails._id, 'Rejected'); setSelectedPartnerDetails(null); }}
                                        className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                                    >
                                        <XCircle size={14} /> Reject
                                    </button>
                                </div>
                            )}
                        </div>

                        {selectedPartnerDetails.currentLocation?.latitude != null && (
                            <p className="text-[11px] text-slate-500">
                                Last GPS Location: <strong>{selectedPartnerDetails.currentLocation.latitude.toFixed(5)}, {selectedPartnerDetails.currentLocation.longitude.toFixed(5)}</strong>
                            </p>
                        )}
                    </div>
                </div>
            )}

            {selectedLedgerPartner && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-lg w-full max-h-[85vh] overflow-y-auto space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="font-black text-base">{selectedLedgerPartner.userId?.name} — Wallet Transactions</h3>
                            <button onClick={() => setSelectedLedgerPartner(null)} className="text-xs font-bold text-slate-500 cursor-pointer">Close</button>
                        </div>
                        <div className="space-y-2">
                            {(selectedLedgerPartner.walletTransactions || []).length === 0 ? (
                                <p className="text-xs text-slate-400">No wallet transactions recorded yet.</p>
                            ) : (
                                selectedLedgerPartner.walletTransactions.map((tx, idx) => (
                                    <div key={idx} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                                        <div>
                                            <p className="font-bold">{tx.type} — {tx.description}</p>
                                            <p className="text-[10px] text-slate-400">{new Date(tx.createdAt).toLocaleString()}</p>
                                        </div>
                                        <span className={`font-black ${tx.amount >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{tx.amount >= 0 ? `+₹${tx.amount}` : `-₹${Math.abs(tx.amount)}`}</span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default DeliveryPayoutsManagement;
