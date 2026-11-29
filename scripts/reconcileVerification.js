require('dotenv').config();
const dns = require('dns');

try {
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
} catch (e) {
  console.warn('Could not set custom DNS servers:', e.message);
}

const mongoose = require('mongoose');
const Listing = require('../src/models/Listing');
const Inspection = require('../src/models/Inspection');

const VERIFICATION_KEYS = [
  'productDetails',
  'description',
  'images',
  'specifications',
  'condition',
  'authenticity',
  'sellerInformation',
];

const scoreFor = (results = {}) => {
  const passed = VERIFICATION_KEYS.filter((key) => results[key]).length;
  return Math.round((passed / VERIFICATION_KEYS.length) * 100);
};

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URL);
    console.log('Connected to MongoDB for verification reconciliation');

    const approvedInspections = await Inspection.find({ status: 'approved' }).select(
      'listing verificationResults'
    );
    const approvedByListing = new Map(
      approvedInspections.map((inspection) => [
        inspection.listing.toString(),
        inspection,
      ])
    );

    const listings = await Listing.find({}).select(
      'title status verified inspectionScore inspectionDetails isSample'
    );

    let verifiedCount = 0;
    let clearedCount = 0;

    for (const listing of listings) {
      if (listing.isSample) {
        // Sample products are intentionally pre-verified and do not use inspections.
        if (!listing.verified) listing.verified = true;
        if (!listing.inspectionScore) listing.inspectionScore = 100;
        await listing.save();
        verifiedCount += 1;
        continue;
      }

      const inspection = approvedByListing.get(listing._id.toString());

      if (inspection) {
        listing.verified = true;
        listing.inspectionScore = scoreFor(inspection.verificationResults);
        verifiedCount += 1;
      } else {
        listing.verified = false;
        listing.inspectionScore = 0;
        listing.inspectionDetails = {
          engineTransmission: 0,
          bodyFrame: 0,
          brakesSuspension: 0,
          interiorElectrical: 0,
          legalDocumentation: 'Inspection pending',
        };
        clearedCount += 1;
      }

      await listing.save();
    }

    console.log(
      `Verification reconciliation complete: ${verifiedCount} verified from approved inspections, ${clearedCount} unverified.`
    );
    process.exit(0);
  } catch (err) {
    console.error('Verification reconciliation error:', err.message);
    process.exit(1);
  }
})();
