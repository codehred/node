'use strict';

const { corsOrigins, isProd } = require('../config/env');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const DANGEROUS_CONTROL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;
const MAX_OBJECT_DEPTH = 8;

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('Content-Security-Policy', CSP_DIRECTIVES);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  if (isProd || req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }

  return next();
}

function isSameOrigin(req, originHeader) {
  const host = req.headers.host;
  if (!host) {
    return false;
  }
  const proto = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  return originHeader === `${proto}://${host}`;
}

function corsMiddleware(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) {
    return next();
  }

  res.setHeader('Vary', 'Origin');
  const allowed = isSameOrigin(req, origin) || corsOrigins.includes(origin);

  if (!allowed) {
    if (req.method === 'OPTIONS' || req.path.startsWith('/api')) {
      return res.status(403).json({ error: 'Origen CORS no permitido' });
    }
    return next();
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '600');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  return next();
}

function enforceJsonContentType(req, res, next) {
  if (!['POST', 'PATCH', 'PUT'].includes(req.method)) {
    return next();
  }

  const contentLength = Number(req.headers['content-length'] || 0);
  const hasTransferEncoding = Boolean(req.headers['transfer-encoding']);
  if (contentLength === 0 && !hasTransferEncoding) {
    return next();
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('application/json') && !contentType.includes('+json')) {
    return res.status(415).json({
      error: 'Content-Type debe ser application/json'
    });
  }

  return next();
}

function inspectPayload(value, depth = 0) {
  if (depth > MAX_OBJECT_DEPTH) {
    return 'Estructura JSON demasiado profunda';
  }

  if (typeof value === 'string') {
    if (DANGEROUS_CONTROL_CHARS.test(value)) {
      return 'El texto contiene caracteres de control no permitidos';
    }
    return null;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const issue = inspectPayload(value[i], depth + 1);
      if (issue) {
        return issue;
      }
    }
    return null;
  }

  if (value !== null && typeof value === 'object') {
    if (Object.getOwnPropertySymbols(value).length > 0) {
      return 'Payload inválido';
    }

    for (const key of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(key) || DANGEROUS_CONTROL_CHARS.test(key)) {
        return 'Clave no permitida detectada en la solicitud';
      }
      const issue = inspectPayload(value[key], depth + 1);
      if (issue) {
        return issue;
      }
    }
  }

  return null;
}

function sanitizeRequest(req, res, next) {
  const issue =
    inspectPayload(req.params) ||
    inspectPayload(req.query) ||
    inspectPayload(req.body);

  if (issue) {
    return res.status(400).json({ error: issue });
  }

  return next();
}

function noStore(req, res, next) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  return next();
}

module.exports = {
  securityHeaders,
  corsMiddleware,
  enforceJsonContentType,
  sanitizeRequest,
  noStore
};
