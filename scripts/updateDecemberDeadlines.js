/**
 * Pushes auction deadlines (endsAt) for all active listings into December 2026,
 * spread evenly across Dec 1 – Dec 31.
 *
 * Listings that already have bids are left untouched so their timeline does
 * not change mid-auction.
 *
 * Run: npm run update:december-deadlines
 */
require('dotenv').config();
const mongoose = require('mongoose');
const Listing = require('../src/models/Listing');

const ACTIVE_STATUSES = ['approved', 'completed', 'sold', 'unsold'];

const DEC_START = new Date('2026-12-01T00:00:00.000Z');
const DEC_END = new Date('2026-12-31T23:59:59.999Z');

(async () => {
  const uri = process.env.MONGODB_URL_DIRECT || process.env.MONGODB_URL;
  if (!uri) {
    console.error('MONGODB_URL (or MONGODB_URL_DIRECT) is not set.');
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log('Connected to MongoDB');

  const listings = await Listing.find({ status: { $in: ACTIVE_STATUSES } })
    .select('_id title status currentBid bids endsAt createdAt')
    .sort({ createdAt: 1 })
    .lean();

  const withBids = listings.filter(
    (l) => (l.bids && l.bids.length > 0) || (l.currentBid || 0) > 0
  );
  const withoutBids = listings.filter(
    (l) => !(l.bids && l.bids.length > 0) && !(l.currentBid || 0)
  );

  console.log(`Total active listings: ${listings.length}`);
  console.log(`With bids (unchanged): ${withBids.length}`);
  console.log(`Without bids (will move to December): ${withoutBids.length}`);

  if (withoutBids.length === 0) {
    console.log('Nothing to update.');
    process.exit(0);
  }

  const span = DEC_END.getTime() - DEC_START.getTime();
  let updated = 0;

  for (let i = 0; i < withoutBids.length; i += 1) {
    const listing = withoutBids[i];
    const endsAt = new Date(DEC_START.getTime() + (span * i) / withoutBids.length);
    await Listing.updateOne({ _id: listing._id }, { $set: { endsAt } });
    updated += 1;
    console.log(
      `  ${listing._id} "${listing.title}" -> ${endsAt.toISOString()} (was ${listing.endsAt})`
    );
  }

  console.log(`Done. Updated ${updated} listings; ${withBids.length} bid listings kept their original deadlines.`);
  process.exit(0);
})().catch((err) => {
  console.error('Update error:', err);
  process.exit(1);
});
