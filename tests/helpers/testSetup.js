const mongoose = require('mongoose');
const request = require('supertest');

const connectDB = require('../../config/db');
const { assertSafeTestConnection } = require('../../config/testDb');
const app = require('../../server');
const User = require('../../models/User');
const Task = require('../../models/Task');
const Workspace = require('../../models/Workspace');
const WorkspaceMembership = require('../../models/WorkspaceMembership');
const { Activity, Notification, Message } = require('../../models/workspaceModels');

const TEST_ORIGIN = 'http://localhost:5173';

async function initTestDatabase() {
  await connectDB();
  assertSafeTestConnection(mongoose.connection, 'pulseworks_test');
  await Promise.all([
    User.init(),
    Task.init(),
    Workspace.init(),
    WorkspaceMembership.init(),
    Activity.init(),
    Notification.init(),
    Message.init(),
  ]);
}

async function clearTestDatabase() {
  assertSafeTestConnection(mongoose.connection, 'pulseworks_test');
  await Promise.all([
    Message.deleteMany({}),
    Notification.deleteMany({}),
    Activity.deleteMany({}),
    Task.deleteMany({}),
    WorkspaceMembership.deleteMany({}),
    Workspace.deleteMany({}),
    User.deleteMany({}),
  ]);
}

async function closeTestDatabase() {
  if (mongoose.connection.readyState !== 0) {
    assertSafeTestConnection(mongoose.connection, 'pulseworks_test');
    await clearTestDatabase();
    await mongoose.disconnect();
  }
}

function extractCookies(setCookieHeader) {
  if (!Array.isArray(setCookieHeader)) return [];
  return setCookieHeader.map((raw) => raw.split(';')[0]);
}

async function registerTestUser({ name, email, password }) {
  const res = await request(app)
    .post('/api/auth/register')
    .set('Origin', TEST_ORIGIN)
    .send({ name, email, password });
  const cookies = extractCookies(res.headers['set-cookie']);
  return { res, cookies, user: res.body?.user || null };
}

async function loginTestUser({ email, password }) {
  const res = await request(app)
    .post('/api/auth/login')
    .set('Origin', TEST_ORIGIN)
    .send({ email, password });
  const cookies = extractCookies(res.headers['set-cookie']);
  return { res, cookies, user: res.body?.user || null };
}

async function createVerifiedAdmin({ name = 'Test Admin', email, password }) {
  const registered = await registerTestUser({ name, email, password });
  if (registered.res.status !== 201) {
    throw new Error(`Failed to register test admin: ${registered.res.status}`);
  }
  await User.updateOne({ _id: registered.user._id }, { $set: { role: 'admin' } });
  const loggedIn = await loginTestUser({ email, password });
  return { ...loggedIn, user: loggedIn.user };
}

module.exports = {
  app,
  request,
  TEST_ORIGIN,
  initTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
  extractCookies,
  registerTestUser,
  loginTestUser,
  createVerifiedAdmin,
};
