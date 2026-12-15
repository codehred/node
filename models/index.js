'use strict';

const fs = require('fs');
const path = require('path');
const Sequelize = require('sequelize');
const { nodeEnv } = require('../config/env');
const config = require('../config/config.js')[nodeEnv];
const basename = path.basename(__filename);
const db = {};

let sequelize;
if (config.use_env_variable) {
  const connectionUri = process.env[config.use_env_variable];
  if (!connectionUri) {
    throw new Error(`La variable de entorno ${config.use_env_variable} es requerida para conectarse a la base de datos`);
  }
  sequelize = new Sequelize(connectionUri, config);
} else {
  sequelize = new Sequelize(config.database, config.username, config.password, config);
}

fs.readdirSync(__dirname)
  .filter((file) => (
    file.indexOf('.') !== 0 &&
    file !== basename &&
    file.slice(-3) === '.js' &&
    file.indexOf('.test.js') === -1
  ))
  .forEach((file) => {
    const model = require(path.join(__dirname, file))(sequelize, Sequelize.DataTypes);
    db[model.name] = model;
  });

Object.keys(db).forEach((modelName) => {
  if (db[modelName].associate) {
    db[modelName].associate(db);
  }
});

db.sequelize = sequelize;
db.Sequelize = Sequelize;

module.exports = db;
