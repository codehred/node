'use strict';

const fs = require('fs');
const path = require('path');
require('./config/env');

const express = require('express');
const { isProd, isTest } = require('./config/env');
const passport = require('./config/passport');
const { sequelize } = require('./models');
const { createRateLimiter } = require('./middleware/rateLimiter');
const {
  securityHeaders,
  corsMiddleware,
  enforceJsonContentType,
  sanitizeRequest
} = require('./middleware/security');
const authRoutes = require('./routes/auth');
const authorRoutes = require('./routes/authors');
const postRoutes = require('./routes/posts');

const app = express();
const publicDir = path.resolve(__dirname, 'public');
const indexHtmlPath = path.join(publicDir, 'index.html');

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(securityHeaders);
app.use(corsMiddleware);

const apiLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 180,
  message: 'Límite de peticiones excedido. Espera un momento antes de continuar.'
});

app.use(express.static(publicDir, {
  index: false,
  etag: true,
  maxAge: isProd ? '1h' : 0
}));

app.get('/api/health', async (req, res) => {
  try {
    await sequelize.authenticate();
    return res.json({
      status: 'ok',
      database: 'connected',
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    return res.status(503).json({
      status: 'degraded',
      database: 'disconnected',
      timestamp: new Date().toISOString()
    });
  }
});

app.use('/api', apiLimiter);
app.use('/api', enforceJsonContentType);
app.use(express.json({ limit: '32kb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));
app.use(sanitizeRequest);
app.use(passport.initialize());

app.get('/api', (req, res) => {
  return res.json({ message: 'Bienvenido a la API de Hybridge Blog' });
});

app.use('/api/auth', authRoutes);
app.use('/api/authors', authorRoutes);
app.use('/api/posts', postRoutes);

app.use('/api', (req, res) => {
  return res.status(404).json({ error: 'Ruta de API no encontrada' });
});

const cachedIndexHtml = isProd && fs.existsSync(indexHtmlPath)
  ? fs.readFileSync(indexHtmlPath, 'utf8')
  : null;

app.get('/', (req, res, next) => {
  const acceptHeader = String(req.headers.accept || '');
  const wantsExplicitJson =
    acceptHeader.includes('application/json') && !acceptHeader.includes('text/html');

  if (wantsExplicitJson || !fs.existsSync(indexHtmlPath)) {
    return res.json({ message: 'Bienvenido a la API de Hybridge Blog' });
  }

  try {
    const html = cachedIndexHtml || fs.readFileSync(indexHtmlPath, 'utf8');
    return res.type('html').send(html);
  } catch (error) {
    return next(error);
  }
});

app.use((req, res) => {
  return res.status(404).json({ error: 'Recurso no encontrado' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error && (error.type === 'entity.too.large' || error.status === 413)) {
    return res.status(413).json({
      error: 'El cuerpo de la solicitud excede el límite permitido (32 KB)'
    });
  }

  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({ error: 'JSON inválido' });
  }

  if (!isTest) {
    console.error('[server:error]', error && error.message ? error.message : error);
  }

  return res.status(500).json({
    error: 'Error interno del servidor'
  });
});

app.resetRateLimiters = () => {
  apiLimiter.reset();
  if (typeof authRoutes.resetRateLimiters === 'function') {
    authRoutes.resetRateLimiters();
  }
};

module.exports = app;
