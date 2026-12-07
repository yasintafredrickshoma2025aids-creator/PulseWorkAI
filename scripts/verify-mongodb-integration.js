const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { io: createSocketClient } = require(require.resolve('socket.io-client', {
  paths: [__dirname, path.resolve(__dirname, '../../PulseWorks_AI_Project/pulseworks-ai')],
}));

const User = require('../models/User');
const Task = require('../models/Task');
const Workspace = require('../models/Workspace');
const WorkspaceMembership = require('../models/WorkspaceMembership');
const { Activity, Notification, Message } = require('../models/workspaceModels');
const { COOKIE_NAME } = require('../utils/sessionCookie');
const { authorizeWorkspaceMember } = require('../services/workspaces');
const { publishWorkspaceEvent } = require('../realtime/publishWorkspaceEvent');
const { sendWorkspaceChatMessage } = require('../services/workspaceChat');
const { sendPrivateMessage, markConversationRead } = require('../services/privateMessaging');

async function cleanupTemporaryCollections(conn, testDbName, models) {
  if (!testDbName.startsWith('pulseworks_verify_') || testDbName === 'pulseworks' || conn.name !== testDbName) {
    throw new Error(`Refusing cleanup on unexpected database "${conn.name}".`);
  }

  const dropped = [];
  const cleared = [];
  const denied = [];

  for (const model of models) {
    const collectionName = model.collection.collectionName;
    try {
      await model.collection.drop();
      dropped.push(collectionName);
    } catch (dropError) {
      if (dropError?.code === 26 || dropError?.codeName === 'NamespaceNotFound') {
        continue;
      }
      try {
        const result = await model.deleteMany({});
        cleared.push(`${collectionName} (${result.deletedCount || 0} docs)`);
      } catch (deleteError) {
        denied.push({
          collection: collectionName,
          reason: deleteError?.message || dropError?.message || 'Cleanup not permitted.',
        });
      }
    }
  }

  if (dropped.length) {
    console.log(`Dropped temporary collections in "${testDbName}": ${dropped.join(', ')}`);
  }
  if (cleared.length) {
    console.log(`Cleared temporary documents in "${testDbName}" (dropCollection not permitted): ${cleared.join(', ')}`);
  }
  if (denied.length) {
    console.warn(`Cleanup incomplete in "${testDbName}" due to database permissions:`);
    for (const item of denied) {
      console.warn(`- ${item.collection}: ${item.reason}`);
    }
  }
}

