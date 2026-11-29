const express = require('express');
const mongoose = require('mongoose');
const Joi = require('joi');
const requireAuth = require('../middleware/auth');
const role = require('../middleware/role');
const config = require('../config');
const Listing = require('../models/Listing');
const Payment = require('../models/Payment');
const {
  isStripeConfigured,
  toMinorUnits,
  markPaymentPaid,
} = require('../services/paymentService');
const { getStripe } = require('../utils/stripe');

const router = express.Router();

const checkoutSchema = Joi.object({
  listingId: Joi.string().trim().required().messages({
    'any.required': 'listingId is required',
  }),
});

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const listingSummary = (listing) => {
  if (!listing) return null;
  return {
    _id: listing._id,
    title: listing.title,
    category: listing.category,
    subcategory: listing.subcategory,
    city: listing.city,
    images: listing.images || [],
    startingPrice: listing.startingPrice,
    currentBid: listing.currentBid,
    endsAt: listing.endsAt,
    status: listing.status,
    verified: listing.verified,
    seller: listing.seller,
  };
};

const serializePayment = (payment) => {
  const obj = payment.toObject ? payment.toObject() : payment;
  return {
    _id: obj._id,
    status: obj.status,
    amount: obj.amount,
    currency: obj.currency,
    winningBid: obj.winningBid,
    commissionAmount: obj.commissionAmount,
    sellerPayout: obj.sellerPayout,
    stripeSessionId: obj.stripeSessionId,
    stripePaymentIntentId: obj.stripePaymentIntentId,
    paidAt: obj.paidAt,
    failureReason: obj.failureReason,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
    listing: obj.listing && obj.listing.title ? listingSummary(obj.listing) : obj.listing,
    buyer: obj.buyer,
    seller: obj.seller,
  };
};

const paymentPopulate = [
  { path: 'listing', select: 'title category subcategory city images startingPrice currentBid endsAt status verified seller' },
  { path: 'buyer', select: 'name email' },
  { path: 'seller', select: 'name email' },
];

