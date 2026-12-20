const Task = require('../models/Task');
const notifier = require('./notifier');
const mailer = require('../utils/mailer');
const logger = require('../utils/logger');

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toPayload(task) {
  return {
    id: String(task._id),
    title: task.title,
    status: task.status,
    dueDate: task.dueDate ? task.dueDate.toISOString() : null
  };
}


async function notifyOverdue(task) {
  const owner = task.user;
  const delivered = notifier.sendToUser(owner._id, {
    type: 'task.overdue',
    message: `Task "${task.title}" is now overdue`,
    task: toPayload(task),
    at: new Date().toISOString()
  });
  logger.info(`Overdue: task ${task._id} (${delivered} live connection(s) notified)`);

  if (!owner.email) return;
  const due = task.dueDate.toUTCString();
  try {
    await mailer.sendMail({
      to: owner.email,
      subject: `Overdue: ${task.title}`,
      text: `Hi ${owner.username},\n\nYour task "${task.title}" was due ${due} and is now overdue.\n`,
      html: `<p>Hi ${escapeHtml(owner.username)},</p><p>Your task <strong>${escapeHtml(
        task.title
      )}</strong> was due ${escapeHtml(due)} and is now overdue.</p>`
    });
  } catch (err) {
    
    logger.error(`Overdue email failed for task ${task._id}: ${err.message}`);
  }
}

function notifyCompleted(task, userId) {
  notifier.sendToUser(userId, {
    type: 'task.completed',
    message: `Task "${task.title}" marked as completed`,
    task: toPayload(task),
    at: new Date().toISOString()
  });
}


async function sweepOverdue(userId) {
  const now = new Date();
  const filter = { status: 'pending', dueDate: { $lt: now } };
  if (userId) filter.user = userId;

  const candidates = await Task.find(filter).select('_id').lean();
  const flipped = [];

  for (const { _id } of candidates) {
    try {
      const task = await Task.findOneAndUpdate(
        { _id, status: 'pending', dueDate: { $lt: now } },
        { status: 'overdue', overdueAt: now },
        { new: true }
      ).populate('user', 'username email');
      if (!task) continue; 
      flipped.push(task);
      await notifyOverdue(task);
    } catch (err) {
      logger.error(`Overdue sweep failed for task ${_id}: ${err.message}`);
    }
  }
  return flipped;
}


async function setCompleted(taskId, userId) {
  const task = await Task.findOneAndUpdate(
    { _id: taskId, user: userId, status: { $in: ['pending', 'overdue'] } },
    { status: 'completed', completedAt: new Date() },
    { new: true }
  );
  if (task) notifyCompleted(task, userId);
  return task;
}

async function reopen(taskId, userId) {
  const task = await Task.findOne({ _id: taskId, user: userId, status: 'completed' });
  if (!task) return null;
  task.status = task.dueDate < new Date() ? 'overdue' : 'pending';
  task.completedAt = undefined;
  await task.save();
  return task;
}

module.exports = { sweepOverdue, setCompleted, reopen, toPayload };
