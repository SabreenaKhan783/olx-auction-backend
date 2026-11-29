const Stripe = require('stripe');
const config = require('../config');

let stripeClient = null;

// Created lazily on first use so dotenv has already populated the environment.
const getStripe = () => {
  if (!stripeClient) {
    stripeClient = new Stripe(config.STRIPE_SECRET_KEY || 'sk_test_placeholder');
  }
  return stripeClient;
};

module.exports = { getStripe };
