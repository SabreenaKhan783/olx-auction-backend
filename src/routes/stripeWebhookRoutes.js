const express = require('express');
const Payment = require('../models/Payment');
const config = require('../config');
const {
  getStripe,
  isWebhookConfigured,
  markPaymentPaid,
} = require('../services/paymentService');

const router = express.Router();

// Mounted before express.json() so the raw body is available for signature checks.
router.post('/', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!isWebhookConfigured()) {
    return res.status(503).json({ message: 'Stripe webhook is not configured' });
  }

  const signature = req.headers['stripe-signature'];
  if (!signature) {
    return res.status(400).json({ message: 'Missing stripe-signature header' });
  }

  let event;
  try {
    event = getStripe().webhooks.constructEvent(
      req.body,
      signature,
      config.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error('Stripe webhook signature error:', err.message);
    return res.status(400).json({ message: `Webhook Error: ${err.message}` });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object;
        const paymentId = session.metadata?.paymentId;
        const payment = paymentId ? await Payment.findById(paymentId) : null;

        if (!payment) {
          return res.status(200).json({ received: true, ignored: 'unknown payment' });
        }

        const result = await markPaymentPaid(payment, session, event.type);
        if (!result.ok) {
          console.error(`Stripe webhook rejected payment ${payment._id}: ${result.reason}`);
        }
        return res.json({ received: true, status: payment.status });
      }

      case 'checkout.session.expired': {
        const session = event.data.object;
        const paymentId = session.metadata?.paymentId;
        if (paymentId) {
          await Payment.updateOne(
            { _id: paymentId, status: 'pending' },
            { $set: { status: 'cancelled', failureReason: 'Checkout session expired' } }
          );
        }
        return res.json({ received: true });
      }

      case 'checkout.session.async_payment_failed': {
        const session = event.data.object;
        const paymentId = session.metadata?.paymentId;
        if (paymentId) {
          await Payment.updateOne(
            { _id: paymentId, status: 'pending' },
            {
              $set: {
                status: 'failed',
                failureReason: 'Stripe reported the payment as failed',
              },
            }
          );
        }
        return res.json({ received: true });
      }

      default:
        return res.json({ received: true, ignored: event.type });
    }
  } catch (err) {
    console.error('Stripe webhook handling error:', err);
    // Non-2xx makes Stripe retry the event.
    return res.status(500).json({ message: 'Webhook handling failed' });
  }
});

module.exports = router;
