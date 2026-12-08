const mongoose = require('mongoose');
const Task = require('../models/Task');
const { Activity } = require('../models/workspaceModels');
const {
  app,
  request,
  TEST_ORIGIN,
  initTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
  registerTestUser,
} = require('./helpers/testSetup');

describe('Task CRUD & Ownership Isolation Routes (/api/tasks)', () => {
  let userA;
  let userB;

  beforeAll(async () => {
    await initTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    userA = await registerTestUser({
      name: 'Owner Alpha',
      email: 'alpha.tasks@example.test',
      password: 'AlphaStrong!2026',
    });
    userB = await registerTestUser({
      name: 'Owner Beta',
      email: 'beta.tasks@example.test',
      password: 'BetaStrong!2026',
    });
  });

  afterAll(async () => {
    await closeTestDatabase();
  });

  describe('CREATE (POST /api/tasks)', () => {
    it('creates a task owned by the authenticated user in their personal workspace', async () => {
      const res = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({
          title: 'Ship unit tests',
          description: 'Cover auth and CRUD routes',
          priority: 'high',
          status: 'in-progress',
          dueDate: '2026-12-20T00:00:00.000Z',
        });

      expect(res.status).toBe(201);
      expect(res.body.task).toBeDefined();
      expect(res.body.task.title).toBe('Ship unit tests');
      expect(res.body.task.priority).toBe('high');
      expect(res.body.task.status).toBe('in-progress');
      expect(res.body.task.createdBy).toBe(String(userA.user._id));
      expect(res.body.task.workspaceId).toBe(String(userA.user.workspaceId));
      expect(res.body.task.activityVersion).toBeUndefined();

      const activity = await Activity.findOne({ relatedTaskId: res.body.task._id }).lean();
      expect(activity).not.toBeNull();
      expect(activity.eventType).toBe('task.created');
    });

    it('rejects missing or too-short task title with 400', async () => {
      const missingRes = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ description: 'Missing title' });
      expect(missingRes.status).toBe(400);

      const shortRes = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'A' });
      expect(shortRes.status).toBe(400);
    });

    it('validates priority and status enums and rejects invalid values with 400', async () => {
      const badPriority = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Invalid priority', priority: 'urgent' });
      expect(badPriority.status).toBe(400);

      const badStatus = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Invalid status', status: 'archived' });
      expect(badStatus.status).toBe(400);
    });

    it('rejects assigning a task to a user outside the owner workspace', async () => {
      const res = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Cross workspace assign', assignedTo: userB.user._id });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/workspace/i);
    });
  });

  describe('READ (GET /api/tasks & GET /api/tasks/:id)', () => {
    it('returns an empty list when the user has no tasks', async () => {
      const res = await request(app)
        .get('/api/tasks')
        .set('Cookie', userA.cookies);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ count: 0, tasks: [] });
    });

    it('retrieves only the authenticated user tasks and enforces cross-user isolation', async () => {
      const createdA = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Alpha private task', status: 'todo' });
      const createdA2 = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Alpha completed task', status: 'completed' });
      const createdB = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userB.cookies)
        .send({ title: 'Beta private task', status: 'todo' });

      expect(createdA.status).toBe(201);
      expect(createdA2.status).toBe(201);
      expect(createdB.status).toBe(201);

      const listA = await request(app).get('/api/tasks').set('Cookie', userA.cookies);
      expect(listA.status).toBe(200);
      expect(listA.body.count).toBe(2);
      expect(listA.body.tasks.every((t) => t.createdBy._id === String(userA.user._id))).toBe(true);

      const filteredA = await request(app).get('/api/tasks?status=completed').set('Cookie', userA.cookies);
      expect(filteredA.status).toBe(200);
      expect(filteredA.body.count).toBe(1);
      expect(filteredA.body.tasks[0].title).toBe('Alpha completed task');

      const ownSingle = await request(app)
        .get(`/api/tasks/${createdA.body.task._id}`)
        .set('Cookie', userA.cookies);
      expect(ownSingle.status).toBe(200);
      expect(ownSingle.body.task._id).toBe(createdA.body.task._id);

      // User B cannot read User A's private task
      const crossSingle = await request(app)
        .get(`/api/tasks/${createdA.body.task._id}`)
        .set('Cookie', userB.cookies);
      expect(crossSingle.status).toBe(404);
    });

    it('rejects unauthenticated task reads with 401', async () => {
      const res = await request(app).get('/api/tasks');
      expect(res.status).toBe(401);
    });
  });

  describe('UPDATE (PATCH /api/tasks/:id)', () => {
    it('updates an owned task, validates fields, and records completion activity', async () => {
      const created = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Initial title', priority: 'low', status: 'todo' });

      const taskId = created.body.task._id;
      const updateRes = await request(app)
        .patch(`/api/tasks/${taskId}`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Updated title', priority: 'high', status: 'completed' });

      expect(updateRes.status).toBe(200);
      expect(updateRes.body.task.title).toBe('Updated title');
      expect(updateRes.body.task.priority).toBe('high');
      expect(updateRes.body.task.status).toBe('completed');

      const completedActivity = await Activity.findOne({ relatedTaskId: taskId, eventType: 'task.completed' }).lean();
      expect(completedActivity).not.toBeNull();
    });

    it('rejects invalid ObjectIds (400), nonexistent tasks (404), invalid updates (400), and cross-user updates (404)', async () => {
      const created = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Protected task' });
      const taskId = created.body.task._id;

      const invalidIdRes = await request(app)
        .patch('/api/tasks/invalid-id')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Nope' });
      expect(invalidIdRes.status).toBe(400);

      const missingRes = await request(app)
        .patch(`/api/tasks/${new mongoose.Types.ObjectId()}`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Missing' });
      expect(missingRes.status).toBe(404);

      const invalidFieldRes = await request(app)
        .patch(`/api/tasks/${taskId}`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ status: 'not-a-valid-status' });
      expect(invalidFieldRes.status).toBe(400);

      const crossUpdateRes = await request(app)
        .patch(`/api/tasks/${taskId}`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userB.cookies)
        .send({ title: 'Hijacked title' });
      expect(crossUpdateRes.status).toBe(404);

      const unchanged = await Task.findById(taskId).lean();
      expect(unchanged.title).toBe('Protected task');
    });
  });

  describe('DELETE (DELETE /api/tasks/:id)', () => {
    it('deletes an owned task, removes it from MongoDB, and prevents cross-user deletion', async () => {
      const created = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({ title: 'Deletable task' });
      const taskId = created.body.task._id;

      // User B cannot delete User A's task
      const crossDelete = await request(app)
        .delete(`/api/tasks/${taskId}`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userB.cookies);
      expect(crossDelete.status).toBe(404);
      expect(await Task.findById(taskId)).not.toBeNull();

      // Owner deletes task
      const deleteRes = await request(app)
        .delete(`/api/tasks/${taskId}`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies);
      expect(deleteRes.status).toBe(204);
      expect(await Task.findById(taskId)).toBeNull();

      // Subsequent GET and DELETE return 404
      const getDeleted = await request(app).get(`/api/tasks/${taskId}`).set('Cookie', userA.cookies);
      const deleteAgain = await request(app)
        .delete(`/api/tasks/${taskId}`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies);
      expect(getDeleted.status).toBe(404);
      expect(deleteAgain.status).toBe(404);
    });
  });

  describe('SECURITY (Origin check, sanitization, and auth enforcement)', () => {
    it('rejects state-changing requests missing allowed Origin/Referer with 403 and strips Mongo operator keys', async () => {
      const noOriginRes = await request(app)
        .post('/api/tasks')
        .set('Cookie', userA.cookies)
        .send({ title: 'CSRF check' });
      expect(noOriginRes.status).toBe(403);

      const operatorPayloadRes = await request(app)
        .post('/api/tasks')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', userA.cookies)
        .send({
          title: 'Sanitized task',
          $where: 'malicious()',
          'nested.field': 'blocked',
        });
      expect(operatorPayloadRes.status).toBe(201);
      expect(operatorPayloadRes.body.task.$where).toBeUndefined();
    });
  });
});
