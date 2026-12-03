const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const readline = require('node:readline');
const readlinePromises = require('node:readline/promises');
const mongoose = require('mongoose');
const User = require('./models/User');
const connectDB = require('./config/db');

async function promptEmail() {
  const prompt = readlinePromises.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return await prompt.question('Account email: ');
  } finally {
    prompt.close();
  }
}

function getSafeErrorDetails(error, sensitiveValues = []) {
  let message = error instanceof Error ? error.message : 'Unknown error.';
  message = message.replace(/mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, '[redacted MongoDB URI]');

  const environmentSecrets = Object.entries(process.env)
    .filter(([name, value]) => value && /(?:URI|URL|PASSWORD|PASS|SECRET|TOKEN|API.?KEY|PRIVATE.?KEY)/i.test(name))
    .map(([, value]) => value);
  const sensitive = [...environmentSecrets, ...sensitiveValues].filter((secret) => typeof secret === 'string' && secret.length > 0);
  for (const secret of sensitive) {
    message = message.split(secret).join('[redacted]');
  }

  const rawCode = error && typeof error === 'object' ? error.code : null;
  const name = error && typeof error === 'object' ? error.name : null;
  const codeText = typeof rawCode === 'string' ? rawCode : String(rawCode);
  const codeContainsSecret = sensitive.some((secret) => codeText.includes(secret));
  const code = typeof rawCode === 'number' && Number.isFinite(rawCode) && !codeContainsSecret
    ? String(rawCode)
    : typeof rawCode === 'string' && !codeContainsSecret && /^[A-Za-z0-9_.-]{1,40}$/.test(rawCode)
      ? rawCode
      : typeof name === 'string' && /^[A-Za-z][A-Za-z0-9]*Error$/.test(name)
        ? name
        : 'UNKNOWN';

  return {
    message: message.replace(/[\r\n\t]+/g, ' ').slice(0, 400),
    code,
  };
}

function reportSafeError(label, error, sensitiveValues = []) {
  const details = getSafeErrorDetails(error, sensitiveValues);
  console.error(`${label}: ${details.message} (code: ${details.code})`);
}

function promptHiddenPassword(label) {
  const input = process.stdin;
  const output = process.stdout;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    return Promise.reject(new Error('Run this script in an interactive terminal to enter the password securely.'));
  }

  readline.emitKeypressEvents(input);
  return new Promise((resolve, reject) => {
    let password = '';
    let finished = false;

    const finish = (error) => {
      if (finished) return;
      finished = true;
      input.removeListener('keypress', onKeypress);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
      if (error) reject(error);
      else resolve(password);
    };

    const onKeypress = (character, key = {}) => {
      if (key.ctrl && (key.name === 'c' || key.name === 'd')) {
        return finish(new Error('Password reset cancelled.'));
      }
      if (key.name === 'return' || key.name === 'enter') return finish();
      if (key.name === 'backspace') {
        password = Array.from(password).slice(0, -1).join('');
        return;
      }
      if (!key.ctrl && !key.meta && character && !/[\u0000-\u001f\u007f]/u.test(character)) {
        password += character;
      }
    };

    output.write(label);
    let rawModeEnabled = false;
    try {
      input.setRawMode(true);
      rawModeEnabled = true;
      input.resume();
      input.on('keypress', onKeypress);
    } catch (error) {
      if (rawModeEnabled) input.setRawMode(false);
      output.write('\n');
      reject(new Error('Could not enable secure password input in this terminal.'));
    }
  });
}

async function resetPassword() {
  let connected = false;
  try {
    const email = await promptEmail();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      throw Object.assign(new Error('Enter a valid email address.'), { code: 'INVALID_EMAIL' });
    }

    try {
      await connectDB();
      connected = true;
    } catch (error) {
      reportSafeError('MongoDB connection failed', error);
      process.exitCode = 1;
      return;
    }

    let user;
    try {
      user = await User.findOne({ email });
    } catch (error) {
      reportSafeError('Could not look up the user', error);
      process.exitCode = 1;
      return;
    }
    if (!user) {
      console.error('No existing user found with that email.');
      process.exitCode = 1;
      return;
    }

    const password = await promptHiddenPassword('New password (input hidden): ');
    const confirmation = await promptHiddenPassword('Confirm new password (input hidden): ');
    if (password.length < 8) {
      throw Object.assign(new Error('Password must be at least 8 characters.'), { code: 'INVALID_PASSWORD' });
    }
    if (password !== confirmation) {
      throw Object.assign(new Error('The passwords do not match.'), { code: 'PASSWORD_MISMATCH' });
    }

    user.password = password;
    try {
      await user.save();
    } catch (error) {
      reportSafeError('Could not save the new password', error, [password, confirmation]);
      process.exitCode = 1;
      return;
    }
    console.log('Password updated successfully.');
  } catch (error) {
    if (error && (error.code === 'INVALID_EMAIL'
      || error.code === 'INVALID_PASSWORD'
      || error.code === 'PASSWORD_MISMATCH'
      || error.message === 'Password reset cancelled.'
      || (typeof error.message === 'string' && error.message.startsWith('Run this script'))
      || (typeof error.message === 'string' && error.message.startsWith('Could not enable secure password input')))) {
      console.error(error.message);
    } else if (error && error.name === 'ValidationError') {
      reportSafeError('Password update failed validation', error);
    } else {
      reportSafeError('Password reset failed', error);
    }
    process.exitCode = 1;
  } finally {
    if (connected) {
      try {
        await mongoose.disconnect();
      } catch (error) {
        reportSafeError('Could not close the MongoDB connection cleanly', error);
        process.exitCode = 1;
      }
    }
  }
}

resetPassword();
