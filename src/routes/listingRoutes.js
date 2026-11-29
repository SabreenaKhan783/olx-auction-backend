const express = require('express');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const Listing = require('../models/Listing');
const User = require('../models/User');
const Bid = require('../models/Bid');
const Inspection = require('../models/Inspection');
const requireAuth = require('../middleware/auth');
const role = require('../middleware/role');
const config = require('../config');

const router = express.Router();

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const PUBLIC_LISTING_STATUSES = ['approved', 'completed', 'sold', 'unsold'];
const VERIFICATION_KEYS = [
  'productDetails',
  'description',
  'images',
  'specifications',
  'condition',
  'authenticity',
  'sellerInformation',
];

const inspectionScoreFor = (results = {}) => {
  const passed = VERIFICATION_KEYS.filter((key) => results[key]).length;
  return Math.round((passed / VERIFICATION_KEYS.length) * 100);
};

const applyInspectionVerification = (obj, inspection) => {
  const approved = !!inspection;
  const details =
    obj.inspectionDetails && obj.inspectionDetails.toObject
      ? obj.inspectionDetails.toObject()
      : { ...(obj.inspectionDetails || {}) };

  obj.verified = approved;
  obj.inspectionScore = approved
    ? inspectionScoreFor(inspection.verificationResults)
    : 0;
  obj.inspectionMethod = approved
    ? inspection.inspectionMethod || 'digital_review'
    : null;
  obj.inspectionDetails = approved
    ? {
        ...details,
        legalDocumentation: 'Reviewed and approved by an OLX Inspector',
      }
    : {
        engineTransmission: 0,
        bodyFrame: 0,
        brakesSuspension: 0,
        interiorElectrical: 0,
        legalDocumentation: 'Inspection pending',
      };

  return obj;
};

const sortOptions = {
  newest: { createdAt: -1 },
  price_asc: { startingPrice: 1 },
  price_desc: { startingPrice: -1 },
  ending_soon: { endsAt: 1 },
  popular: { currentBid: -1 },
};

// Helper to extract optional user from token without throwing
const getUserFromToken = async (req) => {
  try {
    const sessionCookie =
      req.headers['x-panel'] === 'admin' ? 'admin_token' : 'token';
    const token =
      req.cookies?.[sessionCookie] ||
      (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.split(' ')[1]
        : null);

    if (!token) return null;
    const decoded = jwt.verify(token, config.JWT_SECRET);
    return await User.findById(decoded.id);
  } catch (e) {
    return null;
  }
};

// Sanitize listing for FR13 (protect bidder privacy during auction)
const sanitizeListingForPrivacy = (listing, currentUser = null) => {
  const obj = listing.toObject ? listing.toObject() : { ...listing };

  // Commission calculation using server config
  const currentPrice = obj.currentBid > 0 ? obj.currentBid : obj.startingPrice;
  obj.commissionRate = config.COMMISSION_RATE;
  obj.commissionAmount = Math.round(currentPrice * config.COMMISSION_RATE);
  obj.netSellerAmount = currentPrice - obj.commissionAmount;

  // Mask bidder details during live auction (FR13)
  if (obj.bids && Array.isArray(obj.bids)) {
    obj.bids = obj.bids.map((b, idx) => {
      const isOwnerOfBid =
        currentUser &&
        b.bidder &&
        b.bidder.toString() === currentUser._id.toString();
      const code = String(b._id || idx).slice(-3);
      return {
        _id: b._id,
        amount: b.amount,
        createdAt: b.createdAt,
        // Only disclose identity if user is viewing their own bid
        bidderName: isOwnerOfBid
          ? `${b.bidderName || 'You'} (You)`
          : (b.anonymizedName || `Bidder #***${code}`),
        isOwnBid: !!isOwnerOfBid,
      };
    });
  }

  // Hide highestBidder identifier from public response
  if (obj.highestBidder) {
    const isHighest =
      currentUser && obj.highestBidder.toString() === currentUser._id.toString();
    obj.isCurrentUserHighestBidder = !!isHighest;
    // Don't expose other people's user ID publicly
    if (!isHighest) {
      delete obj.highestBidder;
    }
  }

  return obj;
};

// Joi schema for placing bids
const placeBidSchema = Joi.object({
  amount: Joi.number().positive().required().messages({
    'number.base': 'Please enter a valid bid amount',
    'number.positive': 'Bid amount must be greater than zero',
    'any.required': 'Bid amount is required',
  }),
  bidderName: Joi.string().optional().allow(''),
});

// Joi schema for creating listings
const createListingSchema = Joi.object({
  title: Joi.string().trim().min(3).max(150).required(),
  description: Joi.string().trim().min(10).required(),
  category: Joi.string().valid('vehicles', 'properties', 'products').required(),
  subcategory: Joi.string().trim().required(),
  condition: Joi.string().valid('new', 'used').default('used'),
  city: Joi.string().trim().required(),
  startingPrice: Joi.number().min(100).required(),
  durationDays: Joi.number().min(1).max(30).default(5),
  images: Joi.array().items(Joi.string().uri()).default([]),
});