function connectSocket(baseUrl, cookie) {
  return new Promise((resolve, reject) => {
    const socket = createSocketClient(baseUrl, {
      transports: ['websocket'],
      extraHeaders: { Cookie: cookie, Origin: 'http://localhost:5173' },
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function waitForEvent(socket, eventName, predicate = () => true, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for ${eventName}`));
    }, timeoutMs);
    function handler(payload) {
      if (predicate(payload)) {
        clearTimeout(timer);
        socket.off(eventName, handler);
        resolve(payload);
      }
    }
    socket.on(eventName, handler);
  });
}

function emitWithAck(socket, eventName, payload) {
  return new Promise((resolve) => {
    socket.emit(eventName, payload, resolve);
  });
}

async function run() {
  const baseUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!baseUri) {
    throw new Error('MONGODB_URI or MONGO_URI is required to run database integration verification.');
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET must be set (at least 32 characters) in .env.');
  }

  // 1. Verify existing real pulseworks DB shared workspace authorization for norashoma & pulseworks.test (read-only check)
  const prodConn = await mongoose.createConnection(baseUri, {
    dbName: 'pulseworks',
    serverSelectionTimeoutMS: 10000,
  }).asPromise();
  try {
    const ProdUser = prodConn.model('User', User.schema);
    const ProdWorkspace = prodConn.model('Workspace', Workspace.schema);
    const ProdMembership = prodConn.model('WorkspaceMembership', WorkspaceMembership.schema);
    const nora = await ProdUser.findOne({ email: 'norashoma@gmail.com' }).select('_id name email workspaceId').lean();
    const pulse = await ProdUser.findOne({ email: 'pulseworks.test@gmail.com' }).select('_id name email workspaceId').lean();
    assert.ok(nora && pulse, 'Expected both norashoma@gmail.com and pulseworks.test@gmail.com in pulseworks DB.');

    const sharedMembership = await ProdMembership.findOne({
      status: 'active',
      $or: [
        { userId: pulse._id, workspaceId: nora.workspaceId },
        { userId: nora._id, workspaceId: pulse.workspaceId },
      ],
    }).lean();
    assert.ok(sharedMembership, 'Expected an active shared WorkspaceMembership between norashoma and pulseworks.test.');
    const checkProdMember = (user, wsId) => authorizeWorkspaceMember(user, wsId, {
      workspaceModel: ProdWorkspace,
      membershipModel: ProdMembership,
      userModel: ProdUser,
    });
    assert.equal(await checkProdMember(nora, sharedMembership.workspaceId), true);
    assert.equal(await checkProdMember(pulse, sharedMembership.workspaceId), true);
    console.log(`Verified active shared workspace ${sharedMembership.workspaceId} for norashoma@gmail.com and pulseworks.test@gmail.com in pulseworks DB.`);
  } finally {
    await prodConn.close();
  }

  // 2. Run full live Socket.IO + HTTP + MongoDB verification against isolated temporary DB
  const testDbName = `pulseworks_verify_${Date.now()}`;
  const conn = await mongoose.createConnection(baseUri, {
    dbName: testDbName,
    serverSelectionTimeoutMS: 10000,
  }).asPromise();

  const TestUser = conn.model('User', User.schema);
  const TestTask = conn.model('Task', Task.schema);
  const TestWorkspace = conn.model('Workspace', Workspace.schema);
  const TestMembership = conn.model('WorkspaceMembership', WorkspaceMembership.schema);
  const TestActivity = conn.model('WorkspaceActivity', Activity.schema);
  const TestNotification = conn.model('WorkspaceNotification', Notification.schema);
  const TestMessage = conn.model('WorkspaceMessage', Message.schema);

  const checkMember = (user, workspaceId) => authorizeWorkspaceMember(user, workspaceId, {
    workspaceModel: TestWorkspace,
    membershipModel: TestMembership,
    userModel: TestUser,
  });
  const publishEvent = (opts) => publishWorkspaceEvent({
    ...opts,
    workspaceModel: TestWorkspace,
    membershipModel: TestMembership,
    activityModel: TestActivity,
    notificationModel: TestNotification,
  });

  let io;
  let httpServer;
  let socketA;
  let socketB;
  let socketOutsider;

  try {
    await Promise.all([
      TestUser.init(),
      TestTask.init(),
      TestWorkspace.init(),
      TestMembership.init(),
      TestActivity.init(),
      TestNotification.init(),
      TestMessage.init(),
    ]);

    const [u1, u2, u3] = await Promise.all([
      TestUser.create({ name: 'yasinta fredick', email: 'verify-nora@ephemeral.test', password: 'VerifyStrong!2026' }),
      TestUser.create({ name: 'yasinta', email: 'verify-pulse@ephemeral.test', password: 'VerifyStrong!2026' }),
      TestUser.create({ name: 'Outsider', email: 'verify-outsider@ephemeral.test', password: 'VerifyStrong!2026' }),
    ]);
    const ws = await TestWorkspace.create({ owner: u1._id, name: 'Verify Shared Workspace' });
    await TestMembership.create({ workspaceId: ws._id, userId: u2._id, invitedBy: u1._id, status: 'active', acceptedAt: new Date() });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    httpServer = http.createServer(app);
    io = new Server(httpServer);

    io.use(async (socket, next) => {
      try {
        const cookieHeader = socket.handshake.headers.cookie || '';
        const token = cookieHeader.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${COOKIE_NAME}=`))?.split('=')[1];
        if (!token) return next(new Error('Authentication required.'));
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        const user = await TestUser.findById(payload.sub).select('name role workspaceId');
        if (!user) return next(new Error('Authentication required.'));
        socket.data.user = user;
        return next();
      } catch {
        return next(new Error('Authentication required.'));
      }
    });

    io.on('connection', (socket) => {
      const user = socket.data.user;
      socket.join(`user:${user._id}`);
      socket.on('workspace:join', async (payload = {}, ack) => {
        const workspaceId = String(payload.workspaceId || '');
        if (!await checkMember(user, workspaceId)) {
          return ack?.({ ok: false, error: 'Workspace access denied.' });
        }
        await socket.join(`workspace:${workspaceId}`);
        socket.emit('workspace:joined', { workspaceId });
        return ack?.({ ok: true, workspaceId });
      });
      socket.on('chat:send', async (payload = {}, ack) => {
        try {
          const result = await sendWorkspaceChatMessage({
            io,
            sender: user,
            workspaceId: payload.workspaceId,
            text: payload.text,
            messageModel: TestMessage,
            isWorkspaceMember: checkMember,
            publishEvent,
          });
          ack?.({ ok: true, ...result });
        } catch (err) {
          ack?.({ ok: false, error: err.message });
        }
      });
      socket.on('private:message:send', async (payload = {}, ack) => {
        try {
          const result = await sendPrivateMessage({
            io,
            sender: user,
            recipientId: payload.recipientId,
            workspaceId: payload.workspaceId,
            content: payload.content,
            messageModel: TestMessage,
            isWorkspaceMember: checkMember,
          });
          ack?.({ ok: true, ...result });
        } catch (err) {
          ack?.({ ok: false, error: err.message });
        }
      });
    });

    app.get('/api/workspaces/:workspaceId/messages', async (req, res) => {
      const token = req.cookies?.[COOKIE_NAME];
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const user = await TestUser.findById(payload.sub).lean();
      if (!await checkMember(user, req.params.workspaceId)) {
        return res.status(403).json({ message: 'Workspace membership is required.' });
      }
      const items = await TestMessage.find({ workspaceId: req.params.workspaceId, senderId: { $exists: false } })
        .sort({ createdAt: 1, _id: 1 }).lean();
      return res.json({ items });
    });

    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

    const cookieA = `${COOKIE_NAME}=${jwt.sign({ version: 0 }, process.env.JWT_SECRET, { subject: String(u1._id), expiresIn: '1h' })}`;
    const cookieB = `${COOKIE_NAME}=${jwt.sign({ version: 0 }, process.env.JWT_SECRET, { subject: String(u2._id), expiresIn: '1h' })}`;
    const cookieOutsider = `${COOKIE_NAME}=${jwt.sign({ version: 0 }, process.env.JWT_SECRET, { subject: String(u3._id), expiresIn: '1h' })}`;

    socketA = await connectSocket(baseUrl, cookieA);
    socketB = await connectSocket(baseUrl, cookieB);
    socketOutsider = await connectSocket(baseUrl, cookieOutsider);

    const wsId = String(ws._id);
    assert.equal((await emitWithAck(socketA, 'workspace:join', { workspaceId: wsId })).ok, true);
    assert.equal((await emitWithAck(socketB, 'workspace:join', { workspaceId: wsId })).ok, true);
    assert.equal((await emitWithAck(socketOutsider, 'workspace:join', { workspaceId: wsId })).ok, false);

    const outsiderMessages = [];
    socketOutsider.on('chat:new', (msg) => outsiderMessages.push(msg));

    // Test A & B: Bidirectional real-time Team Chat persisted in MongoDB
    const bReceivesA = waitForEvent(socketB, 'chat:new', (m) => m.text === 'MongoDB Team Ping A');
    assert.equal((await emitWithAck(socketA, 'chat:send', { workspaceId: wsId, text: 'MongoDB Team Ping A' })).ok, true);
    await bReceivesA;

    const aReceivesB = waitForEvent(socketA, 'chat:new', (m) => m.text === 'MongoDB Team Reply B');
    assert.equal((await emitWithAck(socketB, 'chat:send', { workspaceId: wsId, text: 'MongoDB Team Reply B' })).ok, true);
    await aReceivesB;
    assert.equal(outsiderMessages.length, 0);

    // Test C: Reconnect and fetch persisted history from MongoDB
    socketA.disconnect();
    socketB.disconnect();
    socketA = await connectSocket(baseUrl, cookieA);
    socketB = await connectSocket(baseUrl, cookieB);
    const resA = await fetch(`${baseUrl}/api/workspaces/${wsId}/messages`, { headers: { Cookie: cookieA } });
    const dataA = await resA.json();
    assert.deepEqual(dataA.items.map((m) => m.text), ['MongoDB Team Ping A', 'MongoDB Team Reply B']);

    // Test D: Unauthorized user blocked on REST
    const resOut = await fetch(`${baseUrl}/api/workspaces/${wsId}/messages`, { headers: { Cookie: cookieOutsider } });
    assert.equal(resOut.status, 403);

    // Test E: Private messaging stays separate in MongoDB
    const bReceivesPm = waitForEvent(socketB, 'private:message:new', (m) => m.content === 'MongoDB Private Only');
    assert.equal((await emitWithAck(socketA, 'private:message:send', {
      workspaceId: wsId,
      recipientId: String(u2._id),
      content: 'MongoDB Private Only',
    })).ok, true);
    await bReceivesPm;

    const readResult = await markConversationRead({
      io,
      user: u2,
      otherUserId: u1._id,
      workspaceId: wsId,
      messageModel: TestMessage,
      isWorkspaceMember: checkMember,
    });
    assert.equal(readResult.readCount, 1);

    // Activity deduplication check
    const task = await TestTask.create({ title: 'DB Verify Task', workspaceId: wsId, createdBy: u1._id, activityVersion: 1 });
    await publishEvent({
      io,
      workspaceId: wsId,
      actor: u1,
      eventType: 'task.created',
      title: 'Task created',
      description: `created task "${task.title}"`,
      relatedTaskId: task._id,
      dedupeKey: `task:${task._id}:1:task.created`,
    });
    assert.equal(await TestActivity.countDocuments({ workspaceId: wsId }), 3);
    assert.equal(await TestNotification.countDocuments({ workspaceId: wsId }), 3);

    console.log(`MongoDB real integration verification passed against isolated test DB "${testDbName}".`);
  } finally {
    socketA?.disconnect();
    socketB?.disconnect();
    socketOutsider?.disconnect();
    if (io) await new Promise((resolve) => io.close(resolve));
    if (httpServer?.listening) await new Promise((resolve) => httpServer.close(resolve));
    try {
      await cleanupTemporaryCollections(conn, testDbName, [
        TestMessage,
        TestNotification,
        TestActivity,
        TestTask,
        TestMembership,
        TestWorkspace,
        TestUser,
      ]);
    } finally {
      await conn.close();
    }
  }
}

run().catch((error) => {
  console.error('MongoDB integration verification failed:', error.message);
  process.exit(1);
});
