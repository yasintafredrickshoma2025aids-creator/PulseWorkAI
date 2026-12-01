const jwt = require('jsonwebtoken');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { pick } = require('../utils/sanitize');

function createToken(userId) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters.');
  return jwt.sign({}, process.env.JWT_SECRET, { subject: userId.toString(), expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
}

const register = asyncHandler(async (req, res) => {
  const data = pick(req.body, ['name', 'email', 'password']);
  if (!data.name || !data.email || !data.password) return res.status(400).json({ message: 'Name, email and password are required.' });
  if (!/^\S+@\S+\.\S+$/.test(data.email)) return res.status(400).json({ message: 'Enter a valid email address.' });
  if (data.password.length < 8) return res.status(400).json({ message: 'Password must be at least 8 characters.' });
  const user = await User.create(data);
  res.status(201).json({ user, token: createToken(user._id) });
});

const login = asyncHandler(async (req, res) => {
  const data = pick(req.body, ['email', 'password']);
  if (!data.email || !data.password) return res.status(400).json({ message: 'Email and password are required.' });
  const user = await User.findOne({ email: data.email.toLowerCase() }).select('+password');
  if (!user || !(await user.comparePassword(data.password))) return res.status(401).json({ message: 'Email or password is incorrect.' });
  res.json({ user: user.toJSON(), token: createToken(user._id) });
});

module.exports = { register, login };
