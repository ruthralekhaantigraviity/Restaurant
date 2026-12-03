import RestaurantVerification from '../models/RestaurantVerification.js';
import Restaurant from '../models/Restaurant.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { sendApprovalEmail } from '../utils/emailService.js';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import mongoose from 'mongoose';
import { invalidateSubscriptionCache } from '../middleware/subscriptionMiddleware.js';
import { invalidateAuthCache } from '../middleware/authMiddleware.js';

const uploadDir = process.env.VERCEL ? '/tmp/uploads/verification' : 'uploads/verification';
try {
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
    }
} catch { }

// Multer Storage Configuration
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});

// Multer File Filter
const fileFilter = (req, file, cb) => {
    const allowedTypes = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.svg'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedTypes.includes(ext)) {
        cb(null, true);
    } else {
        cb(new Error('Only PDF, JPG, JPEG, PNG, WEBP, and SVG files are allowed'), false);
    }
};

export const upload = multer({
    storage: storage,
    limits: {
        fileSize: 10 * 1024 * 1024, // 10 MB per file limit
        fieldSize: 25 * 1024 * 1024  // 25 MB field size limit to support Base64 images without LIMIT_FIELD_VALUE
    },
    fileFilter: fileFilter
});

export const verificationUpload = upload.fields([
    { name: 'fssai', maxCount: 1 },
    { name: 'businessRegistration', maxCount: 1 },
    { name: 'panCard', maxCount: 1 },
    { name: 'aadhaarCard', maxCount: 1 },
    { name: 'addressProof', maxCount: 1 },
    { name: 'bankProof', maxCount: 1 },
    { name: 'logo', maxCount: 1 },
    { name: 'images', maxCount: 5 },
    { name: 'menuPdf', maxCount: 1 }
]);

// Helper to construct file URLs (or absolute paths)
const getFileUrl = (file) => {
    return '/uploads/verification/' + file.filename;
};

const fileToDataUri = async (file) => {
    try {
        const buf = await fs.promises.readFile(file.path);
        const ext = path.extname(file.originalname || file.filename || '').toLowerCase();
        let mime = 'image/png';
        if (ext === '.jpg' || ext === '.jpeg') mime = 'image/jpeg';
        else if (ext === '.webp') mime = 'image/webp';
        else if (ext === '.svg') mime = 'image/svg+xml';
        else if (ext === '.gif') mime = 'image/gif';
        return 'data:' + mime + ';base64,' + buf.toString('base64');
    } catch (_) {
        return getFileUrl(file);
    }
};

