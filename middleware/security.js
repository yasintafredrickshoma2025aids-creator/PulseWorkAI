const cors = require('cors');
const rateLimit = require('express-rate-limit');

const SAFE_HOST_PATTERN = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;
const HEALTH_PATHS = new Set(['/', '/api/health']);

function normalizeOrigin(value) {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function getAllowedOrigins(env = process.env) {
  const isProd = env.NODE_ENV === 'production';
  const devOrigins = isProd
    ? []
    : [
      'http://localhost:5173',
      'http://localhost:5174',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:5174',
    ];

  return [...new Set([
    ...(env.CLIENT_ORIGINS || '').split(','),
    env.FRONTEND_URL || '',
    ...devOrigins,
  ].map((origin) => normalizeOrigin(origin.trim())).filter(Boolean))];
}

function isOriginAllowed(origin, env = process.env) {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  return getAllowedOrigins(env).includes(normalized);
}

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    return callback(null, isOriginAllowed(origin));
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
  credentials: true,
  optionsSuccessStatus: 204,
};

function isSecureRequest(req) {
  if (req.secure) return true;
  const forwardedProto = req.get('x-forwarded-proto');
  if (!forwardedProto) return false;
  const firstProto = forwardedProto.split(',')[0].trim().toLowerCase();
  return firstProto === 'https';
}

function enforceHttps(req, res, next) {
  const shouldEnforce = process.env.NODE_ENV === 'production' || process.env.FORCE_HTTPS === 'true';
  if (!shouldEnforce) return next();
  if (HEALTH_PATHS.has(req.path)) return next();
  if (isSecureRequest(req)) return next();

  if (req.method === 'GET' || req.method === 'HEAD') {
    const host = req.get('host');
    if (host && SAFE_HOST_PATTERN.test(host)) {
      return res.redirect(301, `https://${host}${req.originalUrl}`);
    }
    return res.status(400).json({ message: 'Valid Host header is required for HTTPS redirect.' });
  }

  return res.status(403).json({ message: 'HTTPS is required.' });
}

function requireAllowedOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const requestOrigin = req.get('origin') || (req.get('referer') && normalizeOrigin(req.get('referer')));
  if (!requestOrigin || !isOriginAllowed(requestOrigin)) {
    return res.status(403).json({ message: 'Request origin is not allowed.' });
  }
  return next();
}

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: (req) => /^\/api\/auth\/(?:login|register)(?:\/|$)/.test(req.originalUrl),
  message: { message: 'Too many requests. Please try again later.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'production' ? 30 : 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { message: 'Too many failed authentication attempts. Wait for the Retry-After period before trying again.' },
});

module.exports = {
  normalizeOrigin,
  getAllowedOrigins,
  isOriginAllowed,
  isSecureRequest,
  enforceHttps,
  corsOptions,
  apiLimiter,
  authLimiter,
  requireAllowedOrigin,
};