// POST /api/payments/checkout - create a Stripe Checkout Session for a won auction
router.post('/checkout', requireAuth, async (req, res) => {
  const { error, value } = checkoutSchema.validate(req.body || {});
  if (error) {
    return res.status(400).json({ message: error.details[0].message });
  }
  if (!isValidId(value.listingId)) {
    return res.status(400).json({ message: 'Invalid listing id' });
  }

  if (!isStripeConfigured()) {
    return res.status(503).json({
      message:
        'Stripe is not configured. Add STRIPE_SECRET_KEY (test mode) to server/.env and restart the API.',
    });
  }

  try {
    const listing = await Listing.findById(value.listingId).select(
      'title description seller highestBidder currentBid startingPrice status endsAt'
    );

    if (!listing) {
      return res.status(404).json({ message: 'Auction listing not found' });
    }
    if (!listing.endsAt || new Date(listing.endsAt) > new Date()) {
      return res.status(400).json({ message: 'This auction has not ended yet' });
    }
    if (!listing.highestBidder) {
      return res.status(400).json({ message: 'This auction ended without a winning bid' });
    }
    if (listing.highestBidder.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Only the winning bidder can pay for this auction' });
    }
    if (!listing.seller) {
      return res.status(400).json({ message: 'This listing has no seller on record' });
    }
    if (listing.seller.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: 'You cannot pay for your own listing' });
    }

    // The winning amount always comes from the database, never the browser.
    const winningBid = Number(listing.currentBid);
    if (!Number.isFinite(winningBid) || winningBid <= 0) {
      return res.status(400).json({ message: 'This auction has no valid winning bid' });
    }

    const completed = await Payment.findOne({
      listing: listing._id,
      status: 'completed',
    }).populate(paymentPopulate);
    if (completed) {
      return res.status(409).json({
        message: 'This auction has already been paid for',
        payment: serializePayment(completed),
      });
    }

    // Reuse a still-open session instead of creating duplicates.
    const pending = await Payment.findOne({
      listing: listing._id,
      buyer: req.user._id,
      status: 'pending',
    });
    if (pending) {
      try {
        const existingSession = await getStripe().checkout.sessions.retrieve(
          pending.stripeSessionId
        );
        if (existingSession.status === 'open' && existingSession.url) {
          return res.json({
            url: existingSession.url,
            sessionId: existingSession.id,
            paymentId: pending._id,
            reused: true,
          });
        }
      } catch (err) {
        console.error('Stripe session reuse check failed:', err.message);
      }
      pending.status = 'cancelled';
      pending.failureReason = 'Superseded by a new checkout session';
      await pending.save();
    }

    const commissionAmount = Math.round(winningBid * config.COMMISSION_RATE);

    let payment;
    try {
      payment = await Payment.create({
        buyer: req.user._id,
        seller: listing.seller,
        listing: listing._id,
        winningBid,
        amount: winningBid,
        currency: config.STRIPE_CURRENCY,
        commissionAmount,
        sellerPayout: winningBid - commissionAmount,
        stripeSessionId: `pending_${new mongoose.Types.ObjectId()}`,
        status: 'pending',
      });
      const session = await getStripe().checkout.sessions.create({
			mode: 'payment',
			customer_email: req.user.email,
        client_reference_id: req.user._id.toString(),
        line_items: [
          {
            price_data: {
              currency: config.STRIPE_CURRENCY,
              unit_amount: toMinorUnits(winningBid),
              product_data: {
                name: listing.title.slice(0, 120),
                description: `Winning auction bid for ${listing.title}`.slice(0, 500),
              },
            },
            quantity: 1,
          },
        ],
        metadata: {
          paymentId: payment._id.toString(),
          listingId: listing._id.toString(),
          buyerId: req.user._id.toString(),
          sellerId: listing.seller.toString(),
          winningBid: String(winningBid),
        },
        success_url: `${config.CLIENT_URL}/payments/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${config.CLIENT_URL}/payments/cancel?listing_id=${listing._id}`,
      });

      payment.stripeSessionId = session.id;
      await payment.save();

      return res.status(201).json({
        url: session.url,
        sessionId: session.id,
        paymentId: payment._id,
        amount: winningBid,
        currency: config.STRIPE_CURRENCY,
      });
    } catch (stripeErr) {
      if (payment && payment._id) {
        await Payment.deleteOne({ _id: payment._id });
      }
      console.error('Stripe checkout session error:', stripeErr.message);
      return res.status(502).json({
        message: stripeErr.message || 'Could not start a Stripe checkout session',
      });
    }
  } catch (err) {
    console.error('Payment checkout error:', err);
    return res.status(500).json({ message: 'Failed to create checkout session' });
  }
});

// GET /api/payments/session/:sessionId - verify a payment after redirect
router.get('/session/:sessionId', requireAuth, async (req, res) => {
  try {
    const payment = await Payment.findOne({
      stripeSessionId: req.params.sessionId,
      buyer: req.user._id,
    }).populate(paymentPopulate);

    if (!payment) {
      return res.status(404).json({ message: 'Payment not found' });
    }

    // Idempotent: once the webhook (or a previous call) marked this completed,
    // return success without talking to Stripe again.
    if (payment.status === 'completed') {
      return res.json({ payment: serializePayment(payment) });
    }

    if (!isStripeConfigured()) {
      return res.status(503).json({
        message:
          'Stripe is not configured. Add STRIPE_SECRET_KEY (test mode) to server/.env and restart the API to complete the purchase.',
      });
    }

    const session = await getStripe().checkout.sessions.retrieve(req.params.sessionId);

    const listingId = payment.listing?._id
      ? payment.listing._id.toString()
      : String(payment.listing);
    const belongsToPayment = session.metadata?.paymentId === payment._id.toString();
    const belongsToListing = session.metadata?.listingId === listingId;
    const belongsToUser =
      session.metadata?.buyerId === req.user._id.toString() ||
      session.client_reference_id === req.user._id.toString();

    if (!belongsToPayment || !belongsToListing || !belongsToUser) {
      return res.status(409).json({
        message: 'This payment session does not belong to this purchase',
      });
    }

    if (session.payment_status === 'paid') {
      const result = await markPaymentPaid(payment, session, 'checkout.session.completed');
      if (!result.ok) {
        return res.status(409).json({
          message:
            result.reason === 'amount_mismatch'
              ? 'The amount charged does not match this purchase'
              : 'The currency charged does not match this purchase',
        });
      }
      await payment.populate(paymentPopulate);
    }

    return res.json({ payment: serializePayment(payment) });
  } catch (err) {
    console.error('Payment session verification error:', err);
    return res.status(500).json({ message: 'Failed to verify payment session' });
  }
});

