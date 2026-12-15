'use strict';

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const rootEnvPath = path.resolve(__dirname, '..', '.env');
const legacyEnvPath = path.resolve(__dirname, '..', 'seeders', '.env');

if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath, override: false });
}
if (fs.existsSync(legacyEnvPath)) {
  dotenv.config({ path: legacyEnvPath, override: false });
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

const jwtSecret = process.env.JWT_SECRET || (isTest ? 'test-only-jwt-secret-key-minimum-32-bytes!' : '');
if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
  throw new Error('JWT_SECRET debe tener al menos 32 bytes y estar definido en las variables de entorno');
}

const rawPort = Number(process.env.PORT || 3001);
const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3001;

const corsOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

module.exports = {
  nodeEnv,
  isProd,
  isTest,
  port,
  jwtSecret,
  jwtIssuer: 'hybridge-blog',
  jwtAudience: 'hybridge-blog-api',
  jwtExpiresInSeconds: 3600,
  corsOrigins
};
