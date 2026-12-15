'use strict';

require('./env');

function shouldUseSsl(urlValue) {
  if (process.env.DB_SSL === 'false') {
    return false;
  }
  if (process.env.DB_SSL === 'true') {
    return true;
  }
  if (!urlValue) {
    return false;
  }
  return !/(@|\/\/)(localhost|127\.0\.0\.1)(:|\/|$)/i.test(urlValue);
}

function buildPostgresConfig(envVarName) {
  const urlValue = process.env[envVarName] || '';
  const useSsl = shouldUseSsl(urlValue);

  return {
    use_env_variable: envVarName,
    dialect: 'postgres',
    logging: false,
    pool: {
      max: 10,
      min: 0,
      acquire: 30000,
      idle: 10000
    },
    dialectOptions: useSsl
      ? {
          ssl: {
            require: true,
            rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true'
          }
        }
      : {}
  };
}

module.exports = {
  development: buildPostgresConfig('DATABASE_URL'),
  test: process.env.DATABASE_URL_TEST
    ? buildPostgresConfig('DATABASE_URL_TEST')
    : {
        dialect: 'sqlite',
        storage: ':memory:',
        logging: false
      },
  production: buildPostgresConfig('DATABASE_URL')
};
