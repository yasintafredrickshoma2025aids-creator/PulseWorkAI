const path = require('node:path');
const dotenv = require('dotenv');

// Load .env.test before any app module imports, overriding any production DB vars.
dotenv.config({ path: path.join(__dirname, '..', '..', '.env.test'), override: true });
process.env.NODE_ENV = 'test';
process.env.MONGODB_TEST_DB = 'pulseworks_test';
process.env.MONGODB_TEST_URI = process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27017/pulseworks_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'pulseworks-jest-test-secret-at-least-32-characters';
process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
process.env.CLIENT_ORIGINS = process.env.CLIENT_ORIGINS || 'http://localhost:5173';
