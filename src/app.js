const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const config = require('./config');
const authRoutes = require('./routes/authRoutes');
const listingRoutes = require('./routes/listingRoutes');
const walletRoutes = require('./routes/walletRoutes');
const inspectorRoutes = require('./routes/inspectorRoutes');
const sellerRoutes = require('./routes/sellerRoutes');

const paymentRoutes = require('./routes/paymentRoutes');
const stripeWebhookRoutes = require('./routes/stripeWebhookRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();

app.use(helmet());

const clientUrls = (process.env.CLIENT_URL || 'http://localhost:3000,http://localhost:3001')
  .split(',')
  .map((url) => url.trim());

app.use(
  cors({
    origin: [
      'https://olx-auction-frontend.vercel.app',
      'http://localhost:3000',
      'http://localhost:3001'
    ],
    credentials: true,
  })
);
// Stripe needs the untouched request body to verify webhook signatures, so this
// route must be registered before the JSON body parser.
app.use('/api/payments/webhook', stripeWebhookRoutes);

app.use(express.json());
app.use(cookieParser());

app.use('/api/auth', authRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/inspector', inspectorRoutes);
app.use('/api/seller', sellerRoutes);

app.use('/api/payments', paymentRoutes);
app.use('/api/admin', adminRoutes);

app.get('/api/health', (req, res) =>
  res.json({
    status: 'ok',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    minWalletBalance: config.MIN_WALLET_BALANCE,
    minIncrement: config.MIN_INCREMENT,
    commissionRate: config.COMMISSION_RATE,
  })
);

module.exports = app;
