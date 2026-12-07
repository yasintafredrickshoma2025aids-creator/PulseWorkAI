const cors = require('cors');
const rateLimit = require('express-rate-limit');

function normalizeOrigin(value) {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

const allowedOrigins = [...new Set([
  ...(process.env.CLIENT_ORIGINS || '').split(','),
  process.env.FRONTEND_URL || '',
  ...(process.env.NODE_ENV === 'production'
    ? []
    : [
      'http://localhost:5173',
      'http://localhost:5174',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:5174',
    ]),
].map((origin) => normalizeOrigin(origin.trim())).filter(Boolean))];

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    return callback(null, allowedOrigins.includes(normalizeOrigin(origin)));
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
  credentials: true,
  optionsSuccessStatus: 204,
};

function requireAllowedOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const requestOrigin = req.get('origin') || (req.get('referer') && normalizeOrigin(req.get('referer')));
  if (!requestOrigin || !allowedOrigins.includes(normalizeOrigin(requestOrigin))) {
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

module.exports = { corsOptions, apiLimiter, authLimiter, requireAllowedOrigin };
