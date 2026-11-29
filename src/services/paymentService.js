const config = require('../config');
const Listing = require('../models/Listing');
const { getStripe } = require('../utils/stripe');

const isStripeConfigured = () =>
  Boolean(config.STRIPE_SECRET_KEY && config.STRIPE_SECRET_KEY.startsWith('sk_'));

const isWebhookConfigured = () => Boolean(config.STRIPE_WEBHOOK_SECRET);

// PKR is a two-decimal currency, so Stripe expects paisa.
const toMinorUnits = (amount) => Math.round(Number(amount) * 100);

/**
 * Marks a payment as completed after validating what Stripe actually charged.
 * Never trusts the browser: amounts are compared against the stored record.
 */
const markPaymentPaid = async (payment, session, eventType = '') => {
  const expectedAmount = toMinorUnits(payment.amount);
  const chargedAmount = Number(session.amount_total);
  const chargedCurrency = String(session.currency || '').toLowerCase();

  if (Number.isFinite(chargedAmount) && chargedAmount !== expectedAmount) {
    payment.status = 'failed';
    payment.failureReason = `Amount mismatch: expected ${expectedAmount}, Stripe reported ${chargedAmount}`;
    await payment.save();
    return { ok: false, reason: 'amount_mismatch' };
  }

  if (chargedCurrency && chargedCurrency !== payment.currency) {
    payment.status = 'failed';
    payment.failureReason = `Currency mismatch: expected ${payment.currency}, Stripe reported ${chargedCurrency}`;
    await payment.save();
    return { ok: false, reason: 'currency_mismatch' };
  }

  if (payment.status === 'completed') {
    return { ok: true, alreadyCompleted: true };
  }

  payment.status = 'completed';
  payment.paidAt = new Date();
  payment.stripePaymentIntentId =
    typeof session.payment_intent === 'string' ? session.payment_intent : '';
  payment.stripeEventType = eventType;
  payment.failureReason = '';
  await payment.save();

  const listingId = payment.listing?._id ? payment.listing._id : payment.listing;
  await Listing.updateOne({ _id: listingId }, { $set: { status: 'sold' } });

  return { ok: true };
};

module.exports = {
  getStripe,
  isStripeConfigured,
  isWebhookConfigured,
  toMinorUnits,
  markPaymentPaid,
};
