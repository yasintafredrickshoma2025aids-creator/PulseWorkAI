const { Message, Notification } = require('../models/workspaceModels');
const { authenticateSocket } = require('./authenticateSocket');
const { authorizeWorkspaceMember, getWorkspaceCoMemberIds } = require('../services/workspaces');
const { sendPrivateMessage, markConversationRead } = require('../services/privateMessaging');
const { sendWorkspaceChatMessage } = require('../services/workspaceChat');

function idOf(value) {
  return String(value?._id || value?.id || value || '');
}

function acknowledge(ack, result) {
  if (typeof ack === 'function') ack(result);
}

function allowMessage(socket, maxMessagesPerMinute) {
  const now = Date.now();
  socket.data.messageWindow = socket.data.messageWindow.filter((time) => now - time < 60_000);
  if (socket.data.messageWindow.length >= maxMessagesPerMinute) return false;
  socket.data.messageWindow.push(now);
  return true;
}

function disconnectAtExpiry(socket, expiresAt) {
  let timer;
  const schedule = () => {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      socket.disconnect(true);
      return;
    }
    timer = setTimeout(schedule, Math.min(remaining, 2_147_483_647));
    timer.unref?.();
  };
  schedule();
  socket.once('disconnect', () => clearTimeout(timer));
}

