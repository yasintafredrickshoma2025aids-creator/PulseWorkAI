const Task = require('../models/Task');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { pick } = require('../utils/sanitize');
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
  if (req.user.role !== 'admin' && task.createdBy._id.toString() !== req.user._id.toString()) return res.status(403).json({ message: 'You cannot access this task.' });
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

module.exports = { listTasks, getTask, createTask, updateTask, deleteTask };
