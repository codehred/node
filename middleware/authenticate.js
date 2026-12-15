'use strict';

const passport = require('../config/passport');

function authenticate(req, res, next) {
  passport.authenticate('jwt', { session: false }, (error, user, info) => {
    if (error) {
      return next(error);
    }
    if (!user) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="hybridge-blog"');
      return res.status(401).json({ error: 'No autorizado' });
    }

    req.user = user;
    req.authInfo = info && typeof info === 'object' ? info : {};
    return next();
  })(req, res, next);
}

module.exports = authenticate;
