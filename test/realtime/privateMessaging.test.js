const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const { Message } = require('../../models/workspaceModels');
const WorkspaceMembership = require('../../models/WorkspaceMembership');
const { authorizeWorkspaceMember } = require('../../services/workspaces');
const {
  markConversationRead,
  sendPrivateMessage,
} = require('../../services/privateMessaging');

const workspaceId = '507f1f77bcf86cd799439001';
const senderId = '507f1f77bcf86cd799439002';
const recipientId = '507f1f77bcf86cd799439003';
const outsideUserId = '507f1f77bcf86cd799439004';
const sender = { _id: senderId, name: 'Yasinta' };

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

function memberCheck(ids = [senderId, recipientId]) {
  return async (user, requestedWorkspaceId) =>
    requestedWorkspaceId === workspaceId && ids.includes(String(user._id));
}

test('workspace members and owner are authorized; pending and unrelated users are not', async () => {
  const workspaceModel = {
    exists: async ({ _id, owner }) => (_id === workspaceId && owner === senderId ? { _id } : null),
  };
  const membershipModel = {
    exists: async ({ workspaceId: id, userId, status }) => (
      id === workspaceId && status === 'active' && userId === recipientId ? { _id: userId } : null
    ),
  };
  const userModel = {
    exists: async ({ _id }) => ([senderId, recipientId, outsideUserId].includes(String(_id)) ? { _id } : null),
  };
  const models = { workspaceModel, membershipModel, userModel };

  assert.equal(await authorizeWorkspaceMember({ _id: senderId }, workspaceId, models), true);
  assert.equal(await authorizeWorkspaceMember({ _id: recipientId }, workspaceId, models), true);
  assert.equal(await authorizeWorkspaceMember({ _id: outsideUserId }, workspaceId, models), false);
  assert.equal(await authorizeWorkspaceMember({ _id: outsideUserId }, '507f1f77bcf86cd799439099', models), false);
  assert.equal(await authorizeWorkspaceMember({}, workspaceId, models), false);
});

test('private message schema validates private records, preserves group messages, and declares conversation indexes', async () => {
  const message = new Message({
    workspaceId,
    senderId,
    recipientId,
    sender: { userId: senderId, name: 'Yasinta' },
    content: 'Hi Dina',
    readAt: null,
  });
  await message.validate();
  assert.equal(message.content, 'Hi Dina');

  const groupMessage = new Message({
    workspaceId,
    sender: { userId: senderId, name: 'Yasinta' },
    text: 'Existing workspace chat message',
  });
  await groupMessage.validate();

  const invalidMessage = new Message({
    workspaceId,
    senderId,
    sender: { userId: senderId, name: 'Yasinta' },
    content: 'Hi',
  });
  await assert.rejects(invalidMessage.validate(), /recipientId/);

  const indexes = Message.schema.indexes().map(([keys]) => keys);
  assert.ok(indexes.some((keys) => keys.workspaceId && keys.senderId && keys.recipientId));
  assert.ok(indexes.some((keys) => keys.workspaceId && keys.recipientId && keys.readAt));
  assert.ok(WorkspaceMembership.schema.indexes().some(([keys, options]) =>
    keys.workspaceId && keys.userId && options.unique
  ));
});

test('persists a validated private message and emits it only to its two participants', async () => {
  const io = makeIo();
  const savedRecords = [];
  const messageModel = {
    async create(record) {
      const saved = {
        ...record,
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
      };
      savedRecords.push(saved);
      return saved;
    },
    async countDocuments(filter) {
      return filter.senderId && typeof filter.senderId === 'object' ? 4 : 1;
    },
  };

  const result = await sendPrivateMessage({
    io,
    sender,
    recipientId,
    workspaceId,
    content: '  Hi Dina  ',
    messageModel,
    isWorkspaceMember: memberCheck(),
  });

  assert.equal(savedRecords.length, 1);
  assert.equal(savedRecords[0].senderId, senderId);
  assert.equal(savedRecords[0].recipientId, recipientId);
  assert.equal(savedRecords[0].content, 'Hi Dina');
  assert.equal(savedRecords[0].readAt, null);
  assert.deepEqual(io.events.slice(0, 2).map(({ room, event }) => [room, event]), [
    [`user:${senderId}`, 'private:message:new'],
    [`user:${recipientId}`, 'private:message:new'],
  ]);
  assert.ok(io.events.every(({ room }) => [senderId, recipientId].some((id) => room === `user:${id}`)));
  assert.equal(result.message.content, 'Hi Dina');
  assert.equal(result.unreadCount, 4);
});

test('rejects unauthorized and invalid private messages before writing or emitting', async () => {
  const io = makeIo();
  let writes = 0;
  const messageModel = {
    async create() { writes += 1; },
    async countDocuments() { return 0; },
  };

  await assert.rejects(
    sendPrivateMessage({
      io,
      sender,
      recipientId: outsideUserId,
      workspaceId,
      content: 'Secret',
      messageModel,
      isWorkspaceMember: memberCheck(),
    }),
    (error) => error.statusCode === 403
  );
  await assert.rejects(
    sendPrivateMessage({
      io,
      sender,
      recipientId,
      workspaceId,
      content: '   ',
      messageModel,
      isWorkspaceMember: memberCheck(),
    }),
    (error) => error.statusCode === 400
  );
  assert.equal(writes, 0);
  assert.equal(io.events.length, 0);
});

test('marks only incoming conversation messages read and sends read receipts', async () => {
  const io = makeIo();
  const readIds = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
  let updateFilter;
  let updateValues;
  let countCalls = 0;
  const messageModel = {
    find(filter) {
      assert.equal(String(filter.senderId), recipientId);
      assert.equal(String(filter.recipientId), senderId);
      return { select: () => ({ lean: async () => readIds.map((_id) => ({ _id })) }) };
    },
    async updateMany(filter, update) {
      updateFilter = filter;
      updateValues = update;
    },
    async countDocuments() {
      countCalls += 1;
      return countCalls === 1 ? 2 : 0;
    },
  };

  const result = await markConversationRead({
    io,
    user: sender,
    otherUserId: recipientId,
    workspaceId,
    messageModel,
    isWorkspaceMember: memberCheck(),
  });

  assert.deepEqual(updateFilter._id.$in, readIds);
  assert.ok(updateValues.$set.readAt instanceof Date);
  assert.equal(result.readCount, 2);
  assert.equal(result.unreadCount, 2);
  assert.equal(result.conversationUnreadCount, 0);
  assert.ok(io.events.some(({ room, event, payload }) =>
    room === `user:${recipientId}` && event === 'private:message:read' &&
    payload.messageIds.length === 2
  ));
  assert.ok(io.events.some(({ room, event }) =>
    room === `user:${senderId}` && event === 'private:unread_count'
  ));
});
