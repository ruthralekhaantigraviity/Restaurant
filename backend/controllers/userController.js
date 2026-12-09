import User from '../models/User.js';
import Restaurant from '../models/Restaurant.js';
import { findPlanDocument } from '../utils/subscriptionHelper.js';

// @desc    Get all users for a restaurant
// @route   GET /api/users
// @access  Private
export const getUsers = async (req, res) => {
    try {
        let query = {};
        if (req.user.role !== 'SuperAdmin' && req.user.role !== 'SupportAgent') {
            if (!req.user.restaurantId) {
                return res.json([]);
            }
            query.restaurantId = req.user.restaurantId;
        } else if (req.query.restaurantId) {
            query.restaurantId = req.query.restaurantId;
        }

        const users = await User.find(query)
            .populate('branchId', 'name')
            .select('-password')
            .lean();
        
        res.json(users);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Invite a new user
// @route   POST /api/users
// @access  Private
export const inviteUser = async (req, res) => {
    const { name, email, role, branchId } = req.body;

    try {
        const userExists = await User.findOne({ email: String(email || '').trim().toLowerCase() });
        if (userExists) {
            return res.status(400).json({ message: 'A user with this email already exists' });
        }

        const validRoles = ['RestaurantAdmin', 'BranchManager', 'Chef', 'Waiter', 'Cashier', 'DeliveryPartner', 'Customer'];
        if (!validRoles.includes(role)) {
            return res.status(400).json({ message: 'Invalid role' });
        }

        if (req.user.role !== 'SuperAdmin' && req.user.restaurantId && role !== 'Customer') {
            const restaurant = await Restaurant.findById(req.user.restaurantId).select('subscription').lean();
            const planName = restaurant?.subscription?.plan || 'Basic';
            const planDoc = await findPlanDocument(planName);
            const staffLimit = ['pro', 'professional', 'enterprise'].includes(planName.toLowerCase()) ? Infinity : (planDoc?.staffLimit || 5);
            const currentStaff = await User.countDocuments({
                restaurantId: req.user.restaurantId,
                role: { $in: ['BranchManager', 'Chef', 'Waiter', 'Cashier', 'DeliveryPartner', 'Staff', 'Manager'] }
            });
            if (currentStaff >= staffLimit) {
                return res.status(403).json({
                    message: `Your "${planName}" plan is limited to ${staffLimit} staff members. Please upgrade to add more staff.`
                });
            }
        }

        const user = await User.create({
            name,
            email,
            password: 'password123',
            role,
            restaurantId: req.user.restaurantId,
            branchId: branchId || null
        });

        const populatedUser = await User.findById(user._id).populate('branchId', 'name').select('-password');
        res.status(201).json(populatedUser);
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

// @desc    Delete a user
// @route   DELETE /api/users/:id
// @access  Private
export const deleteUser = async (req, res) => {
    try {
        const targetUser = await User.findById(req.params.id);

        if (targetUser) {
            if (req.user.role !== 'SuperAdmin' && req.user.role !== 'SupportAgent' && targetUser.restaurantId?.toString() !== req.user.restaurantId?.toString()) {
                return res.status(403).json({ message: 'Not authorized to delete this user' });
            }
            
            // Prevent deleting yourself
            if (targetUser._id.toString() === req.user._id.toString()) {
                return res.status(400).json({ message: 'You cannot delete your own account' });
            }

            await targetUser.deleteOne();
            res.json({ message: 'User removed' });
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get user profile
// @route   GET /api/users/profile
// @access  Private
export const getUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select('-password').lean();
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        res.json({
            _id: user._id,
            name: user.name,
            email: user.email,
            phoneNumber: user.phoneNumber || '',
            phone: user.phoneNumber || '',
            address: user.address || '',
            location: user.location || '',
            coordinates: user.coordinates || null,
            savedAddresses: Array.isArray(user.savedAddresses) ? user.savedAddresses : [],
            profileImage: user.profileImage || '',
            role: user.role,
            restaurantId: user.restaurantId,
            branchId: user.branchId,
            walletBalance: Number(user.walletBalance || 0),
            walletTransactions: Array.isArray(user.walletTransactions) ? user.walletTransactions : [],
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
export const updateUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (req.body.name !== undefined) {
            const trimmedName = String(req.body.name).trim();
            if (!trimmedName || trimmedName.length < 2 || trimmedName.length > 20) {
                return res.status(400).json({ message: 'Name must be between 2 and 20 characters.' });
            }
            if (!/^\p{Lu}/u.test(trimmedName)) {
                return res.status(400).json({ message: 'Name must start with a capital letter.' });
            }
            if (!/^(?=.*\p{L})[\p{L}\s.'-]+$/u.test(trimmedName) || /\d/.test(trimmedName)) {
                return res.status(400).json({ message: 'Please provide a valid alphabetic name without numbers.' });
            }
            user.name = trimmedName;
        }
        if (req.body.phoneNumber !== undefined) {
            const rawPhone = String(req.body.phoneNumber).trim();
            if (rawPhone) {
                let digits = rawPhone.replace(/\D/g, '');
                if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
                if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
                if (!/^[6-9]\d{9}$/.test(digits)) {
                    return res.status(400).json({ message: 'Please enter a valid 10-digit mobile number starting with 6-9.' });
                }
                user.phoneNumber = digits;
            } else {
                user.phoneNumber = '';
            }
        }
        if (req.body.address !== undefined) user.address = String(req.body.address).trim();
        if (req.body.location !== undefined) user.location = String(req.body.location).trim();
        if (req.body.coordinates !== undefined) user.coordinates = req.body.coordinates;
        if (Array.isArray(req.body.savedAddresses)) user.savedAddresses = req.body.savedAddresses;
        if (req.body.profileImage !== undefined) user.profileImage = String(req.body.profileImage || '');
        if (req.body.password) {
            if (String(req.body.password).length < 8) {
                return res.status(400).json({ message: 'New password must be at least 8 characters long.' });
            }
            user.password = req.body.password;
        }

        const updatedUser = await user.save();
        res.json({
            _id: updatedUser._id,
            name: updatedUser.name,
            email: updatedUser.email,
            phoneNumber: updatedUser.phoneNumber || '',
            phone: updatedUser.phoneNumber || '',
            address: updatedUser.address || '',
            location: updatedUser.location || '',
            coordinates: updatedUser.coordinates,
            savedAddresses: Array.isArray(updatedUser.savedAddresses) ? updatedUser.savedAddresses : [],
            profileImage: updatedUser.profileImage || '',
            role: updatedUser.role,
            restaurantId: updatedUser.restaurantId,
            branchId: updatedUser.branchId,
            walletBalance: Number(updatedUser.walletBalance || 0),
            walletTransactions: Array.isArray(updatedUser.walletTransactions) ? updatedUser.walletTransactions : [],
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Deposit funds into customer wallet
// @route   POST /api/users/wallet/deposit
// @access  Private
export const depositToWallet = async (req, res) => {
    try {
        const amount = Number(req.body.amount);
        if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
            return res.status(400).json({ message: 'Please enter a valid deposit amount between ₹1 and ₹50,000.' });
        }

        const tx = {
            id: `tx-${Date.now()}`,
            description: 'Wallet Deposit (UPI / Online)',
            date: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
            ref: `WLT-${Date.now().toString().slice(-6)}`,
            amount: Number(amount.toFixed(2)),
            type: 'credit',
            createdAt: new Date()
        };

        const updatedUser = await User.findByIdAndUpdate(
            req.user._id,
            {
                $inc: { walletBalance: Number(amount.toFixed(2)) },
                $push: { walletTransactions: { $each: [tx], $position: 0 } }
            },
            { new: true }
        ).select('walletBalance walletTransactions');

        if (!updatedUser) {
            return res.status(404).json({ message: 'User not found' });
        }

        res.json({
            walletBalance: Number(updatedUser.walletBalance || 0),
            walletTransactions: updatedUser.walletTransactions || []
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
