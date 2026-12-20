const express = require('express');
const methodOverride = require('method-override');
const path = require('path');

const logger = require('./utils/logger');
const authRoutes = require('./routes/auth');
const taskRoutes = require('./routes/tasks');
const { currentUser, wantsJson } = require('./middleware/auth');

const app = express();

app.set('trust proxy', 1); // behind Render's proxy (needed for secure cookies)
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride('_method'));

app.use((req, res, next) => {
  logger.debug(`${req.method} ${req.originalUrl}`);
  next();
});

app.get('/', (req, res) => {
  res.redirect(currentUser(req) ? '/tasks' : '/login');
});

app.use('/', authRoutes);
app.use('/tasks', taskRoutes);

app.use((req, res) => {
  logger.warn(`404: ${req.originalUrl}`);
  if (wantsJson(req)) return res.status(404).json({ error: 'Not found' });
  res.status(404).render('error', { message: 'Page not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  logger.error(`Unhandled error on ${req.method} ${req.originalUrl}: ${err.stack || err.message}`);
  const status = err.status || 500;
  const message = status === 500 ? 'Internal server error' : err.message;
  if (wantsJson(req)) return res.status(status).json({ error: message });
  res.status(status).render('error', { message });
});

module.exports = app;
