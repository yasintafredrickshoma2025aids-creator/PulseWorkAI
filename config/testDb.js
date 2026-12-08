const DEFAULT_TEST_DB_NAME = 'pulseworks_test';
const PROTECTED_DB_NAMES = new Set(['pulseworks', 'admin', 'local', 'config']);

function parseDbNameFromUri(uri) {
  const parsed = new URL(uri);
  return parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
}

function buildTestMongoUri(baseUri, testDbName = DEFAULT_TEST_DB_NAME) {
  const normalizedDb = String(testDbName || '').trim();
  if (!normalizedDb || PROTECTED_DB_NAMES.has(normalizedDb.toLowerCase())) {
    throw new Error(`Invalid test database name "${normalizedDb}". Automated tests must never target "${normalizedDb || 'empty'}".`);
  }
  const parsed = new URL(baseUri);
  parsed.pathname = `/${normalizedDb}`;
  return parsed.toString();
}

function resolveMongoConnectionConfig(env = process.env) {
  const isTest = env.NODE_ENV === 'test';
  const testDbName = String(env.MONGODB_TEST_DB || DEFAULT_TEST_DB_NAME).trim();

  if (!isTest) {
    const uri = env.MONGODB_URI || env.MONGO_URI;
    if (!uri) {
      throw new Error('MONGODB_URI (or legacy MONGO_URI) is missing. Add it to your .env file.');
    }
    return { uri, dbName: parseDbNameFromUri(uri), isTest: false };
  }

  if (PROTECTED_DB_NAMES.has(testDbName.toLowerCase())) {
    throw new Error(`Refusing to run tests against protected database "${testDbName}".`);
  }

  if (env.MONGODB_TEST_URI) {
    const explicitDbName = parseDbNameFromUri(env.MONGODB_TEST_URI);
    if (!explicitDbName || PROTECTED_DB_NAMES.has(explicitDbName.toLowerCase())) {
      throw new Error(`MONGODB_TEST_URI must target a dedicated test database (not "${explicitDbName || 'unspecified'}").`);
    }
    return { uri: env.MONGODB_TEST_URI, dbName: explicitDbName, isTest: true };
  }

  const baseUri = env.MONGODB_URI || env.MONGO_URI;
  if (!baseUri) {
    throw new Error('MONGODB_TEST_URI or MONGODB_URI/MONGO_URI is required to connect to pulseworks_test.');
  }

  const uri = buildTestMongoUri(baseUri, testDbName);
  return { uri, dbName: testDbName, isTest: true };
}

function assertSafeTestConnection(connection, expectedDbName = DEFAULT_TEST_DB_NAME) {
  const actualName = connection?.name || '';
  if (!actualName || PROTECTED_DB_NAMES.has(actualName.toLowerCase()) || actualName !== expectedDbName) {
    throw new Error(
      `Safety check failed: expected test database "${expectedDbName}", got "${actualName || 'unknown'}".`
    );
  }
}

module.exports = {
  DEFAULT_TEST_DB_NAME,
  PROTECTED_DB_NAMES,
  parseDbNameFromUri,
  buildTestMongoUri,
  resolveMongoConnectionConfig,
  assertSafeTestConnection,
};
