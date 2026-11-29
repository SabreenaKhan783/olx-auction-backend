/**
 * Seeds demo activity on top of the showcase listings: bidder accounts,
 * bids (embedded on listings + Bid audit docs), wallet transactions, and
 * completed payments for a couple of "sold" listings.
 *
 * Run: node scripts/seedDemoData.js
 * Safe to re-run: it removes previously seeded demo bids/transactions/payments first.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const User = require('../src/models/User');
const Listing = require('../src/models/Listing');
const Bid = require('../src/models/Bid');
const Transaction = require('../src/models/Transaction');
const Payment = require('../src/models/Payment');

const BIDDER_PASSWORD = 'Bidder123456';
const COMMISSION_RATE = 0.05;

const biddersSeed = [
  { name: 'Ahmed Raza', email: 'ahmed.raza@example.com', phone: '03001234567', walletBalance: 150000 },
  { name: 'Fatima Khan', email: 'fatima.khan@example.com', phone: '03007654321', walletBalance: 250000 },
  { name: 'Bilal Ahmed', email: 'bilal.ahmed@example.com', phone: '03219876543', walletBalance: 80000 },
  { name: 'Ayesha Malik', email: 'ayesha.malik@example.com', phone: '03445566778', walletBalance: 300000 },
  { name: 'Usman Tariq', email: 'usman.tariq@example.com', phone: '03334445566', walletBalance: 120000 },
];

const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pick = (arr) => arr[rand(0, arr.length - 1)];

(async () => {
  if (!process.env.MONGODB_URL) {
    console.error('MONGODB_URL is not set.');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URL);
  console.log('Connected to MongoDB');

  const listings = await Listing.find({ showcase: true }).sort({ createdAt: 1 });
  if (listings.length === 0) {
    console.error('No showcase listings found. Run `npm run seed:showcase` first.');
    process.exit(1);
  }

  // --- Users: bidders + admin + inspector (if missing) ---
  const passwordHash = await bcrypt.hash(BIDDER_PASSWORD, 12);
  const bidders = [];
  for (const b of biddersSeed) {
    let user = await User.findOne({ email: b.email });
    if (!user) {
      user = await User.create({ ...b, role: 'buyer', status: 'active', password: passwordHash });
      console.log(`Created bidder: ${b.email}`);
    }
    bidders.push(user);
  }

  for (const staff of [
    { name: 'Platform Admin', email: 'admin@olxauction.com', phone: '03000000000', role: 'admin' },
    { name: 'Inspection Officer', email: 'inspector@olxauction.com', phone: '03000000001', role: 'inspector' },
  ]) {
    const exists = await User.findOne({ $or: [{ email: staff.email }, { role: staff.role }] });
    if (!exists) {
      await User.create({ ...staff, status: 'active', walletBalance: 0, password: passwordHash });
      console.log(`Created ${staff.role}: ${staff.email}`);
    }
  }

  const seller = listings[0].seller;

  // --- Clean previous demo activity on showcase listings ---
  const listingIds = listings.map((l) => l._id);
  await Bid.deleteMany({ listing: { $in: listingIds } });
  await Payment.deleteMany({ listing: { $in: listingIds } });
  await Transaction.deleteMany({ description: /seed demo/i });
  await Listing.updateMany(
    { _id: { $in: listingIds } },
    { $set: { bids: [], currentBid: 0, highestBidder: null }, $unset: { soldAt: 1 } }
  );

  // --- Bids ---
  let bidCount = 0;
  const soldListings = listings.slice(0, 2); // first two get completed sales
  const activeListings = listings.slice(2);

  const placeBids = async (listing, numBids) => {
    let amount = listing.startingPrice;
    const usedBidders = new Set();
    for (let i = 0; i < numBids; i++) {
      let bidder = pick(bidders);
      let guard = 0;
      while (usedBidders.has(bidder._id.toString()) && guard++ < 10) bidder = pick(bidders);
      usedBidders.add(bidder._id.toString());

      if (i === 0) amount = listing.startingPrice;
      else amount += rand(1, 8) * 1000; // MIN_INCREMENT is 1000

      // Stagger bid times over the past few days
      const createdAt = new Date(Date.now() - rand(1, 72) * 60 * 60 * 1000 - i * 60 * 1000);
      const code = rand(10, 99);
      const anonymizedName = `Bidder #***${code}`;

      await Bid.create({
        listing: listing._id,
        bidder: bidder._id,
        bidderName: bidder.name,
        anonymizedName,
        amount,
        createdAt,
      });
      listing.bids.push({ bidder: bidder._id, bidderName: bidder.name, anonymizedName, amount, createdAt });
      listing.currentBid = amount;
      listing.highestBidder = bidder._id;
      bidCount++;
    }
    await listing.save();
    return listing;
  };

  for (const listing of activeListings) {
    await placeBids(listing, rand(3, 6));
  }

  // --- Sold listings: bids + completed payment ---
  const soldResults = [];
  for (const listing of soldListings) {
    await placeBids(listing, rand(4, 7));
    const winner = await User.findById(listing.highestBidder);
    const winningBid = listing.currentBid;
    const commissionAmount = Math.round(winningBid * COMMISSION_RATE);
    const sellerPayout = winningBid - commissionAmount;

    listing.status = 'sold';
    listing.endsAt = new Date(Date.now() - rand(1, 48) * 60 * 60 * 1000);
    await listing.save();

    await Payment.create({
      buyer: winner._id,
      seller,
      listing: listing._id,
      winningBid,
      amount: winningBid,
      currency: 'pkr',
      commissionAmount,
      sellerPayout,
      stripeSessionId: `cs_test_seed_${listing._id}`,
      stripePaymentIntentId: `pi_seed_${listing._id}`,
      stripeEventType: 'checkout.session.completed',
      status: 'completed',
      paidAt: listing.endsAt,
    });
    soldResults.push({ listing, winner, winningBid, commissionAmount, sellerPayout });
  }

  // --- Transactions ---
  let txnCount = 0;
  const addTxn = (user, type, amount, description, status = 'completed') =>
    Transaction.create({
      user: user._id,
      type,
      amount,
      status,
      description: `seed demo: ${description}`,
      paymentMethod: 'Simulated Wallet Transfer',
    }).then(() => txnCount++);

  // Wallet deposits for every bidder
  for (const b of bidders) {
    await addTxn(b, 'deposit', b.walletBalance, `Wallet top-up for bidding balance`);
  }

  // Hold transactions for the highest bids on active listings
  for (const listing of activeListings) {
    if (!listing.highestBidder) continue;
    const winner = await User.findById(listing.highestBidder);
    await addTxn(winner, 'hold', listing.currentBid, `Bid hold on "${listing.title}"`);
  }

  // Sale-related transactions for the sold listings
  for (const { listing, winner, winningBid, commissionAmount, sellerPayout } of soldResults) {
    await addTxn(winner, 'hold', winningBid, `Winning bid hold on "${listing.title}"`);
    await addTxn(winner, 'release', winningBid, `Bid hold released after payment on "${listing.title}"`);
    const sellerUser = await User.findById(seller);
    await addTxn(sellerUser, 'release', sellerPayout, `Payout for sold listing "${listing.title}"`);
    await addTxn(sellerUser, 'commission', commissionAmount, `Platform commission on "${listing.title}"`);
  }

  console.log(`Done: ${bidCount} bids, ${soldResults.length} completed sales, ${txnCount} transactions.`);
  process.exit(0);
})().catch((err) => {
  console.error('Demo seeding error:', err);
  process.exit(1);
});