// GET /api/listings - Browse listings with search and filters
router.get('/', async (req, res) => {
  try {
    const {
      category,
      subcategory,
      search,
      minPrice,
      maxPrice,
      condition,
      city,
      verified,
      sort = 'newest',
    } = req.query;

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit) || 24, 100);

    const filter = { status: { $in: ['approved', 'completed', 'sold'] } };

    if (category && category !== 'all') filter.category = category;
    if (subcategory && subcategory !== 'all') filter.subcategory = subcategory;
    if (condition && condition !== 'all') filter.condition = condition;
    if (verified === 'true') filter.verified = true;
    if (city && city !== 'all') filter.city = new RegExp(escapeRegex(city), 'i');

    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: rx }, { description: rx }, { subcategory: rx }, { city: rx }];
    }

    if (minPrice || maxPrice) {
      filter.startingPrice = {};
      if (minPrice) filter.startingPrice.$gte = Number(minPrice);
      if (maxPrice) filter.startingPrice.$lte = Number(maxPrice);
    }

    const [rawListings, total] = await Promise.all([
      Listing.find(filter)
        .populate('seller', 'name')
        .sort(sortOptions[sort] || sortOptions.newest)
        .skip((page - 1) * limit)
        .limit(limit),
      Listing.countDocuments(filter),
    ]);

    const user = await getUserFromToken(req);
    const approvedInspections = await Inspection.find({
      listing: { $in: rawListings.map((listing) => listing._id) },
      status: 'approved',
    })
      .select('listing inspectionMethod verificationResults')
      .lean();
    const approvedByListing = new Map(
      approvedInspections.map((inspection) => [
        inspection.listing.toString(),
        inspection,
      ])
    );

    const listings = rawListings.map((listing) => {
      const sanitized = sanitizeListingForPrivacy(listing, user);
      return applyInspectionVerification(
        sanitized,
        approvedByListing.get(listing._id.toString())
      );
    });

    res.json({ listings, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    console.error('Listings fetch error:', err);
    res.status(500).json({ message: 'Server error while fetching listings' });
  }
});

// GET /api/listings/:id - Listing detail
router.get('/:id', async (req, res) => {
  try {
    const listing = await Listing.findById(req.params.id).populate('seller', 'name');
    if (!listing) return res.status(404).json({ message: 'Listing not found' });

    const user = await getUserFromToken(req);
    const sellerId = listing.seller?._id || listing.seller;
    const isOwner =
      user && sellerId && sellerId.toString() === user._id.toString();
    let isAssignedInspector = false;

    if (user && user.role === 'inspector') {
      isAssignedInspector = !!(await Inspection.exists({
        listing: listing._id,
        inspector: user._id,
      }));
    }

    if (
      !PUBLIC_LISTING_STATUSES.includes(listing.status) &&
      !isOwner &&
      !isAssignedInspector
    ) {
      return res.status(404).json({ message: 'Listing not found' });
    }

    const sanitized = sanitizeListingForPrivacy(listing, user);
    const report = await Inspection.findOne({
      listing: listing._id,
      status: 'approved',
    })
      .select(
        'inspector inspectionMethod inspectionDate completedAt productCondition verificationResults defects issues'
      )
      .populate('inspector', 'name avatar');

    applyInspectionVerification(sanitized, report);

    if (report) {
      sanitized.inspectionReport = {
        inspector: report.inspector
          ? {
              name: report.inspector.name,
              avatar: report.inspector.avatar || '',
            }
          : null,
        inspectionMethod: report.inspectionMethod || 'digital_review',
        inspectionDate: report.inspectionDate,
        completedAt: report.completedAt,
        productCondition: report.productCondition,
        verificationResults: report.verificationResults,
        defects: report.defects,
        issues: report.issues,
      };
    }

    res.json(sanitized);
  } catch (err) {
    console.error('Listing detail error:', err);
    res.status(500).json({ message: 'Server error while fetching listing details' });
  }
});