// GET /api/payments/purchases - buyer dashboard: won auctions and payment status
router.get('/purchases', requireAuth, async (req, res) => {
  try {
    const listings = await Listing.find({
      highestBidder: req.user._id,
      endsAt: { $lte: new Date() },
    })
      .select(
        'title category subcategory city images startingPrice currentBid endsAt status verified seller'
      )
      .populate('seller', 'name email')
      .sort({ endsAt: -1 })
      .lean();

    const payments = await Payment.find({
      buyer: req.user._id,
      listing: { $in: listings.map((listing) => listing._id) },
    })
      .populate([{ path: 'listing', select: 'title category city images' }])
      .lean();

    const byListing = new Map(
      payments.map((payment) => [payment.listing?._id?.toString() || payment.listing?.toString(), payment])
    );

    const purchases = listings.map((listing) => {
      const payment = byListing.get(listing._id.toString());
      return {
        listing: listingSummary(listing),
        payment: payment ? serializePayment(payment) : null,
      };
    });

    res.json({
      purchases,
      summary: {
        won: purchases.length,
        paid: purchases.filter((row) => row.payment?.status === 'completed').length,
        amountDue: purchases
          .filter((row) => row.payment?.status !== 'completed')
          .reduce((total, row) => total + (row.listing.currentBid || 0), 0),
      },
    });
  } catch (err) {
    console.error('Buyer purchases error:', err);
    res.status(500).json({ message: 'Failed to fetch purchases' });
  }
});

// GET /api/payments/seller - seller dashboard: payments received
router.get('/seller', requireAuth, role('seller', 'admin'), async (req, res) => {
  try {
    const payments = await Payment.find({ seller: req.user._id })
      .populate(paymentPopulate)
      .sort({ createdAt: -1 })
      .lean();

    const completed = payments.filter((payment) => payment.status === 'completed');

    res.json({
      payments: payments.map(serializePayment),
      summary: {
        completedCount: completed.length,
        grossSales: completed.reduce((total, payment) => total + payment.amount, 0),
        commissionPaid: completed.reduce((total, payment) => total + payment.commissionAmount, 0),
        netPayout: completed.reduce((total, payment) => total + payment.sellerPayout, 0),
        pendingCount: payments.filter((payment) => payment.status === 'pending').length,
      },
    });
  } catch (err) {
    console.error('Seller payments error:', err);
    res.status(500).json({ message: 'Failed to fetch seller payments' });
  }
});

// GET /api/payments/admin - admin view of all payments
router.get('/admin', requireAuth, role('admin'), async (req, res) => {
  try {
    const payments = await Payment.find({})
      .populate([
        { path: 'listing', select: 'title category subcategory city images startingPrice currentBid endsAt status verified seller' },
        { path: 'buyer', select: 'name email phone' },
        { path: 'seller', select: 'name email phone' },
      ])
      .sort({ createdAt: -1 })
      .lean();

    const completed = payments.filter((p) => p.status === 'completed');

    res.json({
      payments: payments.map(serializePayment),
      summary: {
        totalTransactions: payments.length,
        completedCount: completed.length,
        pendingCount: payments.filter((p) => p.status === 'pending').length,
        failedCount: payments.filter((p) => p.status === 'failed').length,
        grossCollected: completed.reduce((total, p) => total + (p.amount || 0), 0),
        commissionEarned: completed.reduce((total, p) => total + (p.commissionAmount || 0), 0),
        sellerPayouts: completed.reduce((total, p) => total + (p.sellerPayout || 0), 0),
      },
    });
  } catch (err) {
    console.error('Admin payments fetch error:', err);
    res.status(500).json({ message: 'Failed to fetch admin payments' });
  }
});

module.exports = router;
