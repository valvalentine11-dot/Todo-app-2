const mongoose = require('mongoose');
const dns = require('dns');
const logger = require('../utils/logger');

// Node's own DNS resolver (separate from the OS resolver) can fail to parse
// SRV responses from some routers/ISPs with EBADRESP. Forcing it to query
// public DNS servers directly avoids that, without touching OS network settings.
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
