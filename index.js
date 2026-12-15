'use strict';

const { port, nodeEnv } = require('./config/env');
const { sequelize } = require('./models');
const app = require('./app');

let server;

async function start() {
  try {
    await sequelize.authenticate();
    console.log(`[db] Conexión verificada (${nodeEnv})`);
  } catch (error) {
    console.error('[db] No se pudo verificar la conexión inicial a la base de datos:', error.message);
    if (nodeEnv === 'production') {
      process.exit(1);
    }
  }

  server = app.listen(port, '0.0.0.0', () => {
    console.log(`[server] Hybridge Blog escuchando en http://0.0.0.0:${port} (${nodeEnv})`);
  });

  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
}

function shutdown(signal) {
  console.log(`[server] Señal ${signal} recibida. Cerrando servidor de forma segura...`);
  const forceExitTimer = setTimeout(() => {
    console.error('[server] Tiempo de cierre agotado, forzando salida.');
    process.exit(1);
  }, 10000);

  if (typeof forceExitTimer.unref === 'function') {
    forceExitTimer.unref();
  }

  const closeDb = () => sequelize.close().catch(() => {}).finally(() => process.exit(0));

  if (server) {
    server.close(() => closeDb());
  } else {
    closeDb();
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start();
