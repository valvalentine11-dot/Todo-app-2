const mongoose = require('mongoose');
const dns = require('dns');
const logger = require('../utils/logger');


dns.setServers(['8.8.8.8', '1.1.1.1']);

async function connectDB(uri) {
  try {
    mongoose.set('strictQuery', true);
    await mongoose.connect(uri);
    logger.info(`MongoDB connected: ${mongoose.connection.host}`);
  } catch (err) {
    logger.error(`MongoDB connection failed: ${err.message}`);
    throw err;
  }
}

module.exports = connectDB;
