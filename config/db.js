const mongoose = require('mongoose');
const { resolveMongoConnectionConfig } = require('./testDb');

async function connectDB() {
  const { uri, dbName, isTest } = resolveMongoConnectionConfig(process.env);
  if (isTest && (!dbName || dbName === 'pulseworks')) {
    throw new Error('Refusing to connect automated tests to the production pulseworks database.');
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    ...(isTest ? { dbName } : {}),
    ...(uri.startsWith('mongodb+srv://') ? { tls: true } : {}),
    serverSelectionTimeoutMS: 10000,
  });
  if (isTest && mongoose.connection.name === 'pulseworks') {
    await mongoose.disconnect();
    throw new Error('Safety abort: test connection resolved to the production pulseworks database.');
  }
  console.log(`MongoDB connected: ${mongoose.connection.host} (db: ${mongoose.connection.name})`);
}

module.exports = connectDB;
