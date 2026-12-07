const User = require('../models/User');
const WorkspaceMembership = require('../models/WorkspaceMembership');
const { ensurePersonalWorkspace } = require('./workspaces');
const { isValidEmail, isValidPassword, normalizeEmail } = require('../utils/authValidation');

const DEV_ACCOUNT_SPECS = [
  {
    key: 'yasinta',
    defaultName: 'Yasinta',
    nameEnv: 'DEV_ACCOUNT_YASINTA_NAME',
    emailEnv: 'DEV_ACCOUNT_YASINTA_EMAIL',
    passwordEnv: 'DEV_ACCOUNT_YASINTA_PASSWORD',
  },
  {
    key: 'dina',
    defaultName: 'Dina',
    nameEnv: 'DEV_ACCOUNT_DINA_NAME',
    emailEnv: 'DEV_ACCOUNT_DINA_EMAIL',
    passwordEnv: 'DEV_ACCOUNT_DINA_PASSWORD',
  },
  {
    key: 'shoma',
    defaultName: 'Shoma',
    nameEnv: 'DEV_ACCOUNT_SHOMA_NAME',
    emailEnv: 'DEV_ACCOUNT_SHOMA_EMAIL',
    passwordEnv: 'DEV_ACCOUNT_SHOMA_PASSWORD',
  },
];

function assertDevelopmentMode(env = process.env) {
  if (env.NODE_ENV !== 'development') {
    throw new Error('Development account setup is restricted to NODE_ENV=development.');
  }
}

function readConfiguredAccounts(env = process.env) {
  const accounts = [];
  const skipped = [];
  const seenEmails = new Set();

  for (const spec of DEV_ACCOUNT_SPECS) {
    const rawEmail = env[spec.emailEnv];
    const rawPassword = env[spec.passwordEnv];
    const name = typeof env[spec.nameEnv] === 'string' && env[spec.nameEnv].trim()
      ? env[spec.nameEnv].trim()
      : spec.defaultName;

    if (!rawEmail || !rawPassword) {
      skipped.push({
        key: spec.key,
        name,
        reason: `Set both ${spec.emailEnv} and ${spec.passwordEnv} to provision this account.`,
      });
      continue;
    }

    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email)) {
      throw new Error(`${spec.emailEnv} must be a valid email address.`);
    }
    if (name.length < 2 || name.length > 80) {
      throw new Error(`${spec.nameEnv} must be between 2 and 80 characters.`);
    }
    if (!isValidPassword(rawPassword)) {
      throw new Error(
        `${spec.passwordEnv} must be 12–128 characters and include uppercase, lowercase, a number, and a symbol.`
      );
    }
    if (seenEmails.has(email)) {
      throw new Error(`Duplicate email configured for ${spec.emailEnv}. Each account requires a unique email.`);
    }
    seenEmails.add(email);
    accounts.push({ key: spec.key, name, email, password: rawPassword });
  }

  return { accounts, skipped };
}

/**
 * Idempotently provisions configured development accounts using the User model's
 * password hashing hook and personal workspace provisioning.
 * Never logs passwords, tokens, or cookies.
 */
async function setupDevAccounts({
  env = process.env,
  userModel = User,
  membershipModel = WorkspaceMembership,
  provisionWorkspace = ensurePersonalWorkspace,
} = {}) {
  assertDevelopmentMode(env);

  const { accounts, skipped } = readConfiguredAccounts(env);
  const results = [];
  const usersByKey = new Map();

  for (const account of accounts) {
    let user = await userModel.findOne({ email: account.email });
    let status = 'existing';

    if (!user) {
      user = await userModel.create({
        name: account.name,
        email: account.email,
        password: account.password,
        role: 'member',
      });
      status = 'created';
    }

    const workspace = await provisionWorkspace(user);
    usersByKey.set(account.key, { user, workspace });
    results.push({
      key: account.key,
      name: user.name,
      email: user.email,
      status,
      workspaceId: String(workspace._id),
    });
  }

  const memberships = [];
  const autoJoin = String(env.DEV_AUTO_JOIN_SHARED_WORKSPACE || '').trim().toLowerCase() === 'true';
  if (autoJoin && usersByKey.size > 1) {
    const ownerKey = String(env.DEV_SHARED_WORKSPACE_OWNER || 'yasinta').trim().toLowerCase();
    const ownerEntry = usersByKey.get(ownerKey) || usersByKey.values().next().value;

    for (const [key, entry] of usersByKey.entries()) {
      if (String(entry.user._id) === String(ownerEntry.user._id)) continue;

      const existing = await membershipModel.findOne({
        workspaceId: ownerEntry.workspace._id,
        userId: entry.user._id,
      });

      if (!existing) {
        await membershipModel.create({
          workspaceId: ownerEntry.workspace._id,
          userId: entry.user._id,
          invitedBy: ownerEntry.user._id,
          status: 'active',
          acceptedAt: new Date(),
        });
        memberships.push({ key, name: entry.user.name, status: 'joined' });
      } else if (existing.status !== 'active') {
        existing.status = 'active';
        existing.acceptedAt = existing.acceptedAt || new Date();
        await existing.save();
        memberships.push({ key, name: entry.user.name, status: 'activated' });
      } else {
        memberships.push({ key, name: entry.user.name, status: 'existing' });
      }
    }
  }

  return {
    accounts: results,
    skipped,
    memberships,
  };
}

module.exports = {
  DEV_ACCOUNT_SPECS,
  assertDevelopmentMode,
  readConfiguredAccounts,
  setupDevAccounts,
};
