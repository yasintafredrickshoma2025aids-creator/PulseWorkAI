const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { pick } = require('../utils/sanitize');
const { isValidEmail, isValidPassword, normalizeEmail } = require('../utils/authValidation');

const listUsers = asyncHandler(async (req, res) => {
  const users = await User.find().sort({ createdAt: -1 }).select('name email role createdAt updatedAt');
  res.json({ count: users.length, users });
});

const getUser = asyncHandler(async (req, res) => {
  if (req.user._id.toString() !== req.params.id && req.user.role !== 'admin') {
    return res.status(403).json({ message: 'You may view only your own profile.' });
  }
  const user = await User.findById(req.params.id).select('name email role createdAt updatedAt');
  if (!user) return res.status(404).json({ message: 'User not found.' });
  res.json({ user });
});

const updateUser = asyncHandler(async (req, res) => {
  if (Object.hasOwn(req.body || {}, 'role')) {
    return res.status(403).json({ message: 'Roles can only be changed through the administrator role-management endpoint.' });
  }
  if (req.user._id.toString() !== req.params.id && req.user.role !== 'admin') return res.status(403).json({ message: 'You may update only your own profile.' });
  const data = pick(req.body, ['name', 'email', 'password']);
  if (data.email) {
    data.email = normalizeEmail(data.email);
    if (!isValidEmail(data.email)) return res.status(400).json({ message: 'Enter a valid email address.' });
  }
  if (data.password && !isValidPassword(data.password)) {
    return res.status(400).json({ message: 'Password must be 12–128 characters and include uppercase, lowercase, a number and a symbol.' });
  }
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
