'use strict';

const fs = require('fs');
const path = require('path');
require('../config/env');
const { sequelize, Sequelize } = require('../models');

async function runMigrations({ closeConnection = true, silent = false } = {}) {
  const queryInterface = sequelize.getQueryInterface();
  const migrationsDir = path.resolve(__dirname, '..', 'migrations');

  await queryInterface.createTable('SequelizeMeta', {
    name: {
      type: Sequelize.STRING,
      allowNull: false,
      unique: true,
      primaryKey: true
    }
  });

  const [appliedRows] = await sequelize.query('SELECT name FROM "SequelizeMeta"');
  const applied = new Set(appliedRows.map((row) => row.name));

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.js'))
    .sort();

  const executed = [];
  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }

    const migration = require(path.join(migrationsDir, file));
    if (!silent) {
      console.log(`[migrate] Aplicando ${file}...`);
    }
    await migration.up(queryInterface, Sequelize);
    await queryInterface.bulkInsert('SequelizeMeta', [{ name: file }]);
    executed.push(file);
  }

  if (!silent) {
    if (executed.length === 0) {
      console.log('[migrate] Base de datos al día. No hay migraciones pendientes.');
    } else {
      console.log(`[migrate] ${executed.length} migración(es) aplicada(s) con éxito.`);
    }
  }

  if (closeConnection) {
    await sequelize.close();
  }

  return executed;
}

if (require.main === module) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('[migrate] Error ejecutando migraciones:', error.message);
      process.exit(1);
    });
}

module.exports = { runMigrations };
