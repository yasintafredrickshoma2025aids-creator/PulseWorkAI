const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const { COOKIE_NAME } = require('../utils/sessionCookie');
const {
  app,
  request,
  TEST_ORIGIN,
  initTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
  registerTestUser,
  loginTestUser,
  createVerifiedAdmin,
} = require('./helpers/testSetup');

describe('Authentication & RBAC Routes', () => {
  beforeAll(async () => {
    await initTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  afterAll(async () => {
    await closeTestDatabase();
  });

  describe('A. Registration (POST /api/auth/register)', () => {
    it('registers a new member, hashes the password in pulseworks_test, and omits sensitive fields', async () => {
      const plainPassword = 'StrongPassword!2026';
      const { res, cookies, user } = await registerTestUser({
        name: 'Alice Tester',
        email: 'Alice.Tester@Example.test',
        password: plainPassword,
      });

      expect(res.status).toBe(201);
      expect(res.body.message).toBe('Account created successfully.');
      expect(user).toBeDefined();
      expect(user.email).toBe('alice.tester@example.test');
      expect(user.role).toBe('member');
      expect(user.workspaceId).toBeTruthy();
      expect(user.password).toBeUndefined();
      expect(user.tokenVersion).toBeUndefined();
      expect(res.body.token).toBeUndefined();

      expect(cookies.some((c) => c.startsWith(`${COOKIE_NAME}=`))).toBe(true);
      const rawCookie = res.headers['set-cookie'][0];
      expect(rawCookie).toMatch(/HttpOnly/i);

      const dbUser = await User.findById(user._id).select('+password +tokenVersion');
      expect(dbUser).not.toBeNull();
      expect(dbUser.password).not.toBe(plainPassword);
      expect(dbUser.password.startsWith('$2')).toBe(true);
      expect(await dbUser.comparePassword(plainPassword)).toBe(true);
    });

    it('rejects missing required fields with 400', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .set('Origin', TEST_ORIGIN)
        .send({ name: 'Incomplete' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/required/i);
    });

    it('rejects an invalid email format with 400', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .set('Origin', TEST_ORIGIN)
        .send({ name: 'Bad Email', email: 'not-an-email', password: 'StrongPassword!2026' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/valid email/i);
    });

    it('rejects a weak password with 400', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .set('Origin', TEST_ORIGIN)
        .send({ name: 'Weak Pass', email: 'weak@example.test', password: 'short' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/12–128 characters/i);
    });

    it('rejects duplicate email registration (including mixed-case) with 409', async () => {
      await registerTestUser({
        name: 'First User',
        email: 'dup@example.test',
        password: 'StrongPassword!2026',
      });

      const res = await request(app)
        .post('/api/auth/register')
        .set('Origin', TEST_ORIGIN)
        .send({
          name: 'Second User',
          email: '  DUP@example.test  ',
          password: 'AnotherStrong!2026',
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already exists/i);
    });
  });

  describe('B. Login (POST /api/auth/login)', () => {
    beforeEach(async () => {
      await registerTestUser({
        name: 'Login Tester',
        email: 'login.user@example.test',
        password: 'LoginStrong!2026',
      });
    });

    it('logs in with valid credentials and issues an HttpOnly JWT cookie without exposing JWT in body', async () => {
      const { res, cookies, user } = await loginTestUser({
        email: '  LOGIN.USER@example.test ',
        password: 'LoginStrong!2026',
      });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Logged in successfully.');
      expect(user.email).toBe('login.user@example.test');
      expect(user.password).toBeUndefined();
      expect(res.body.token).toBeUndefined();
      expect(res.body.jwt).toBeUndefined();

      expect(cookies.some((c) => c.startsWith(`${COOKIE_NAME}=`))).toBe(true);
      const rawCookie = res.headers['set-cookie'][0];
      expect(rawCookie).toMatch(/HttpOnly/i);
      expect(rawCookie).toMatch(/SameSite=Lax/i);
    });

    it('rejects an incorrect password with 401', async () => {
      const { res } = await loginTestUser({
        email: 'login.user@example.test',
        password: 'WrongPassword!2026',
      });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/incorrect/i);
    });

    it('rejects a nonexistent account with 401', async () => {
      const { res } = await loginTestUser({
        email: 'missing@example.test',
        password: 'LoginStrong!2026',
      });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/incorrect/i);
    });

    it('rejects missing credentials and invalid email input with 400', async () => {
      const missingRes = await request(app)
        .post('/api/auth/login')
        .set('Origin', TEST_ORIGIN)
        .send({ email: 'login.user@example.test' });
      expect(missingRes.status).toBe(400);

      const invalidEmailRes = await request(app)
        .post('/api/auth/login')
        .set('Origin', TEST_ORIGIN)
        .send({ email: 'bad-email', password: 'LoginStrong!2026' });
      expect(invalidEmailRes.status).toBe(400);
    });
  });

  describe('C. Authentication Protection & Session Invalidation', () => {
    it('returns 401 for unauthenticated requests to protected routes', async () => {
      const meRes = await request(app).get('/api/auth/me');
      const tasksRes = await request(app).get('/api/tasks');
      const wsRes = await request(app).get('/api/workspaces/me');
      const adminRes = await request(app).get('/api/admin/users');

      expect(meRes.status).toBe(401);
      expect(tasksRes.status).toBe(401);
      expect(wsRes.status).toBe(401);
      expect(adminRes.status).toBe(401);
    });

    it('allows authenticated requests to /api/auth/me and rejects tampered or expired JWT cookies', async () => {
      const { cookies, user } = await registerTestUser({
        name: 'Protected Tester',
        email: 'protected@example.test',
        password: 'ProtectedPass!2026',
      });

      const okRes = await request(app)
        .get('/api/auth/me')
        .set('Cookie', cookies);
      expect(okRes.status).toBe(200);
      expect(okRes.body.user.email).toBe('protected@example.test');

      const tamperedRes = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [`${COOKIE_NAME}=invalid.jwt.token`]);
      expect(tamperedRes.status).toBe(401);

      const expiredToken = jwt.sign(
        { version: 0 },
        process.env.JWT_SECRET,
        { subject: String(user._id), expiresIn: -10 }
      );
      const expiredRes = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [`${COOKIE_NAME}=${expiredToken}`]);
      expect(expiredRes.status).toBe(401);
    });

    it('clears the session cookie on logout and invalidates the previous JWT via tokenVersion', async () => {
      const { cookies } = await registerTestUser({
        name: 'Logout Tester',
        email: 'logout@example.test',
        password: 'LogoutPass!2026',
      });

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', cookies);

      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.message).toMatch(/logged out/i);
      expect(logoutRes.headers['set-cookie'][0]).toMatch(new RegExp(`${COOKIE_NAME}=;`));

      // Replaying the pre-logout JWT cookie must fail because tokenVersion incremented
      const replayRes = await request(app)
        .get('/api/auth/me')
        .set('Cookie', cookies);
      expect(replayRes.status).toBe(401);
    });
  });

  describe('D. Role-Based Access Control (RBAC)', () => {
    it('blocks member role from admin endpoints while allowing admin role to manage users and roles', async () => {
      const member = await registerTestUser({
        name: 'Regular Member',
        email: 'member.rbac@example.test',
        password: 'MemberPass!2026',
      });
      const admin = await createVerifiedAdmin({
        name: 'Workspace Admin',
        email: 'admin.rbac@example.test',
        password: 'AdminPass!2026',
      });

      // Member blocked from admin endpoints
      const memberAdminUsers = await request(app).get('/api/admin/users').set('Cookie', member.cookies);
      const memberAdminTasks = await request(app).get('/api/admin/tasks').set('Cookie', member.cookies);
      const memberListUsers = await request(app).get('/api/users').set('Cookie', member.cookies);
      const memberPromote = await request(app)
        .patch(`/api/admin/users/${member.user._id}/role`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', member.cookies)
        .send({ role: 'admin' });

      expect(memberAdminUsers.status).toBe(403);
      expect(memberAdminTasks.status).toBe(403);
      expect(memberListUsers.status).toBe(403);
      expect(memberPromote.status).toBe(403);

      // Member cannot read another user's profile
      const crossProfile = await request(app)
        .get(`/api/users/${admin.user._id}`)
        .set('Cookie', member.cookies);
      expect(crossProfile.status).toBe(403);

      // Admin can list users, list own admin tasks, and update member role
      const adminUsers = await request(app).get('/api/admin/users').set('Cookie', admin.cookies);
      expect(adminUsers.status).toBe(200);
      expect(adminUsers.body.count).toBe(2);

      const adminTasks = await request(app).get('/api/admin/tasks').set('Cookie', admin.cookies);
      expect(adminTasks.status).toBe(200);

      // Invalid role rejected with 400
      const invalidRole = await request(app)
        .patch(`/api/admin/users/${member.user._id}/role`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', admin.cookies)
        .send({ role: 'superadmin' });
      expect(invalidRole.status).toBe(400);

      // Self-demotion rejected with 403
      const selfDemote = await request(app)
        .patch(`/api/admin/users/${admin.user._id}/role`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', admin.cookies)
        .send({ role: 'member' });
      expect(selfDemote.status).toBe(403);

      // Promote member to admin
      const promoteRes = await request(app)
        .patch(`/api/admin/users/${member.user._id}/role`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', admin.cookies)
        .send({ role: 'admin' });
      expect(promoteRes.status).toBe(200);
      expect(promoteRes.body.user.role).toBe('admin');

      // Invalid ObjectId handled cleanly
      const badIdRes = await request(app)
        .patch('/api/admin/users/not-an-object-id/role')
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', admin.cookies)
        .send({ role: 'member' });
      expect(badIdRes.status).toBe(400);

      // Missing user handled cleanly
      const missingUserRes = await request(app)
        .patch(`/api/admin/users/${new mongoose.Types.ObjectId()}/role`)
        .set('Origin', TEST_ORIGIN)
        .set('Cookie', admin.cookies)
        .send({ role: 'member' });
      expect(missingUserRes.status).toBe(404);
    });
  });
});
