const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: ['buyer', 'seller', 'inspector', 'admin'],
      default: 'buyer',
      required: true,
    },
    status: {
      type: String,
      enum: ['active', 'pending', 'rejected', 'suspended'],
      default: 'active',
      required: true,
    },
    walletBalance: {
      type: Number,
      default: 0,
      min: 0,
    },
    avatar: { type: String, default: '', trim: true, maxlength: 500 },
    password: { type: String, required: true, select: false },
  },
  { timestamps: true }
);

// The platform has exactly one inspection officer account.
userSchema.index(
  { role: 1 },
  {
    unique: true,
    partialFilterExpression: { role: 'inspector' },
    name: 'single_inspection_officer',
  }
);

module.exports = mongoose.model('User', userSchema);
