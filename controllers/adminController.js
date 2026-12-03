const mongoose = require('mongoose');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');

const updateUserRole = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user ID.' });
  const { role } = req.body || {};
  if (!['admin', 'member'].includes(role)) {
    return res.status(400).json({ message: 'Role must be either admin or member.' });
  }
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: 'User not found.' });
  if (user._id.toString() === req.user._id.toString() && role !== 'admin') {
    return res.status(403).json({ message: 'You cannot remove your own administrator access.' });
  }
  if (user.role === 'admin' && role === 'member' && await User.countDocuments({ role: 'admin' }) <= 1) {
    return res.status(409).json({ message: 'The last administrator cannot be demoted.' });
  }
  user.role = role;
  await user.save();
  res.json({
    message: 'User role updated successfully.',
    user: { _id: user._id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt, updatedAt: user.updatedAt },
  });
});

module.exports = { updateUserRole };
