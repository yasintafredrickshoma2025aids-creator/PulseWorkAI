const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const { authenticateSocket } = require('../../realtime/authenticateSocket');
const { COOKIE_NAME } = require('../../utils/sessionCookie');

const secret = 'socket-authentication-test-secret';
const userId = '507f1f77bcf86cd799439011';

function makeSocket(token, auth = {}) {
  return {
    data: {},
    handshake: {
      headers: { cookie: token ? `${COOKIE_NAME}=${token}` : '' },
      auth,
    },
  };
}

function makeUserModel(user) {
  return {
    findById(id) {
      assert.equal(id, userId);
      return { select: async () => user };
    },
  };
}

function signToken(payload = { version: 3 }, options = {}) {
  return jwt.sign(payload, secret, { subject: userId, expiresIn: '1h', ...options });
}

test('authenticates using the existing cookie and JWT subject, not a client-supplied user ID', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const user = { _id: userId, tokenVersion: 3, name: 'Member' };
  const result = await authenticateSocket(
    makeSocket(signToken(), { userId: '507f191e810c19729de860ea' }),
    makeUserModel(user)
  );
  assert.equal(result, user);
});

test('rejects a missing session cookie', async () => {
  await assert.rejects(
    authenticateSocket(makeSocket(null), makeUserModel(null)),
    /Authentication required/
  );
});

test('rejects an invalid or expired session token', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  await assert.rejects(
    authenticateSocket(makeSocket('not-a-jwt'), makeUserModel(null)),
    /Authentication required/
  );
  await assert.rejects(
    authenticateSocket(makeSocket(signToken({ version: 3 }, { expiresIn: -1 })), makeUserModel(null)),
    /Authentication required/
  );
  await assert.rejects(
    authenticateSocket(
      makeSocket(jwt.sign({ version: 3 }, secret, { subject: userId })),
      makeUserModel(null)
    ),
    /Authentication required/
  );
});

test('rejects a revoked session whose JWT version does not match the user', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  await assert.rejects(
    authenticateSocket(makeSocket(signToken()), makeUserModel({ _id: userId, tokenVersion: 4 })),
    /Authentication required/
  );
});
