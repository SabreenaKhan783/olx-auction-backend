const jwt = require('jsonwebtoken');
const config = require('../config');
const User = require('../models/User');

const requireAuth = async (req, res, next) => {
  try {
    // The admin panel sends `x-panel: admin` and keeps its own `admin_token`
    // cookie so its session is not clobbered by logins on the customer site
    // (cookies are shared across ports on the same host).
    const sessionCookie =
      req.headers['x-panel'] === 'admin' ? 'admin_token' : 'token';
    const token =
      req.cookies?.[sessionCookie] ||
      (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.split(' ')[1]
        : null);

    if (!token) {
      return res.status(401).json({ message: 'Authentication required. Please log in.' });
    }

    const decoded = jwt.verify(token, config.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      return res.status(401).json({ message: 'User account not found' });
    }

    if (user.status !== 'active') {
      return res.status(403).json({
        message:
          user.status === 'pending'
            ? 'Your account is pending verification approval'
            : `Your account is ${user.status}. Access denied.`,
      });
    }

    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ message: 'Session expired. Please log in again.' });
    }
    return res.status(401).json({ message: 'Invalid authentication session' });
  }
};

module.exports = requireAuth;

