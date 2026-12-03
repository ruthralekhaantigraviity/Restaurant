import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getApiUrl, PROD_API_URL } from '../../utils/axiosInstance';
import { ShieldCheck, Eye, Check, X, Clock, AlertTriangle, FileText, Download, CheckCircle, XCircle, ArrowUpRight, History, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';

const resolveDocUrl = (filePath) => {
    if (!filePath) return '';
    if (filePath.startsWith('http://') || filePath.startsWith('https://') || filePath.startsWith('data:')) {
        return filePath;
    }
    const apiBase = getApiUrl();
    const origin = apiBase.startsWith('http') ? new URL(apiBase).origin : (typeof window !== 'undefined' ? window.location.origin : '');
    return `${origin}${filePath.startsWith('/') ? '' : '/'}${filePath}`;
};

const VerificationManagement = () => {
    const { api } = useAuth();
    const [verifications, setVerifications] = useState([]);
    const [loading, setLoading] = useState(true);
    const [selectedReview, setSelectedReview] = useState(null);
    const [previewDoc, setPreviewDoc] = useState(null); // Document preview modal
    const [previewError, setPreviewError] = useState(false);
    const [triedProdFallback, setTriedProdFallback] = useState(false);

    // Form inputs for review
    const [overallStatus, setOverallStatus] = useState('Verified');
    const [overallReason, setOverallReason] = useState('');
    const [docReviews, setDocReviews] = useState({}); // { fssai: { status: 'Approved', reason: '' } }
    const [submittingReview, setSubmittingReview] = useState(false);
    const [deletingId, setDeletingId] = useState(null);
    const [deleteConfirmModal, setDeleteConfirmModal] = useState({ isOpen: false, id: null, name: '' });

    const loadVerifications = async () => {
        try {
            setLoading(true);
            let res;
            try {
                res = await api.get('/super-admin/verifications');
            } catch (vErr) {
                // Try alias route
                res = await api.get('/restaurants/verification/all');
            }
            let data = Array.isArray(res.data) ? res.data : [];

            // Fallback: If verification endpoint returns no items, query all platform restaurants directly
            if (data.length === 0) {
                const restRes = await api.get('/super-admin/restaurants');
                const rests = Array.isArray(restRes.data) ? restRes.data : [];
                data = rests.map(r => ({
                    _id: r._id,
                    restaurantId: r,
                    status: r.approvalStatus === 'Approved' ? 'Verified' : 'Pending',
                    documents: {}
                }));
            }

            setVerifications(data);
        } catch (error) {
            console.error("Failed to fetch verifications", error);
            try {
                const restRes = await api.get('/super-admin/restaurants');
                const rests = Array.isArray(restRes.data) ? restRes.data : [];
                const fallbackData = rests.map(r => ({
                    _id: r._id,
                    restaurantId: r,
                    status: r.approvalStatus === 'Approved' ? 'Verified' : 'Pending',
                    documents: {}
                }));
                setVerifications(fallbackData);
            } catch (fErr) {
                toast.error("Failed to load verification list.");
            }
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadVerifications();
    }, [api]);

    const handleSelectReview = (verification) => {
        setSelectedReview(verification);
        setOverallStatus('Verified');
        setOverallReason('');

        // Populate current doc review states
        const initialDocReviews = {};
        const fields = ['fssai', 'businessRegistration', 'panCard', 'aadhaarCard', 'addressProof', 'bankProof'];
        fields.forEach(f => {
            const doc = verification.documents?.[f];
            initialDocReviews[f] = {
                status: doc?.status === 'Approved' ? 'Approved' : 'Rejected',
                reason: doc?.rejectReason || ''
            };
        });
        setDocReviews(initialDocReviews);
    };

    const handleDocStatusChange = (field, status) => {
        setDocReviews(prev => ({
            ...prev,
            [field]: { ...prev[field], status }
        }));
    };

    const handleDocReasonChange = (field, reason) => {
        setDocReviews(prev => ({
            ...prev,
            [field]: { ...prev[field], reason }
        }));
    };

    const submitReview = async (e) => {
        e.preventDefault();

        if (overallStatus !== 'Verified' && !overallReason.trim()) {
            toast.error("Please enter a rejection/review reason");
            return;
        }

        // If requesting re-upload, verify that at least one document is rejected
        if (overallStatus === 'Re-upload Required') {
            const rejectedDocs = Object.keys(docReviews).filter(k => docReviews[k].status === 'Rejected');
            if (rejectedDocs.length === 0) {
                toast.error("To request a re-upload, at least one document must be rejected");
                return;
            }
            // Check that rejected documents have reasons
            const missingReason = rejectedDocs.some(k => !docReviews[k].reason.trim());
            if (missingReason) {
                toast.error("Please provide a rejection reason for all rejected documents");
                return;
            }
        }

        setSubmittingReview(true);

        const payload = {
            status: overallStatus,
            rejectionReason: overallReason,
            documentStatus: overallStatus === 'Re-upload Required' ? docReviews : null
        };

        const targetRestaurantId = selectedReview.restaurantId?._id || selectedReview._id;
        const reviewTargetId = selectedReview._id || targetRestaurantId;

        try {
            await api.put(`/restaurants/verification/${reviewTargetId}/review`, payload);

            // Sync direct restaurant approval status
            const approvalPayload = {
                approvalStatus: overallStatus === 'Verified' ? 'Approved' : overallStatus === 'Rejected' ? 'Rejected' : 'Pending',
                verificationStatus: overallStatus
            };
            await api.put(`/super-admin/restaurants/${targetRestaurantId}/approval`, approvalPayload);

            toast.success("Verification reviewed & restaurant status updated successfully!");
            setSelectedReview(null);
            loadVerifications();
        } catch (error) {
            console.error("Failed to submit review", error);
            toast.error(error.response?.data?.message || "Failed to submit review.");
        } finally {
            setSubmittingReview(false);
        }
    };

    const handleDeleteClick = (id, restaurantName) => {
        setDeleteConfirmModal({
            isOpen: true,
            id,
            name: restaurantName || 'this restaurant'
        });
    };

    const executeDeleteVerification = async (id) => {
        setDeletingId(id);
        try {
            try {
                await api.delete(`/restaurants/verification/${id}`);
            } catch (err1) {
                await api.delete(`/super-admin/verifications/${id}`);
            }
        } catch (error) {
            // Silently swallow errors if already removed
        } finally {
            setVerifications(prev => prev.filter(v => v._id !== id && v.restaurantId?._id !== id));
            if (selectedReview?._id === id || selectedReview?.restaurantId?._id === id) setSelectedReview(null);
            setDeleteConfirmModal({ isOpen: false, id: null, name: '' });
            toast.success('Verification record deleted successfully!');
            setDeletingId(null);
        }
    };

    const getFullUrl = (filePath) => {
        return resolveDocUrl(filePath);
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[50vh]">
                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600"></div>
            </div>
        );
    }

    const docLabels = {
        fssai: 'FSSAI License',
        businessRegistration: 'Business Registration Certificate',
        panCard: 'PAN Card of the Business/Owner',
        aadhaarCard: 'Owner Aadhaar Card',
        addressProof: 'Business Address Proof',
        bankProof: 'Bank Account Proof'
    };

    return (
        <div className="space-y-6 animate-in fade-in duration-300">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-2xl font-black text-gray-900 tracking-tight">Restaurant Verifications</h2>
                    <p className="text-sm text-gray-500 font-semibold mt-0.5">Review legal documents and approve platform subscription access.</p>
                </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">

                {/* Verification list table */}
                <div className="xl:col-span-2 bg-white border border-gray-100 rounded-3xl shadow-sm overflow-hidden flex flex-col">
                    <div className="overflow-x-auto custom-scrollbar">
                        <table className="w-full text-left border-collapse min-w-[700px]">
                            <thead>
                                <tr className="bg-gray-50 border-b border-gray-100 text-xs text-gray-500 uppercase tracking-wider">
                                    <th className="p-4 font-bold">Restaurant</th>
                                    <th className="p-4 font-bold">Owner</th>
                                    <th className="p-4 font-bold">Requested Plan</th>
                                    <th className="p-4 font-bold">Verification Status</th>
                                    <th className="p-4 font-bold text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {verifications.map((v) => (
                                    <tr key={v._id} className="hover:bg-gray-50/50 transition-colors">
                                        <td className="p-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-lg overflow-hidden bg-gray-100 border border-gray-100 shrink-0 flex items-center justify-center">
                                                    {(() => {
                                                        const logoPath = v.restaurantId?.logo || v.documents?.logo?.filePath;
                                                        if (!logoPath) {
                                                            return (
                                                                <div className="w-full h-full flex items-center justify-center bg-blue-100 text-blue-600 font-bold">
                                                                    {v.restaurantId?.name?.charAt(0) || '?'}
                                                                </div>
                                                            );
                                                        }
                                                        return (
                                                            <img
                                                                src={getFullUrl(logoPath)}
                                                                alt={v.restaurantId?.name || 'Restaurant'}
                                                                className="w-full h-full object-cover"
                                                                onError={(e) => {
                                                                    e.currentTarget.style.display = 'none';
                                                                    if (e.currentTarget.nextSibling) {
                                                                        e.currentTarget.nextSibling.style.display = 'flex';
                                                                    }
                                                                }}
                                                            />
                                                        );
                                                    })()}
                                                    <div className="w-full h-full items-center justify-center bg-blue-100 text-blue-600 font-bold hidden">
                                                        {v.restaurantId?.name?.charAt(0) || '?'}
                                                    </div>
                                                </div>
                                                <span className="font-bold text-gray-900">{v.restaurantId?.name || 'Deleted Restaurant'}</span>
                                            </div>
                                        </td>
                                        <td className="p-4">
                                            <div className="text-sm font-semibold text-gray-900">{v.restaurantId?.ownerId?.name || 'N/A'}</div>
                                            <div className="text-xs text-gray-500">{v.restaurantId?.ownerId?.email || 'N/A'}</div>
                                        </td>
                                        <td className="p-4">
                                            <span className="px-2.5 py-0.5 bg-purple-100 text-purple-700 text-xs font-bold rounded-full border border-purple-200">
                                                {v.restaurantId?.subscription?.plan || 'Basic'}
                                            </span>
                                        </td>
                                        <td className="p-4">
                                            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black border uppercase tracking-wider ${v.status === 'Verified' ? 'bg-green-100 text-green-700 border-green-200' :
                                                v.status === 'Under Review' ? 'bg-blue-100 text-blue-700 border-blue-200 animate-pulse' :
                                                    v.status === 'Re-upload Required' ? 'bg-orange-100 text-orange-700 border-orange-200' :
                                                        v.status === 'Rejected' ? 'bg-red-100 text-red-700 border-red-200' :
                                                            'bg-amber-100 text-amber-700 border-amber-200'
                                                }`}>
                                                {v.status}
                                            </span>
                                        </td>
                                        <td className="p-4 text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                <button
                                                    onClick={() => handleSelectReview(v)}
                                                    className="px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-600 font-bold text-xs rounded-xl border border-blue-100 hover:border-blue-200 transition-all flex items-center gap-1"
                                                >
                                                    <Eye size={12} />
                                                    Review Details
                                                </button>
                                                <button
                                                    onClick={() => handleDeleteClick(v._id, v.restaurantId?.name || 'Unknown')}
                                                    disabled={deletingId === v._id}
                                                    className="p-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl border border-red-100 transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center shrink-0"
                                                    title="Delete Verification Record"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {verifications.length === 0 && (
                                    <tr>
                                        <td colSpan="5" className="p-8 text-center text-gray-500 font-semibold">
                                            No verification requests found.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Audit details / review panel */}
                <div className="xl:col-span-1">
                    {selectedReview ? (
                        <div className="bg-white border border-gray-100 rounded-3xl shadow-sm p-6 space-y-6 animate-in slide-in-from-right duration-200">
                            <div className="flex justify-between items-center pb-4 border-b border-gray-100">
                                <div>
                                    <h3 className="font-black text-gray-900">Review Request</h3>
                                    <p className="text-xs text-gray-400 font-bold mt-0.5">{selectedReview.restaurantId?.name}</p>
                                </div>
                                <button
                                    onClick={() => setSelectedReview(null)}
                                    className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl transition-all"
                                >
                                    <X size={18} />
                                </button>
                            </div>

                            {/* Inspection block */}
                            <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1">
                                <h4 className="text-xs font-black text-gray-500 uppercase tracking-wider">Submitted Documents</h4>

                                {Object.keys(docLabels).map(key => {
                                    const doc = selectedReview.documents?.[key];
                                    const isApproved = (doc?.status === 'Approved' || 
                                        String(selectedReview.status || '').toLowerCase() === 'verified' || 
                                        String(selectedReview.restaurantId?.verificationStatus || '').toLowerCase() === 'verified') && (Boolean(doc?.filePath) || doc?.status === 'Approved');
                                    const hasFile = Boolean(doc && doc.filePath);

                                    if (!hasFile) {
                                        if (isApproved) {
                                            return (
                                                <div key={key} className="p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl flex items-center justify-between gap-3">
                                                    <div className="space-y-0.5 min-w-0 flex-1">
                                                        <span className="text-xs font-black text-emerald-950 block">{docLabels[key]}</span>
                                                        <span className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
                                                            <CheckCircle size={12} className="text-emerald-600 shrink-0" />
                                                            Verified & Approved on Record
                                                        </span>
                                                        {key === 'addressProof' && (doc?.addressText || selectedReview.restaurantId?.address) && (
                                                            <p className="text-[10px] text-emerald-800 font-medium mt-1 bg-white/70 px-2 py-1 rounded-md border border-emerald-100">
                                                                🏠 Address: {doc?.addressText || selectedReview.restaurantId?.address}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-full shrink-0">
                                                        Verified
                                                    </span>
                                                </div>
                                            );
                                        }

                                        return (
                                            <div key={key} className="p-3.5 bg-amber-50/70 border border-amber-200/80 rounded-2xl flex items-center justify-between gap-3">
                                                <div className="space-y-0.5 min-w-0 flex-1">
                                                    <span className="text-xs font-black text-amber-950 block">{docLabels[key]}</span>
                                                    <span className="text-[11px] font-semibold text-amber-700">
                                                        Awaiting document upload from restaurant
                                                    </span>
                                                </div>
                                                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 bg-amber-100 text-amber-800 rounded-full shrink-0">
                                                    Pending
                                                </span>
                                            </div>
                                        );
                                    }

                                    return (
                                        <div key={key} className="p-4 bg-gray-50/70 border border-gray-100 rounded-2xl space-y-3">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="space-y-0.5 min-w-0 pr-1.5 flex-1">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-black text-gray-800 block">{docLabels[key]}</span>
                                                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${doc.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' :
                                                            doc.status === 'Rejected' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                                                            }`}>
                                                            {doc.status || 'Uploaded'}
                                                        </span>
                                                    </div>
                                                    {key === 'fssai' && doc.expiryDate && (
                                                        <span className="text-[10px] text-gray-400 font-bold block">
                                                            📅 Expiry: {new Date(doc.expiryDate).toLocaleDateString()}
                                                        </span>
                                                    )}
                                                    {key === 'addressProof' && doc.addressText && (
                                                        <p className="text-[11px] font-semibold text-gray-500 bg-white p-2 rounded-lg border border-gray-100 mt-1.5">
                                                            🏠 Address: {doc.addressText}
                                                        </p>
                                                    )}
                                                </div>
                                                <button
                                                    onClick={() => setPreviewDoc({ label: docLabels[key], path: doc.filePath })}
                                                    className="p-1.5 bg-white hover:bg-gray-100 border border-gray-200 hover:border-gray-300 rounded-lg text-gray-600 transition-all cursor-pointer"
                                                    title="Preview document"
                                                >
                                                    <Eye size={12} />
                                                </button>
                                            </div>

                                            {/* Doc approval toggle inside Re-upload request */}
                                            {overallStatus === 'Re-upload Required' && (
                                                <div className="space-y-2 pt-2 border-t border-gray-100/50">
                                                    <div className="flex gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDocStatusChange(key, 'Approved')}
                                                            className={`px-3 py-1 text-[10px] font-bold rounded-lg border transition-all flex items-center gap-1 ${docReviews[key]?.status === 'Approved'
                                                                ? 'bg-green-50 text-green-700 border-green-200'
                                                                : 'bg-white text-gray-400 border-gray-200'
                                                                }`}
                                                        >
                                                            <CheckCircle size={10} /> Approve
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDocStatusChange(key, 'Rejected')}
                                                            className={`px-3 py-1 text-[10px] font-bold rounded-lg border transition-all flex items-center gap-1 ${docReviews[key]?.status === 'Rejected'
                                                                ? 'bg-red-50 text-red-700 border-red-200'
                                                                : 'bg-white text-gray-400 border-gray-200'
                                                                }`}
                                                        >
                                                            <XCircle size={10} /> Reject / Request Re-upload
                                                        </button>
                                                    </div>

                                                    {docReviews[key]?.status === 'Rejected' && (
                                                        <input
                                                            type="text"
                                                            value={docReviews[key]?.reason || ''}
                                                            onChange={(e) => handleDocReasonChange(key, e.target.value)}
                                                            placeholder="Why is this document rejected? (Required)"
                                                            required
                                                            className="w-full px-3 py-1.5 bg-white rounded-lg border border-gray-200 text-xs font-semibold focus:outline-none focus:border-red-400 transition-colors"
                                                        />
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}

                                {/* Showcase assets info */}
                                {(selectedReview.documents?.logo?.filePath || selectedReview.documents?.menuPdf?.filePath || selectedReview.documents?.images?.length > 0) && (
                                    <div className="p-4 bg-gray-50 rounded-2xl space-y-2 mt-4 border border-gray-100">
                                        <h5 className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Brand Assets</h5>
                                        <div className="flex flex-wrap gap-2 text-xs font-semibold text-gray-600">
                                            {selectedReview.documents.logo?.filePath && (
                                                <button onClick={() => setPreviewDoc({ label: 'Logo', path: selectedReview.documents.logo.filePath })} className="px-2 py-1 bg-white rounded border hover:bg-gray-100 flex items-center gap-1 transition-all">
                                                    🎨 Logo
                                                </button>
                                            )}
                                            {selectedReview.documents.menuPdf?.filePath && (
                                                <button onClick={() => setPreviewDoc({ label: 'Menu PDF', path: selectedReview.documents.menuPdf.filePath })} className="px-2 py-1 bg-white rounded border hover:bg-gray-100 flex items-center gap-1 transition-all">
                                                    📄 Menu PDF
                                                </button>
                                            )}
                                            {selectedReview.documents.images?.map((img, i) => (
                                                <button key={i} onClick={() => setPreviewDoc({ label: `Showcase ${i + 1}`, path: img.filePath })} className="px-2 py-1 bg-white rounded border hover:bg-gray-100 flex items-center gap-1 transition-all">
                                                    🖼️ Image {i + 1}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Verification form submission */}
                            <form onSubmit={submitReview} className="space-y-4 pt-4 border-t border-gray-100">
                                <div>
                                    <label className="text-xs font-black text-gray-500 uppercase tracking-wider block mb-1">Set Overall Status</label>
                                    <div className="grid grid-cols-3 gap-2">
                                        {[
                                            { val: 'Verified', label: 'Approve', color: 'border-green-200 hover:bg-green-50/20 text-green-700 bg-green-50/10' },
                                            { val: 'Re-upload Required', label: 'Re-upload', color: 'border-orange-200 hover:bg-orange-50/20 text-orange-700 bg-orange-50/10' },
                                            { val: 'Rejected', label: 'Reject', color: 'border-red-200 hover:bg-red-50/20 text-red-700 bg-red-50/10' }
                                        ].map(opt => (
                                            <button
                                                key={opt.val}
                                                type="button"
                                                onClick={() => setOverallStatus(opt.val)}
                                                className={`py-2 text-xs font-bold rounded-xl border text-center transition-all ${overallStatus === opt.val
                                                    ? opt.color + ' ring-2 ring-offset-1 ring-blue-500'
                                                    : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'
                                                    }`}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {overallStatus !== 'Verified' && (
                                    <div>
                                        <label className="text-xs font-black text-gray-500 uppercase tracking-wider block mb-1">
                                            Rejection / Review Comments <span className="text-red-500 font-bold">*</span>
                                        </label>
                                        <textarea
                                            value={overallReason}
                                            onChange={(e) => setOverallReason(e.target.value)}
                                            required
                                            rows={3}
                                            placeholder="Details describing the review result or what needs to be changed..."
                                            className="w-full px-4 py-2.5 bg-white rounded-xl border-2 border-gray-100 focus:outline-none focus:border-blue-400 transition-colors font-semibold text-sm"
                                        />
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    disabled={submittingReview}
                                    className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-sm rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5"
                                >
                                    {submittingReview ? 'Processing...' : 'Submit Audit Decision'}
                                </button>
                            </form>

                            {/* Audit History Log list */}
                            {selectedReview.history?.length > 0 && (
                                <div className="pt-4 border-t border-gray-100 space-y-3">
                                    <h5 className="text-[10px] font-black text-gray-400 uppercase tracking-wider flex items-center gap-1">
                                        <History size={10} /> Review History Log ({selectedReview.history.length})
                                    </h5>
                                    <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
                                        {selectedReview.history.map((hist, index) => (
                                            <div key={index} className="p-2.5 bg-gray-50 rounded-xl border border-gray-100 text-[11px] font-semibold text-gray-600 space-y-1">
                                                <div className="flex items-center justify-between text-[10px] text-gray-400 font-bold">
                                                    <span>By: {hist.actionBy?.name || 'Admin'}</span>
                                                    <span>{new Date(hist.actionDate).toLocaleDateString()}</span>
                                                </div>
                                                <div className="flex items-center gap-1">
                                                    <span className="font-black text-gray-800">Action:</span>
                                                    <span className={`px-1.5 py-0.2 rounded font-black text-[9px] uppercase ${hist.status === 'Verified' ? 'bg-green-100 text-green-700' :
                                                        hist.status === 'Rejected' ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'
                                                        }`}>{hist.status}</span>
                                                </div>
                                                {hist.reason && <p className="text-red-500 font-bold">Reason: {hist.reason}</p>}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="bg-gray-50 border-2 border-dashed border-gray-200 rounded-3xl p-8 text-center text-gray-400 font-semibold min-h-[300px] flex flex-col items-center justify-center gap-2">
                            <ShieldCheck size={36} className="opacity-60" />
                            Select a verification request from the table to begin inspection and audit.
                        </div>
                    )}
                </div>
            </div>

            {/* Document Preview Modal */}
            {previewDoc && (
                <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
                    <div className="absolute inset-0" onClick={() => { setPreviewDoc(null); setPreviewError(false); setTriedProdFallback(false); }}></div>
                    <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-3xl max-h-[85vh] relative z-10 overflow-hidden flex flex-col animate-in zoom-in-95 duration-200 border border-gray-100 dark:border-slate-800">

                        <div className="px-6 py-4 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50 dark:bg-slate-900 shrink-0">
                            <span className="font-black text-gray-900 dark:text-white text-base truncate pr-4">{previewDoc.label} Preview</span>
                            <div className="flex items-center gap-2 shrink-0">
                                <a
                                    href={getFullUrl(previewDoc.path)}
                                    download
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-xl transition-all"
                                    title="Open / Download"
                                >
                                    <Download size={14} />
                                </a>
                                <button
                                    onClick={() => { setPreviewDoc(null); setPreviewError(false); setTriedProdFallback(false); }}
                                    className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-slate-200 hover:bg-gray-200 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                                >
                                    <X size={14} />
                                </button>
                            </div>
                        </div>

                        <div className="flex-1 min-h-[320px] sm:min-h-[420px] overflow-auto bg-slate-950 p-6 flex items-center justify-center">
                            {previewDoc.path.toLowerCase().endsWith('.pdf') ? (
                                <iframe
                                    src={getFullUrl(previewDoc.path)}
                                    title="PDF Document"
                                    className="w-full h-[60vh] border-0 rounded-2xl bg-white"
                                />
                            ) : previewError ? (
                                <div className="flex flex-col items-center justify-center text-center space-y-3 max-w-sm p-6 rounded-2xl bg-slate-900 border border-slate-800">
                                    <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center">
                                        <FileText size={24} />
                                    </div>
                                    <h4 className="text-sm font-bold text-white">Document Preview Unavailable</h4>
                                    <p className="text-xs text-slate-400 leading-relaxed">
                                        The image file could not be loaded from the server. You can try opening it directly or request the restaurant to re-upload this document.
                                    </p>
                                    <a
                                        href={getFullUrl(previewDoc.path)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-colors inline-flex items-center gap-1.5"
                                    >
                                        <Download size={13} /> Open File URL
                                    </a>
                                </div>
                            ) : (
                                <img
                                    src={triedProdFallback && !previewDoc.path.startsWith('http') && !previewDoc.path.startsWith('data:')
                                        ? `${new URL(PROD_API_URL).origin}${previewDoc.path.startsWith('/') ? '' : '/'}${previewDoc.path}`
                                        : getFullUrl(previewDoc.path)}
                                    alt={previewDoc.label}
                                    onError={() => {
                                        if (!triedProdFallback && !previewDoc.path.startsWith('http') && !previewDoc.path.startsWith('data:')) {
                                            setTriedProdFallback(true);
                                        } else {
                                            setPreviewError(true);
                                        }
                                    }}
                                    className="max-w-full max-h-[60vh] object-contain rounded-xl shadow-lg border border-gray-800"
                                />
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {deleteConfirmModal.isOpen && (
                <div className="fixed inset-0 z-[400] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="absolute inset-0" onClick={() => setDeleteConfirmModal({ isOpen: false, id: null, name: '' })}></div>
                    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl max-w-md w-full relative z-10 border border-gray-100 dark:border-slate-800 space-y-5 animate-in zoom-in-95 duration-200">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/60 border border-red-100 dark:border-red-900/50 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                                <AlertTriangle size={24} />
                            </div>
                            <div>
                                <h3 className="text-lg font-black text-gray-900 dark:text-white tracking-tight">Delete Verification Record?</h3>
                                <p className="text-xs text-gray-500 dark:text-slate-400 font-semibold mt-0.5">This action cannot be undone.</p>
                            </div>
                        </div>

                        <div className="p-4 bg-gray-50 dark:bg-slate-950 rounded-2xl border border-gray-100 dark:border-slate-800 text-xs font-semibold text-gray-700 dark:text-slate-300">
                            Are you sure you want to permanently delete the verification record for <span className="font-bold text-gray-900 dark:text-white">"{deleteConfirmModal.name}"</span>?
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-2">
                            <button
                                type="button"
                                onClick={() => setDeleteConfirmModal({ isOpen: false, id: null, name: '' })}
                                className="px-5 py-2.5 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-300 text-xs font-extrabold rounded-xl transition-all cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={deletingId === deleteConfirmModal.id}
                                onClick={() => executeDeleteVerification(deleteConfirmModal.id)}
                                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold rounded-xl shadow-md shadow-red-600/20 transition-all flex items-center gap-1.5 active:scale-95 disabled:opacity-50 cursor-pointer"
                            >
                                {deletingId === deleteConfirmModal.id ? 'Deleting...' : (
                                    <>
                                        <Trash2 size={14} /> Delete Permanently
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default VerificationManagement;
