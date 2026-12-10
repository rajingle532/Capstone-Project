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
 * Verifies a JWT and loads the active user while checking tokenVersion revocation.
 */
async function verifyJwtAndLoadActiveUser(token) {
  const decoded = jwt.verify(token, JWT_SECRET);
  const user = await User.findById(decoded.id).select('-password');
  if (!user) {
    const err = new Error('User account no longer exists.');
    err.status = 401;
    throw err;
  }
  if (user.accountState === 'SUSPENDED' || user.accountState === 'DEACTIVATED') {
    const err = new Error('This account is suspended or deactivated.');
    err.status = 403;
    throw err;
  }
  const tokenVer = Number(decoded.tv ?? 0);
  const currentVer = Number(user.tokenVersion ?? 0);
  if (tokenVer !== currentVer) {
    const err = new Error('Session expired or revoked. Please sign in again.');
    err.status = 401;
    throw err;
  }
  return user;
}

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
    req.user = await verifyJwtAndLoadActiveUser(token);
    return next();
  } catch (err) {
    return res.status(err.status || 401).json({
      message: err.message || 'Invalid or expired authentication token.',
    });
  }
}

/**
 * Optional token authentication: attaches req.user if valid active token present, continues without error if absent
 */
async function optionalAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return next();
  }

  try {
    req.user = await verifyJwtAndLoadActiveUser(token);
  } catch {
    // Ignore invalid/revoked optional tokens cleanly
  }
  return next();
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

/**
 * Authorizes verified physicians (or admins) for clinical guidance & record endpoints.
 */
function requireVerifiedDoctor(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ message: 'Authentication required.' });
  }
  if (req.user.role === 'ADMIN') {
    return next();
  }
  if (req.user.role !== 'DOCTOR') {
    return res.status(403).json({ message: 'Access denied. Physician privileges required.' });
  }
  if (req.user.status !== 'VERIFIED') {
    return res.status(403).json({
      message: 'Medical credentials must be verified by an administrator before performing clinical actions.'
    });
  }
  return next();
}

module.exports = {
  authenticateToken,
  optionalAuth,
  requireRole,
  requireVerifiedDoctor,
  verifyJwtAndLoadActiveUser,
  resolveJwtSecret,
  JWT_SECRET
};
