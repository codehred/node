'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const express = require('express');
const jwt = require('jsonwebtoken');
const {
  jwtSecret,
  jwtIssuer,
  jwtAudience,
  jwtExpiresInSeconds
} = require('../config/env');
const passport = require('../config/passport');
const authenticate = require('../middleware/authenticate');
const { createRateLimiter } = require('../middleware/rateLimiter');
const { noStore } = require('../middleware/security');
const { User } = require('../models');
const { revokeToken } = require('../utils/tokenBlacklist');
const { normalizeSingleLine, isValidEmail } = require('../utils/validation');

const router = express.Router();

const signupLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Demasiados intentos de registro. Intenta de nuevo en unos minutos.'
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Demasiados intentos de inicio de sesión. Intenta de nuevo en 15 minutos.',
  keyGenerator: (req) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const rawEmail = req.body && typeof req.body.email === 'string'
      ? req.body.email.trim().toLowerCase().slice(0, 128)
      : 'anonymous';
    return `${ip}:${rawEmail}`;
  }
});

router.use(noStore);

router.post('/signup', signupLimiter, async (req, res, next) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const name = normalizeSingleLine(body.name);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body.password;

  const passwordBytes = typeof password === 'string' ? Buffer.byteLength(password, 'utf8') : 0;

  if (
    !name ||
    name.length > 120 ||
    !isValidEmail(email) ||
    typeof password !== 'string' ||
    passwordBytes < 8 ||
    passwordBytes > 72
  ) {
    return res.status(400).json({
      error: 'name (1-120 caracteres), un email válido y una contraseña de 8 a 72 bytes son requeridos'
    });
  }

  try {
    const user = await User.create({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 12)
    });

    return res.status(201).json({
      id: user.id,
      name: user.name,
      email: user.email
    });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({ error: 'Ese email ya está registrado' });
    }
    return next(error);
  }
});

router.post('/login', loginLimiter, (req, res, next) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (typeof body.email !== 'string' || typeof body.password !== 'string') {
    return res.status(400).json({ error: 'email y password son requeridos' });
  }

  return passport.authenticate('local', { session: false }, (error, user) => {
    if (error) {
      return next(error);
    }
    if (!user) {
      return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    }

    const token = jwt.sign(
      {
        sub: String(user.id),
        jti: crypto.randomUUID()
      },
      jwtSecret,
      {
        algorithm: 'HS256',
        expiresIn: jwtExpiresInSeconds,
        issuer: jwtIssuer,
        audience: jwtAudience
      }
    );

    return res.json({
      token,
      tokenType: 'Bearer',
      expiresIn: jwtExpiresInSeconds,
      user
    });
  })(req, res, next);
});

router.get('/me', authenticate, (req, res) => {
  return res.json({ user: req.user });
});

router.post('/logout', authenticate, (req, res) => {
  if (req.authInfo && req.authInfo.jti) {
    revokeToken(req.authInfo.jti, req.authInfo.exp);
  }
  return res.status(204).end();
});

router.resetRateLimiters = () => {
  signupLimiter.reset();
  loginLimiter.reset();
};

module.exports = router;
