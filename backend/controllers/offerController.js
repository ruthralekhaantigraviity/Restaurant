import mongoose from 'mongoose';
import Offer from '../models/Offer.js';

let offersCache = { data: null, expiresAt: 0 };
export const clearOffersCache = () => {
    offersCache = { data: null, expiresAt: 0 };
};

// @desc    Get all offers
// @route   GET /api/offers
// @access  Public
export const getOffers = async (req, res) => {
    try {
        const now = Date.now();
        if (offersCache.data && offersCache.expiresAt > now) {
            return res.json(offersCache.data);
        }
        const offers = await Offer.find({}).sort({ createdAt: -1 }).lean();
        offersCache = { data: offers, expiresAt: now + 30000 };
        res.json(offers);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Create an offer
// @route   POST /api/offers
// @access  Private (Admin / Manager)
export const createOffer = async (req, res) => {
    const { code, type, discountValue, minSpend, expiresAt, usageLimit, isActive, newCustomerOnly } = req.body;

    try {
        if (!code || typeof code !== 'string' || !code.trim()) {
            return res.status(400).json({ message: 'Promo code is required and cannot be empty' });
        }

        const normalizedCode = code.trim().toUpperCase();

        const numDiscount = Number(discountValue);
        if (isNaN(numDiscount) || numDiscount <= 0) {
            return res.status(400).json({ message: 'Valid discount value greater than 0 is required' });
        }

        const offerExists = await Offer.findOne({ code: normalizedCode });

        if (offerExists) {
            return res.status(400).json({ 
                message: `Promo code "${normalizedCode}" already exists. Please choose a unique code or edit the existing one.` 
            });
        }

        const offer = await Offer.create({
            code: normalizedCode,
            type: type || 'Percentage',
            discountValue: numDiscount,
            minSpend: Number(minSpend) || 0,
            expiresAt: expiresAt || null,
            usageLimit: Number(usageLimit) || 0,
            newCustomerOnly: Boolean(newCustomerOnly),
            isActive: isActive !== undefined ? Boolean(isActive) : true
        });

        clearOffersCache();
        res.status(201).json(offer);
    } catch (error) {
        res.status(400).json({ message: error.message || 'Failed to create offer' });
    }
};

// @desc    Update an offer
// @route   PUT /api/offers/:id
// @access  Private (Admin / Manager)
export const updateOffer = async (req, res) => {
    try {
        const offer = await Offer.findById(req.params.id);
        if (offer) {
            offer.code = req.body.code ? req.body.code.toUpperCase() : offer.code;
            offer.type = req.body.type || offer.type;
            offer.discountValue = req.body.discountValue !== undefined ? req.body.discountValue : offer.discountValue;
            offer.minSpend = req.body.minSpend !== undefined ? req.body.minSpend : offer.minSpend;
            offer.expiresAt = req.body.expiresAt !== undefined ? req.body.expiresAt : offer.expiresAt;
            offer.usageLimit = req.body.usageLimit !== undefined ? req.body.usageLimit : offer.usageLimit;
            offer.newCustomerOnly = req.body.newCustomerOnly !== undefined ? Boolean(req.body.newCustomerOnly) : offer.newCustomerOnly;
            offer.isActive = req.body.isActive !== undefined ? req.body.isActive : offer.isActive;

            const updatedOffer = await offer.save();
            clearOffersCache();
            res.json(updatedOffer);
        } else {
            res.status(404).json({ message: 'Offer not found' });
        }
    } catch (error) {
        res.status(400).json({ message: error.message });
    }
};

// @desc    Delete an offer
// @route   DELETE /api/offers/:id
// @access  Private (Admin / Manager)
export const deleteOffer = async (req, res) => {
    try {
        const { id } = req.params;
        if (!id) {
            return res.status(400).json({ message: 'Offer ID or code is required' });
        }

        let offer = null;
        if (mongoose.Types.ObjectId.isValid(id)) {
            offer = await Offer.findById(id);
        }
        if (!offer) {
            offer = await Offer.findOne({ code: id.trim().toUpperCase() });
        }

        if (offer) {
            await Offer.findByIdAndDelete(offer._id);
            clearOffersCache();
            return res.json({ message: 'Offer removed successfully', id: offer._id, code: offer.code });
        } else {
            return res.status(404).json({ message: 'Offer not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message || 'Failed to delete offer' });
    }
};

// @desc    Validate an offer/promo code for a customer
// @route   POST /api/offers/validate
// @access  Public / Optional Auth
export const validateOfferCode = async (req, res) => {
    try {
        const { code, cartTotal } = req.body;
        if (!code || !String(code).trim()) {
            return res.status(400).json({ message: 'Promo code is required' });
        }
        const normalizedCode = String(code).trim().toUpperCase();
        const offer = await Offer.findOne({ code: normalizedCode }).lean();
        if (!offer || offer.isActive === false) {
            return res.status(404).json({ message: `Coupon code "${normalizedCode}" not found or inactive` });
        }
        if (offer.expiresAt && new Date(offer.expiresAt) < new Date()) {
            return res.status(400).json({ message: 'This coupon code has expired' });
        }
        if (offer.usageLimit > 0 && offer.usedCount >= offer.usageLimit) {
            return res.status(400).json({ message: 'This coupon code has reached its usage limit' });
        }
        if (offer.minSpend > 0 && Number(cartTotal || 0) < offer.minSpend) {
            return res.status(400).json({ message: `Minimum cart spend of ₹${offer.minSpend} required for code ${offer.code}` });
        }
        if (offer.newCustomerOnly) {
            if (!req.user || !req.user._id) {
                return res.status(401).json({ message: 'Please sign in to verify new customer eligibility for this offer' });
            }
            const Order = (await import('../models/Order.js')).default;
            const priorOrders = await Order.countDocuments({
                user: req.user._id,
                status: { $nin: ['Cancelled', 'Refunded'] }
            });
            const alreadyRedeemed = Array.isArray(offer.redeemedByUsers) && offer.redeemedByUsers.some(u => String(u) === String(req.user._id));
            if (priorOrders > 0 || alreadyRedeemed) {
                return res.status(403).json({ message: 'This offer is valid for one use per new customer only.' });
            }
        }
        res.json({ valid: true, offer });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};