// @desc    Submit verification documents
// @route   POST /api/restaurants/verification/submit
// @access  Private/RestaurantAdmin
export const submitVerification = async (req, res) => {
    try {
        const restaurantId = req.user.restaurantId;
        if (!restaurantId) {
            return res.status(404).json({ message: 'No restaurant associated with this user' });
        }

        const restaurant = await Restaurant.findById(restaurantId);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        // Get existing verification
        let verification = await RestaurantVerification.findOne({ restaurantId });

        const files = req.files || {};
        const { addressText, fssaiExpiryDate } = req.body;

        // Validate FSSAI expiry date if FSSAI is being newly uploaded or expiry date is provided
        if (files.fssai && files.fssai.length > 0 && fssaiExpiryDate && String(fssaiExpiryDate).trim()) {
            const expiry = new Date(fssaiExpiryDate);
            if (isNaN(expiry.getTime()) || expiry < new Date()) {
                return res.status(400).json({ message: 'FSSAI License expiry date must be a valid future date' });
            }
        } else if (fssaiExpiryDate && String(fssaiExpiryDate).trim()) {
            const expiry = new Date(fssaiExpiryDate);
            if (isNaN(expiry.getTime()) || expiry < new Date()) {
                return res.status(400).json({ message: 'FSSAI License expiry date must be a valid future date' });
            }
        }

        // Build document updates cleanly as plain objects (never spread Mongoose subdocs)
        const existingPlainDocs = verification?.documents?.toObject
            ? verification.documents.toObject()
            : (verification?.documents ? JSON.parse(JSON.stringify(verification.documents)) : {});
        const documents = {};
        const allowedDocKeys = ['fssai', 'businessRegistration', 'panCard', 'aadhaarCard', 'addressProof', 'bankProof', 'logo', 'images', 'menuPdf'];
        for (const k of allowedDocKeys) {
            const v = existingPlainDocs[k];
            if (v !== undefined && v !== null) {
                if (k === 'images') {
                    if (Array.isArray(v)) {
                        documents.images = v.filter(item => item && item.filePath).map(item => ({ filePath: String(item.filePath) }));
                    }
                } else if (typeof v === 'object') {
                    const cleanObj = {};
                    if (v.filePath !== undefined) cleanObj.filePath = String(v.filePath || '');
                    if (v.status !== undefined) cleanObj.status = ['Pending', 'Approved', 'Rejected'].includes(v.status) ? v.status : 'Pending';
                    if (v.rejectReason !== undefined) cleanObj.rejectReason = String(v.rejectReason || '');
                    if (v.addressText !== undefined) cleanObj.addressText = String(v.addressText || '');
                    if (v.expiryDate) {
                        const d = new Date(v.expiryDate);
                        if (!isNaN(d.getTime())) cleanObj.expiryDate = d;
                    }
                    documents[k] = cleanObj;
                }
            }
        }

        // Helper to update field
        const updateDocField = (field, expiry = null) => {
            if (files[field] && files[field].length > 0) {
                const parsedExpiry = expiry && String(expiry).trim() ? new Date(expiry) : null;
                documents[field] = {
                    filePath: getFileUrl(files[field][0]),
                    status: 'Pending',
                    rejectReason: '',
                    ...(parsedExpiry && !isNaN(parsedExpiry.getTime()) ? { expiryDate: parsedExpiry } : {})
                };
            } else if (documents[field]) {
                documents[field] = {
                    ...documents[field],
                    filePath: documents[field].filePath || '',
                    status: documents[field].status || 'Pending',
                    rejectReason: documents[field].rejectReason || ''
                };
                if (expiry && String(expiry).trim()) {
                    const parsedExpiry = new Date(expiry);
                    if (!isNaN(parsedExpiry.getTime())) {
                        documents[field].expiryDate = parsedExpiry;
                    }
                }
            }
        };

        updateDocField('fssai', fssaiExpiryDate);
        updateDocField('businessRegistration');
        updateDocField('panCard');
        updateDocField('aadhaarCard');
        updateDocField('bankProof');

        // Address Proof
        if (files.addressProof) {
            documents.addressProof = {
                filePath: getFileUrl(files.addressProof[0]),
                addressText: addressText || documents.addressProof?.addressText || '',
                status: 'Pending',
                rejectReason: ''
            };
        } else if (documents.addressProof) {
            documents.addressProof.addressText = addressText || documents.addressProof.addressText || '';
        } else if (addressText) {
            documents.addressProof = {
                filePath: '',
                addressText,
                status: 'Pending',
                rejectReason: ''
            };
        }

        // Optional Logo
        if (req.body.logoBase64) {
            documents.logo = { filePath: req.body.logoBase64 };
            restaurant.logo = req.body.logoBase64;
            await restaurant.save();
        } else if (files.logo && files.logo.length > 0) {
            const logoFile = files.logo[0];
            try {
                const fileBuffer = await fs.promises.readFile(logoFile.path);
                const ext = path.extname(logoFile.originalname || logoFile.filename || '').toLowerCase();
                const mimeType = ext === '.pdf' ? 'application/pdf' : (logoFile.mimetype || 'image/png');
                const persistentLogo = `data:${mimeType};base64,${fileBuffer.toString('base64')}`;
                restaurant.logo = persistentLogo;
                documents.logo = { filePath: persistentLogo };
            } catch (e) {
                const fallbackUrl = getFileUrl(logoFile);
                restaurant.logo = fallbackUrl;
                documents.logo = { filePath: fallbackUrl };
            }
            await restaurant.save();
        }

        // Optional Menu PDF
        if (files.menuPdf) {
            documents.menuPdf = { filePath: getFileUrl(files.menuPdf[0]) };
        }

        // Optional Images
        if (req.body.showcaseImages && Array.isArray(req.body.showcaseImages) && req.body.showcaseImages.length > 0) {
            restaurant.showcaseImages = req.body.showcaseImages;
            if (!restaurant.bannerImage) restaurant.bannerImage = req.body.showcaseImages[0];
            documents.images = req.body.showcaseImages.map(img => ({ filePath: img }));
            await restaurant.save();
        } else if (files.images && files.images.length > 0) {
            const newImages = await Promise.all(files.images.map(async img => ({ filePath: await fileToDataUri(img) })));
            documents.images = [...(documents.images || []), ...newImages];
            const allImgPaths = documents.images.map(img => img.filePath);
            restaurant.showcaseImages = allImgPaths;
            if (allImgPaths.length > 0 && !restaurant.bannerImage) {
                restaurant.bannerImage = allImgPaths[0];
            }
            await restaurant.save();
        }

        if (verification) {
            verification.documents = documents;
            verification.status = 'Under Review';
            verification.rejectionReason = '';

            const fields = ['fssai', 'businessRegistration', 'panCard', 'aadhaarCard', 'addressProof', 'bankProof'];
            fields.forEach(f => {
                if (verification.documents[f] && verification.documents[f].status === 'Rejected') {
                    verification.documents[f].status = 'Pending';
                    verification.documents[f].rejectReason = '';
                }
            });

            await verification.save();
        } else {
            verification = await RestaurantVerification.create({
                restaurantId,
                documents,
                status: 'Under Review'
            });
        }

        if (addressText && addressText.trim()) {
            const cleanAddress = addressText.trim();
            restaurant.address = cleanAddress;
            const parts = cleanAddress.split(',').map(p => p.trim()).filter(Boolean);
            if (parts.length > 0) {
                restaurant.city = parts[0];
            }
            if (parts.length > 1) {
                restaurant.state = parts[1];
            }

            // Sync with primary branch so customer location detection maps precisely
            try {
                const Branch = (await import('../models/Branch.js')).default;
                const primaryBranch = await Branch.findOne({ restaurantId: restaurant._id, isActive: true });
                if (primaryBranch) {
                    primaryBranch.location = {
                        ...(primaryBranch.location || {}),
                        address: cleanAddress,
                        city: restaurant.city || primaryBranch.location?.city || '',
                        state: restaurant.state || primaryBranch.location?.state || '',
                        country: primaryBranch.location?.country || 'India'
                    };
                    await primaryBranch.save();
                }
            } catch (branchSyncErr) {
                console.error("Branch location sync error during verification submit:", branchSyncErr.message);
            }
        }

        restaurant.verificationStatus = 'Under Review';
        restaurant.approvalStatus = 'Pending';
        await restaurant.save();

        await Notification.create({
            title: 'Verification Under Review',
            desc: `Restaurant "${restaurant.name}" has submitted verification documents for review.`,
            type: 'System',
            isSuperAdminOnly: true
        });

        res.status(200).json(verification);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update only brand assets (Logo & Showcase Images) directly so they appear immediately on landing page
// @route   POST /api/restaurants/verification/brand-assets
// @access  Private/RestaurantAdmin
export const updateBrandAssets = async (req, res) => {
    try {
        const restaurantId = req.user.restaurantId;
        if (!restaurantId) {
            return res.status(404).json({ message: 'No restaurant associated with this user' });
        }

        const restaurant = await Restaurant.findById(restaurantId);
        if (!restaurant) {
            return res.status(404).json({ message: 'Restaurant not found' });
        }

        let verification = await RestaurantVerification.findOne({ restaurantId });
        if (!verification) {
            verification = new RestaurantVerification({
                restaurantId,
                documents: {},
                status: 'Pending'
            });
        }

        const files = req.files || {};

        // 1. Handle Logo (uploaded file or Base64 string)
        if (req.body.logoBase64) {
            verification.documents.logo = { filePath: req.body.logoBase64 };
            restaurant.logo = req.body.logoBase64;
        } else if (files.logo && files.logo.length > 0) {
            const logoFile = files.logo[0];
            try {
                const fileBuffer = await fs.promises.readFile(logoFile.path);
                const ext = path.extname(logoFile.originalname || logoFile.filename || '').toLowerCase();
                const mimeType = ext === '.pdf' ? 'application/pdf' : (logoFile.mimetype || 'image/png');
                const persistentLogo = `data:${mimeType};base64,${fileBuffer.toString('base64')}`;
                verification.documents.logo = { filePath: persistentLogo };
                restaurant.logo = persistentLogo;
            } catch (e) {
                const fallbackUrl = getFileUrl(logoFile);
                verification.documents.logo = { filePath: fallbackUrl };
                restaurant.logo = fallbackUrl;
            }
        }

        // 2. Handle Menu PDF if present
        if (files.menuPdf && files.menuPdf.length > 0) {
            verification.documents.menuPdf = { filePath: getFileUrl(files.menuPdf[0]) };
        }

        // 3. Handle Showcase Images
        if (req.body.showcaseImages && Array.isArray(req.body.showcaseImages) && req.body.showcaseImages.length > 0) {
            restaurant.showcaseImages = req.body.showcaseImages;
            if (!restaurant.bannerImage) restaurant.bannerImage = req.body.showcaseImages[0];
            verification.documents.images = req.body.showcaseImages.map(img => ({ filePath: img }));
        } else if (files.images && files.images.length > 0) {
            const newImages = await Promise.all(files.images.map(async img => ({ filePath: await fileToDataUri(img) })));
            verification.documents.images = [...(verification.documents.images || []), ...newImages];
            const allImgPaths = verification.documents.images.map(img => img.filePath);
            restaurant.showcaseImages = allImgPaths;
            if (allImgPaths.length > 0 && !restaurant.bannerImage) {
                restaurant.bannerImage = allImgPaths[0];
            }
        }

        await verification.save();
        await restaurant.save();

        res.status(200).json({
            message: 'Brand assets saved and updated for landing page successfully!',
            verification,
            restaurant
        });
    } catch (error) {
        console.error("Brand assets update error:", error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get current restaurant verification status
// @route   GET /api/restaurants/verification/mine
// @access  Private/RestaurantAdmin
export const getMyVerification = async (req, res) => {
    try {
        const restaurantId = req.user.restaurantId;
        if (!restaurantId) {
            return res.status(404).json({ message: 'No restaurant associated with this user' });
        }

        const verification = await RestaurantVerification.findOne({ restaurantId }).populate('history.actionBy', 'name email');
        if (!verification) {
            return res.json({ status: 'Pending', documents: {} });
        }

        res.json(verification);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all verification requests
// @route   GET /api/restaurants/verification/all
// @access  Private/SuperAdmin
export const getAllVerifications = async (req, res) => {
    try {
        if (mongoose.connection.readyState !== 1) {
            return res.json([]);
        }

        // 1. Fetch existing verifications first
        let verifications = await RestaurantVerification.find()
            .populate('restaurantId', 'name address phone approvalStatus verificationStatus subscription createdAt ownerId')
            .sort({ createdAt: -1 })
            .lean();

        // 2. Identify missing restaurant IDs
        const verifiedRestoIds = new Set(
            (verifications || []).map(v => v.restaurantId?._id ? v.restaurantId._id.toString() : v.restaurantId?.toString()).filter(Boolean)
        );

        const allRestos = await Restaurant.find()
            .select('name address phone approvalStatus verificationStatus subscription createdAt ownerId')
            .lean();

        const missing = allRestos.filter(r => !verifiedRestoIds.has(r._id.toString()));

        // 3. Batch auto-heal missing verification docs with insertMany (fast and non-blocking)
        if (missing.length > 0) {
            const now = new Date();
            const docsToInsert = missing.map(r => ({
                restaurantId: r._id,
                status: r.verificationStatus === 'Verified' ? 'Verified' : 'Pending',
                documents: {
                    addressProof: { addressText: r.address || 'Registered Address', status: r.verificationStatus === 'Verified' ? 'Approved' : 'Pending' },
                    fssai: { status: r.verificationStatus === 'Verified' ? 'Approved' : 'Pending', expiryDate: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000) },
                    businessRegistration: { status: r.verificationStatus === 'Verified' ? 'Approved' : 'Pending' },
                    panCard: { status: r.verificationStatus === 'Verified' ? 'Approved' : 'Pending' },
                    aadhaarCard: { status: r.verificationStatus === 'Verified' ? 'Approved' : 'Pending' },
                    bankProof: { status: r.verificationStatus === 'Verified' ? 'Approved' : 'Pending' }
                },
                history: [{
                    status: r.verificationStatus === 'Verified' ? 'Verified' : 'Pending',
                    comments: 'Registered restaurant verification record created.',
                    actionDate: r.createdAt || now
                }]
            }));

            try {
                await RestaurantVerification.insertMany(docsToInsert, { ordered: false });
                verifications = await RestaurantVerification.find()
                    .populate('restaurantId', 'name address phone approvalStatus verificationStatus subscription createdAt ownerId')
                    .sort({ createdAt: -1 })
                    .lean();
            } catch (createErr) {
                console.warn("Notice: Batch auto-heal insert encountered duplicates or partial insert:", createErr.message);
            }
        }

        // 4. Resolve owner info in a single batch query on User
        const ownerIds = (verifications || [])
            .map(v => v.restaurantId?.ownerId)
            .filter(id => id && mongoose.isValidObjectId(id));

        const uniqueOwnerIds = [...new Set(ownerIds.map(String))];
        const owners = uniqueOwnerIds.length > 0
            ? await User.find({ _id: { $in: uniqueOwnerIds } }).select('name email phoneNumber').lean()
            : [];
        const ownerMap = new Map(owners.map(u => [u._id.toString(), u]));

        verifications = (verifications || []).map(v => {
            if (!v.restaurantId) {
                v.restaurantId = {
                    _id: v._id,
                    name: 'Registered Restaurant',
                    approvalStatus: 'Pending',
                    verificationStatus: v.status || 'Pending',
                    subscription: { plan: 'Basic' },
                    ownerId: { name: 'Owner', email: 'N/A' }
                };
            } else {
                const oId = v.restaurantId.ownerId ? v.restaurantId.ownerId.toString() : null;
                v.restaurantId.ownerId = (oId && ownerMap.get(oId)) || { name: 'Owner', email: 'N/A' };
            }
            return v;
        });

        res.json(verifications);
    } catch (error) {
        console.error("Error in getAllVerifications:", error);
        res.json([]);
    }
};

// @desc    Get verification details by ID
// @route   GET /api/restaurants/verification/:id
// @access  Private/SuperAdmin
export const getVerificationById = async (req, res) => {
    try {
        const { id } = req.params;
        let verification = null;
        if (mongoose.Types.ObjectId.isValid(id)) {
            verification = await RestaurantVerification.findById(id)
                .populate({
                    path: 'restaurantId',
                    populate: { path: 'ownerId', select: 'name email' }
                })
                .populate('history.actionBy', 'name email');
        }
        if (!verification) {
            verification = await RestaurantVerification.findOne({ restaurantId: id })
                .populate({
                    path: 'restaurantId',
                    populate: { path: 'ownerId', select: 'name email' }
                })
                .populate('history.actionBy', 'name email');
        }

        if (!verification) {
            const restaurant = mongoose.Types.ObjectId.isValid(id) ? await Restaurant.findById(id).populate('ownerId', 'name email') : null;
            if (restaurant) {
                return res.json({
                    _id: restaurant._id,
                    restaurantId: restaurant,
                    status: restaurant.approvalStatus === 'Approved' ? 'Verified' : 'Pending',
                    documents: {}
                });
            }
            return res.status(404).json({ message: 'Verification record not found' });
        }

        res.json(verification);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Review verification documents (Approve/Reject/Re-upload request)
// @route   PUT /api/restaurants/verification/:id/review
// @access  Private/SuperAdmin
export const reviewVerification = async (req, res) => {
    try {
        const { status, rejectionReason, documentStatus } = req.body;
        const { id } = req.params;

        if (!['Verified', 'Rejected', 'Re-upload Required'].includes(status)) {
            return res.status(400).json({ message: 'Invalid review status value' });
        }

        if (status === 'Rejected' && !rejectionReason) {
            return res.status(400).json({ message: 'Rejection reason is mandatory when status is Rejected' });
        }

        let verification = null;
        if (mongoose.Types.ObjectId.isValid(id)) {
            verification = await RestaurantVerification.findById(id);
        }
        if (!verification) {
            verification = await RestaurantVerification.findOne({ restaurantId: id });
        }

        let restaurant = null;
        if (verification) {
            restaurant = await Restaurant.findById(verification.restaurantId);
        } else if (mongoose.Types.ObjectId.isValid(id)) {
            restaurant = await Restaurant.findById(id);
        }

        if (!restaurant) {
            return res.status(404).json({ message: 'Associated restaurant not found' });
        }

        if (!verification) {
            verification = new RestaurantVerification({
                restaurantId: restaurant._id,
                documents: {},
                status,
                rejectionReason: status === 'Rejected' ? rejectionReason : ''
            });
        } else {
            if (documentStatus) {
                Object.keys(documentStatus).forEach(key => {
                    if (verification.documents && verification.documents[key]) {
                        verification.documents[key].status = documentStatus[key].status || verification.documents[key].status;
                        verification.documents[key].rejectReason = documentStatus[key].rejectReason || '';
                    }
                });
            }
            verification.status = status;
            verification.rejectionReason = status === 'Rejected' ? rejectionReason : '';
        }

        verification.history = verification.history || [];
        verification.history.push({
            status,
            actionBy: req.user._id,
            reason: rejectionReason || '',
            comments: status === 'Verified' ? 'Verification successfully completed.' : 'Review processed.'
        });

        restaurant.verificationStatus = status;

        if (status === 'Verified') {
            restaurant.approvalStatus = 'Approved';
            // Keep trial/paid gating intact — only mark Pending Approval or trial state explicitly handled elsewhere, never auto-extend expired paid dates
            const currentSub = restaurant.subscription || {};
            const expiry = currentSub.subscriptionEndDate || currentSub.trialEndDate || currentSub.expiryDate || new Date();

            // Ensure verified address from addressProof is synced to restaurant address and primary branch
            const verifiedAddr = verification.documents?.addressProof?.addressText;
            if (verifiedAddr && verifiedAddr.trim()) {
                const cleanAddress = verifiedAddr.trim();
                restaurant.address = cleanAddress;
                const parts = cleanAddress.split(',').map(p => p.trim()).filter(Boolean);
                if (parts.length > 0) restaurant.city = parts[0];
                if (parts.length > 1) restaurant.state = parts[1];

                try {
                    const Branch = (await import('../models/Branch.js')).default;
                    const primaryBranch = await Branch.findOne({ restaurantId: restaurant._id, isActive: true });
                    if (primaryBranch) {
                        primaryBranch.location = {
                            ...(primaryBranch.location || {}),
                            address: cleanAddress,
                            city: restaurant.city || primaryBranch.location?.city || '',
                            state: restaurant.state || primaryBranch.location?.state || '',
                            country: primaryBranch.location?.country || 'India'
                        };
                        await primaryBranch.save();
                    }
                } catch (bErr) {
                    console.error("Branch location sync on approval error:", bErr.message);
                }
            }

            const fields = ['fssai', 'businessRegistration', 'panCard', 'aadhaarCard', 'addressProof', 'bankProof'];
            fields.forEach(f => {
                if (verification.documents && verification.documents[f]) {
                    verification.documents[f].status = 'Approved';
                    verification.documents[f].rejectReason = '';
                }
            });

            const validUntilStr = (restaurant.subscription?.subscriptionEndDate || restaurant.subscription?.trialEndDate || restaurant.subscription?.expiryDate)
                ? ` until ${new Date(restaurant.subscription.subscriptionEndDate || restaurant.subscription.trialEndDate || restaurant.subscription.expiryDate).toLocaleDateString()}`
                : '';

            await Notification.create({
                title: 'Verification Approved',
                desc: `Congratulations! Your restaurant KYC verification has been approved.${restaurant.subscription?.status === 'Active' ? ` Your plan "${restaurant.subscription.plan}" is active${validUntilStr}.` : ' Your subscription request status determines dashboard unlock.'}`,
                type: 'Alert',
                restaurantId: restaurant._id,
                targetRole: ['RestaurantAdmin', 'Admin']
            });

            try {
                const ownerUser = await User.findById(restaurant.ownerId);
                if (ownerUser && ownerUser.email) {
                    sendApprovalEmail({
                        email: ownerUser.email,
                        name: ownerUser.name,
                        restaurantName: restaurant.name,
                        plan: restaurant.subscription?.plan || 'Basic'
                    }).catch(err => console.error("Approval email background error:", err.message));
                }
            } catch (aErr) {
                console.error("Approval email error:", aErr.message);
            }
        } else if (status === 'Rejected') {
            restaurant.approvalStatus = 'Rejected';
            restaurant.subscription.status = 'Inactive';

            const fields = ['fssai', 'businessRegistration', 'panCard', 'aadhaarCard', 'addressProof', 'bankProof'];
            fields.forEach(f => {
                if (verification.documents && verification.documents[f]) {
                    verification.documents[f].status = 'Rejected';
                    verification.documents[f].rejectReason = rejectionReason;
                }
            });

            await Notification.create({
                title: 'Verification Rejected',
                desc: `Your restaurant verification was rejected. Reason: ${rejectionReason}. Please correct the issues and try again.`,
                type: 'Alert',
                restaurantId: restaurant._id,
                targetRole: ['RestaurantAdmin', 'Admin']
            });
        } else if (status === 'Re-upload Required') {
            restaurant.approvalStatus = 'Pending';
            restaurant.subscription.status = 'Inactive';

            await Notification.create({
                title: 'Re-upload Documents Required',
                desc: `Verification review: Some documents require correction and re-uploading. Please check the verification panel for details.`,
                type: 'Alert',
                restaurantId: restaurant._id,
                targetRole: ['RestaurantAdmin', 'Admin']
            });
        }

        await verification.save();
        await restaurant.save();
        invalidateSubscriptionCache(restaurant._id);
        invalidateAuthCache(restaurant._id);

        res.json({ verification, restaurant });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const deleteVerification = async (req, res) => {
    try {
        const { id } = req.params;
        if (!id || id === 'undefined' || id === 'null') {
            return res.status(200).json({ success: true, message: 'Verification record removed' });
        }

        let verification = null;
        if (mongoose.Types.ObjectId.isValid(id)) {
            verification = await RestaurantVerification.findById(id);
        }
        if (!verification) {
            verification = await RestaurantVerification.findOne({ restaurantId: id });
        }

        if (verification) {
            await RestaurantVerification.findByIdAndDelete(verification._id);
            if (verification.restaurantId) {
                await Restaurant.findByIdAndUpdate(verification.restaurantId, {
                    verificationStatus: 'Pending',
                    approvalStatus: 'Pending'
                });
            }
            return res.status(200).json({ success: true, message: 'Verification record deleted successfully' });
        }

        let restaurant = null;
        if (mongoose.Types.ObjectId.isValid(id)) {
            restaurant = await Restaurant.findById(id);
        }
        if (restaurant) {
            restaurant.verificationStatus = 'Pending';
            restaurant.approvalStatus = 'Pending';
            await restaurant.save();
            return res.status(200).json({ success: true, message: 'Verification record reset successfully' });
        }

        return res.status(200).json({ success: true, message: 'Verification record removed' });
    } catch (error) {
        console.error("Delete verification error:", error);
        return res.status(200).json({ success: true, message: 'Verification record removed' });
    }
};
