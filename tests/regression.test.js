const http = require('node:http');
const path = require('node:path');
const { Server } = require('socket.io');
const { io: createSocketClient } = require(require.resolve('socket.io-client', {
  paths: [__dirname, path.resolve(__dirname, '../../PulseWorks_AI_Project/pulseworks-ai')],
}));

const { createWorkspaceSocket } = require('../realtime/workspaceSocket');
const {
  app,
  request,
  TEST_ORIGIN,
  initTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
  registerTestUser,
} = require('./helpers/testSetup');

function connectSocket(baseUrl, cookie) {
  return new Promise((resolve, reject) => {
    const socket = createSocketClient(baseUrl, {
      transports: ['websocket'],
      extraHeaders: { Cookie: cookie, Origin: TEST_ORIGIN },
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function emitWithAck(socket, eventName, payload) {
  return new Promise((resolve) => {
    socket.emit(eventName, payload, resolve);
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

describe('Regression Suite (Health, Socket.IO Messaging, Invitations, AI Summarizer)', () => {
  beforeAll(async () => {
    await initTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await closeTestDatabase();
  });

  it('serves /api/health and returns 404 on unknown routes', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.database).toBe('connected');

    const unknownRes = await request(app).get('/api/does-not-exist');
    expect(unknownRes.status).toBe(404);
  });

  it('preserves workspace invitations, Socket.IO Team Chat, and isolated private messaging', async () => {
    const owner = await registerTestUser({
      name: 'Owner Reg',
      email: 'owner.reg@example.test',
      password: 'OwnerRegPass!2026',
    });
    const member = await registerTestUser({
      name: 'Member Reg',
      email: 'member.reg@example.test',
      password: 'MemberRegPass!2026',
    });
    const workspaceId = String(owner.user.workspaceId);

    const inviteRes = await request(app)
      .post(`/api/workspaces/${workspaceId}/invitations`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', owner.cookies)
      .send({ email: member.user.email });
    expect(inviteRes.status).toBe(201);

    const acceptRes = await request(app)
      .post(`/api/workspaces/invitations/${inviteRes.body.invitation._id}/accept`)
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', member.cookies);
    expect(acceptRes.status).toBe(200);

    const httpServer = http.createServer(app);
    const io = new Server(httpServer);
    createWorkspaceSocket(io);
    app.set('io', io);
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

    let ownerSocket;
    let memberSocket;
    try {
      ownerSocket = await connectSocket(baseUrl, owner.cookies[0]);
      memberSocket = await connectSocket(baseUrl, member.cookies[0]);

      const join1 = await emitWithAck(ownerSocket, 'workspace:join', { workspaceId });
      const join2 = await emitWithAck(memberSocket, 'workspace:join', { workspaceId });
      expect(join1.ok).toBe(true);
      expect(join2.ok).toBe(true);

      const memberGetsTeam = waitForEvent(memberSocket, 'chat:new', (m) => m.text === 'Regression team hello');
      const teamAck = await emitWithAck(ownerSocket, 'chat:send', {
        workspaceId,
        text: 'Regression team hello',
      });
      expect(teamAck.ok).toBe(true);
      expect((await memberGetsTeam).text).toBe('Regression team hello');

      const memberGetsPrivate = waitForEvent(memberSocket, 'private:message:new', (m) => m.content === 'Regression DM');
      const dmAck = await emitWithAck(ownerSocket, 'private:message:send', {
        workspaceId,
        recipientId: String(member.user._id),
        content: 'Regression DM',
      });
      expect(dmAck.ok).toBe(true);
      expect((await memberGetsPrivate).content).toBe('Regression DM');
    } finally {
      ownerSocket?.disconnect();
      memberSocket?.disconnect();
      await new Promise((resolve) => io.close(resolve));
      if (httpServer.listening) await new Promise((resolve) => httpServer.close(resolve));
    }
  });

  it('preserves AI task summarizer validation, auth, mocked OpenRouter response, and rate-limit headers', async () => {
    const unauthRes = await request(app)
      .post('/api/ai/summarize')
      .set('Origin', TEST_ORIGIN)
      .send({ task: { title: 'Test' } });
    expect(unauthRes.status).toBe(401);

    const user = await registerTestUser({
      name: 'AI Tester',
      email: 'ai.tester@example.test',
      password: 'AiStrongPass!2026',
    });

    const invalidTaskRes = await request(app)
      .post('/api/ai/summarize')
      .set('Origin', TEST_ORIGIN)
      .set('Cookie', user.cookies)
      .send({ task: {} });
    expect(invalidTaskRes.status).toBe(400);
    expect(invalidTaskRes.body.code).toBe('AI_INVALID_TASK');

    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Task summarized safely.',
                keyPoints: ['Point 1'],
                nextActions: ['Action 1'],
              }),
            },
          },
        ],
      }),
    });

    try {
      const okRes = await request(app)
        .post('/api/ai/summarize')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', user.cookies)
        .send({
          task: {
            title: 'Summarize task',
            description: 'Verify OpenRouter summary pipeline',
            priority: 'high',
            status: 'todo',
          },
        });

      expect(okRes.status).toBe(200);
      expect(okRes.body.summary).toBe('Task summarized safely.');
      expect(okRes.headers['ratelimit-limit']).toBe('20');
      expect(okRes.headers['ratelimit-remaining']).toBeDefined();
    } finally {
      global.fetch = originalFetch;
    }
  });
});
