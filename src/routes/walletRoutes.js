const express = require('express');
const Joi = require('joi');
const requireAuth = require('../middleware/auth');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const config = require('../config');

const router = express.Router();

// Joi validation schema for simulated deposit
const depositSchema = Joi.object({
  amount: Joi.number().positive().min(100).max(10000000).required().messages({
    'number.base': 'Deposit amount must be a number',
    'number.positive': 'Deposit amount must be positive',
    'number.min': 'Minimum deposit amount is PKR 100',
    'number.max': 'Maximum single deposit amount is PKR 10,000,000',
    'any.required': 'Deposit amount is required',
  }),
  paymentMethod: Joi.string().valid('jazzcash', 'easypaisa', 'card', 'bank_transfer', 'simulated').default('simulated'),
});

/**
 * SIMULATED PAYMENT GATEWAY ADAPTER
 * This layer simulates external payment gateway confirmation (JazzCash / Easypaisa / Visa).
 * When replacing with real gateways, verify the webhook signature or callback token here.
 */
async function processGatewayDeposit(amount, paymentMethod) {
  // In a live integration, dispatch to JazzCash/Easypaisa API or verify payment intent
  return {
    success: true,
    gatewayRef: `SIM-${paymentMethod.toUpperCase()}-${Date.now()}`,
    status: 'completed',
  };
}

// GET /api/wallet - Get current wallet balance and transaction history
router.get('/', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('walletBalance');
    const transactions = await Transaction.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50);

    return res.json({
      balance: user?.walletBalance || 0,
      minRequiredBalance: config.MIN_WALLET_BALANCE,
      transactions,
    });
  } catch (err) {
    console.error('Wallet fetch error:', err);
    return res.status(500).json({ message: 'Failed to fetch wallet information' });
  }
});

// GET /api/wallet/balance - Quick balance check
router.get('/balance', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('walletBalance');
    return res.json({
      balance: user?.walletBalance || 0,
      minRequiredBalance: config.MIN_WALLET_BALANCE,
    });
  } catch (err) {
    console.error('Wallet balance fetch error:', err);
    return res.status(500).json({ message: 'Failed to fetch wallet balance' });
  }
});

// POST /api/wallet/deposit - Add funds (Simulated payment gateway)
router.post('/deposit', requireAuth, async (req, res) => {
  const { error, value } = depositSchema.validate(req.body);
  if (error) {
    return res.status(400).json({ message: error.details[0].message });
  }

  try {
    const { amount, paymentMethod } = value;

    // Simulate payment gateway processing
    const gatewayResult = await processGatewayDeposit(amount, paymentMethod);

    if (!gatewayResult.success) {
      return res.status(400).json({ message: 'Payment gateway transaction was declined' });
    }

    // Atomically increment user wallet balance
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { $inc: { walletBalance: amount } },
      { new: true }
    );

    // Record the completed deposit transaction
    const transaction = await Transaction.create({
      user: req.user._id,
      type: 'deposit',
      amount,
      status: 'completed',
      paymentMethod: paymentMethod === 'simulated' ? 'Simulated Wallet Deposit' : paymentMethod,
      description: `Deposit via ${paymentMethod.toUpperCase()} (Ref: ${gatewayResult.gatewayRef})`,
      referenceId: gatewayResult.gatewayRef,
    });

    return res.status(201).json({
      message: `Successfully deposited PKR ${amount.toLocaleString('en-PK')} to your auction wallet`,
      walletBalance: updatedUser.walletBalance,
      transaction,
    });
  } catch (err) {
    console.error('Wallet deposit error:', err);
    return res.status(500).json({ message: 'Failed to process deposit transaction' });
  }
});

module.exports = router;

