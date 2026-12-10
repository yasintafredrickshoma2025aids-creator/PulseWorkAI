const mongoose = require('mongoose');
const { Activity, Message, Notification } = require('../models/workspaceModels');
const { ensurePersonalWorkspace, authorizeWorkspace } = require('../services/workspaces');
const { sendWorkspaceChatMessage } = require('../services/workspaceChat');
const asyncHandler = require('../utils/asyncHandler');

function pagination(req, res) {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 30 : Number(req.query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    res.status(400).json({ message: 'Page must be a positive integer and limit must be between 1 and 100.' });
    return null;
  }
  return { page, limit, skip: (page - 1) * limit };
}

const getPersonalWorkspace = asyncHandler(async (req, res) => {
  const workspace = await ensurePersonalWorkspace(req.user);
  res.json({ workspace: { _id: workspace._id, name: workspace.name } });
});

const requireWorkspaceAccess = asyncHandler(async (req, res, next) => {
  const workspaceId = req.params.workspaceId;
  if (!mongoose.isValidObjectId(workspaceId)) {
    return res.status(400).json({ message: 'Invalid workspace ID.' });
  }
  if (!await authorizeWorkspace(req.user, workspaceId)) {
    return res.status(403).json({ message: 'Workspace access denied.' });
  }
  return next();
});

const listActivity = asyncHandler(async (req, res) => {
  const page = pagination(req, res);
  if (!page) return;
  const filter = { workspaceId: req.params.workspaceId };
  const [items, total] = await Promise.all([
    Activity.find(filter).sort({ createdAt: -1, _id: -1 }).skip(page.skip).limit(page.limit).lean(),
    Activity.countDocuments(filter),
  ]);
  res.json({ items, page: page.page, limit: page.limit, total, pages: Math.ceil(total / page.limit) });
});

const listNotifications = asyncHandler(async (req, res) => {
  const page = pagination(req, res);
  if (!page) return;
  const filter = { workspaceId: req.params.workspaceId, recipientId: req.user._id };
  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip(page.skip).limit(page.limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...filter, readAt: null }),
  ]);
  res.json({ items, unreadCount, page: page.page, limit: page.limit, total, pages: Math.ceil(total / page.limit) });
});

const listUserNotifications = asyncHandler(async (req, res) => {
  const page = pagination(req, res);
  if (!page) return;
  const filter = { recipientId: req.user._id };
  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1, _id: -1 }).skip(page.skip).limit(page.limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...filter, readAt: null }),
  ]);
  res.json({ items, unreadCount, page: page.page, limit: page.limit, total, pages: Math.ceil(total / page.limit) });
});

const listMessages = asyncHandler(async (req, res) => {
  const page = pagination(req, res);
  if (!page) return;
  const filter = { workspaceId: req.params.workspaceId, senderId: { $exists: false } };
  const [items, total] = await Promise.all([
    Message.find(filter).sort({ createdAt: -1, _id: -1 }).skip(page.skip).limit(page.limit).lean(),
    Message.countDocuments(filter),
  ]);
  res.json({
    items: items.reverse(),
    page: page.page,
    limit: page.limit,
    total,
    pages: Math.ceil(total / page.limit),
  });
});

const sendWorkspaceMessage = asyncHandler(async (req, res) => {
  const result = await sendWorkspaceChatMessage({
    io: req.app.get('io'),
    sender: req.user,
    workspaceId: req.params.workspaceId,
    text: req.body?.text,
  });
  res.status(201).json(result);
});

const markNotificationRead = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.notificationId)) {
    return res.status(400).json({ message: 'Invalid notification ID.' });
  }
  const existing = await Notification.findById(req.params.notificationId).select('recipientId').lean();
  if (!existing) return res.status(404).json({ message: 'Notification not found.' });
  if (String(existing.recipientId) !== String(req.user._id)) {
    return res.status(403).json({ message: 'You cannot access or update another user\'s notification.' });
  }

  const filter = { _id: req.params.notificationId, recipientId: req.user._id };
  let item = await Notification.findOneAndUpdate(
    { ...filter, readAt: null },
    { $set: { readAt: new Date() } },
    { returnDocument: 'after' }
  ).lean();
  if (!item) item = await Notification.findOne(filter).lean();
  if (!item) return res.status(404).json({ message: 'Notification not found.' });

  const io = req.app.get('io');
  const unreadCount = await Notification.countDocuments({ recipientId: req.user._id, readAt: null });
  io.to(`user:${req.user._id}`).emit('notification:updated', item);
  io.to(`user:${req.user._id}`).emit('notification:count', { unreadCount });
  res.json({ item, unreadCount });
});

const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const readAt = new Date();
  const result = await Notification.updateMany(
    { recipientId: req.user._id, readAt: null },
    { $set: { readAt } }
  );
  const io = req.app.get('io');
  io.to(`user:${req.user._id}`).emit('notification:read_all', { readAt });
  io.to(`user:${req.user._id}`).emit('notification:count', { unreadCount: 0 });
  res.json({
    updatedCount: result?.modifiedCount || 0,
    unreadCount: 0,
    readAt,
  });
});

module.exports = {
  getPersonalWorkspace,
  requireWorkspaceAccess,
  listActivity,
  listNotifications,
  listUserNotifications,
  listMessages,
  sendWorkspaceMessage,
  markNotificationRead,
  markAllNotificationsRead,
};
