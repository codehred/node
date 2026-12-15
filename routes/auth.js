'use strict';

const bcrypt = require('bcryptjs');
const express = require('express');
const jwt = require('jsonwebtoken');
const passport = require('../config/passport');
const { User } = require('../models');
const router = express.Router();

const jwtSecret = process.env.JWT_SECRET;

router.post('/signup', async (req, res, next) => {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body.password;

  if (!name || name.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== 'string' || Buffer.byteLength(password, 'utf8') < 8 ||
      Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({
      error: 'name, un email válido y una contraseña de 8 a 72 bytes son requeridos'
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

router.post('/login', (req, res, next) => {
  passport.authenticate('local', { session: false }, (error, user) => {
    if (error) {
      return next(error);
    }
    if (!user) {
      return res.status(401).json({ error: 'Email o contraseña incorrectos' });
    }

    const token = jwt.sign(
      { sub: String(user.id) },
      jwtSecret,
      { algorithm: 'HS256', expiresIn: '1h', issuer: 'hybridge-blog' }
    );

    return res.json({
      token,
      tokenType: 'Bearer',
      expiresIn: 3600,
      user
    });
  })(req, res, next);
});

module.exports = router;
