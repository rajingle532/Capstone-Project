/**
 * Security headers and sliding-window rate limiter middleware for ByteMed API.
 */

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  next();
}

function createRateLimiter({ windowMs = 60000, max = 100, message = 'Too many requests, please try again shortly.' } = {}) {
  const buckets = new Map();

  // Periodic sweep to keep memory bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now >= entry.resetAt) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs, 60000));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    const clientIp =
      req.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      req.ip ||
      'unknown';

    const now = Date.now();
    const existing = buckets.get(clientIp);
    if (!existing || now >= existing.resetAt) {
      buckets.set(clientIp, { count: 1, resetAt: now + windowMs });
      return next();
    }

    existing.count += 1;
    if (existing.count > max) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        message,
        retryAfterSeconds: retrySec,
      });
    }
    return next();
  };
}

module.exports = {
  securityHeaders,
  createRateLimiter,
};
