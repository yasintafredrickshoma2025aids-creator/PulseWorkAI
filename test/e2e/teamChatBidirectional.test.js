const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { io: createSocketClient } = require(require.resolve('socket.io-client', {
  paths: [__dirname, path.resolve(__dirname, '../../../PulseWorks_AI_Project/pulseworks-ai')],
}));

const User = require('../../models/User');
const Workspace = require('../../models/Workspace');
const WorkspaceMembership = require('../../models/WorkspaceMembership');
const { Activity, Notification, Message } = require('../../models/workspaceModels');

function wrapQuery(resolveFn) {
  const state = { sortSpec: null, skipCount: 0, limitCount: null, populated: [] };
  const chain = {
    select() { return chain; },
    sort(spec) { state.sortSpec = spec; return chain; },
    skip(n) { state.skipCount = n; return chain; },
    limit(n) { state.limitCount = n; return chain; },
    populate(field) { state.populated.push(field); return chain; },
    lean() { return chain; },
    then(onFulfilled, onRejected) {
      return Promise.resolve().then(() => resolveFn(state)).then(onFulfilled, onRejected);
    },
  };
  return chain;
}

function installInMemoryStore(t) {
  const users = [];
  const workspaces = [];
  const memberships = [];
  const messages = [];
  const activities = [];
  const notifications = [];

  const savedOriginals = [];
  function patch(target, method, impl) {
    savedOriginals.push([target, method, target[method]]);
    target[method] = impl;
  }
  t.after(() => {
    for (const [target, method, original] of savedOriginals.reverse()) {
      target[method] = original;
    }
  });

  function matchDoc(doc, filter) {
    if (!filter) return true;
    for (const [key, cond] of Object.entries(filter)) {
      if (key === '$or') {
        if (!cond.some((sub) => matchDoc(doc, sub))) return false;
        continue;
      }
      const val = doc[key];
      if (cond && typeof cond === 'object' && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof Date)) {
        if ('$exists' in cond) {
          const exists = val !== undefined && val !== null;
          if (Boolean(cond.$exists) !== exists) return false;
        }
        if ('$in' in cond) {
          const set = new Set(cond.$in.map(String));
          if (!set.has(String(val))) return false;
        }
        if ('$regex' in cond) {
          const re = new RegExp(cond.$regex, cond.$options || '');
          if (!re.test(String(val || ''))) return false;
        }
        continue;
      }
      if (cond === null) {
        if (val !== null && val !== undefined) return false;
      } else if (String(val) !== String(cond)) {
        return false;
      }
    }
    return true;
  }

  function applySortSkipLimit(items, state) {
    let list = [...items];
    if (state.sortSpec) {
      list.sort((a, b) => {
        for (const [field, dir] of Object.entries(state.sortSpec)) {
          const av = field === '_id' ? String(a._id) : new Date(a[field] || 0).getTime();
          const bv = field === '_id' ? String(b._id) : new Date(b[field] || 0).getTime();
          if (av !== bv) return (av < bv ? -1 : 1) * dir;
        }
        return 0;
      });
    }
    if (state.skipCount) list = list.slice(state.skipCount);
    if (state.limitCount !== null) list = list.slice(0, state.limitCount);
    return list;
  }

  function hydrateUser(raw) {
    if (!raw) return null;
    return {
      ...raw,
      comparePassword(candidate) {
        return bcrypt.compare(candidate, raw.password);
      },
      async save() {
        Object.assign(raw, {
          name: this.name,
          email: this.email,
          role: this.role,
          workspaceId: this.workspaceId,
          tokenVersion: this.tokenVersion,
        });
        return this;
      },
      toJSON() {
        const clone = { ...raw };
        delete clone.password;
        delete clone.tokenVersion;
        return clone;
      },
    };
  }

  patch(User, 'exists', async (filter) => {
    const found = users.find((u) => matchDoc(u, filter));
    return found ? { _id: found._id } : null;
  });
  patch(User, 'create', async (data) => {
    const email = String(data.email || '').trim().toLowerCase();
    const password = await bcrypt.hash(data.password, 10);
    const record = {
      _id: new mongoose.Types.ObjectId(),
      name: data.name,
      email,
      password,
      role: data.role || 'member',
      workspaceId: null,
      tokenVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    users.push(record);
    return hydrateUser(record);
  });
  patch(User, 'findOne', (filter) => wrapQuery(() => hydrateUser(users.find((u) => matchDoc(u, filter)))));
  patch(User, 'findById', (id) => wrapQuery(() => hydrateUser(users.find((u) => String(u._id) === String(id)))));
  patch(User, 'find', (filter = {}) => wrapQuery((state) => applySortSkipLimit(users.filter((u) => matchDoc(u, filter)), state).map((u) => ({ ...u }))));

  patch(Workspace, 'create', async (data) => {
    const record = { _id: new mongoose.Types.ObjectId(), ...data, createdAt: new Date(), updatedAt: new Date() };
    workspaces.push(record);
    return { ...record };
  });
  patch(Workspace, 'exists', async (filter) => {
    const found = workspaces.find((w) => matchDoc(w, filter));
    return found ? { _id: found._id } : null;
  });
  patch(Workspace, 'findOne', (filter) => wrapQuery(() => workspaces.find((w) => matchDoc(w, filter)) || null));
  patch(Workspace, 'findById', (id) => wrapQuery(() => workspaces.find((w) => String(w._id) === String(id)) || null));
  patch(Workspace, 'find', (filter = {}) => wrapQuery(() => workspaces.filter((w) => matchDoc(w, filter)).map((w) => ({ ...w }))));

  patch(WorkspaceMembership, 'exists', async (filter) => {
    const found = memberships.find((m) => matchDoc(m, filter));
    return found ? { _id: found._id } : null;
  });
  patch(WorkspaceMembership, 'findOne', (filter) => wrapQuery(() => memberships.find((m) => matchDoc(m, filter)) || null));
  patch(WorkspaceMembership, 'find', (filter = {}) => wrapQuery((state) => (
    applySortSkipLimit(memberships.filter((m) => matchDoc(m, filter)), state).map((m) => ({
      ...m,
      ...(state.populated.includes('workspaceId')
        ? { workspaceId: workspaces.find((w) => String(w._id) === String(m.workspaceId)) || null }
        : {}),
    }))
  )));
  patch(WorkspaceMembership, 'create', async (data) => {
    const record = { _id: new mongoose.Types.ObjectId(), ...data, createdAt: new Date(), updatedAt: new Date() };
    memberships.push(record);
    return { ...record };
  });
  patch(WorkspaceMembership, 'findOneAndUpdate', (filter, update) => wrapQuery((state) => {
    const found = memberships.find((m) => matchDoc(m, filter));
    if (!found) return null;
    if (update?.$set) Object.assign(found, update.$set);
    return {
      ...found,
      ...(state.populated.includes('workspaceId')
        ? { workspaceId: workspaces.find((w) => String(w._id) === String(found.workspaceId)) || null }
        : {}),
    };
  }));

  patch(Message, 'create', async (data) => {
    const doc = new Message(data);
    await doc.validate();
    const record = {
      _id: doc._id,
      workspaceId: data.workspaceId,
      senderId: data.senderId,
      recipientId: data.recipientId,
      sender: data.sender,
      content: data.content,
      readAt: data.readAt ?? null,
      text: data.text,
      createdAt: new Date(),
    };
    messages.push(record);
    return record;
  });
  patch(Message, 'find', (filter = {}) => wrapQuery((state) => (
    applySortSkipLimit(messages.filter((m) => matchDoc(m, filter)), state).map((m) => ({ ...m }))
  )));
  patch(Message, 'countDocuments', async (filter = {}) => messages.filter((m) => matchDoc(m, filter)).length);
  patch(Message, 'updateMany', async (filter, update) => {
    for (const m of messages) {
      if (matchDoc(m, filter) && update?.$set) Object.assign(m, update.$set);
    }
  });
  patch(Message, 'aggregate', async () => []);

  patch(Activity, 'updateOne', async (filter, update) => {
    if (activities.some((a) => matchDoc(a, filter))) return { upsertedCount: 0 };
    activities.push({ _id: new mongoose.Types.ObjectId(), ...update.$setOnInsert, createdAt: new Date() });
    return { upsertedCount: 1 };
  });
  patch(Activity, 'findOne', (filter) => wrapQuery(() => activities.find((a) => matchDoc(a, filter)) || null));

  patch(Notification, 'updateOne', async (filter, update) => {
    if (notifications.some((n) => matchDoc(n, filter))) return { upsertedCount: 0 };
    notifications.push({ _id: new mongoose.Types.ObjectId(), ...update.$setOnInsert, createdAt: new Date() });
    return { upsertedCount: 1 };
  });
  patch(Notification, 'findOne', (filter) => wrapQuery(() => notifications.find((n) => matchDoc(n, filter)) || null));
  patch(Notification, 'countDocuments', async (filter = {}) => notifications.filter((n) => matchDoc(n, filter)).length);
}