function createWorkspaceSocket(io, {
  messageModel = Message,
  privateMessageModel = Message,
  notificationModel = Notification,
  maxMessagesPerMinute = 20,
} = {}) {
  const onlineSocketsByUser = new Map();
  io.isUserOnline = (targetUserId) => {
    const sockets = onlineSocketsByUser.get(String(targetUserId));
    return Boolean(sockets && sockets.size > 0);
  };

  async function notifyPresence(userId, online) {
    try {
      const coMemberIds = await getWorkspaceCoMemberIds(userId);
      for (const coMemberId of coMemberIds) {
        io.to(`user:${coMemberId}`).emit('presence:update', {
          userId: String(userId),
          online: Boolean(online),
        });
      }
    } catch {
      // Ignore presence broadcast failures when running with stubbed models or disconnected DB.
    }
  }

  io.use(async (socket, next) => {
    try {
      const user = await authenticateSocket(socket);
      socket.data.user = user;
      socket.data.messageWindow = [];
      next();
    } catch (error) {
      if (error.message !== 'Authentication required.') {
        console.error('Socket authentication failed:', error);
      }
      next(new Error('Authentication required.'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const userId = idOf(user);
    disconnectAtExpiry(socket, socket.data.sessionExpiresAt);
    socket.join(`user:${userId}`);
    if (!onlineSocketsByUser.has(userId)) {
      onlineSocketsByUser.set(userId, new Set());
    }
    const userSockets = onlineSocketsByUser.get(userId);
    const becameOnline = userSockets.size === 0;
    userSockets.add(socket.id);
    if (becameOnline) {
      notifyPresence(userId, true);
    }

    socket.on('disconnect', () => {
      const activeSockets = onlineSocketsByUser.get(userId);
      if (!activeSockets) return;
      activeSockets.delete(socket.id);
      if (activeSockets.size === 0) {
        onlineSocketsByUser.delete(userId);
        notifyPresence(userId, false);
      }
    });

    async function handleWorkspaceJoin(payload = {}, ack) {
      try {
        const workspaceId = String(payload.workspaceId || '');
        if (!/^[a-f\d]{24}$/i.test(workspaceId)) {
          return acknowledge(ack, { ok: false, error: 'Invalid workspace ID.' });
        }
        if (!await authorizeWorkspaceMember(user, workspaceId)) {
          return acknowledge(ack, { ok: false, error: 'Workspace access denied.' });
        }
        await socket.join(`workspace:${workspaceId}`);
        acknowledge(ack, { ok: true, workspaceId });
        socket.emit('workspace:joined', { workspaceId });
      } catch (error) {
        console.error('Socket workspace join failed:', error);
        acknowledge(ack, { ok: false, error: 'Unable to join workspace.' });
      }
    }

    socket.on('workspace:join', handleWorkspaceJoin);
    socket.on('workspace:activity:subscribe', handleWorkspaceJoin);

    socket.on('workspace:leave', (payload = {}) => {
      const workspaceId = String(payload.workspaceId || '');
      if (/^[a-f\d]{24}$/i.test(workspaceId)) socket.leave(`workspace:${workspaceId}`);
    });

    async function handleWorkspaceMessageSend(payload = {}, ack) {
      try {
        const workspaceId = String(payload.workspaceId || '');
        if (!/^[a-f\d]{24}$/i.test(workspaceId)) {
          return acknowledge(ack, { ok: false, error: 'A valid workspace and message (1–2000 characters) are required.' });
        }
        if (!socket.rooms.has(`workspace:${workspaceId}`)) {
          if (!await authorizeWorkspaceMember(user, workspaceId)) {
            return acknowledge(ack, { ok: false, error: 'Join an authorized workspace before sending messages.' });
          }
          await socket.join(`workspace:${workspaceId}`);
        }
        if (!allowMessage(socket, maxMessagesPerMinute)) {
          return acknowledge(ack, { ok: false, error: 'Message rate limit exceeded. Please wait.' });
        }
        const result = await sendWorkspaceChatMessage({
          io,
          sender: user,
          workspaceId,
          text: payload.text,
          messageModel,
        });
        acknowledge(ack, { ok: true, ...result });
      } catch (error) {
        if (!error.statusCode) console.error('Socket chat message failed:', error);
        acknowledge(ack, {
          ok: false,
          error: error.statusCode ? error.message : 'Message could not be sent.',
        });
      }
    }

    socket.on('chat:send', handleWorkspaceMessageSend);
    socket.on('workspace:message:send', handleWorkspaceMessageSend);

    socket.on('private:message:send', async (payload = {}, ack) => {
      try {
        if (!allowMessage(socket, maxMessagesPerMinute)) {
          return acknowledge(ack, { ok: false, error: 'Message rate limit exceeded. Please wait.' });
        }
        const result = await sendPrivateMessage({
          io,
          sender: user,
          recipientId: payload.recipientId,
          workspaceId: payload.workspaceId,
          content: payload.content,
          messageModel: privateMessageModel,
        });
        acknowledge(ack, { ok: true, ...result });
      } catch (error) {
        if (!error.statusCode) console.error('Socket private message failed:', error);
        acknowledge(ack, {
          ok: false,
          error: error.statusCode ? error.message : 'Message could not be sent.',
          status: error.statusCode || 500,
        });
      }
    });

    socket.on('private:conversation:read', async (payload = {}, ack) => {
      try {
        const result = await markConversationRead({
          io,
          user,
          otherUserId: payload.senderId,
          workspaceId: payload.workspaceId,
          messageModel: privateMessageModel,
        });
        acknowledge(ack, { ok: true, ...result });
      } catch (error) {
        if (!error.statusCode) console.error('Socket private conversation read failed:', error);
        acknowledge(ack, {
          ok: false,
          error: error.statusCode ? error.message : 'Conversation could not be marked as read.',
          status: error.statusCode || 500,
        });
      }
    });

    socket.on('notification:read', async (payload = {}, ack) => {
      try {
        const notificationId = String(payload.notificationId || '');
        if (!/^[a-f\d]{24}$/i.test(notificationId)) {
          return acknowledge(ack, { ok: false, error: 'Invalid notification ID.' });
        }
        const item = await notificationModel.findOneAndUpdate(
          { _id: notificationId, recipientId: userId, readAt: null },
          { $set: { readAt: new Date() } },
          { returnDocument: 'after' }
        );
        if (item) {
          io.to(`user:${userId}`).emit('notification:updated', item);
          const unreadCount = await notificationModel.countDocuments({ recipientId: userId, readAt: null });
          io.to(`user:${userId}`).emit('notification:count', { unreadCount });
        }
        acknowledge(ack, { ok: true });
      } catch (error) {
        console.error('Socket notification update failed:', error);
        acknowledge(ack, { ok: false, error: 'Notification could not be updated.' });
      }
    });

    async function handleNotificationReadAll(_payload = {}, ack) {
      try {
        const readAt = new Date();
        await notificationModel.updateMany(
          { recipientId: userId, readAt: null },
          { $set: { readAt } }
        );
        io.to(`user:${userId}`).emit('notification:read_all', { readAt });
        io.to(`user:${userId}`).emit('notification:count', { unreadCount: 0 });
        acknowledge(ack, { ok: true, unreadCount: 0, readAt });
      } catch (error) {
        console.error('Socket mark all notifications read failed:', error);
        acknowledge(ack, { ok: false, error: 'Notifications could not be updated.' });
      }
    }

    socket.on('notification:read_all', handleNotificationReadAll);
    socket.on('notification:read-all', handleNotificationReadAll);
  });

  return io;
}

module.exports = { createWorkspaceSocket };
