const assert = require('node:assert/strict');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { setupDevAccounts } = require('../../services/devAccountsSetup');

function makeStores() {
  const users = [];
  const workspaces = [];
  const memberships = [];

  const userModel = {
    async findOne({ email }) {
      return users.find((user) => user.email === email) || null;
    },
    async create(data) {
      const passwordHash = await bcrypt.hash(data.password, 10);
      const user = {
        _id: new mongoose.Types.ObjectId(),
        name: data.name,
        email: data.email.trim().toLowerCase(),
        password: passwordHash,
        role: data.role || 'member',
        workspaceId: null,
        async save() {
          return this;
        },
      };
      users.push(user);
      return user;
    },
  };

  const membershipModel = {
    async findOne({ workspaceId, userId }) {
      return memberships.find(
        (item) => String(item.workspaceId) === String(workspaceId) && String(item.userId) === String(userId)
      ) || null;
    },
    async create(data) {
      const record = {
        _id: new mongoose.Types.ObjectId(),
        ...data,
        async save() {
          return this;
        },
      };
      memberships.push(record);
      return record;
    },
  };

  async function provisionWorkspace(user) {
    let workspace = workspaces.find((item) => String(item.owner) === String(user._id));
    if (!workspace) {
      workspace = { _id: new mongoose.Types.ObjectId(), owner: user._id, name: `${user.name}'s Workspace` };
      workspaces.push(workspace);
    }
    user.workspaceId = workspace._id;
    return workspace;
  }

  return { users, workspaces, memberships, userModel, membershipModel, provisionWorkspace };
}

test('refuses to run development account setup outside NODE_ENV=development', async () => {
  const stores = makeStores();
  await assert.rejects(
    setupDevAccounts({
      env: { NODE_ENV: 'production' },
      ...stores,
    }),
    /restricted to NODE_ENV=development/
  );
  assert.equal(stores.users.length, 0);
});

test('skips unconfigured accounts safely and validates uniqueness and password strength', async () => {
  const stores = makeStores();
  const partial = await setupDevAccounts({
    env: { NODE_ENV: 'development' },
    ...stores,
  });
  assert.equal(partial.accounts.length, 0);
  assert.equal(partial.skipped.length, 3);

  await assert.rejects(
    setupDevAccounts({
      env: {
        NODE_ENV: 'development',
        DEV_ACCOUNT_YASINTA_EMAIL: 'same@example.test',
        DEV_ACCOUNT_YASINTA_PASSWORD: 'StrongPass!2026',
        DEV_ACCOUNT_DINA_EMAIL: 'SAME@example.test',
        DEV_ACCOUNT_DINA_PASSWORD: 'StrongPass!2027',
      },
      ...stores,
    }),
    /Duplicate email/
  );

  await assert.rejects(
    setupDevAccounts({
      env: {
        NODE_ENV: 'development',
        DEV_ACCOUNT_YASINTA_EMAIL: 'yasinta@example.test',
        DEV_ACCOUNT_YASINTA_PASSWORD: 'weak',
      },
      ...stores,
    }),
    /12–128 characters/
  );
});

test('creates three hashed accounts idempotently and optionally links shared workspace membership', async () => {
  const stores = makeStores();
  const env = {
    NODE_ENV: 'development',
    DEV_AUTO_JOIN_SHARED_WORKSPACE: 'true',
    DEV_SHARED_WORKSPACE_OWNER: 'yasinta',
    DEV_ACCOUNT_YASINTA_EMAIL: 'Yasinta@Example.test',
    DEV_ACCOUNT_YASINTA_PASSWORD: 'YasintaPass!2026',
    DEV_ACCOUNT_DINA_EMAIL: 'Dina@Example.test',
    DEV_ACCOUNT_DINA_PASSWORD: 'DinaPass!2026',
    DEV_ACCOUNT_SHOMA_EMAIL: 'Shoma@Example.test',
    DEV_ACCOUNT_SHOMA_PASSWORD: 'ShomaPass!2026',
  };

  const firstRun = await setupDevAccounts({ env, ...stores });
  assert.equal(firstRun.accounts.length, 3);
  assert.deepEqual(firstRun.accounts.map((item) => item.status), ['created', 'created', 'created']);
  assert.equal(stores.users.length, 3);
  assert.equal(stores.memberships.length, 2);

  for (const user of stores.users) {
    assert.ok(user.password.startsWith('$2'));
    assert.notEqual(user.password, env.DEV_ACCOUNT_YASINTA_PASSWORD);
    assert.notEqual(user.password, env.DEV_ACCOUNT_DINA_PASSWORD);
    assert.notEqual(user.password, env.DEV_ACCOUNT_SHOMA_PASSWORD);
  }

  const serializedSummary = JSON.stringify(firstRun);
  assert.equal(serializedSummary.includes('YasintaPass!2026'), false);
  assert.equal(serializedSummary.includes('DinaPass!2026'), false);
  assert.equal(serializedSummary.includes('ShomaPass!2026'), false);

  const secondRun = await setupDevAccounts({ env, ...stores });
  assert.deepEqual(secondRun.accounts.map((item) => item.status), ['existing', 'existing', 'existing']);
  assert.deepEqual(secondRun.memberships.map((item) => item.status), ['existing', 'existing']);
  assert.equal(stores.users.length, 3);
  assert.equal(stores.memberships.length, 2);
});
