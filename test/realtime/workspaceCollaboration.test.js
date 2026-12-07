const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const { publishWorkspaceEvent } = require('../../realtime/publishWorkspaceEvent');
const { sendWorkspaceChatMessage } = require('../../services/workspaceChat');

function makeIo() {
  const events = [];
  return {
    events,
    to(room) {
      return {
        emit(event, payload) {
          events.push({ room, event, payload });
        },
      };
    },
  };
}

function makeModels({ ownerId, memberIds = [] }) {
  const activities = [];
  const notifications = [];
  const messages = [];

  const workspaceModel = {
    findById() {
      return { select: () => ({ lean: async () => ({ _id: 'ws1', owner: ownerId }) }) };
    },
  };
  const membershipModel = {
    find() {
      return { select: () => ({ lean: async () => memberIds.map((userId) => ({ userId })) }) };
    },
  };
  const activityModel = {
    async updateOne(filter, update) {
      if (activities.some((a) => a.dedupeKey === filter.dedupeKey)) return { upsertedCount: 0 };
      activities.push({
        _id: new mongoose.Types.ObjectId(),
        ...update.$setOnInsert,
        createdAt: new Date(),
      });
      return { upsertedCount: 1 };
    },
    async findOne(filter) {
      return activities.find((a) => a.dedupeKey === filter.dedupeKey) || null;
    },
  };
  const notificationModel = {
    async updateOne(filter, update) {
      const exists = notifications.some(
        (n) => String(n.eventId) === String(filter.eventId) && String(n.recipientId) === String(filter.recipientId)
      );
      if (exists) return { upsertedCount: 0 };
      notifications.push({
        _id: new mongoose.Types.ObjectId(),
        ...update.$setOnInsert,
        createdAt: new Date(),
      });
      return { upsertedCount: 1 };
    },
    async findOne(filter) {
      return notifications.find(
        (n) => String(n.eventId) === String(filter.eventId) && String(n.recipientId) === String(filter.recipientId)
      ) || null;
    },
    async countDocuments(filter) {
      return notifications.filter(
        (n) => String(n.recipientId) === String(filter.recipientId) && (filter.readAt === null ? n.readAt === null : true)
      ).length;
    },
  };
  const messageModel = {
    async create(data) {
      const saved = { _id: new mongoose.Types.ObjectId(), ...data, createdAt: new Date() };
      messages.push(saved);
      return saved;
    },
  };

  return {
    activities,
    notifications,
    messages,
    workspaceModel,
    membershipModel,
    activityModel,
    notificationModel,
    messageModel,
  };
}

test('publishWorkspaceEvent deduplicates activities and notifies co-members without duplicates', async () => {
  const io = makeIo();
  const ownerId = '507f1f77bcf86cd799439001';
  const dinaId = '507f1f77bcf86cd799439002';
  const shomaId = '507f1f77bcf86cd799439003';
  const workspaceId = '507f1f77bcf86cd799439010';
  const stores = makeModels({ ownerId, memberIds: [dinaId, shomaId] });

  const payload = {
    io,
    workspaceId,
    actor: { _id: ownerId, name: 'Yasinta' },
    eventType: 'task.created',
    description: 'created task "Launch"',
    dedupeKey: 'task:1:1:created',
    ...stores,
  };

  const first = await publishWorkspaceEvent(payload);
  const second = await publishWorkspaceEvent(payload);
  assert.equal(first._id, second._id);
  assert.equal(stores.activities.length, 1);
  assert.equal(stores.notifications.length, 2);
  assert.deepEqual(
    stores.notifications.map((n) => String(n.recipientId)).sort(),
    [dinaId, shomaId]
  );
  assert.equal(io.events.filter((e) => e.event === 'notification:new').length, 2);
});

test('sendWorkspaceChatMessage enforces workspace membership and separates team messages from private messages', async () => {
  const io = makeIo();
  const yasintaId = '507f1f77bcf86cd799439001';
  const dinaId = '507f1f77bcf86cd799439002';
  const outsiderId = '507f1f77bcf86cd799439099';
  const workspaceId = '507f1f77bcf86cd799439010';
  const stores = makeModels({ ownerId: yasintaId, memberIds: [dinaId] });

  await assert.rejects(
    sendWorkspaceChatMessage({
      io,
      sender: { _id: outsiderId, name: 'Outsider' },
      workspaceId,
      text: 'Intruder',
      messageModel: stores.messageModel,
      isWorkspaceMember: async (user) => String(user._id) === yasintaId,
    }),
    (err) => err.statusCode === 403
  );
  assert.equal(stores.messages.length, 0);

  const result = await sendWorkspaceChatMessage({
    io,
    sender: { _id: yasintaId, name: 'Yasinta' },
    workspaceId,
    text: '  Hello team!  ',
    messageModel: stores.messageModel,
    isWorkspaceMember: async () => true,
    publishEvent: (opts) => publishWorkspaceEvent({ ...opts, ...stores }),
  });

  assert.equal(result.message.text, 'Hello team!');
  assert.equal(stores.messages.length, 1);
  assert.equal(stores.messages[0].senderId, undefined);
  assert.equal(stores.messages[0].recipientId, undefined);
  assert.equal(stores.activities.length, 1);
  assert.equal(stores.notifications.length, 1);
  assert.equal(String(stores.notifications[0].recipientId), dinaId);
  assert.ok(io.events.some((e) => e.room === `workspace:${workspaceId}` && e.event === 'chat:new'));
});
