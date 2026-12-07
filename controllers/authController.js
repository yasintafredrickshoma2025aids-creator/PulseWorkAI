const jwt = require('jsonwebtoken');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { pick } = require('../utils/sanitize');
const { COOKIE_NAME, getSessionLifetime, getSessionCookieOptions, clearSessionCookie } = require('../utils/sessionCookie');
const Workspace = require('../models/Workspace');
const { ensurePersonalWorkspace } = require('../services/workspaces');
const {
  isValidEmail,
  isValidPassword,
  normalizeEmail,
} = require('../utils/authValidation');

function logAuthDiagnostic(stage, normalizedEmail, details = {}) {
  console.info('[auth-diagnostic]', {
    stage,
    normalizedEmail,
    database: User.db.name || 'unknown',
    ...details,
  });
}

function createToken(userId, version = 0) {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters.');
  const { expiresIn } = getSessionLifetime();
  return jwt.sign({ version }, process.env.JWT_SECRET, { subject: userId.toString(), expiresIn });
}

const register = asyncHandler(async (req, res) => {
  const data = pick(req.body, ['name', 'email']);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const name = data.name;
  const email = normalizeEmail(data.email);
  if (typeof name !== 'string' || name.length < 2 || name.length > 80 || !email || !password) {
    return res.status(400).json({ message: 'Name, email and password are required.' });
  }
  if (!isValidEmail(email)) return res.status(400).json({ message: 'Enter a valid email address.' });
  if (!isValidPassword(password)) {
    return res.status(400).json({ message: 'Password must be 12–128 characters and include uppercase, lowercase, a number and a symbol.' });
  }
  const existingUser = await User.exists({ email });
  logAuthDiagnostic('registration.email_lookup', email, { userFound: Boolean(existingUser) });
  if (existingUser) return res.status(409).json({ message: 'An account with this email already exists.' });
  const user = await User.create({ name, email, password, role: 'member' });
  try {
    const workspace = await Workspace.create({ owner: user._id, name: `${user.name}'s Workspace` });
    user.workspaceId = workspace._id;
    await user.save();
  } catch (error) {
    try {
      await Workspace.deleteOne({ owner: user._id });
      await User.deleteOne({ _id: user._id });
    } catch (cleanupError) {
      console.error('Failed to clean up an account after workspace provisioning failed:', cleanupError);
    }
    throw error;
  }
  logAuthDiagnostic('registration.user_saved', email);
  res.cookie(COOKIE_NAME, createToken(user._id, user.tokenVersion), getSessionCookieOptions());
  res.status(201).json({ message: 'Account created successfully.', user: user.toJSON() });
});

const login = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return res.status(400).json({ message: 'Email and password are required.' });
  if (!isValidEmail(email)) return res.status(400).json({ message: 'Enter a valid email address.' });
  const user = await User.findOne({ email }).select('+password +tokenVersion');
  logAuthDiagnostic('login.email_lookup', email, { userFound: Boolean(user) });
  if (!user) return res.status(401).json({ message: 'Email or password is incorrect.' });
  const passwordMatches = await user.comparePassword(password);
  logAuthDiagnostic('login.password_compare', email, { passwordMatches });
  if (!passwordMatches) return res.status(401).json({ message: 'Email or password is incorrect.' });
  if (user.role === 'user') {
    user.role = 'member';
    await user.save();
  }
  await ensurePersonalWorkspace(user);
  res.cookie(COOKIE_NAME, createToken(user._id, user.tokenVersion), getSessionCookieOptions());
  logAuthDiagnostic('login.authenticated', email, { role: user.role });
  res.json({ message: 'Logged in successfully.', user: user.toJSON() });
});

const currentUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('name email role createdAt updatedAt');
  if (!user) return res.status(401).json({ message: 'User account not found.' });
  res.json({ user });
});

const logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.[COOKIE_NAME];
  if (token && process.env.JWT_SECRET) {
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(payload.sub).select('+tokenVersion');
      if (user && (payload.version || 0) === user.tokenVersion) {
        user.tokenVersion += 1;
        await user.save();
        req.app.get('io')?.in(`user:${user._id}`).disconnectSockets(true);
      }
    } catch (error) {
      if (error.name !== 'JsonWebTokenError' && error.name !== 'TokenExpiredError' && error.name !== 'NotBeforeError') throw error;
    }
  }
  clearSessionCookie(res);
  res.json({ message: 'Logged out successfully.' });
});

module.exports = { register, login, currentUser, logout };
