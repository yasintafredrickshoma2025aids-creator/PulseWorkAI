const assert = require('node:assert/strict');
const test = require('node:test');
const { findInviteeByEmail } = require('../../controllers/privateMessagingController');

function fakeUserModel({ exact = null, legacy = [] } = {}) {
  const calls = [];
  return {
    calls,
    findOne(filter) {
      calls.push({ operation: 'findOne', filter });
      return {
        select() { return Promise.resolve(exact); },
      };
    },
    find(filter) {
      calls.push({ operation: 'find', filter });
      return {
        select() { return this; },
        limit() { return Promise.resolve(legacy); },
      };
    },
  };
}

test('normalizes invite email and finds a legacy mixed-case registered address', async () => {
  const invitee = { _id: 'member-id', name: 'Dina' };
  const model = fakeUserModel({ legacy: [invitee] });

  assert.equal(await findInviteeByEmail('  Dina.Example@Example.COM  ', model), invitee);
  assert.deepEqual(model.calls[0], {
    operation: 'findOne',
    filter: { email: 'dina.example@example.com' },
  });
  assert.deepEqual(model.calls[1], {
    operation: 'find',
    filter: {
      email: { $regex: '^dina\\.example@example\\.com$', $options: 'i' },
    },
  });
});

test('returns no account for an email not registered in the connected user database', async () => {
  const model = fakeUserModel();
  assert.equal(await findInviteeByEmail('unknown@example.com', model), null);
});

test('rejects invalid email and ambiguous case-variant accounts', async () => {
  await assert.rejects(
    findInviteeByEmail('not an email', fakeUserModel()),
    (error) => error.statusCode === 400
  );
  await assert.rejects(
    findInviteeByEmail('Dina@example.com', fakeUserModel({
      legacy: [{ _id: 'first' }, { _id: 'second' }],
    })),
    (error) => error.statusCode === 409
  );
});
