const express = require('express');
const { body, validationResult } = require('express-validator');
const User = require('../models/User');
const { ensureGuest } = require('../middleware/auth');
const { signToken, setAuthCookie, clearAuthCookie } = require('../utils/jwt');
const logger = require('../utils/logger');

const router = express.Router();

router.get('/register', ensureGuest, (req, res) => {
  res.render('register', { error: null });
});

router.post(
  '/register',
  ensureGuest,
  [
    body('username').isString().trim().isLength({ min: 3, max: 30 }).withMessage('Username must be 3-30 characters'),
    body('email').isString().trim().toLowerCase().isEmail().withMessage('A valid email is required'),
    body('password').isString().isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).render('register', { error: errors.array()[0].msg });
      }

      const { username, email, password } = req.body;
      const existing = await User.findOne({ $or: [{ username }, { email }] });
      if (existing) {
        const error = existing.username === username ? 'Username already taken' : 'Email already registered';
        return res.status(409).render('register', { error });
      }

      const user = await User.create({ username, email, password });
      setAuthCookie(res, signToken(user));
      logger.info(`New user registered: ${username}`);
      res.redirect('/tasks');
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).render('register', { error: 'Username or email already taken' });
      }
      logger.error(`Register error: ${err.message}`);
      next(err);
    }
  }
);

router.get('/login', ensureGuest, (req, res) => {
  res.render('login', { error: null });
});

router.post(
  '/login',
  ensureGuest,
  [body('username').isString().trim().notEmpty(), body('password').isString().notEmpty()],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).render('login', { error: 'Username and password are required' });
      }

      const { username, password } = req.body;
      const user = await User.findOne({ username });
      if (!user || !(await user.comparePassword(password))) {
        return res.status(401).render('login', { error: 'Invalid username or password' });
      }

      setAuthCookie(res, signToken(user));
      logger.info(`User logged in: ${username}`);
      res.redirect('/tasks');
    } catch (err) {
      logger.error(`Login error: ${err.message}`);
      next(err);
    }
  }
);

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.redirect('/login');
});

module.exports = router;