// Core bidding handler shared by POST /:id/bid and POST /:id/bids
const handlePlaceBid = async (req, res) => {
  const { error, value } = placeBidSchema.validate(req.body);
  if (error) {
    return res.status(400).json({ message: error.details[0].message });
  }

  try {
    const bidAmount = Number(value.amount);
    const user = req.user;

    // Admins review bids, they never participate in auctions
    if (user.role === 'admin') {
      return res.status(403).json({
        message:
          'Admin accounts cannot place bids. Use Admin · User Bids to review the bids placed by users.',
      });
    }

    // Only buyer and seller roles can place bids
    if (!['buyer', 'seller'].includes(user.role)) {
      return res.status(403).json({
        message: 'Only registered buyers and sellers are authorized to place bids',
      });
    }

    // Minimum wallet balance check (SRS Section 2.1, 3.3)
    const userBalance = user.walletBalance || 0;
    if (userBalance < config.MIN_WALLET_BALANCE) {
      return res.status(400).json({
        message: `A minimum wallet balance of PKR ${config.MIN_WALLET_BALANCE.toLocaleString('en-PK')} is required to bid. Your current balance is PKR ${userBalance.toLocaleString('en-PK')}. Please deposit funds into your wallet to participate.`,
        requiredBalance: config.MIN_WALLET_BALANCE,
        currentBalance: userBalance,
      });
    }

    const listing = await Listing.findById(req.params.id);
    if (!listing) {
      return res.status(404).json({ message: 'Auction listing not found' });
    }

    // Listing must be approved
    if (listing.status !== 'approved') {
      return res.status(400).json({
        message: `Bidding is closed. This listing is currently '${listing.status}'.`,
      });
    }

    // Check if auction ended on SERVER clock
    if (new Date(listing.endsAt) <= new Date()) {
      return res.status(400).json({ message: 'This auction has already ended' });
    }

    // Seller cannot bid on their own listing
    if (listing.seller && listing.seller.toString() === user._id.toString()) {
      return res.status(400).json({ message: 'You cannot bid on your own auction listing' });
    }

    // Check minimum increment:
    // If no bids placed yet, must be at least startingPrice.
    // If bids already exist, must be at least currentBid + MIN_INCREMENT.
    const isFirstBid = !listing.bids || listing.bids.length === 0 || listing.currentBid === 0;
    const minimumRequired = isFirstBid
      ? listing.startingPrice
      : listing.currentBid + config.MIN_INCREMENT;

    if (bidAmount < minimumRequired) {
      return res.status(400).json({
        message: isFirstBid
          ? `First bid must be at least the starting price of PKR ${listing.startingPrice.toLocaleString('en-PK')}`
          : `Bid must be at least PKR ${minimumRequired.toLocaleString('en-PK')} (PKR ${config.MIN_INCREMENT.toLocaleString('en-PK')} above current bid)`,
      });
    }

    // Mask name per FR13 (e.g. "Bidder #***47")
    const code = Math.floor(10 + Math.random() * 90);
    const anonymizedName = `Bidder #***${code}`;
    const bidderName = user.name || 'Verified Bidder';

    // Update listing
    listing.currentBid = bidAmount;
    listing.highestBidder = user._id;
    listing.bids.push({
      bidder: user._id,
      bidderName,
      anonymizedName,
      amount: bidAmount,
      createdAt: new Date(),
    });

    await listing.save();

    // Also record in Bid model for historical auditing
    await Bid.create({
      listing: listing._id,
      bidder: user._id,
      bidderName,
      anonymizedName,
      amount: bidAmount,
    });

    const sanitized = sanitizeListingForPrivacy(listing, user);

    return res.status(200).json({
      message: 'Bid placed successfully!',
      currentBid: listing.currentBid,
      bidsCount: listing.bids.length,
      listing: sanitized,
    });
  } catch (err) {
    console.error('Bid error:', err);
    return res.status(500).json({ message: 'Failed to place bid' });
  }
};

// Route handlers for bids: supports both /:id/bid and /:id/bids
router.post('/:id/bid', requireAuth, handlePlaceBid);
router.post('/:id/bids', requireAuth, handlePlaceBid);

// POST /api/listings - Create listing (Sellers and Admins only)
router.post('/', requireAuth, role('seller', 'admin'), async (req, res) => {
  const { error, value } = createListingSchema.validate(req.body);
  if (error) {
    return res.status(400).json({ message: error.details[0].message });
  }

  try {
    const {
      title,
      description,
      category,
      subcategory,
      condition,
      city,
      startingPrice,
      images,
      durationDays,
    } = value;

    const endsAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);

    const defaultCover =
      category === 'vehicles'
        ? 'https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&w=800&q=80'
        : category === 'properties'
        ? 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80'
        : 'https://images.unsplash.com/photo-1678685888221-cda773a3dcdb?auto=format&fit=crop&w=800&q=80';

    const newListing = await Listing.create({
      seller: req.user._id,
      title,
      description,
      category,
      subcategory,
      condition,
      city,
      startingPrice,
      currentBid: 0,
      highestBidder: null,
      images: images.length > 0 ? images : [defaultCover],
      endsAt,
      auctionDurationDays: durationDays,
      verified: false,
      inspectionScore: 0,
      inspectionDetails: {
        legalDocumentation: 'Inspection pending',
      },
      status: 'pending',
    });

    try {
      // Listings always wait for the admin to assign the Inspection Officer.
      await Inspection.create({
        listing: newListing._id,
        seller: req.user._id,
        inspector: null,
        status: 'pending',
        assignedAt: null,
        statusHistory: [
          {
            status: 'pending',
            note: 'Submitted by seller. Waiting for admin to assign the Inspection Officer.',
            changedBy: req.user._id,
            changedAt: new Date(),
          },
        ],
      });
    } catch (inspectionErr) {
      console.error('Inspection assignment error:', inspectionErr);
    }

    const populatedListing = await Listing.findById(newListing._id).populate(
      'seller',
      'name'
    );

    res.status(201).json({
      message:
        'Auction ad submitted successfully! It will go live once an inspector approves it.',
      listing: populatedListing,
      requiresInspection: true,
    });
  } catch (err) {
    console.error('Create listing error:', err);
    res.status(500).json({ message: 'Failed to create auction listing' });
  }
});

module.exports = router;