async function apiFetch(baseUrl, routePath, { method = 'GET', body, cookie = '' } = {}) {
  const headers = { Origin: 'http://localhost:5173' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const data = await res.json().catch(() => null);
  return { status: res.status, data, cookie: setCookie ? setCookie.split(';')[0] : cookie };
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

function waitForEvent(socket, eventName, predicate = () => true, timeoutMs = 4000) {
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

test('bidirectional Team Chat for norashoma@gmail.com and pulseworks.test@gmail.com plus reconnect, unauthorized block, and private chat isolation', async (t) => {
  const prevSecret = process.env.JWT_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.JWT_SECRET = 'pulseworks-team-chat-test-secret-32-chars';
  process.env.NODE_ENV = 'test';
  t.after(() => {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  });

  installInMemoryStore(t);
  const app = require('../../server');
  const { createWorkspaceSocket } = require('../../realtime/workspaceSocket');

  const httpServer = http.createServer(app);
  const io = new Server(httpServer);
  createWorkspaceSocket(io);
  app.set('io', io);

  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await new Promise((resolve) => io.close(resolve));
    if (httpServer.listening) await new Promise((resolve) => httpServer.close(resolve));
  });

  const noraReg = await apiFetch(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name: 'yasinta fredick', email: 'norashoma@gmail.com', password: 'NoraStrong!2026' },
  });
  const pulseReg = await apiFetch(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name: 'yasinta', email: 'pulseworks.test@gmail.com', password: 'PulseStrong!2026' },
  });
  const outsiderReg = await apiFetch(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name: 'Outsider', email: 'outsider.team@example.test', password: 'OutsiderStrong!2026' },
  });
  assert.equal(noraReg.status, 201);
  assert.equal(pulseReg.status, 201);
  assert.equal(outsiderReg.status, 201);

  const sharedWorkspaceId = String(noraReg.data.user.workspaceId);
  const noraId = String(noraReg.data.user._id);
  const pulseId = String(pulseReg.data.user._id);

  // Establish shared workspace membership via invite + accept
  const inviteRes = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/invitations`, {
    method: 'POST',
    cookie: noraReg.cookie,
    body: { email: 'pulseworks.test@gmail.com' },
  });
  assert.equal(inviteRes.status, 201);
  const acceptRes = await apiFetch(baseUrl, `/api/workspaces/invitations/${inviteRes.data.invitation._id}/accept`, {
    method: 'POST',
    cookie: pulseReg.cookie,
  });
  assert.equal(acceptRes.status, 200);

  let noraSocket = await connectSocket(baseUrl, noraReg.cookie);
  let pulseSocket = await connectSocket(baseUrl, pulseReg.cookie);
  const outsiderSocket = await connectSocket(baseUrl, outsiderReg.cookie);
  t.after(() => {
    noraSocket.disconnect();
    pulseSocket.disconnect();
    outsiderSocket.disconnect();
  });

  // Both authorized users join the shared workspace room
  assert.equal((await emitWithAck(noraSocket, 'workspace:join', { workspaceId: sharedWorkspaceId })).ok, true);
  assert.equal((await emitWithAck(pulseSocket, 'workspace:join', { workspaceId: sharedWorkspaceId })).ok, true);

  // Test D (setup): unauthorized user cannot join room or read/send team messages
  const outsiderEvents = [];
  outsiderSocket.on('chat:new', (msg) => outsiderEvents.push(msg));
  const outsiderJoin = await emitWithAck(outsiderSocket, 'workspace:join', { workspaceId: sharedWorkspaceId });
  assert.equal(outsiderJoin.ok, false);
  const outsiderRest = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/messages`, { cookie: outsiderReg.cookie });
  assert.equal(outsiderRest.status, 403);

  // Test A: norashoma@gmail.com sends Team Chat message -> pulseworks.test@gmail.com receives it
  const pulseGetsMsgA = waitForEvent(pulseSocket, 'chat:new', (m) => m.text === 'Hello from norashoma');
  const noraGetsMsgA = waitForEvent(noraSocket, 'chat:new', (m) => m.text === 'Hello from norashoma');
  const sendA = await emitWithAck(noraSocket, 'chat:send', {
    workspaceId: sharedWorkspaceId,
    text: 'Hello from norashoma',
  });
  assert.equal(sendA.ok, true);
  assert.equal((await pulseGetsMsgA).sender.name, 'yasinta fredick');
  assert.equal((await noraGetsMsgA).text, 'Hello from norashoma');

  // Test B: pulseworks.test@gmail.com sends Team Chat message -> norashoma@gmail.com receives it
  const noraGetsMsgB = waitForEvent(noraSocket, 'chat:new', (m) => m.text === 'Hello back from pulseworks.test');
  const pulseGetsMsgB = waitForEvent(pulseSocket, 'chat:new', (m) => m.text === 'Hello back from pulseworks.test');
  const sendB = await emitWithAck(pulseSocket, 'chat:send', {
    workspaceId: sharedWorkspaceId,
    text: 'Hello back from pulseworks.test',
  });
  assert.equal(sendB.ok, true);
  assert.equal((await noraGetsMsgB).sender.name, 'yasinta');
  assert.equal((await pulseGetsMsgB).text, 'Hello back from pulseworks.test');

  // Test D (assertion): outsider never received any workspace message
  assert.equal(outsiderEvents.length, 0);

  // Test C: Both users disconnect, reconnect, and still see persisted message history
  noraSocket.disconnect();
  pulseSocket.disconnect();
  noraSocket = await connectSocket(baseUrl, noraReg.cookie);
  pulseSocket = await connectSocket(baseUrl, pulseReg.cookie);
  assert.equal((await emitWithAck(noraSocket, 'workspace:join', { workspaceId: sharedWorkspaceId })).ok, true);
  assert.equal((await emitWithAck(pulseSocket, 'workspace:join', { workspaceId: sharedWorkspaceId })).ok, true);

  const [noraHistory, pulseHistory] = await Promise.all([
    apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/messages`, { cookie: noraReg.cookie }),
    apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/messages`, { cookie: pulseReg.cookie }),
  ]);
  assert.deepEqual(
    noraHistory.data.items.map((m) => m.text),
    ['Hello from norashoma', 'Hello back from pulseworks.test']
  );
  assert.deepEqual(
    pulseHistory.data.items.map((m) => m.text),
    ['Hello from norashoma', 'Hello back from pulseworks.test']
  );

  // Test E: Private one-to-one messaging remains independent from Team Chat
  const pulseGetsPrivate = waitForEvent(pulseSocket, 'private:message:new', (m) => m.content === 'Private check');
  const pmAck = await emitWithAck(noraSocket, 'private:message:send', {
    workspaceId: sharedWorkspaceId,
    recipientId: pulseId,
    content: 'Private check',
  });
  assert.equal(pmAck.ok, true);
  assert.equal((await pulseGetsPrivate).content, 'Private check');

  const noraGetsPrivateReply = waitForEvent(noraSocket, 'private:message:new', (m) => m.content === 'Private reply');
  const pmAck2 = await emitWithAck(pulseSocket, 'private:message:send', {
    workspaceId: sharedWorkspaceId,
    recipientId: noraId,
    content: 'Private reply',
  });
  assert.equal(pmAck2.ok, true);
  assert.equal((await noraGetsPrivateReply).content, 'Private reply');

  const teamAfterPrivate = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/messages`, { cookie: noraReg.cookie });
  assert.equal(teamAfterPrivate.data.items.length, 2);
});
