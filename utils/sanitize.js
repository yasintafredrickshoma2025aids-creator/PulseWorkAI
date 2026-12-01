// Removes MongoDB operator/dotted keys and prototype-pollution keys from client input.
// Only pass plain request data through this helper; schemas provide the final allow-list.
const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    const clean = {};
    for (const [key, item] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.') || BLOCKED_KEYS.has(key)) continue;
      clean[key] = sanitize(item);
    }
    return clean;
  }
  if (typeof value === 'string') return value.trim();
  return value;
}

function pick(source, allowed) {
  const clean = sanitize(source || {});
  return Object.fromEntries(allowed.filter((key) => Object.hasOwn(clean, key)).map((key) => [key, clean[key]]));
}

module.exports = { sanitize, pick };
