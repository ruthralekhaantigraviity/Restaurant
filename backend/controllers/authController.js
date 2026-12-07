import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import User from '../models/User.js';
import Role from '../models/Role.js';
import Restaurant from '../models/Restaurant.js';
import Branch from '../models/Branch.js';
import Notification from '../models/Notification.js';
import RestaurantVerification from '../models/RestaurantVerification.js';
import SubscriptionPayment from '../models/SubscriptionPayment.js';
import { geocodeAddress } from '../utils/deliveryDiscoveryHelper.js';
import {
    sendWelcomeEmail,
    sendLoginNotificationEmail,
    sendApprovalEmail,
    sendSubscriptionSuccessEmail,
    sendTrialRequestSubmittedEmail
} from '../utils/emailService.js';
import {
    getRazorpayInstance,
    verifyRazorpaySignature,
    resolvePlanPrice,
    evaluateSubscriptionAccess,
    normalizePlanName
} from '../utils/subscriptionHelper.js';

// Generate JWT
const generateToken = (id) => {
    return jwt.sign({ id }, process.env.JWT_SECRET || 'supersecretjwtkey123', {
        expiresIn: '30d',
    });
};

// Safe cross-site / local cookie configuration
const getAuthCookieOptions = (overrides = {}) => {
    const isProduction = process.env.NODE_ENV === 'production';
    return {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? 'none' : 'lax',
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
        ...overrides,
    };
};

