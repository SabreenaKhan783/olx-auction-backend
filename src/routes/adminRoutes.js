const express = require('express');
const mongoose = require('mongoose');
const Joi = require('joi');
const requireAuth = require('../middleware/auth');
const role = require('../middleware/role');
const User = require('../models/User');
const Listing = require('../models/Listing');
const Inspection = require('../models/Inspection');
const Bid = require('../models/Bid');
const Payment = require('../models/Payment');

const router = express.Router();

const ACTIVE_INSPECTION_STATUSES = ['assigned', 'in_progress', 'requires_reinspection'];
const LOCKED_STATUSES = ['in_progress', 'approved'];

const assignSchema = Joi.object({
  inspectorId: Joi.string().trim().required(),
});

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const paginationSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

router.use(requireAuth);
router.use(role('admin'));

// ---------- Helpers ----------

// ---------- GET /api/admin/stats ----------
router.get('/stats', async (req, res) => {
  try {
    const now = new Date();
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

    const [
      listingCounts,
      unassignedCount,
      totalBids,
      highestBidDoc,
      paymentAgg,
      bidsPerDayAgg,
      commissionPerDayAgg,
    ] = await Promise.all([
      Listing.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Inspection.countDocuments({
        inspector: null,
        status: { $in: ['pending', 'assigned'] },
      }),
      Bid.countDocuments(),
      Bid.findOne().sort({ amount: -1 }).select('amount').lean(),
      Payment.aggregate([
        {
          $group: {
            _id: null,
            totalPaid: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, '$amount', 0] } },
            completedCount: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            totalCommission: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, '$commissionAmount', 0] } },
            totalSellerPayout: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, '$sellerPayout', 0] } },
            mismatchCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'completed'] },
                      {
                        $gt: [
                          {
                            $abs: {
                              $subtract: [
                                { $add: ['$commissionAmount', '$sellerPayout'] },
                                '$amount',
                              ],
                            },
                          },
                          0.01,
                        ],
                      },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      Bid.aggregate([
        {
          $match: {
            createdAt: { $gte: fourteenDaysAgo },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Payment.aggregate([
        {
          $match: {
            status: 'completed',
            paidAt: { $gte: fourteenDaysAgo },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt' } },
            amount: { $sum: '$commissionAmount' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const listingStats = { pending: 0, approved: 0, sold: 0, unsold: 0, rejected: 0, completed: 0 };
    listingCounts.forEach((row) => {
      if (row._id in listingStats) listingStats[row._id] = row.count;
    });

    const payAgg = paymentAgg[0] || {
      totalPaid: 0,
      completedCount: 0,
      totalCommission: 0,
      totalSellerPayout: 0,
      mismatchCount: 0,
    };

    res.json({
      listings: listingStats,
      unassignedCount,
      bids: { total: totalBids },
      payments: {
        totalPaid: payAgg.totalPaid,
        completedCount: payAgg.completedCount,
        totalCommission: payAgg.totalCommission,
        totalSellerPayout: payAgg.totalSellerPayout,
        mismatchCount: payAgg.mismatchCount,
      },
      trends: {
        bidsPerDay: bidsPerDayAgg.map((b) => ({ date: b._id, count: b.count })),
        commissionPerDay: commissionPerDayAgg.map((c) => ({ date: c._id, amount: c.amount })),
      },
      summary: {
        highestBid: highestBidDoc?.amount || 0,
      },
    });
  } catch (err) {
    console.error('Admin stats error:', err);
    res.status(500).json({ message: 'Failed to load admin stats' });
  }
});

// ---------- GET /api/admin/bids ----------
router.get('/bids', async (req, res) => {
  try {
    const bids = await Bid.find()
      .populate('bidder', 'name email phone role')
      .populate({
        path: 'listing',
        select: 'title category city status currentBid startingPrice endsAt',
      })
      .sort({ createdAt: -1 })
      .lean();

    const uniqueBidders = new Set();
    const auctionsWithBids = new Set();
    let highestBid = 0;

    bids.forEach((b) => {
      if (b.bidder?._id) uniqueBidders.add(b.bidder._id.toString());
      else if (b.bidderName) uniqueBidders.add(b.bidderName);
      if (b.listing?._id) auctionsWithBids.add(b.listing._id.toString());
      if (b.amount > highestBid) highestBid = b.amount;
    });

    res.json({
      bids,
      summary: {
        totalBids: bids.length,
        uniqueBidders: uniqueBidders.size,
        auctionsWithBids: auctionsWithBids.size,
        highestBid,
      },
    });
  } catch (err) {
    console.error('Admin bids fetch error:', err);
    res.status(500).json({ message: 'Failed to load bids' });
  }
});

// ---------- GET /api/admin/listings/:listingId/bids ----------
router.get('/listings/:listingId/bids', async (req, res) => {
  try {
    const { listingId } = req.params;
    if (!isValidId(listingId)) {
      return res.status(400).json({ message: 'Invalid listing id' });
    }

    const listing = await Listing.findById(listingId)
      .select('title category subcategory city status currentBid startingPrice endsAt highestBidder')
      .lean();

    if (!listing) {
      return res.status(404).json({ message: 'Listing not found' });
    }

    const bids = await Bid.find({ listing: listingId })
      .populate('bidder', 'name email phone')
      .sort({ createdAt: 1 })
      .lean();

    let winner = null;
    if (listing.highestBidder) {
      const winnerUser = await User.findById(listing.highestBidder)
        .select('name email')
        .lean();
      winner = winnerUser;
    }

    res.json({
      listing,
      bids,
      winner,
    });
  } catch (err) {
    console.error('Admin listing bids error:', err);
    res.status(500).json({ message: 'Failed to load bids for this listing' });
  }
});

// ---------- GET /api/admin/inspectors ----------
router.get('/inspectors', async (req, res) => {
  try {
    const inspectors = await User.find({ role: 'inspector' })
      .select('name email phone status avatar createdAt')
      .lean();

    // Count active inspections per inspector
    const activeCounts = await Inspection.aggregate([
      {
        $match: {
          inspector: { $in: inspectors.map((i) => i._id) },
          status: { $in: ACTIVE_INSPECTION_STATUSES },
        },
      },
      { $group: { _id: '$inspector', count: { $sum: 1 } } },
    ]);

    const countMap = new Map(activeCounts.map((c) => [c._id.toString(), c.count]));

    const enriched = inspectors.map((inspector) => ({
      ...inspector,
      activeInspections: countMap.get(inspector._id.toString()) || 0,
    }));

    res.json({ inspectors: enriched });
  } catch (err) {
    console.error('Admin inspectors fetch error:', err);
    res.status(500).json({ message: 'Failed to load inspectors' });
  }
});

// ---------- GET /api/admin/assignments ----------
router.get('/assignments', async (req, res) => {
  try {
    const listings = await Listing.find()
      .select('title category city status verified seller createdAt')
      .populate('seller', 'name email')
      .sort({ createdAt: -1 })
      .lean();

    const listingIds = listings.map((l) => l._id);

    const inspections = await Inspection.find({ listing: { $in: listingIds } })
      .select('listing status inspector assignedAt startedAt completedAt')
      .populate('inspector', 'name email')
      .lean();

    const inspByListing = new Map(
      inspections.map((i) => [i.listing.toString(), i])
    );

    const assignments = listings.map((listing) => ({
      listing,
      inspection: inspByListing.get(listing._id.toString()) || null,
    }));

    res.json({ assignments });
  } catch (err) {
    console.error('Admin assignments fetch error:', err);
    res.status(500).json({ message: 'Failed to load assignments' });
  }
});

// ---------- PATCH /api/admin/listings/:listingId/inspection ----------
router.patch('/listings/:listingId/inspection', async (req, res) => {
  const { error, value } = assignSchema.validate(req.body);
  if (error) {
    return res.status(400).json({ message: error.details[0].message });
  }

  const { listingId } = req.params;
  const { inspectorId } = value;

  if (!isValidId(listingId)) {
    return res.status(400).json({ message: 'Invalid listing id' });
  }
  if (!isValidId(inspectorId)) {
    return res.status(400).json({ message: 'Invalid inspector id' });
  }

  try {
    const listing = await Listing.findById(listingId);
    if (!listing) {
      return res.status(404).json({ message: 'Listing not found' });
    }

    const inspector = await User.findById(inspectorId);
    if (!inspector || inspector.role !== 'inspector') {
      return res.status(400).json({ message: 'Selected user is not an Inspection Officer' });
    }
    if (inspector.status !== 'active') {
      return res.status(400).json({ message: 'The selected Inspection Officer is not active' });
    }

    // Check if there's already an active inspection that is locked
    const existingInspection = await Inspection.findOne({ listing: listing._id });
    if (existingInspection && LOCKED_STATUSES.includes(existingInspection.status)) {
      return res.status(400).json({
        message: `This listing's inspection is '${existingInspection.status}' and cannot be reassigned`,
      });
    }

    const now = new Date();

    if (existingInspection) {
      existingInspection.inspector = inspector._id;
      existingInspection.status = 'assigned';
      existingInspection.assignedAt = now;
      existingInspection.startedAt = null;
      existingInspection.completedAt = null;
      existingInspection.rejectionReason = '';
      existingInspection.reinspectionReason = '';
      existingInspection.statusHistory.push({
        status: 'assigned',
        note: `Reassigned to ${inspector.name} by admin`,
        changedBy: req.user._id,
        changedAt: now,
      });
      await existingInspection.save();
    } else {
      await Inspection.create({
        listing: listing._id,
        seller: listing.seller,
        inspector: inspector._id,
        status: 'assigned',
        assignedAt: now,
        statusHistory: [
          {
            status: 'assigned',
            note: `Assigned to ${inspector.name} by admin`,
            changedBy: req.user._id,
            changedAt: now,
          },
        ],
      });
    }

    res.json({
      message: `Inspection Officer assigned to "${listing.title}" successfully`,
    });
  } catch (err) {
    console.error('Admin assign inspection error:', err);
    res.status(500).json({ message: 'Failed to assign inspector' });
  }
});

// ---------- GET /api/admin/winners ----------
router.get('/winners', async (req, res) => {
  try {
    const { error, value } = paginationSchema.validate(req.query);
    if (error) {
      return res.status(400).json({ message: error.details[0].message });
    }

    const { page, limit } = value;

    // Find listings that have ended (sold, unsold, or completed)
    const filter = {
      status: { $in: ['sold', 'unsold', 'completed'] },
    };

    const [listings, total] = await Promise.all([
      Listing.find(filter)
        .select('title category city status currentBid startingPrice endsAt highestBidder')
        .sort({ endsAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Listing.countDocuments(filter),
    ]);

    const listingIds = listings.map((l) => l._id);
    const highestBidderIds = listings
      .map((l) => l.highestBidder)
      .filter(Boolean);

    // Fetch payments for these listings
    const payments = await Payment.find({
      listing: { $in: listingIds },
      status: 'completed',
    }).lean();

    const paymentByListing = new Map(
      payments.map((p) => [p.listing.toString(), p])
    );

    // Fetch winner users
    const winnerUsers = await User.find({ _id: { $in: highestBidderIds } })
      .select('name email')
      .lean();

    const userMap = new Map(winnerUsers.map((u) => [u._id.toString(), u]));

    // Count bids per listing from Bid model
    const bidCounts = await Bid.aggregate([
      { $match: { listing: { $in: listingIds } } },
      { $group: { _id: '$listing', count: { $sum: 1 } } },
    ]);

    const bidCountMap = new Map(bidCounts.map((b) => [b._id.toString(), b.count]));

    const winners = listings.map((listing) => {
      const payment = paymentByListing.get(listing._id.toString());
      const winnerUser = listing.highestBidder
        ? userMap.get(listing.highestBidder.toString())
        : null;

      return {
        listing: {
          _id: listing._id,
          title: listing.title,
          category: listing.category,
          city: listing.city,
          status: listing.status,
        },
        winner: winnerUser || null,
        winningBid: listing.currentBid || 0,
        bidCount: bidCountMap.get(listing._id.toString()) || 0,
        endsAt: listing.endsAt,
        paymentStatus: payment ? 'paid' : 'unpaid',
      };
    });

    res.json({
      winners,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    console.error('Admin winners fetch error:', err);
    res.status(500).json({ message: 'Failed to load winners' });
  }
});

module.exports = router;
