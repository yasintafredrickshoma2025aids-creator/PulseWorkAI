module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  setupFiles: ['<rootDir>/tests/helpers/jestEnv.js'],
  collectCoverageFrom: [
    'controllers/**/*.js',
    'middleware/**/*.js',
    'models/**/*.js',
    'routes/**/*.js',
    'services/**/*.js',
    'utils/**/*.js',
    'realtime/**/*.js',
    'config/**/*.js',
  ],
  coverageDirectory: 'coverage',
  testTimeout: 15000,
  verbose: true,
};
