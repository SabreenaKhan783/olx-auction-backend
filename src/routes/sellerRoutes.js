const express = require('express');
const Listing = require('../models/Listing');
const Inspection = require('../models/Inspection');
const requireAuth = require('../middleware/auth');
const role = require('../middleware/role');

const router = express.Router();

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const listingSelect =
  'title description category subcategory condition city images startingPrice currentBid bids endsAt auctionDurationDays status verified inspectionScore inspectionDetails createdAt updatedAt';

const inspectionSelect =
  'listing status recommendation rejectionReason reinspectionReason inspectionMethod assignedAt startedAt reportSubmittedAt completedAt updatedAt';

const LISTING_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'archived',
  'completed',
  'sold',
  'unsold',
];

const serializeListing = (listing, inspection) => {
  const obj = listing.toObject ? listing.toObject() : listing;
  const item = inspection?.toObject ? inspection.toObject() : inspection;
  const isLive =
    obj.status === 'approved' &&
    obj.endsAt &&
    new Date(obj.endsAt).getTime() > Date.now();

  return {
    _id: obj._id,
    title: obj.title,
    description: obj.description,
    category: obj.category,
    subcategory: obj.subcategory,
    condition: obj.condition,
    city: obj.city,
    images: obj.images || [],
    startingPrice: obj.startingPrice,
    currentBid: obj.currentBid || 0,
    bidsCount: obj.bids?.length || 0,
    endsAt: obj.endsAt,
    auctionDurationDays: obj.auctionDurationDays,
    listingStatus: obj.status,
    isLive: Boolean(isLive),
    verified: item?.status === 'approved' && obj.status === 'approved',
    inspectionScore: obj.inspectionScore || 0,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
    inspection: item
      ? {
          _id: item._id,
          status: item.status,
          recommendation: item.recommendation || null,
          rejectionReason: item.rejectionReason || '',
          reinspectionReason: item.reinspectionReason || '',
          inspectionMethod: item.inspectionMethod || null,
          assignedAt: item.assignedAt || null,
          startedAt: item.startedAt || null,
          reportSubmittedAt: item.reportSubmittedAt || null,
          completedAt: item.completedAt || null,
          updatedAt: item.updatedAt,
        }
      : null,
  };
};

const attachInspections = async (listings) => {
  if (listings.length === 0) return [];

  const inspections = await Inspection.find({
    listing: { $in: listings.map((listing) => listing._id) },
  })
    .select(inspectionSelect)
    .lean();

  const byListing = new Map(
    inspections.map((inspection) => [inspection.listing.toString(), inspection])
  );

  return listings.map((listing) =>
    serializeListing(listing, byListing.get(listing._id.toString()))
  );
};

const buildStats = (listings, walletBalance) => {
  const now = Date.now();
  const counts = {
    total: listings.length,
    pending: 0,
    approved: 0,
    rejected: 0,
    live: 0,
    completed: 0,
    totalBids: 0,
  };

  listings.forEach((listing) => {
    if (listing.listingStatus === 'pending') counts.pending += 1;
    if (listing.listingStatus === 'approved') counts.approved += 1;
    if (listing.listingStatus === 'rejected') counts.rejected += 1;
    if (
      listing.listingStatus === 'approved' &&
      listing.endsAt &&
      new Date(listing.endsAt).getTime() > now
    ) {
      counts.live += 1;
    }
    if (['completed', 'sold', 'unsold'].includes(listing.listingStatus)) {
      counts.completed += 1;
    }
    counts.totalBids += listing.bidsCount;
  });

  return { ...counts, walletBalance: walletBalance || 0 };
};

// GET /api/seller/dashboard
router.get('/dashboard', requireAuth, role('seller', 'admin'), async (req, res) => {
  try {
    const listings = await Listing.find({ seller: req.user._id })
      .select(listingSelect)
      .sort({ updatedAt: -1 });

    const serialized = await attachInspections(listings);

    return res.json({
      seller: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        avatar: req.user.avatar || '',
      },
      stats: buildStats(serialized, req.user.walletBalance),
      listings: serialized.slice(0, 6),
    });
  } catch (err) {
    console.error('Seller dashboard error:', err);
    return res.status(500).json({ message: 'Failed to load seller dashboard' });
  }
});

// GET /api/seller/listings
router.get('/listings', requireAuth, role('seller', 'admin'), async (req, res) => {
  try {
    const { status = 'all', search = '' } = req.query;
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit) || 50, 100);

    const filter = { seller: req.user._id };

    if (status === 'live') {
      filter.status = 'approved';
      filter.endsAt = { $gt: new Date() };
    } else if (LISTING_STATUSES.includes(status)) {
      filter.status = status;
    }

    if (search.trim()) {
      filter.title = new RegExp(escapeRegex(search.trim()), 'i');
    }

    const [listings, total] = await Promise.all([
      Listing.find(filter)
        .select(listingSelect)
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Listing.countDocuments(filter),
    ]);

    const serialized = await attachInspections(listings);

    return res.json({
      listings: serialized,
      total,
      page,
      pages: Math.ceil(total / limit),
      stats: buildStats(serialized, req.user.walletBalance),
    });
  } catch (err) {
    console.error('Seller listings error:', err);
    return res.status(500).json({ message: 'Failed to load seller listings' });
  }
});

module.exports = router;
