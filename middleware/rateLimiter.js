'use strict';

function createRateLimiter({
  windowMs = 60 * 1000,
  max = 100,
  maxEntries = 10000,
  message = 'Demasiadas solicitudes. Intenta nuevamente más tarde.',
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown',
  skip = () => false
} = {}) {
  const buckets = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of buckets.entries()) {
      const valid = timestamps.filter((ts) => now - ts < windowMs);
      if (valid.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, valid);
      }
    }
  }, Math.min(windowMs, 60 * 1000));

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  function middleware(req, res, next) {
    if (skip(req)) {
      return next();
    }

    const now = Date.now();
    const key = String(keyGenerator(req) || 'unknown').slice(0, 256);
    const existing = buckets.get(key) || [];
    const recent = existing.filter((ts) => now - ts < windowMs);

    const oldestTimestamp = recent.length > 0 ? recent[0] : now;
    const resetEpochSeconds = Math.ceil((oldestTimestamp + windowMs) / 1000);
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestTimestamp + windowMs - now) / 1000));

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Reset', String(resetEpochSeconds));

    if (recent.length >= max) {
      res.setHeader('RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: message,
        retryAfter: retryAfterSeconds
      });
    }

    recent.push(now);
    if (!buckets.has(key) && buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }
    buckets.set(key, recent);

    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - recent.length)));
    return next();
  }

  middleware.reset = () => {
    buckets.clear();
  };

  return middleware;
}

module.exports = { createRateLimiter };
