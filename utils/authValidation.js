const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s]).{12,128}$/;

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  const normalized = normalizeEmail(email);
  return Boolean(normalized && normalized.length <= 254 && EMAIL_PATTERN.test(normalized));
}

function isValidPassword(password) {
  return typeof password === 'string' && PASSWORD_PATTERN.test(password);
}

module.exports = {
  EMAIL_PATTERN,
  PASSWORD_PATTERN,
  normalizeEmail,
  isValidEmail,
  isValidPassword,
};
