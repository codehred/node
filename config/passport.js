'use strict';

const bcrypt = require('bcryptjs');
const passport = require('passport');
const { Strategy: JwtStrategy, ExtractJwt } = require('passport-jwt');
const LocalStrategy = require('passport-local').Strategy;
const { jwtSecret, jwtIssuer, jwtAudience } = require('./env');
const { User } = require('../models');
const { isTokenRevoked } = require('../utils/tokenBlacklist');

// Hash dummy precalculado (costo 12) para mitigar enumeración de usuarios por timing attacks
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('hybridge-dummy-timing-shield-password!', 12);

function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email
  };
}

passport.use('local', new LocalStrategy(
  { usernameField: 'email', passwordField: 'password', session: false },
  async (email, password, done) => {
    try {
      if (
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        email.length > 254 ||
        Buffer.byteLength(password, 'utf8') > 72
      ) {
        await bcrypt.compare('invalid-length-guard', DUMMY_PASSWORD_HASH);
        return done(null, false);
      }

      const normalizedEmail = email.trim().toLowerCase();
      const user = normalizedEmail
        ? await User.findOne({ where: { email: normalizedEmail } })
        : null;

      const targetHash = user ? user.passwordHash : DUMMY_PASSWORD_HASH;
      const passwordMatches = await bcrypt.compare(password, targetHash);

      if (!user || !passwordMatches) {
        return done(null, false);
      }

      return done(null, toPublicUser(user));
    } catch (error) {
      return done(error);
    }
  }
));

passport.use('jwt', new JwtStrategy(
  {
    jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
    secretOrKey: jwtSecret,
    issuer: jwtIssuer,
    audience: jwtAudience,
    algorithms: ['HS256']
  },
  async (payload, done) => {
    try {
      if (payload.jti && isTokenRevoked(payload.jti)) {
        return done(null, false);
      }

      const id = Number(payload.sub);
      if (!Number.isSafeInteger(id) || id < 1) {
        return done(null, false);
      }

      const user = await User.findByPk(id);
      if (!user) {
        return done(null, false);
      }

      return done(null, toPublicUser(user), {
        jti: payload.jti || null,
        exp: payload.exp || null
      });
    } catch (error) {
      return done(error);
    }
  }
));

module.exports = passport;
