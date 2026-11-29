const mongoose = require('mongoose');

const bidSchema = new mongoose.Schema({
  bidder: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  bidderName: { type: String, default: 'Verified Bidder' },
  anonymizedName: { type: String, default: 'Bidder #***' },
  amount: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now },
});

const listingSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: ['vehicles', 'properties', 'products'],
      required: true,
      index: true,
    },
    subcategory: { type: String, required: true, trim: true },
    condition: { type: String, enum: ['new', 'used'], default: 'used' },
    city: { type: String, required: true, trim: true },
    images: { type: [String], default: [] },
    startingPrice: { type: Number, required: true, min: 0 },
    currentBid: { type: Number, default: 0 },
    highestBidder: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    bids: [bidSchema],
    endsAt: { type: Date, required: true, index: true },
    auctionDurationDays: { type: Number, default: 5, min: 1, max: 30 },
    verified: { type: Boolean, default: false }, // set only by an approved inspector report
    inspectionScore: { type: Number, default: 0 }, // derived from the approved inspection checklist
    inspectionDetails: {
      engineTransmission: { type: Number, default: 0 },
      bodyFrame: { type: Number, default: 0 },
      brakesSuspension: { type: Number, default: 0 },
      interiorElectrical: { type: Number, default: 0 },
      legalDocumentation: { type: String, default: 'Inspection pending' },
    },
    featured: { type: Boolean, default: false },
    showcase: { type: Boolean, default: false, index: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'archived', 'completed', 'sold', 'unsold'],
      default: 'pending',
      index: true,
    },
  },
  { timestamps: true }
);

listingSchema.index({ category: 1, status: 1, createdAt: -1 });
listingSchema.index({ endsAt: 1, status: 1 });

module.exports = mongoose.model('Listing', listingSchema);
