'use strict';

const passport = require('../config/passport');

function authenticate(req, res, next) {
  passport.authenticate('jwt', { session: false }, (error, user) => {
    if (error) {
      return next(error);
    }
    if (!user) {
      return res.status(401).json({ error: 'No autorizado' });
    }

    req.user = user;
    return next();
  })(req, res, next);
}

module.exports = authenticate;
