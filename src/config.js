require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 5000,
  JWT_SECRET: process.env.JWT_SECRET || 'olx_auction_super_secure_jwt_secret_key_2026_xyz987',
  MIN_WALLET_BALANCE: Number(process.env.MIN_WALLET_BALANCE) || 10000,
  MIN_INCREMENT: Number(process.env.MIN_INCREMENT) || 1000,
  COMMISSION_RATE: Number(process.env.COMMISSION_RATE) || 0.05,
  CLIENT_URL: (process.env.CLIENT_URL || 'http://localhost:3000')
    .split(',')[0]
    .trim(),
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || '',
  STRIPE_PUBLISHABLE_KEY: process.env.STRIPE_PUBLISHABLE_KEY || '',
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET || '',
  STRIPE_CURRENCY: (process.env.STRIPE_CURRENCY || 'pkr').toLowerCase(),
};

