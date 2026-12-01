const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { pick } = require('../utils/sanitize');

const listUsers = asyncHandler(async (req, res) => {
  const users = await User.find().sort({ createdAt: -1 }).select('name email role createdAt updatedAt');
  res.json({ count: users.length, users });
});

const getUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('name email role createdAt updatedAt');
  if (!user) return res.status(404).json({ message: 'User not found.' });
  res.json({ user });
});

const updateUser = asyncHandler(async (req, res) => {
  if (req.user._id.toString() !== req.params.id && req.user.role !== 'admin') return res.status(403).json({ message: 'You may update only your own profile.' });
  const data = pick(req.body, ['name', 'email', 'password']);
  if (data.email) data.email = data.email.toLowerCase();
  if (data.password && data.password.length < 8) return res.status(400).json({ message: 'Password must be at least 8 characters.' });
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: 'User not found.' });
  Object.assign(user, data);
  await user.save();
  res.json({ user });
});

const deleteUser = asyncHandler(async (req, res) => {
  if (req.user._id.toString() !== req.params.id && req.user.role !== 'admin') return res.status(403).json({ message: 'You may delete only your own account.' });
  const user = await User.findByIdAndDelete(req.params.id);
  if (!user) return res.status(404).json({ message: 'User not found.' });
  res.status(204).send();
});

module.exports = { listUsers, getUser, updateUser, deleteUser };
