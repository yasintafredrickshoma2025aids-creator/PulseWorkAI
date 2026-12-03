const mongoose = require('mongoose');
const Task = require('../models/Task');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { pick } = require('../utils/sanitize');
const { uploadTaskImage, deleteTaskImage } = require('../services/cloudinary');
const FIELDS = ['title', 'description', 'status', 'priority', 'dueDate', 'assignedTo'];

const listTasks = asyncHandler(async (req, res) => {
  const filter = req.user.role === 'admin' ? {} : { createdBy: req.user._id };
  if (req.query.status && ['todo', 'in-progress', 'completed'].includes(req.query.status)) filter.status = req.query.status;
  const tasks = await Task.find(filter).populate('assignedTo', 'name email').populate('createdBy', 'name email').sort({ createdAt: -1 });
  res.json({ count: tasks.length, tasks });
});

const getTask = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id).populate('assignedTo', 'name email').populate('createdBy', 'name email');
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  const ownerId = task.createdBy?._id || task.createdBy;
  if (req.user.role !== 'admin' && ownerId?.toString() !== req.user._id.toString()) return res.status(403).json({ message: 'You cannot access this task.' });
  res.json({ task });
});

const createTask = asyncHandler(async (req, res) => {
  const data = pick(req.body, FIELDS);
  if (!data.title || data.title.length < 2) return res.status(400).json({ message: 'Task title is required (minimum 2 characters).' });
  if (data.assignedTo) {
    const assignee = await User.findById(data.assignedTo);
    if (!assignee) return res.status(400).json({ message: 'assignedTo must be a valid user ID.' });
  }
  const task = await Task.create({ ...data, createdBy: req.user._id });
  res.status(201).json({ task });
});

const updateTask = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  if (req.user.role !== 'admin' && task.createdBy.toString() !== req.user._id.toString()) return res.status(403).json({ message: 'You cannot update this task.' });
  const data = pick(req.body, FIELDS);
  if (data.assignedTo) {
    const assignee = await User.findById(data.assignedTo);
    if (!assignee) return res.status(400).json({ message: 'assignedTo must be a valid user ID.' });
  }
  Object.assign(task, data);
  await task.save();
  res.json({ task });
});

const deleteTask = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  if (req.user.role !== 'admin' && task.createdBy.toString() !== req.user._id.toString()) return res.status(403).json({ message: 'You cannot delete this task.' });
  await task.deleteOne();
  res.status(204).send();
});

const authorizeTaskAttachment = asyncHandler(async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid task ID.' });
  }
  const task = await Task.findById(req.params.id);
  if (!task) return res.status(404).json({ message: 'Task not found.' });
  if (req.user.role !== 'admin' && task.createdBy.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: 'You cannot update this task.' });
  }
  req.task = task;
  next();
});

const addTaskAttachment = asyncHandler(async (req, res) => {
  const { task } = req;
  if (!req.file) return res.status(400).json({ message: 'Choose an image file.' });

  const uploaded = await uploadTaskImage(req.file.buffer, req.file.originalname);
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

  try {
    await task.save();
  } catch (saveError) {
    try {
      await deleteTaskImage(uploaded.publicId);
    } catch (cleanupError) {
      console.error('Failed to clean up an unrecorded Cloudinary task attachment:', cleanupError.message);
    }
    throw saveError;
  }

  res.status(201).json({
    message: 'Task attachment uploaded successfully.',
    attachment: task.attachments[task.attachments.length - 1],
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
