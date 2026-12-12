const mongoose = require('mongoose');
const Task = require('../models/Task');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { pick } = require('../utils/sanitize');
const cloudinaryService = require('../services/cloudinary');
const { publishWorkspaceEvent } = require('../realtime/publishWorkspaceEvent');
const FIELDS = ['title', 'description', 'status', 'priority', 'dueDate', 'assignedTo'];

const listTasks = asyncHandler(async (req, res) => {
  const filter = { workspaceId: req.workspace._id };
  if (req.query.status && ['todo', 'in-progress', 'completed'].includes(req.query.status)) filter.status = req.query.status;
  const tasks = await Task.find(filter).populate('assignedTo', 'name email').populate('createdBy', 'name email').sort({ createdAt: -1 });
  res.json({ count: tasks.length, tasks });
});

const getTask = asyncHandler(async (req, res) => {
  const task = await Task.findOne({ _id: req.params.id, workspaceId: req.workspace._id })
    .populate('assignedTo', 'name email').populate('createdBy', 'name email');
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  res.json({ task });
});

const createTask = asyncHandler(async (req, res) => {
  const data = pick(req.body, FIELDS);
  if (!data.title || data.title.length < 2) return res.status(400).json({ message: 'Task title is required (minimum 2 characters).' });
  if (data.assignedTo) {
    const assignee = await User.findOne({ _id: data.assignedTo, workspaceId: req.workspace._id });
    if (!assignee) return res.status(400).json({ message: 'assignedTo must be a user in this workspace.' });
  }
  const task = await Task.create({
    ...data,
    workspaceId: req.workspace._id,
    activityVersion: 1,
    createdBy: req.user._id,
  });
  await publishWorkspaceEvent({
    io: req.app.get('io'),
    workspaceId: task.workspaceId,
    actor: req.user,
    eventType: 'task.created',
    description: `created task "${task.title}"`,
    relatedTaskId: task._id,
    dedupeKey: `task:${task._id}:1:task.created`,
  });
  if (task.assignedTo) {
    await publishWorkspaceEvent({
      io: req.app.get('io'),
      workspaceId: task.workspaceId,
      actor: req.user,
      eventType: 'task.assigned',
      description: `assigned "${task.title}"`,
      relatedTaskId: task._id,
      dedupeKey: `task:${task._id}:1:task.assigned`,
    });
  }
  res.status(201).json({ task });
});

const updateTask = asyncHandler(async (req, res) => {
  const task = await Task.findOne({ _id: req.params.id, workspaceId: req.workspace._id })
    .select('+activityVersion');
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  const data = pick(req.body, FIELDS);
  if (data.assignedTo) {
    const assignee = await User.findOne({ _id: data.assignedTo, workspaceId: req.workspace._id });
    if (!assignee) return res.status(400).json({ message: 'assignedTo must be a user in this workspace.' });
  }
  const previousStatus = task.status;
  const previousAssignee = task.assignedTo?.toString() || '';
  Object.assign(task, data);
  task.activityVersion = (task.activityVersion || 0) + 1;
  await task.save();
  const eventVersion = task.activityVersion;
  const eventOptions = {
    io: req.app.get('io'),
    workspaceId: task.workspaceId,
    actor: req.user,
    relatedTaskId: task._id,
  };
  if (previousStatus !== task.status) {
    const completed = task.status === 'completed';
    await publishWorkspaceEvent({
      ...eventOptions,
      eventType: completed ? 'task.completed' : 'task.status_changed',
      title: completed ? 'Task completed' : 'Task status changed',
      description: completed
        ? `completed task "${task.title}"`
        : `changed the status of "${task.title}" to ${task.status}`,
      dedupeKey: `task:${task._id}:${eventVersion}:${completed ? 'task.completed' : 'task.status_changed'}`,
    });
  }
  const currentAssignee = task.assignedTo?.toString() || '';
  if (previousAssignee !== currentAssignee) {
    const assignee = currentAssignee ? await User.findById(currentAssignee).select('name') : null;
    await publishWorkspaceEvent({
      ...eventOptions,
      eventType: 'task.assigned',
      title: 'Task assigned',
      description: currentAssignee
        ? `assigned "${task.title}" to ${assignee?.name || 'a workspace member'}`
        : `unassigned "${task.title}"`,
      ...(currentAssignee && currentAssignee !== String(req.user._id) ? { recipientIds: [currentAssignee] } : {}),
      dedupeKey: `task:${task._id}:${eventVersion}:task.assigned`,
    });
  }
  if (previousStatus === task.status && previousAssignee === currentAssignee) {
    await publishWorkspaceEvent({
      ...eventOptions,
      eventType: 'task.updated',
      description: `updated task "${task.title}"`,
      dedupeKey: `task:${task._id}:${eventVersion}:task.updated`,
    });
  }
  res.json({ task });
});

const deleteTask = asyncHandler(async (req, res) => {
  const task = await Task.findOne({ _id: req.params.id, workspaceId: req.workspace._id })
    .select('+activityVersion');
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  const { _id, workspaceId, title, activityVersion } = task;
  await task.deleteOne();
  await publishWorkspaceEvent({
    io: req.app.get('io'),
    workspaceId,
    actor: req.user,
    eventType: 'task.deleted',
    description: `deleted task "${title}"`,
    relatedTaskId: _id,
    dedupeKey: `task:${_id}:${activityVersion || 0}:task.deleted`,
  });
  res.status(204).send();
});

const authorizeTaskAttachment = asyncHandler(async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid task ID.' });
  }
  const task = await Task.findOne({ _id: req.params.id, workspaceId: req.workspace._id })
    .select('+activityVersion');
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  req.task = task;
  next();
});

const addTaskAttachment = asyncHandler(async (req, res) => {
  const { task } = req;
  if (!req.file) return res.status(400).json({ message: 'Choose an image file.' });

  const uploaded = await cloudinaryService.uploadTaskImage(req.file.buffer, req.file.originalname);
  const originalName = req.file.originalname
    .replace(/[\\/\0-\x1f\x7f]/g, '_')
    .slice(0, 255) || 'image';
  task.attachments.push({
    url: uploaded.url,
    publicId: uploaded.publicId,
    originalName,
    mimeType: req.file.mimetype,
    size: req.file.size,
  });
  task.activityVersion = (task.activityVersion || 0) + 1;

  try {
    await task.save();
  } catch (saveError) {
    try {
      await cloudinaryService.deleteTaskImage(uploaded.publicId);
    } catch (cleanupError) {
      console.error('Failed to clean up an unrecorded Cloudinary task attachment:', cleanupError.message);
    }
    throw saveError;
  }

  const attachment = task.attachments[task.attachments.length - 1];
  await publishWorkspaceEvent({
    io: req.app.get('io'),
    workspaceId: task.workspaceId,
    actor: req.user,
    eventType: 'attachment.uploaded',
    description: `uploaded an attachment to "${task.title}"`,
    relatedTaskId: task._id,
    dedupeKey: `task:${task._id}:${task.activityVersion}:attachment.uploaded`,
  });

  res.status(201).json({
    message: 'Task attachment uploaded successfully.',
    attachment,
    task,
  });
});

module.exports = {
  listTasks,
  getTask,
  createTask,
  updateTask,
  deleteTask,
  authorizeTaskAttachment,
  addTaskAttachment,
};
