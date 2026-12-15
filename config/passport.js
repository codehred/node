'use strict';

const bcrypt = require('bcryptjs');
const passport = require('passport');
const { Strategy: JwtStrategy, ExtractJwt } = require('passport-jwt');
const LocalStrategy = require('passport-local').Strategy;
const { User } = require('../models');

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
  throw new Error('JWT_SECRET debe tener al menos 32 bytes y estar definido en el entorno');
}

function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email
  };
}

passport.use('local', new LocalStrategy(
  { usernameField: 'email', passwordField: 'password' },
  async (email, password, done) => {
    try {
      if (typeof email !== 'string' || typeof password !== 'string') {
        return done(null, false);
      }

      const user = await User.findOne({
        where: { email: email.trim().toLowerCase() }
      });
      if (!user || !await bcrypt.compare(password, user.passwordHash)) {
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
    issuer: 'hybridge-blog',
    algorithms: ['HS256']
  },
  async (payload, done) => {
    try {
      const id = Number(payload.sub);
      if (!Number.isSafeInteger(id) || id < 1) {
        return done(null, false);
      }

      const user = await User.findByPk(id);
      return done(null, user ? toPublicUser(user) : false);
    } catch (error) {
      return done(error);
    }
  }
));

module.exports = passport;
