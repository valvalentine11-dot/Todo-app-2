const express = require('express');
const mongoose = require('mongoose');
const { body, validationResult } = require('express-validator');
const Task = require('../models/Task');
const taskService = require('../services/taskService');
const { ensureAuthenticated } = require('../middleware/auth');
const logger = require('../utils/logger');

const router = express.Router();

router.use(ensureAuthenticated);

router.param('id', (req, res, next, id) => {
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Task not found' });
  next();
});

const FILTERS = ['pending', 'overdue', 'completed'];

async function renderList(req, res, { status = 200, filter = 'all', error = null } = {}) {
  // Sweep this user's tasks first so the list is correct even if the scheduler
  // hasn't run yet (or the server was asleep while tasks went overdue).
  await taskService.sweepOverdue(req.user.id);

  const query = { user: req.user.id, status: { $ne: 'deleted' } };
  if (FILTERS.includes(filter)) query.status = filter;

  const tasks = await Task.find(query).sort({ dueDate: 1 });
  res.status(status).render('tasks', {
    tasks,
    currentFilter: FILTERS.includes(filter) ? filter : 'all',
    username: req.user.username,
    error
  });
}

function respond(req, res, task) {
  if (req.accepts(['html', 'json']) === 'json') {
    return res.json({ task: task ? taskService.toPayload(task) : null });
  }
  return res.redirect('/tasks');
}

router.get('/', async (req, res, next) => {
  try {
    await renderList(req, res, { filter: req.query.status });
  } catch (err) {
    logger.error(`List tasks error: ${err.message}`);
    next(err);
  }
});

router.post(
  '/',
  [
    body('title').isString().trim().isLength({ min: 1, max: 200 }).withMessage('Title is required'),
    body('description').optional().isString().trim().isLength({ max: 1000 }).withMessage('Description is too long'),
    body('dueDate')
      .isString()
      .notEmpty()
      .withMessage('Due date is required')
      .bail()
      .isISO8601()
      .withMessage('Due date is invalid')
      .bail()
      .custom((value) => new Date(value) > new Date())
      .withMessage('Due date must be in the future')
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return await renderList(req, res, { status: 400, error: errors.array()[0].msg });
      }

      const { title, description, dueDate } = req.body;
      await Task.create({ title, description, dueDate: new Date(dueDate), user: req.user.id });
      logger.info(`Task created by ${req.user.username}: ${title}`);
      res.redirect('/tasks');
    } catch (err) {
      logger.error(`Create task error: ${err.message}`);
      next(err);
    }
  }
);

// Complete / reopen
router.put('/:id/status', async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['pending', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const owned = { _id: req.params.id, user: req.user.id, status: { $ne: 'deleted' } };
    if (!(await Task.exists(owned))) {
      return res.status(404).json({ error: 'Task not found' });
    }

    if (status === 'completed') {
      await taskService.setCompleted(req.params.id, req.user.id);
    } else {
      await taskService.reopen(req.params.id, req.user.id);
    }

    const task = await Task.findById(req.params.id);
    logger.info(`Task ${task._id} is now ${task.status} (by ${req.user.username})`);
    respond(req, res, task);
  } catch (err) {
    logger.error(`Update task error: ${err.message}`);
    next(err);
  }
});

// Soft delete
router.delete('/:id', async (req, res, next) => {
  try {
    const task = await Task.findOneAndUpdate(
      { _id: req.params.id, user: req.user.id, status: { $ne: 'deleted' } },
      { status: 'deleted' },
      { new: true }
    );
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    logger.info(`Task ${task._id} deleted by ${req.user.username}`);
    respond(req, res, task);
  } catch (err) {
    logger.error(`Delete task error: ${err.message}`);
    next(err);
  }
});

module.exports = router;
