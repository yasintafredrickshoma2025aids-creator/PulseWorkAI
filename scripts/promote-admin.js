require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');

async function promoteAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error('Set ADMIN_EMAIL to the existing account that should receive administrator access.');

  await connectDB();
  const user = await User.findOne({ email });
  if (!user) throw new Error('No account was found for ADMIN_EMAIL. Register the account first.');
  if (user.role === 'admin') {
    console.log('The account already has administrator access.');
    return;
  }

  user.role = 'admin';
  await user.save();
  console.log('Administrator access granted to the requested existing account.');
}

promoteAdmin()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
