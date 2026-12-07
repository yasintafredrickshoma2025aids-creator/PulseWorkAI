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
const Task = require('../../models/Task');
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

function installInMemoryModels(t) {
  const users = [];
  const tasks = [];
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
    if (users.some((u) => u.email === email)) {
      throw Object.assign(new Error('Duplicate email'), { code: 11000 });
    }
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
  patch(Workspace, 'findOneAndUpdate', async (filter, update) => {
    let found = workspaces.find((w) => matchDoc(w, filter));
    if (!found && update?.$setOnInsert) {
      found = { _id: new mongoose.Types.ObjectId(), ...update.$setOnInsert, createdAt: new Date(), updatedAt: new Date() };
      workspaces.push(found);
    }
    return found;
  });
  patch(Workspace, 'deleteOne', async (filter) => {
    const idx = workspaces.findIndex((w) => matchDoc(w, filter));
    if (idx >= 0) workspaces.splice(idx, 1);
  });

  function populateMembership(item, populated) {
    const copy = { ...item };
    if (populated.includes('workspaceId')) {
      copy.workspaceId = workspaces.find((w) => String(w._id) === String(item.workspaceId)) || null;
    }
    if (populated.includes('invitedBy')) {
      const inviter = users.find((u) => String(u._id) === String(item.invitedBy));
      copy.invitedBy = inviter ? { _id: inviter._id, name: inviter.name } : null;
    }
    return copy;
  }

  patch(WorkspaceMembership, 'exists', async (filter) => {
    const found = memberships.find((m) => matchDoc(m, filter));
    return found ? { _id: found._id } : null;
  });
  patch(WorkspaceMembership, 'findOne', (filter) => wrapQuery(() => memberships.find((m) => matchDoc(m, filter)) || null));
  patch(WorkspaceMembership, 'find', (filter = {}) => wrapQuery((state) => (
    applySortSkipLimit(memberships.filter((m) => matchDoc(m, filter)), state)
      .map((m) => populateMembership(m, state.populated))
  )));
  patch(WorkspaceMembership, 'create', async (data) => {
    if (memberships.some((m) => String(m.workspaceId) === String(data.workspaceId) && String(m.userId) === String(data.userId))) {
      throw Object.assign(new Error('Duplicate membership'), { code: 11000 });
    }
    const record = { _id: new mongoose.Types.ObjectId(), ...data, createdAt: new Date(), updatedAt: new Date() };
    memberships.push(record);
    return { ...record };
  });
  patch(WorkspaceMembership, 'findOneAndUpdate', (filter, update) => wrapQuery((state) => {
    const found = memberships.find((m) => matchDoc(m, filter));
    if (!found) return null;
    if (update?.$set) Object.assign(found, update.$set);
    return populateMembership(found, state.populated);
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
  patch(Message, 'aggregate', async (pipeline) => {
    const matchStage = pipeline.find((s) => s.$match)?.$match || {};
    const groupIdExpr = pipeline.find((s) => s.$group)?.$group?._id;
    const filtered = messages.filter((m) => matchDoc(m, matchStage));
    if (groupIdExpr === '$workspaceId') {
      const counts = new Map();
      for (const m of filtered) {
        const key = String(m.workspaceId);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      return [...counts.entries()].map(([_id, unreadCount]) => ({ _id, unreadCount }));
    }
    // Conversations aggregation grouped by the other participant
    const userId = String(matchStage.$or[0].senderId);
    const byOther = new Map();
    const sorted = [...filtered].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    for (const m of sorted) {
      const otherId = String(m.senderId) === userId ? String(m.recipientId) : String(m.senderId);
      const current = byOther.get(otherId) || { _id: otherId, lastMessage: null, unreadCount: 0 };
      if (!current.lastMessage) {
        current.lastMessage = {
          _id: m._id,
          senderId: m.senderId,
          content: m.content,
          readAt: m.readAt,
          createdAt: m.createdAt,
        };
      }
      if (String(m.recipientId) === userId && m.readAt === null) {
        current.unreadCount += 1;
      }
      byOther.set(otherId, current);
    }
    return [...byOther.values()];
  });

  patch(Activity, 'updateOne', async (filter, update) => {
    let found = activities.find((a) => matchDoc(a, filter));
    if (!found && update?.$setOnInsert) {
      found = {
        _id: new mongoose.Types.ObjectId(),
        ...update.$setOnInsert,
        createdAt: new Date(),
      };
      activities.push(found);
      return { upsertedCount: 1 };
    }
    return { upsertedCount: 0 };
  });
  patch(Activity, 'findOne', (filter) => wrapQuery(() => activities.find((a) => matchDoc(a, filter)) || null));
  patch(Activity, 'find', (filter = {}) => wrapQuery((state) => (
    applySortSkipLimit(activities.filter((a) => matchDoc(a, filter)), state).map((a) => ({ ...a }))
  )));
  patch(Activity, 'countDocuments', async (filter = {}) => activities.filter((a) => matchDoc(a, filter)).length);

  patch(Notification, 'updateOne', async (filter, update) => {
    let found = notifications.find((n) => matchDoc(n, filter));
    if (!found && update?.$setOnInsert) {
      found = {
        _id: new mongoose.Types.ObjectId(),
        ...update.$setOnInsert,
        createdAt: new Date(),
      };
      notifications.push(found);
      return { upsertedCount: 1 };
    }
    return { upsertedCount: 0 };
  });
  patch(Notification, 'findOne', (filter) => wrapQuery(() => notifications.find((n) => matchDoc(n, filter)) || null));
  patch(Notification, 'findById', (id) => wrapQuery(() => notifications.find((n) => String(n._id) === String(id)) || null));
  patch(Notification, 'find', (filter = {}) => wrapQuery((state) => (
    applySortSkipLimit(notifications.filter((n) => matchDoc(n, filter)), state).map((n) => ({ ...n }))
  )));
  patch(Notification, 'countDocuments', async (filter = {}) => notifications.filter((n) => matchDoc(n, filter)).length);
  patch(Notification, 'findOneAndUpdate', (filter, update) => wrapQuery(() => {
    const found = notifications.find((n) => matchDoc(n, filter));
    if (!found) return null;
    if (update?.$set) Object.assign(found, update.$set);
    return { ...found };
  }));
  patch(Notification, 'updateMany', async (filter, update) => {
    let modifiedCount = 0;
    for (const n of notifications) {
      if (matchDoc(n, filter) && update?.$set) {
        Object.assign(n, update.$set);
        modifiedCount += 1;
      }
    }
    return { modifiedCount };
  });

  function hydrateTask(raw) {
    if (!raw) return null;
    return {
      ...raw,
      async save() {
        Object.assign(raw, {
          title: this.title,
          description: this.description,
          status: this.status,
          priority: this.priority,
          dueDate: this.dueDate,
          assignedTo: this.assignedTo,
          activityVersion: this.activityVersion,
          updatedAt: new Date(),
        });
        return this;
      },
      async deleteOne() {
        const idx = tasks.findIndex((item) => String(item._id) === String(raw._id));
        if (idx >= 0) tasks.splice(idx, 1);
      },
    };
  }

  patch(Task, 'create', async (data) => {
    const record = {
      _id: new mongoose.Types.ObjectId(),
      status: 'todo',
      priority: 'medium',
      attachments: [],
      ...data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    tasks.push(record);
    return hydrateTask(record);
  });
  patch(Task, 'findOne', (filter) => wrapQuery(() => hydrateTask(tasks.find((item) => matchDoc(item, filter)))));
  patch(Task, 'find', (filter = {}) => wrapQuery((state) => (
    applySortSkipLimit(tasks.filter((item) => matchDoc(item, filter)), state).map((item) => ({ ...item }))
  )));

  return { users, tasks, workspaces, memberships, messages, activities, notifications };
}

async function apiFetch(baseUrl, path, { method = 'GET', body, cookie = '' } = {}) {
  const headers = { Origin: 'http://localhost:5173' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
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

test('full three-user Yasinta, Dina, and Shoma shared workspace and private messaging E2E flow', async (t) => {
  const prevSecret = process.env.JWT_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.JWT_SECRET = 'pulseworks-e2e-test-secret-at-least-32-chars';
  process.env.NODE_ENV = 'test';
  t.after(() => {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  });

  const stores = installInMemoryModels(t);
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

  // 1. Register Yasinta, Dina, and Shoma via existing registration endpoint
  const yasintaReg = await apiFetch(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name: 'Yasinta', email: 'yasinta.test@example.test', password: 'YasintaStrong!2026' },
  });
  const dinaReg = await apiFetch(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name: 'Dina', email: 'dina.test@example.test', password: 'DinaStrong!2026' },
  });
  const shomaReg = await apiFetch(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name: 'Shoma', email: 'shoma.test@example.test', password: 'ShomaStrong!2026' },
  });
  assert.equal(yasintaReg.status, 201);
  assert.equal(dinaReg.status, 201);
  assert.equal(shomaReg.status, 201);
  assert.equal(stores.users.length, 3);
  for (const user of stores.users) {
    assert.ok(user.password.startsWith('$2'));
  }

  const yasintaId = String(yasintaReg.data.user._id);
  const dinaId = String(dinaReg.data.user._id);
  const shomaId = String(shomaReg.data.user._id);
  const sharedWorkspaceId = String(yasintaReg.data.user.workspaceId);

  // Connect all 3 authenticated Socket.IO clients
  const [yasintaSocket, dinaSocket, shomaSocket] = await Promise.all([
    connectSocket(baseUrl, yasintaReg.cookie),
    connectSocket(baseUrl, dinaReg.cookie),
    connectSocket(baseUrl, shomaReg.cookie),
  ]);
  t.after(() => {
    yasintaSocket.disconnect();
    dinaSocket.disconnect();
    shomaSocket.disconnect();
  });

  // 2. Self-invitation prevention, unauthorized non-owner rejection, and unknown user rejection
  const selfInvite = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/invitations`, {
    method: 'POST',
    cookie: yasintaReg.cookie,
    body: { email: '  YASINTA.TEST@example.test  ' },
  });
  assert.equal(selfInvite.status, 400);
  assert.match(selfInvite.data.message, /cannot invite yourself/i);

  const nonOwnerInvite = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/invitations`, {
    method: 'POST',
    cookie: dinaReg.cookie,
    body: { email: 'shoma.test@example.test' },
  });
  assert.equal(nonOwnerInvite.status, 403);

  const missingInvite = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/invitations`, {
    method: 'POST',
    cookie: yasintaReg.cookie,
    body: { email: 'nobody@example.test' },
  });
  assert.equal(missingInvite.status, 404);

  // 3. Yasinta invites Dina (with mixed-case + whitespace email) -> cross-user accept/reject blocked -> Dina rejects, then Yasinta re-invites and Dina accepts
  const dinaInvitePromise = waitForEvent(dinaSocket, 'workspace:invitation:new');
  const firstInviteDina = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/invitations`, {
    method: 'POST',
    cookie: yasintaReg.cookie,
    body: { email: '  DiNa.TeSt@Example.TEST  ' },
  });
  assert.equal(firstInviteDina.status, 201);
  const dinaInviteEvent = await dinaInvitePromise;
  assert.equal(dinaInviteEvent.workspace._id, sharedWorkspaceId);

  // Shoma cannot accept or reject Dina's invitation
  const wrongUserAccept = await apiFetch(baseUrl, `/api/workspaces/invitations/${firstInviteDina.data.invitation._id}/accept`, {
    method: 'POST',
    cookie: shomaReg.cookie,
  });
  assert.equal(wrongUserAccept.status, 403);
  const wrongUserReject = await apiFetch(baseUrl, `/api/workspaces/invitations/${firstInviteDina.data.invitation._id}/reject`, {
    method: 'POST',
    cookie: shomaReg.cookie,
  });
  assert.equal(wrongUserReject.status, 403);

  // Dina rejects the first invitation -> Yasinta receives workspace:invitation:rejected -> Yasinta re-invites Dina
  const yasintaRejectedPromise = waitForEvent(
    yasintaSocket,
    'workspace:invitation:rejected',
    (p) => p.invitationId === firstInviteDina.data.invitation._id
  );
  const rejectDina = await apiFetch(baseUrl, `/api/workspaces/invitations/${firstInviteDina.data.invitation._id}/reject`, {
    method: 'POST',
    cookie: dinaReg.cookie,
  });
  assert.equal(rejectDina.status, 200);
  await yasintaRejectedPromise;

  const dinaSecondInvitePromise = waitForEvent(dinaSocket, 'workspace:invitation:new');
  const inviteDina = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/invitations`, {
    method: 'POST',
    cookie: yasintaReg.cookie,
    body: { email: '  DiNa.TeSt@Example.TEST  ' },
  });
  assert.equal(inviteDina.status, 201);
  await dinaSecondInvitePromise;

  // Duplicate invitation prevention
  const duplicateInvite = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/invitations`, {
    method: 'POST',
    cookie: yasintaReg.cookie,
    body: { email: 'dina.test@example.test' },
  });
  assert.equal(duplicateInvite.status, 409);

  // Dina accepts invitation
  const yasintaJoinedDinaPromise = waitForEvent(
    yasintaSocket,
    'workspace:member:joined',
    (p) => p.member._id === dinaId
  );
  const acceptDina = await apiFetch(baseUrl, `/api/workspaces/invitations/${inviteDina.data.invitation._id}/accept`, {
    method: 'POST',
    cookie: dinaReg.cookie,
  });
  assert.equal(acceptDina.status, 200);
  await yasintaJoinedDinaPromise;

  // 4. Yasinta invites Shoma -> Shoma accepts -> Yasinta, Shoma, AND Dina receive workspace:member:joined
  const shomaInvitePromise = waitForEvent(shomaSocket, 'workspace:invitation:new');
  const inviteShoma = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/invitations`, {
    method: 'POST',
    cookie: yasintaReg.cookie,
    body: { email: 'Shoma.Test@example.test' },
  });
  assert.equal(inviteShoma.status, 201);
  await shomaInvitePromise;

  const yasintaJoinedShomaPromise = waitForEvent(
    yasintaSocket,
    'workspace:member:joined',
    (p) => p.member._id === shomaId
  );
  const dinaJoinedShomaPromise = waitForEvent(
    dinaSocket,
    'workspace:member:joined',
    (p) => p.member._id === shomaId
  );
  const acceptShoma = await apiFetch(baseUrl, `/api/workspaces/invitations/${inviteShoma.data.invitation._id}/accept`, {
    method: 'POST',
    cookie: shomaReg.cookie,
  });
  assert.equal(acceptShoma.status, 200);
  await Promise.all([yasintaJoinedShomaPromise, dinaJoinedShomaPromise]);

  // All 3 members appear in the shared workspace Members list with live online presence
  const memberListRes = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/members`, {
    cookie: dinaReg.cookie,
  });
  assert.equal(memberListRes.status, 200);
  assert.deepEqual(
    memberListRes.data.members.map((m) => m.name).sort(),
    ['Dina', 'Shoma', 'Yasinta']
  );
  assert.ok(memberListRes.data.members.every((m) => m.online === true));

  // Track all private:message:new events per user socket to verify strict privacy
  const yasintaReceived = [];
  const dinaReceived = [];
  const shomaReceived = [];
  yasintaSocket.on('private:message:new', (msg) => yasintaReceived.push(msg));
  dinaSocket.on('private:message:new', (msg) => dinaReceived.push(msg));
  shomaSocket.on('private:message:new', (msg) => shomaReceived.push(msg));

  // 5. Yasinta <-> Dina real-time private messaging (including multi-line Shift+Enter message)
  const dinaGetsHiDina = waitForEvent(dinaSocket, 'private:message:new', (m) => m.content === 'Hi Dina');
  const send1 = await emitWithAck(yasintaSocket, 'private:message:send', {
    workspaceId: sharedWorkspaceId,
    recipientId: dinaId,
    content: 'Hi Dina',
  });
  assert.equal(send1.ok, true);
  assert.equal((await dinaGetsHiDina).content, 'Hi Dina');

  const yasintaGetsHiYasinta = waitForEvent(yasintaSocket, 'private:message:new', (m) => m.content === 'Hi Yasinta\nHow are you?');
  const send2 = await emitWithAck(dinaSocket, 'private:message:send', {
    workspaceId: sharedWorkspaceId,
    recipientId: yasintaId,
    content: 'Hi Yasinta\nHow are you?',
  });
  assert.equal(send2.ok, true);
  assert.equal((await yasintaGetsHiYasinta).content, 'Hi Yasinta\nHow are you?');

  // 6. Yasinta <-> Shoma real-time private messaging
  const shomaGetsHiShoma = waitForEvent(shomaSocket, 'private:message:new', (m) => m.content === 'Hi Shoma');
  const send3 = await emitWithAck(yasintaSocket, 'private:message:send', {
    workspaceId: sharedWorkspaceId,
    recipientId: shomaId,
    content: 'Hi Shoma',
  });
  assert.equal(send3.ok, true);
  assert.equal((await shomaGetsHiShoma).content, 'Hi Shoma');

  const yasintaGetsShomaReply = waitForEvent(yasintaSocket, 'private:message:new', (m) => m.content === 'Hi Yasinta from Shoma');
  const send4 = await emitWithAck(shomaSocket, 'private:message:send', {
    workspaceId: sharedWorkspaceId,
    recipientId: yasintaId,
    content: 'Hi Yasinta from Shoma',
  });
  assert.equal(send4.ok, true);
  assert.equal((await yasintaGetsShomaReply).content, 'Hi Yasinta from Shoma');

  // 7. Dina <-> Shoma real-time private messaging
  const shomaGetsDinaMsg = waitForEvent(shomaSocket, 'private:message:new', (m) => m.content === 'Hello Shoma from Dina');
  const send5 = await emitWithAck(dinaSocket, 'private:message:send', {
    workspaceId: sharedWorkspaceId,
    recipientId: shomaId,
    content: 'Hello Shoma from Dina',
  });
  assert.equal(send5.ok, true);
  assert.equal((await shomaGetsDinaMsg).content, 'Hello Shoma from Dina');

  const dinaGetsShomaReply = waitForEvent(dinaSocket, 'private:message:new', (m) => m.content === 'Hi Dina from Shoma');
  const send6 = await emitWithAck(shomaSocket, 'private:message:send', {
    workspaceId: sharedWorkspaceId,
    recipientId: dinaId,
    content: 'Hi Dina from Shoma',
  });
  assert.equal(send6.ok, true);
  assert.equal((await dinaGetsShomaReply).content, 'Hi Dina from Shoma');

  // Verify strict conversation isolation on sockets (each user only saw their 4 messages)
  assert.equal(yasintaReceived.some((m) => m.content === 'Hello Shoma from Dina'), false);
  assert.equal(dinaReceived.some((m) => m.content === 'Hi Shoma'), false);
  assert.equal(shomaReceived.some((m) => m.content === 'Hi Dina'), false);

  // Verify pairwise REST conversation history isolation
  const [yToD, yToS, dToS] = await Promise.all([
    apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/conversations/${dinaId}/messages`, { cookie: yasintaReg.cookie }),
    apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/conversations/${shomaId}/messages`, { cookie: yasintaReg.cookie }),
    apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/conversations/${shomaId}/messages`, { cookie: dinaReg.cookie }),
  ]);
  assert.deepEqual(yToD.data.messages.map((m) => m.content), ['Hi Dina', 'Hi Yasinta\nHow are you?']);
  assert.deepEqual(yToS.data.messages.map((m) => m.content), ['Hi Shoma', 'Hi Yasinta from Shoma']);
  assert.deepEqual(dToS.data.messages.map((m) => m.content), ['Hello Shoma from Dina', 'Hi Dina from Shoma']);

  // 8. Authenticated Workspace Team Chat, Live Activity Feed & Real-Time Notifications
  // Register an outside user who is NOT a member of Yasinta's workspace
  const outsiderReg = await apiFetch(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: { name: 'Outsider', email: 'outsider.test@example.test', password: 'OutsiderStrong!2026' },
  });
  assert.equal(outsiderReg.status, 201);
  const outsiderSocket = await connectSocket(baseUrl, outsiderReg.cookie);
  t.after(() => outsiderSocket.disconnect());

  // Outsider is blocked from joining workspace room, reading activity, or reading/sending team chat
  const outsiderJoin = await emitWithAck(outsiderSocket, 'workspace:join', { workspaceId: sharedWorkspaceId });
  assert.equal(outsiderJoin.ok, false);
  const outsiderActivity = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/activity`, { cookie: outsiderReg.cookie });
  assert.equal(outsiderActivity.status, 403);
  const outsiderTeamChat = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/messages`, { cookie: outsiderReg.cookie });
  assert.equal(outsiderTeamChat.status, 403);

  // Authorized members Yasinta, Dina, and Shoma join the shared workspace room
  const [yJoin, dJoin, sJoin] = await Promise.all([
    emitWithAck(yasintaSocket, 'workspace:join', { workspaceId: sharedWorkspaceId }),
    emitWithAck(dinaSocket, 'workspace:join', { workspaceId: sharedWorkspaceId }),
    emitWithAck(shomaSocket, 'workspace:join', { workspaceId: sharedWorkspaceId }),
  ]);
  assert.equal(yJoin.ok, true);
  assert.equal(dJoin.ok, true);
  assert.equal(sJoin.ok, true);

  // Yasinta sends a workspace team chat message -> Dina & Shoma receive chat:new, activity:new, and notification:new
  const dinaTeamMsgPromise = waitForEvent(dinaSocket, 'chat:new', (m) => m.text === 'Team kickoff!');
  const shomaTeamMsgPromise = waitForEvent(shomaSocket, 'chat:new', (m) => m.text === 'Team kickoff!');
  const dinaActivityPromise = waitForEvent(dinaSocket, 'activity:new', (a) => a.eventType === 'workspace.message_sent');
  const shomaNotifPromise = waitForEvent(shomaSocket, 'notification:new', (n) => n.type === 'workspace.message_sent');

  const teamSend1 = await emitWithAck(yasintaSocket, 'chat:send', {
    workspaceId: sharedWorkspaceId,
    text: 'Team kickoff!',
  });
  assert.equal(teamSend1.ok, true);
  assert.equal((await dinaTeamMsgPromise).text, 'Team kickoff!');
  assert.equal((await shomaTeamMsgPromise).text, 'Team kickoff!');
  await Promise.all([dinaActivityPromise, shomaNotifPromise]);

  // Dina sends a multi-line reply in Team Chat
  const yasintaTeamReplyPromise = waitForEvent(yasintaSocket, 'chat:new', (m) => m.text === 'On it!\nSyncing now.');
  const shomaTeamReplyPromise = waitForEvent(shomaSocket, 'chat:new', (m) => m.text === 'On it!\nSyncing now.');
  const teamSend2 = await emitWithAck(dinaSocket, 'chat:send', {
    workspaceId: sharedWorkspaceId,
    text: 'On it!\nSyncing now.',
  });
  assert.equal(teamSend2.ok, true);
  await Promise.all([yasintaTeamReplyPromise, shomaTeamReplyPromise]);

  // Verify team chat messages are stored separately from private messages
  const teamHistory = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/messages`, { cookie: shomaReg.cookie });
  assert.equal(teamHistory.status, 200);
  assert.deepEqual(teamHistory.data.items.map((m) => m.text), ['Team kickoff!', 'On it!\nSyncing now.']);
  assert.equal(teamHistory.data.items.some((m) => m.content === 'Hi Dina'), false);

  // Task creation & completion generate live activity and notifications
  const dinaTaskCreatedActivity = waitForEvent(dinaSocket, 'activity:new', (a) => a.eventType === 'task.created');
  const createTaskRes = await apiFetch(baseUrl, '/api/tasks', {
    method: 'POST',
    cookie: yasintaReg.cookie,
    body: { title: 'Prepare sprint demo', description: 'Finalize slides', priority: 'high', status: 'todo' },
  });
  assert.equal(createTaskRes.status, 201);
  await dinaTaskCreatedActivity;

  const dinaTaskCompletedActivity = waitForEvent(dinaSocket, 'activity:new', (a) => a.eventType === 'task.completed');
  const completeTaskRes = await apiFetch(baseUrl, `/api/tasks/${createTaskRes.data.task._id}`, {
    method: 'PATCH',
    cookie: yasintaReg.cookie,
    body: { status: 'completed' },
  });
  assert.equal(completeTaskRes.status, 200);
  await dinaTaskCompletedActivity;

  // Paginated historical activity feed (newest first)
  const activityPage1 = await apiFetch(baseUrl, `/api/workspaces/${sharedWorkspaceId}/activity?page=1&limit=2`, {
    cookie: shomaReg.cookie,
  });
  assert.equal(activityPage1.status, 200);
  assert.equal(activityPage1.data.items.length, 2);
  assert.equal(activityPage1.data.items[0].eventType, 'task.completed');
  assert.ok(activityPage1.data.total >= 5);

  // Notifications: Dina lists her persisted notifications, marks one read, and marks all read
  const dinaNotifs = await apiFetch(baseUrl, '/api/workspaces/notifications', { cookie: dinaReg.cookie });
  assert.equal(dinaNotifs.status, 200);
  assert.ok(dinaNotifs.data.items.length >= 2);
  assert.ok(dinaNotifs.data.unreadCount >= 2);

  // Cross-user notification protection: Shoma cannot mark Dina's notification as read
  const crossUserRead = await apiFetch(baseUrl, `/api/workspaces/notifications/${dinaNotifs.data.items[0]._id}/read`, {
    method: 'PATCH',
    cookie: shomaReg.cookie,
  });
  assert.equal(crossUserRead.status, 403);

  // Dina marks one notification read, then marks all read
  const markOneRes = await apiFetch(baseUrl, `/api/workspaces/notifications/${dinaNotifs.data.items[0]._id}/read`, {
    method: 'PATCH',
    cookie: dinaReg.cookie,
  });
  assert.equal(markOneRes.status, 200);
  assert.ok(markOneRes.data.item.readAt);

  const markAllRes = await apiFetch(baseUrl, '/api/workspaces/notifications/read-all', {
    method: 'PATCH',
    cookie: dinaReg.cookie,
  });
  assert.equal(markAllRes.status, 200);
  assert.equal(markAllRes.data.unreadCount, 0);

  // Verify live presence update when Dina disconnects
  const yasintaSeesDinaOffline = waitForEvent(
    yasintaSocket,
    'presence:update',
    (p) => p.userId === dinaId && p.online === false
  );
  dinaSocket.disconnect();
  await yasintaSeesDinaOffline;
});
