const { sweepOverdue } = require('./taskService');
const logger = require('../utils/logger');

let timer = null;

// Runs an immediate sweep (catches anything that went overdue while the server
// was down or asleep), then repeats every intervalMs.
function start(intervalMs = Number(process.env.OVERDUE_CHECK_MS) || 30000) {
  if (timer) return;

  const run = async () => {
    try {
      const flipped = await sweepOverdue();
      if (flipped.length) logger.info(`Overdue sweep: ${flipped.length} task(s) marked overdue`);
    } catch (err) {
      logger.error(`Overdue sweep error: ${err.message}`);
    }
  };

  run();
  timer = setInterval(run, intervalMs);
  timer.unref();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { start, stop };
