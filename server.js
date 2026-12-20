require('dotenv').config();
const http = require('http');

const app = require('./app');
const connectDB = require('./config/db');
const logger = require('./utils/logger');
const { attachWebSocket } = require('./services/socketServer');
const scheduler = require('./services/scheduler');

const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/todoapp';

process.on('unhandledRejection', (reason) => {
  logger.error(`Unhandled Rejection: ${reason}`);
});
process.on('uncaughtException', (err) => {
  logger.error(`Uncaught Exception: ${err.stack || err.message}`);
});

async function start() {
  try {
    await connectDB(MONGO_URI);

    const server = http.createServer(app);
    attachWebSocket(server);

    server.listen(PORT, () => logger.info(`Server running on port ${PORT}`));
    scheduler.start();
  } catch (err) {
    logger.error(`Failed to start server: ${err.message}`);
    process.exit(1);
  }
}

start();
