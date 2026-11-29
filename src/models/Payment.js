const mongoose = require('mongoose');

// In this app a Listing is both the product record and its auction, so the
// listing id below is the product id and the auction id for the payment.
const paymentSchema = new mongoose.Schema(
  {
    buyer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    listing: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Listing',
      required: true,
      index: true,
    },
    winningBid: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'pkr', lowercase: true, trim: true },
    commissionAmount: { type: Number, default: 0, min: 0 },
    sellerPayout: { type: Number, default: 0, min: 0 },
    stripeSessionId: { type: String, required: true, unique: true, index: true },
    stripePaymentIntentId: { type: String, default: '' },
    stripeEventType: { type: String, default: '' },
    status: {
      type: String,
      enum: ['pending', 'completed', 'cancelled', 'failed'],
      default: 'pending',
      index: true,
    },
    paidAt: { type: Date, default: null },
    failureReason: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

paymentSchema.index({ buyer: 1, createdAt: -1 });
paymentSchema.index({ seller: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: -1 });
// A listing can only ever have one successful payment.
paymentSchema.index(
  { listing: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'completed' },
    name: 'one_completed_payment_per_listing',
  }
);

module.exports = mongoose.model('Payment', paymentSchema);
