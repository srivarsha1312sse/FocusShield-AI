const { Sequelize } = require('sequelize');
const path = require('path');
const logger = require('../utils/logger');

// Initialize Sequelize with SQLite
const sequelize = new Sequelize({
  dialect: 'sqlite',
  storage: path.join(__dirname, '../../database.sqlite'),
  logging: msg => logger.debug(msg), // Use winston logger for Sequelize queries
});

const connectDB = async () => {
  try {
    await sequelize.authenticate();
    await sequelize.query('PRAGMA journal_mode = WAL;');
    await sequelize.query('PRAGMA synchronous = NORMAL;');
    await sequelize.query('PRAGMA busy_timeout = 5000;');
    logger.info(`SQLite Database Connected (WAL mode): database.sqlite`);
  } catch (error) {
    logger.error(`Error: ${error.message}`);
    process.exit(1);
  }
};

module.exports = { sequelize, connectDB };
