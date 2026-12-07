const jwt = require('jsonwebtoken');
const cookie = require('cookie');
const mongoose = require('mongoose');
const User = require('../models/User');
const { COOKIE_NAME } = require('../utils/sessionCookie');

async function authenticateSocket(socket, UserModel = User) {
  const cookies = cookie.parse(socket.handshake.headers.cookie || '');
  const token = cookies[COOKIE_NAME];
  if (!token) throw new Error('Authentication required.');
  if (!process.env.JWT_SECRET) throw new Error('Authentication is not configured.');

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw new Error('Authentication required.');
  }

  if (!mongoose.isValidObjectId(payload.sub) || !Number.isInteger(payload.exp)) {
    throw new Error('Authentication required.');
  }
  const user = await UserModel.findById(payload.sub)
    .select('+tokenVersion workspaceId name role');
  const tokenVersion = payload.version === undefined ? 0 : payload.version;
  if (!Number.isInteger(tokenVersion) || tokenVersion < 0) {
    throw new Error('Authentication required.');
  }
  const userVersion = Number.isInteger(user?.tokenVersion) ? user.tokenVersion : 0;
  if (!user || tokenVersion !== userVersion) {
    throw new Error('Authentication required.');
  }
  socket.data.sessionExpiresAt = payload.exp * 1000;
  return user;
}

module.exports = { authenticateSocket };
