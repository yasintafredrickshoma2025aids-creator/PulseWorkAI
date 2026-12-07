const mongoose = require('mongoose');
const { Message } = require('../models/workspaceModels');
const { authorizeWorkspaceMember } = require('./workspaces');

function requestError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function actorDetails(user) {
  return { userId: user._id, name: String(user.name || 'Workspace member').slice(0, 80) };
}

function messagePayload(message) {
  return {
    _id: String(message._id),
    workspaceId: String(message.workspaceId),
    senderId: String(message.senderId),
    recipientId: String(message.recipientId),
    sender: {
      userId: String(message.sender.userId),
      name: message.sender.name,
    },
    content: message.content,
    readAt: message.readAt,
    createdAt: message.createdAt,
  };
}

async function assertConversationAccess(user, otherUserId, workspaceId, isWorkspaceMember) {
  if (!mongoose.isValidObjectId(workspaceId) || !mongoose.isValidObjectId(otherUserId)) {
    throw requestError(400, 'Invalid workspace or member ID.');
  }
  if (String(user._id) === String(otherUserId)) {
    throw requestError(400, 'Choose another workspace member.');
  }
  const [userIsMember, otherUserIsMember] = await Promise.all([
    isWorkspaceMember(user, workspaceId),
    isWorkspaceMember({ _id: otherUserId }, workspaceId),
  ]);
  if (!userIsMember || !otherUserIsMember) {
    throw requestError(403, 'Both users must be active members of this workspace.');
  }
  return { otherUserId: String(otherUserId) };
}

async function sendPrivateMessage({
  io,
  sender,
  recipientId,
  workspaceId,
  content,
  messageModel = Message,
  isWorkspaceMember = authorizeWorkspaceMember,
}) {
  if (!io) throw new Error('Socket.IO is not available.');
  if (typeof content !== 'string') throw requestError(400, 'Message content must be text.');
  const normalizedContent = content.trim();
  if (!normalizedContent || normalizedContent.length > 2000) {
    throw requestError(400, 'Message content must contain 1–2000 characters.');
  }

  await assertConversationAccess(sender, recipientId, workspaceId, isWorkspaceMember);
  const saved = await messageModel.create({
    workspaceId,
    senderId: sender._id,
    recipientId,
    sender: actorDetails(sender),
    content: normalizedContent,
    readAt: null,
  });
  const message = messagePayload(saved);
  const [unreadCount, conversationUnreadCount] = await Promise.all([
    messageModel.countDocuments({
      workspaceId,
      recipientId,
      senderId: { $exists: true },
      readAt: null,
    }),
    messageModel.countDocuments({
      workspaceId,
      senderId: sender._id,
      recipientId,
      readAt: null,
    }),
  ]);
  io.to(`user:${sender._id}`).emit('private:message:new', message);
  io.to(`user:${recipientId}`).emit('private:message:new', message);
  io.to(`user:${recipientId}`).emit('private:unread_count', { workspaceId: String(workspaceId), unreadCount });
  io.to(`user:${recipientId}`).emit('private:conversation:unread_count', {
    workspaceId: String(workspaceId),
    contactId: String(sender._id),
    unreadCount: conversationUnreadCount,
  });
  return { message, unreadCount };
}

async function markConversationRead({
  io,
  user,
  otherUserId,
  workspaceId,
  messageModel = Message,
  isWorkspaceMember = authorizeWorkspaceMember,
}) {
  if (!io) throw new Error('Socket.IO is not available.');
  await assertConversationAccess(user, otherUserId, workspaceId, isWorkspaceMember);
  const filter = {
    workspaceId,
    senderId: otherUserId,
    recipientId: user._id,
    readAt: null,
  };
  const unreadMessages = await messageModel.find(filter).select('_id').lean();
  const readAt = new Date();
  const messageIds = unreadMessages.map((message) => message._id);
  if (messageIds.length) {
    await messageModel.updateMany(
      { ...filter, _id: { $in: messageIds } },
      { $set: { readAt } }
    );
    io.to(`user:${otherUserId}`).emit('private:message:read', {
      workspaceId: String(workspaceId),
      readerId: String(user._id),
      messageIds: messageIds.map(String),
      readAt,
    });
  }
  const [unreadCount, conversationUnreadCount] = await Promise.all([
    messageModel.countDocuments({
      workspaceId,
      recipientId: user._id,
      senderId: { $exists: true },
      readAt: null,
    }),
    messageModel.countDocuments({
      workspaceId,
      senderId: otherUserId,
      recipientId: user._id,
      readAt: null,
    }),
  ]);
  io.to(`user:${user._id}`).emit('private:unread_count', { workspaceId: String(workspaceId), unreadCount });
  io.to(`user:${user._id}`).emit('private:conversation:unread_count', {
    workspaceId: String(workspaceId),
    contactId: String(otherUserId),
    unreadCount: conversationUnreadCount,
  });
  return { readCount: messageIds.length, unreadCount, conversationUnreadCount };
}

module.exports = {
  assertConversationAccess,
  sendPrivateMessage,
  markConversationRead,
};
