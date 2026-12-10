const jwt = require('jsonwebtoken');
const User = require('../models/User');

const DEFAULT_DEV_JWT_SECRET = 'bytemed_secret_key';

/**
 * Resolves the active JWT signing secret and fails fast in production if unset or left on the dev fallback.
 */
function resolveJwtSecret() {
  const secret = (process.env.JWT_SECRET || '').trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd && (!secret || secret === DEFAULT_DEV_JWT_SECRET)) {
    throw new Error(
      'CRITICAL SECURITY ERROR: Set a strong, unique JWT_SECRET in production (never use the dev fallback).'
    );
  }
  if (!secret || secret === DEFAULT_DEV_JWT_SECRET) {
    if (!resolveJwtSecret._warned && process.env.NODE_ENV !== 'test') {
      console.warn('[ByteMed Auth] Using default development JWT_SECRET. Set a strong JWT_SECRET in .env before production deployment.');
      resolveJwtSecret._warned = true;
    }
    return DEFAULT_DEV_JWT_SECRET;
  }
  return secret;
}

const JWT_SECRET = resolveJwtSecret();

/**
 * Verifies JWT token and attaches user to request
 */
async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Authentication required. No token provided.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({ message: 'User account no longer exists.' });
    }

    if (user.accountState === 'SUSPENDED') {
      return res.status(403).json({ message: 'Account is suspended.' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(403).json({ message: 'Invalid or expired authentication token.' });
  }
}

/**
 * Optional token authentication: attaches req.user if valid token present, continues without error if absent
 */
async function optionalAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');
    if (user && user.accountState !== 'SUSPENDED') {
      req.user = user;
    }
  } catch (err) {
    // Ignore invalid optional tokens
  }
  next();
}

/**
 * Authorizes specific roles (e.g., ADMIN, MODERATOR)
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required.' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ 
        message: `Access denied. Requires one of the following roles: ${allowedRoles.join(', ')}.` 
      });
    }

    next();
  };
}

module.exports = {
  authenticateToken,
  optionalAuth,
  requireRole,
  resolveJwtSecret,
  JWT_SECRET
};
