const mongoose = require('mongoose');

const bidModelSchema = new mongoose.Schema(
  {
    listing: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      index: true,
    },
    bidder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    bidderName: {
      type: String,
      default: 'Verified Bidder',
    },
    anonymizedName: {
      type: String,
      default: 'Bidder #***',
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { timestamps: true }
);

bidModelSchema.index({ listing: 1, createdAt: -1 });
bidModelSchema.index({ bidder: 1, createdAt: -1 });

module.exports = mongoose.model('Bid', bidModelSchema);