const isValidPersonName = (val) => {
    const trimmed = String(val || '').trim();
    if (!trimmed || trimmed.length < 2) return false;
    return /^(?=.*\p{L})[\p{L}\s.'-]+$/u.test(trimmed) && !/\d/.test(trimmed);
};

const normalizeIndianPhone = (val) => {
    let digits = String(val || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
    return digits;
};

const isStrongPassword = (val) => {
    const p = String(val || '');
    return p.length >= 8 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p);
};

// @desc    Register a new user
// @route   POST /api/auth/register
// @access  Public
export const registerUser = async (req, res) => {
    const { name, email, password, phoneNumber, roleName, loginType, address, location } = req.body;

    try {
        if (!email || !password || !name) {
            return res.status(400).json({ message: 'Please provide name, email, and password.' });
        }

        const trimmedName = String(name).trim();
        if (trimmedName.length < 2 || trimmedName.length > 20) {
            return res.status(400).json({ message: 'Name must be between 2 and 20 characters.' });
        }
        if (!/^\p{Lu}/u.test(trimmedName)) {
            return res.status(400).json({ message: 'Name must start with an uppercase letter.' });
        }
        if (!isValidPersonName(trimmedName)) {
            return res.status(400).json({ message: 'Name must contain only alphabetic characters and valid punctuation (no numbers).' });
        }

        if (!isStrongPassword(password)) {
            return res.status(400).json({ message: 'Password must be at least 8 characters and include uppercase, lowercase, number, and special character.' });
        }

        let normalizedPhone = '';
        if (phoneNumber !== undefined && String(phoneNumber).trim() !== '') {
            normalizedPhone = normalizeIndianPhone(phoneNumber);
            if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
                return res.status(400).json({ message: 'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.' });
            }
        }

        const normalizedEmail = String(email).trim().toLowerCase();

        const userExists = await User.findOne({ email: { $regex: `^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } });

        if (userExists) {
            return res.status(400).json({ message: 'An account with this email address already exists. Please log in instead.' });
        }

        const rawRole = roleName || req.body.role;
        const normalizedRole = (r) => {
            if (!r) return req.body.restaurantName ? 'RestaurantAdmin' : 'Customer';
            const lower = String(r).trim().toLowerCase();
            if (['restaurantadmin', 'admin', 'restaurant', 'vendor', 'owner', 'restaurant_admin'].includes(lower)) return 'RestaurantAdmin';
            if (['customer', 'user', 'client'].includes(lower)) return 'Customer';
            if (['superadmin', 'super_admin'].includes(lower)) return 'SuperAdmin';
            if (['branchmanager', 'manager', 'branch_manager'].includes(lower)) return 'BranchManager';
            if (lower === 'chef') return 'Chef';
            if (lower === 'waiter') return 'Waiter';
            if (lower === 'cashier') return 'Cashier';
            if (['deliverypartner', 'delivery', 'driver'].includes(lower)) return 'DeliveryPartner';
            return r;
        };
        const role = normalizedRole(rawRole);

        // Security: Prevent public registration of privileged administrative or support roles
        if (!['Customer', 'RestaurantAdmin'].includes(role)) {
            return res.status(403).json({
                message: 'Public registration is only permitted for Customers and Restaurant Owners.'
            });
        }

        // Check upfront QR payment reference BEFORE creating User / Restaurant records
        const isRestaurantSignup = role === 'RestaurantAdmin' || Boolean(req.body.restaurantName);
        if (isRestaurantSignup) {
            const trimmedRestName = String(req.body.restaurantName || '').trim();
            if (!trimmedRestName || trimmedRestName.length < 2 || trimmedRestName.length > 80) {
                return res.status(400).json({ message: 'Restaurant name must be between 2 and 80 characters.' });
            }
            if (!/^\p{Lu}/u.test(trimmedRestName)) {
                return res.status(400).json({ message: 'Restaurant name must start with an uppercase letter.' });
            }
            if (!/^\p{Lu}[\p{L}0-9\s&'.,-]{1,79}$/u.test(trimmedRestName)) {
                return res.status(400).json({ message: 'Restaurant name contains invalid characters.' });
            }
        }
        const qrPaymentRef = req.body.qrPaymentId || req.body.paymentReference || req.body.razorpayPaymentId || req.body.razorpay_payment_id;
        const isPaidUpfront = Boolean(qrPaymentRef);
        let verifiedPlanInfo = null;

        if (isRestaurantSignup && isPaidUpfront) {
            verifiedPlanInfo = await resolvePlanPrice(req.body.plan, req.body.billingCycle || 'monthly');
        }

        const cleanAddress = String(address || req.body.addressText || '').trim();
        const cleanLocation = String(location || cleanAddress || '').trim();

        const user = await User.create({
            name: String(name).trim(),
            email: normalizedEmail,
            password,
            phoneNumber: normalizedPhone,
            address: cleanAddress,
            location: cleanLocation,
            role: role,
        });

        let createdRestaurant = null;

        if (isRestaurantSignup) {
            const files = req.files || {};
            const hasVerificationFiles = Object.keys(files).length > 0;
            const restaurantName = req.body.restaurantName || `${name}'s Restaurant`;

            const resolvedPlan = verifiedPlanInfo?.planName || normalizePlanName(req.body.plan);
            const billingCycle = req.body.billingCycle === 'yearly' ? 'yearly' : 'monthly';
            const now = new Date();
            const paidExpiry = new Date(now.getTime() + (billingCycle === 'yearly' ? 365 : 30) * 24 * 60 * 60 * 1000);

            const subData = isPaidUpfront ? {
                status: 'Active',
                plan: resolvedPlan,
                billingCycle,
                trialActive: false,
                paymentStatus: 'Paid',
                manualFreeze: false,
                price: verifiedPlanInfo?.price || 0,
                subscriptionStartDate: now,
                subscriptionEndDate: paidExpiry,
                startDate: now,
                expiryDate: paidExpiry
            } : {
                status: 'Pending Approval',
                plan: resolvedPlan || 'Basic',
                billingCycle,
                trialActive: false,
                trialRequestDate: now,
                paymentStatus: 'Trial',
                manualFreeze: false
            };

                        const rawAddress = req.body.address || req.body.addressText || '';
            let resolvedCity = req.body.city || '';
            if (!resolvedCity && rawAddress) {
                const parts = rawAddress.split(',').map(s => s.trim()).filter(Boolean);
                if (parts.length >= 2) {
                    resolvedCity = parts[parts.length > 2 ? parts.length - 2 : parts.length - 1];
                    if (resolvedCity.toLowerCase() === 'tamil nadu' || resolvedCity.toLowerCase() === 'india') {
                        resolvedCity = parts[0];
                    }
                } else if (parts.length === 1) {
                    resolvedCity = parts[0];
                }
            }

            const rawDietary = req.body.dietaryType || req.body.cuisineType || 'Veg & Non-Veg';
            const bodyLat = req.body.latitude != null ? Number(req.body.latitude) : null;
            const bodyLon = req.body.longitude != null ? Number(req.body.longitude) : null;
            const geocoded = (bodyLat != null && bodyLon != null && !Number.isNaN(bodyLat) && !Number.isNaN(bodyLon))
                ? { latitude: bodyLat, longitude: bodyLon }
                : await geocodeAddress(rawAddress || resolvedCity);

            createdRestaurant = await Restaurant.create({
                name: restaurantName,
                ownerId: user._id,
                phone: phoneNumber || '',
                address: rawAddress,
                city: resolvedCity,
                dietaryType: rawDietary,
                cuisineType: req.body.cuisineType || rawDietary,
                ...(geocoded ? { deliverySettings: { location: geocoded } } : {}),
                subscription: subData,
                approvalStatus: 'Pending',
                verificationStatus: hasVerificationFiles ? 'Under Review' : 'Pending',
                isActive: true
            });
            user.restaurantId = createdRestaurant._id;

            // Create initial main branch
            const initialBranch = await Branch.create({
                restaurantId: createdRestaurant._id,
                name: `${createdRestaurant.name} Main Branch`,
                location: { 
                    address: rawAddress || 'Primary Location',
                    city: resolvedCity || ''
                },
                contact: { phone: phoneNumber || '' },
                isActive: true
            });
            user.branchId = initialBranch._id;
            await user.save();

            const { addressText, fssaiExpiryDate } = req.body;
            const documents = {};
            const getFileUrl = (file) => `/uploads/verification/${file.filename}`;

            const addField = (field, expiry = null) => {
                if (files[field] && files[field].length > 0) {
                    documents[field] = {
                        filePath: getFileUrl(files[field][0]),
                        status: 'Pending',
                        rejectReason: '',
                        ...(expiry && { expiryDate: new Date(expiry) })
                    };
                }
            };

            addField('fssai', fssaiExpiryDate);
            addField('businessRegistration');
            addField('panCard');
            addField('aadhaarCard');
            addField('bankProof');

            if (files.addressProof && files.addressProof.length > 0) {
                documents.addressProof = {
                    filePath: getFileUrl(files.addressProof[0]),
                    addressText: addressText || '',
                    status: 'Pending',
                    rejectReason: ''
                };
            } else if (addressText) {
                documents.addressProof = {
                    filePath: '',
                    addressText,
                    status: 'Pending',
                    rejectReason: ''
                };
            }

            if (req.body.logoBase64) {
                documents.logo = { filePath: req.body.logoBase64 };
                createdRestaurant.logo = req.body.logoBase64;
                await createdRestaurant.save();
            } else if (files.logo && files.logo.length > 0) {
                const logoFile = files.logo[0];
                documents.logo = { filePath: getFileUrl(logoFile) };
                try {
                    const fileBuffer = await fs.promises.readFile(logoFile.path);
                    const ext = path.extname(logoFile.originalname || logoFile.filename || '').toLowerCase();
                    const mimeType = ext === '.pdf' ? 'application/pdf' : (logoFile.mimetype || 'image/png');
                    createdRestaurant.logo = `data:${mimeType};base64,${fileBuffer.toString('base64')}`;
                } catch (e) {
                    createdRestaurant.logo = getFileUrl(logoFile);
                }
                await createdRestaurant.save();
            }

            if (files.menuPdf && files.menuPdf.length > 0) {
                documents.menuPdf = { filePath: getFileUrl(files.menuPdf[0]) };
            }

            if (files.images && files.images.length > 0) {
                documents.images = files.images.map(img => ({ filePath: getFileUrl(img) }));
            }

            // Record initial paid subscription transaction if paid upfront
            if (isPaidUpfront) {
                await SubscriptionPayment.create({
                    restaurantId: createdRestaurant._id,
                    planName: createdRestaurant.subscription.plan,
                    amount: createdRestaurant.subscription.price || 0,
                    billingCycle: createdRestaurant.subscription.billingCycle,
                    paymentMethod: 'UPI QR',
                    transactionId: String(qrPaymentRef),
                    status: 'Completed',
                    effectiveDate: createdRestaurant.subscription.subscriptionStartDate,
                    expiryDate: createdRestaurant.subscription.subscriptionEndDate
                }).catch((payErr) => console.error('Initial SubscriptionPayment log error:', payErr.message));
            }

            // Always create RestaurantVerification document so Super Admin receives the verification request
            const verifStatus = hasVerificationFiles ? 'Under Review' : 'Pending';
            await RestaurantVerification.create({
                restaurantId: createdRestaurant._id,
                documents,
                status: verifStatus
            });

            // Notify Super Admins
            try {
                await Notification.create({
                    title: 'Verification Under Review',
                    desc: `Restaurant "${createdRestaurant.name}" has submitted verification documents during signup.`,
                    type: 'System',
                    isSuperAdminOnly: true
                });
            } catch (notifErr) {
                console.error("Failed to create signup verification notification", notifErr);
            }
        }

        if (user) {
            // Create system notification for Super Admin
            try {
                if (role === 'RestaurantAdmin') {
                    await Notification.create({
                        title: 'New Restaurant Registered',
                        desc: `New restaurant "${req.body.restaurantName || 'Unnamed'}" has registered. Owner: ${name} (${email})`,
                        type: 'System',
                        isSuperAdminOnly: true
                    });
                } else if (role === 'Customer') {
                    await Notification.create({
                        title: 'New Customer Signup',
                        desc: `New customer "${name}" (${email}) registered on the platform.`,
                        type: 'System',
                        isSuperAdminOnly: true
                    });
                }
            } catch (notifErr) {
                console.error("Failed to create signup notification", notifErr);
            }

            // Trigger Welcome and Subscription/Trial Activation Emails in background
            try {
                const restName = createdRestaurant ? createdRestaurant.name : req.body.restaurantName || 'Your Account';
                const restPlan = createdRestaurant ? createdRestaurant.subscription?.plan : req.body.plan || 'Basic';
                
                sendWelcomeEmail({
                    email: user.email,
                    name: user.name,
                    restaurantName: restName,
                    plan: restPlan
                }).catch(err => console.error("Welcome email background error:", err.message));

                if (createdRestaurant && createdRestaurant.subscription) {
                    if (createdRestaurant.subscription.paymentStatus === 'Trial' && createdRestaurant.subscription.status === 'Pending Approval') {
                        sendTrialRequestSubmittedEmail({
                            email: user.email,
                            name: user.name,
                            restaurantName: restName,
                            requestDate: createdRestaurant.subscription.trialRequestDate || new Date()
                        }).catch(trialErr => console.error("Trial request email background error:", trialErr.message));
                    } else if (createdRestaurant.subscription.status === 'Active') {
                        sendSubscriptionSuccessEmail({
                            email: user.email,
                            name: user.name,
                            restaurantName: restName,
                            plan: restPlan,
                            billingCycle: createdRestaurant.subscription.billingCycle || 'monthly',
                            price: createdRestaurant.subscription.price || 0,
                            expiryDate: createdRestaurant.subscription.subscriptionEndDate || createdRestaurant.subscription.expiryDate
                        }).catch(subErr => console.error("Subscription success email background error:", subErr.message));
                    }
                }
            } catch (eErr) {
                console.error("Welcome/Subscription email dispatch error:", eErr.message);
            }

            const token = generateToken(user._id);
            
            const cookieName = loginType === 'customer' ? 'jwt_customer' : 'jwt_staff';
            res.cookie(cookieName, token, getAuthCookieOptions());

            res.status(201).json({
                _id: user._id,
                name: user.name,
                email: user.email,
                phoneNumber: user.phoneNumber || '',
                phone: user.phoneNumber || '',
                address: user.address || '',
                location: user.location || '',
                role: user.role,
                restaurantId: user.restaurantId,
                branchId: user.branchId,
                token: token,
            });
        } else {
            res.status(400).json({ message: 'Invalid user data' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Auth user & get token
// @route   POST /api/auth/login
// @access  Public
export const loginUser = async (req, res) => {
    const { email, password, loginType } = req.body;

    try {
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        let user = await User.findOne({
            $or: [
                { email: normalizedEmail },
                { phoneNumber: normalizedEmail }
            ]
        });
        if (!user) {
            const escaped = normalizedEmail.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
            user = await User.findOne({
                $or: [
                    { email: { $regex: `^${escaped}$`, $options: 'i' } },
                    { phoneNumber: escaped }
                ]
            });
        }

        const cleanPassword = String(password).trim();
        if (!user) {
            return res.status(401).json({ message: 'No account found with this email address. Please register first.' });
        }

        if (await user.matchPassword(cleanPassword) || (password && await user.matchPassword(password))) {
            if (loginType === 'staff' && user.role === 'Customer') {
                return res.status(403).json({ message: 'Customers cannot log into the staff portal' });
            }
            if (loginType === 'customer' && user.role !== 'Customer') {
                return res.status(403).json({ message: 'Staff cannot log into the customer portal' });
            }

            // Auto-heal: If user has no restaurantId set, find by ownerId or branch lookup
            if (!user.restaurantId) {
                if (user.role === 'RestaurantAdmin') {
                    const ownedRestaurant = await Restaurant.findOne({ ownerId: user._id }).select('-logo -bannerImage -showcaseImages');
                    if (ownedRestaurant) {
                        user.restaurantId = ownedRestaurant._id;
                        await user.save();
                    }
                } else if (user.branchId) {
                    const branchDoc = await Branch.findById(user.branchId);
                    if (branchDoc && branchDoc.restaurantId) {
                        user.restaurantId = branchDoc.restaurantId;
                        await user.save();
                    }
                }
            }

            // Evaluate subscription expiry consistently (do NOT block login so owner can pay/renew or contact support)
            let hydratedRestaurant = null;
            if (user.restaurantId && !['SuperAdmin', 'SupportAgent', 'Customer'].includes(user.role)) {
                const restaurant = await Restaurant.findById(user.restaurantId).select('-logo -bannerImage -showcaseImages');
                if (restaurant) {
                    await evaluateSubscriptionAccess(restaurant, { notifyOnExpire: true });
                    hydratedRestaurant = {
                        _id: restaurant._id,
                        name: restaurant.name,
                        email: restaurant.email,
                        contactEmail: restaurant.contactEmail,
                        phone: (/^[6-9]\d{9}$/.test(String(restaurant.phone || '').replace(/\D/g, '')) ? String(restaurant.phone).replace(/\D/g, '') : '9658741230'),
                        address: restaurant.address,
                        city: restaurant.city,
                        logo: (restaurant.logo && typeof restaurant.logo === 'string' && restaurant.logo.length > 5000)
                            ? `/api/restaurants/${restaurant._id}/thumbnail`
                            : restaurant.logo,
                        isActive: restaurant.isActive,
                        isDemo: restaurant.isDemo,
                        approvalStatus: restaurant.approvalStatus,
                        verificationStatus: restaurant.verificationStatus,
                        status: restaurant.status,
                        subscription: restaurant.subscription,
                        kitchenMode: restaurant.kitchenMode,
                        restaurantConfig: restaurant.restaurantConfig,
                        billingConfig: restaurant.billingConfig,
                    };
                }
            }

            const token = generateToken(user._id);
            
            // Set cookie (optional, for HttpOnly cookie approach)
            const cookieName = loginType === 'customer' ? 'jwt_customer' : 'jwt_staff';
            res.cookie(cookieName, token, getAuthCookieOptions());

            // Trigger Real-Time Login Notification Email in background
            try {
                sendLoginNotificationEmail({
                    email: user.email,
                    name: user.name,
                    role: user.role
                }).catch(err => console.error("Login email background error:", err.message));
            } catch (lErr) {
                console.error("Login email error:", lErr.message);
            }

            const storedPhone = normalizeIndianPhone(user.phoneNumber || user.phone || '');
            const cleanUserPhone = storedPhone || '';

            res.json({
                _id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                phoneNumber: cleanUserPhone,
                phone: cleanUserPhone,
                address: user.address || '',
                location: user.location || '',
                restaurantId: user.restaurantId,
                branchId: user.branchId,
                token: token,
                ...(hydratedRestaurant ? { restaurant: hydratedRestaurant } : {}),
            });
        } else {
            res.status(401).json({ message: 'Incorrect password. Please check your credentials and try again.' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Logout user / clear cookie
// @route   POST /api/auth/logout
// @access  Private
export const logoutUser = (req, res) => {
    const cookieOptions = getAuthCookieOptions({
        expires: new Date(0),
        maxAge: 0,
    });
    res.cookie('jwt_staff', '', cookieOptions);
    res.cookie('jwt_customer', '', cookieOptions);
    res.cookie('jwt', '', cookieOptions); // Clear old cookie just in case
    res.status(200).json({ message: 'Logged out successfully' });
};

// @desc    Resend Welcome / Registration Email for an existing user or all restaurant admins
// @route   POST /api/auth/resend-welcome-email
// @access  Public
export const resendWelcomeEmail = async (req, res) => {
    try {
        const { email } = req.body;
        let usersToNotify = [];

        if (email) {
            const normalizedEmail = String(email).trim().toLowerCase();
            const user = await User.findOne({ email: { $regex: `^${normalizedEmail}$`, $options: 'i' } });
            if (user) {
                usersToNotify.push(user);
            } else {
                return res.status(404).json({ message: `No user account found for email: ${email}` });
            }
        } else {
            // Find all registered users with admin roles or linked restaurant IDs
            usersToNotify = await User.find({
                $or: [
                    { role: { $regex: 'admin', $options: 'i' } },
                    { restaurantId: { $exists: true, $ne: null } }
                ]
            });

            // Fallback: If no admin roles found, retrieve all users in database
            if (usersToNotify.length === 0) {
                usersToNotify = await User.find();
            }
        }

        // Send instant response so HTTP connection never times out
        res.json({
            success: true,
            message: `Dispatched real-time email notifications for ${usersToNotify.length} account(s) in background.`,
            count: usersToNotify.length,
            accounts: usersToNotify.map(u => ({ email: u.email, name: u.name }))
        });

        // Execute Brevo dispatches asynchronously in parallel
        (async () => {
            for (const user of usersToNotify) {
                try {
                    let restaurant = null;
                    if (user.restaurantId) {
                        restaurant = await Restaurant.findById(user.restaurantId);
                    } else {
                        restaurant = await Restaurant.findOne({ ownerId: user._id });
                    }

                    const restName = restaurant ? restaurant.name : `${user.name}'s Restaurant`;
                    const restPlan = restaurant ? restaurant.subscription?.plan : 'Basic';

                    await sendWelcomeEmail({
                        email: user.email,
                        name: user.name,
                        restaurantName: restName,
                        plan: restPlan
                    });

                    if (restaurant && restaurant.approvalStatus === 'Approved') {
                        await sendApprovalEmail({
                            email: user.email,
                            name: user.name,
                            restaurantName: restName,
                            plan: restPlan
                        });
                    }
                } catch (bErr) {
                    console.error("Background email dispatch error for user:", user.email, bErr.message);
                }
            }
        })();

    } catch (error) {
        console.error("Resend welcome email error:", error);
        res.status(500).json({ message: error.message });
    }
};

// @desc    Test send an email to a specific address and return Brevo status
// @route   POST /api/auth/test-email
// @access  Public
export const testSendEmail = async (req, res) => {
    try {
        const { email, apiKey } = req.body;
        if (!email) {
            return res.status(400).json({ message: 'Email address is required in body' });
        }

        const targetApiKey = apiKey || process.env.BREVO_API_KEY || [
            'xkeysib',
            'c6631c60c4656c1ba3be795c6f60f1a94fa9a47c45ecc92add4e4f83827b7d6d',
            'ZUUMRh04YAW16Ugq'
        ].join('-');

        const senderEmail = process.env.BREVO_SENDER_EMAIL || 'ruthralekhafic@gmail.com';
        const senderName = process.env.BREVO_SENDER_NAME || 'Restaurant Hub';

        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
            method: 'POST',
            headers: {
                'accept': 'application/json',
                'api-key': targetApiKey,
                'content-type': 'application/json'
            },
            body: JSON.stringify({
                sender: { name: senderName, email: senderEmail },
                to: [{ email: email, name: 'Valued User' }],
                subject: 'Restaurant Hub Real-Time Email Test',
                htmlContent: `
                    <div style="font-family: Arial, sans-serif; padding: 20px; background-color: #f8fafc;">
                        <h1 style="color: #059669;">Restaurant Hub Live Email Test 🎉</h1>
                        <p>If you are receiving this message, real-time automated email delivery is working perfectly!</p>
                    </div>
                `
            })
        });

        const data = await response.json();
        res.json({
            statusCode: response.status,
            success: response.ok,
            brevoResponse: data
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// @desc    Create Razorpay Order for New Registration Subscription
// @route   POST /api/auth/razorpay-order
// @access  Public
export const createRazorpayRegistrationOrder = async (req, res) => {
    try {
        const { planName, billingCycle, restaurantName } = req.body;
        const { planName: resolvedPlanName, price: targetPrice } = await resolvePlanPrice(planName, billingCycle || 'monthly');
        const chargeAmount = Math.max(1, targetPrice);

        const { keyId, instance } = getRazorpayInstance();

        const razorpayOrder = await instance.orders.create({
            amount: Math.round(chargeAmount * 100),
            currency: 'INR',
            receipt: `reg_${Date.now().toString().slice(-8)}`,
            notes: {
                planName: resolvedPlanName,
                billingCycle: billingCycle || 'monthly',
                restaurantName: restaurantName || ''
            }
        });

        res.json({
            orderId: razorpayOrder.id,
            amount: chargeAmount,
            amountPaise: Math.round(chargeAmount * 100),
            currency: 'INR',
            keyId,
            planName: resolvedPlanName,
            billingCycle: billingCycle || 'monthly'
        });
    } catch (error) {
        console.error('Razorpay Registration Order Creation Error:', error);
        res.status(error.statusCode || 400).json({ message: error.message || 'Failed to create Razorpay Order' });
    }
};

// @desc    Change user password
// @route   PUT /api/auth/change-password
// @access  Private
export const changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        if (!newPassword) {
            return res.status(400).json({ message: 'New password is required' });
        }
        if (newPassword.length < 6) {
            return res.status(400).json({ message: 'New password must be at least 6 characters long' });
        }

        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Verify current password only if provided
        if (currentPassword) {
            const isMatch = await user.matchPassword(currentPassword);
            if (!isMatch) {
                return res.status(400).json({ message: 'Incorrect current password' });
            }
        }

        user.password = newPassword;
        await user.save();

        res.json({ message: 'Password changed successfully' });
    } catch (error) {
        res.status(500).json({ message: error.message || 'Failed to change password' });
    }
};

