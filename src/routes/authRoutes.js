
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const User = require('../models/User');
const requireAuth = require('../middleware/auth');
const role = require('../middleware/role');
const config = require('../config');

const router = express.Router();

// ---------- Validation ----------

const registrationSchema = Joi.object({
  name: Joi.string().trim().min(2).required(),
  email: Joi.string().trim().email().lowercase().required(),
  phone: Joi.string().trim().min(10).required(),
  role: Joi.string().valid('buyer', 'seller', 'inspector', 'admin').default('buyer'),
  password: Joi.string().min(8).required(),
});

const adminRegistrationSchema = Joi.object({
  name: Joi.string().trim().min(2).required(),
  email: Joi.string().trim().email().lowercase().required(),
  phone: Joi.string().trim().min(10).required(),
  password: Joi.string().min(8).required(),
  setupKey: Joi.string().allow('', null).optional(),
});

const loginSchema = Joi.object({
  email: Joi.string().trim().email().lowercase().required(),
  password: Joi.string().required(),
});

const profileUpdateSchema = Joi.object({
  name: Joi.string().trim().min(2).required(),
  email: Joi.string().trim().email().lowercase().required(),
  phone: Joi.string().trim().min(10).required(),
});

// ---------- Cookie settings ----------

const cookieOptions = {
  httpOnly: true,
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

// Admin and customer sessions use separate cookies.
const sessionCookieName = (req) =>
  req.headers['x-panel'] === 'admin' ? 'admin_token' : 'token';

const readSessionToken = (req) =>
  req.cookies?.[sessionCookieName(req)] ||
  (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
    ? req.headers.authorization.split(' ')[1]
    : null);

// ---------- GET /api/auth/me ----------

router.get('/me', async (req, res) => {
  try {
    const token = readSessionToken(req);

    if (!token) {
      return res.status(401).json({ message: 'Authentication required. Please log in.' });
    }

    const decoded = jwt.verify(token, config.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      return res.status(401).json({ message: 'User account not found' });
    }

    return res.json({
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
    });
  } catch (err) {
    if (err.name === 'TokenExpiredError' || err.name === 'JsonWebTokenError') {
      return res.status(401).json({ message: 'Session expired. Please log in again.' });
    }

    console.error('Auth me error:', err);
    return res.status(500).json({ message: 'Could not verify session' });
  }
});

// ---------- PATCH /api/auth/me ----------

router.patch('/me', requireAuth, async (req, res) => {
  const { error, value } = profileUpdateSchema.validate(req.body, {
    abortEarly: false,
  });

  if (error) {
    return res.status(400).json({
      message: error.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const user = req.user;

    if (value.email !== user.email) {
      const existing = await User.findOne({ email: value.email });

      if (existing) {
        return res.status(409).json({
          message: 'An account with this email already exists',
        });
      }
    }

    user.name = value.name;
    user.email = value.email;
    user.phone = value.phone;

    await user.save();

    return res.json({
      message: 'Profile updated successfully',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
      },
    });
  } catch (err) {
    if (err.code === 11000 && err.keyPattern?.email) {
      return res.status(409).json({
        message: 'An account with this email already exists',
      });
    }

    console.error('Profile update error:', err);
    return res.status(500).json({ message: 'Could not update profile' });
  }
});

// ---------- POST /api/auth/logout ----------

router.post('/logout', async (req, res) => {
  try {
    res.clearCookie(sessionCookieName(req), {
      httpOnly: true,
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      secure: process.env.NODE_ENV === 'production',
    });

    return res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
    return res.status(500).json({ message: 'Could not log out' });
  }
});

// ---------- POST /api/auth/login ----------

router.post('/login', async (req, res) => {
  const { error, value } = loginSchema.validate(req.body, {
    abortEarly: false,
  });

  if (error) {
    return res.status(400).json({
      message: error.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const { email, password } = value;

    const user = await User.findOne({ email }).select('+password');

    if (!user) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    const validPassword = await bcrypt.compare(password, user.password);

    if (!validPassword) {
      return res.status(400).json({ message: 'Invalid email or password' });
    }

    if (user.status !== 'active') {
      return res.status(403).json({
        message:
          user.status === 'pending'
            ? 'Your account is pending verification approval'
            : `Your account is ${user.status}. Access denied.`,
      });
    }

    const token = jwt.sign({ id: user._id }, config.JWT_SECRET);

    res.cookie(sessionCookieName(req), token, cookieOptions);

    return res.json({
      id: user._id,
      email: user.email,
      role: user.role,
      name: user.name,
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ message: 'Could not log in' });
  }
});

// ---------- POST /api/auth/register ----------

router.post('/register', async (req, res) => {
  const { error, value } = registrationSchema.validate(req.body, {
    abortEarly: false,
  });

  if (error) {
    return res.status(400).json({
      message: error.details.map((d) => d.message).join(', '),
    });
  }

  try {
    if (value.role === 'inspector') {
      const existingOfficers = await User.countDocuments({ role: 'inspector' });

      if (existingOfficers > 0) {
        return res.status(409).json({
          message:
            'An Inspection Officer account already exists. Only one Inspection Officer is allowed on this platform.',
        });
      }
    }

    const password = await bcrypt.hash(value.password, 12);

    await User.create({
      ...value,
      password,
      walletBalance: 0,
      status: 'active',
    });

    return res.status(201).json({
      message: 'Account created successfully',
    });
  } catch (err) {
    if (err.code === 11000 && err.keyPattern?.email) {
      return res.status(409).json({
        message: 'An account with this email already exists',
      });
    }

    if (err.code === 11000 && err.keyPattern?.role) {
      return res.status(409).json({
        message:
          'An Inspection Officer account already exists. Only one Inspection Officer is allowed on this platform.',
      });
    }

    console.error('Registration error:', err);
    return res.status(500).json({
      message: 'Server error during registration',
    });
  }
});

// ---------- POST /api/auth/admin ----------

router.post('/admin', async (req, res, next) => {
  try {
    const adminCount = await User.countDocuments({ role: 'admin' });

    if (adminCount > 0) {
      return requireAuth(req, res, () => role('admin')(req, res, next));
    }

    next();
  } catch (err) {
    console.error('Admin check error:', err);
    return res.status(500).json({ message: 'Could not verify admin account' });
  }
}, async (req, res) => {
  const { error, value } = adminRegistrationSchema.validate(req.body, {
    abortEarly: false,
  });

  if (error) {
    return res.status(400).json({
      message: error.details.map((d) => d.message).join(', '),
    });
  }

  try {
    const password = await bcrypt.hash(value.password, 12);

    const admin = await User.create({
      name: value.name,
      email: value.email,
      phone: value.phone,
      role: 'admin',
      password,
      walletBalance: 0,
      status: 'active',
    });

    return res.status(201).json({
      message: 'Admin account created successfully',
      id: admin._id,
      email: admin.email,
      role: admin.role,
      name: admin.name,
    });
  } catch (err) {
    if (err.code === 11000 && err.keyPattern?.email) {
      return res.status(409).json({
        message: 'An account with this email already exists',
      });
    }

    console.error('Admin registration error:', err);
    return res.status(500).json({
      message: 'Server error during admin registration',
    });
  }
});

module.exports = router;
