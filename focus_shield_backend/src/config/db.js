const { Sequelize } = require('sequelize');
const path = require('path');
const logger = require('../utils/logger');

const hasDatabaseUrl = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
const activeDialect = hasDatabaseUrl ? 'postgres' : 'sqlite';

let sequelize;

if (activeDialect === 'postgres') {
  const useSsl = process.env.DB_SSL !== 'false';
  sequelize = new Sequelize(process.env.DATABASE_URL.trim(), {
    dialect: 'postgres',
    logging: (msg) => logger.debug(msg),
    dialectOptions: useSsl
      ? {
          ssl: {
            require: true,
            rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true',
          },
        }
      : {},
    pool: {
      max: parseInt(process.env.DB_POOL_MAX || '10', 10),
      min: parseInt(process.env.DB_POOL_MIN || '0', 10),
      acquire: 30000,
      idle: 10000,
    },
  });
} else {
  // Default local SQLite configuration when DATABASE_URL is not set
  sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: path.join(__dirname, '../../database.sqlite'),
    logging: (msg) => logger.debug(msg),
  });
}

const connectDB = async () => {
  try {
    await sequelize.authenticate();
    if (sequelize.getDialect() === 'sqlite') {
      await sequelize.query('PRAGMA journal_mode = WAL;');
      await sequelize.query('PRAGMA synchronous = NORMAL;');
      await sequelize.query('PRAGMA busy_timeout = 5000;');
      logger.info('SQLite Database Connected (WAL mode): database.sqlite');
    } else {
      logger.info(`PostgreSQL Database Connected (${sequelize.getDialect()})`);
    }
  } catch (error) {
    logger.error(`Database Connection Error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = { sequelize, connectDB, activeDialect };
