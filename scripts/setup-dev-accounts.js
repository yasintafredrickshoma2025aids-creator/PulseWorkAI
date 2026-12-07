const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { setupDevAccounts } = require('../services/devAccountsSetup');

async function run() {
  if (process.env.NODE_ENV !== 'development') {
    throw new Error('Refusing to run dev account setup outside development mode (set NODE_ENV=development).');
  }

  await connectDB();
  const summary = await setupDevAccounts();

  if (summary.accounts.length === 0) {
    console.log('No development accounts were configured. Set DEV_ACCOUNT_<USER>_EMAIL and DEV_ACCOUNT_<USER>_PASSWORD.');
  } else {
    for (const account of summary.accounts) {
      console.log(`[dev-accounts] ${account.name} (${account.email}): ${account.status}`);
    }
  }

  for (const skipped of summary.skipped) {
    console.log(`[dev-accounts] ${skipped.name}: skipped (${skipped.reason})`);
  }

  for (const membership of summary.memberships) {
    console.log(`[dev-accounts] Shared workspace membership for ${membership.name}: ${membership.status}`);
  }
}

run()
  .catch((error) => {
    console.error('[dev-accounts] Setup failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
