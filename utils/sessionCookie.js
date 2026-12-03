const COOKIE_NAME = 'pulseworks_session';

function getSessionLifetime() {
  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';
  const match = /^(\d+)(s|m|h|d)$/.exec(expiresIn);
  if (!match || Number(match[1]) < 1) {
    throw new Error('JWT_EXPIRES_IN must be a positive number followed by s, m, h, or d.');
  }
  const multiplier = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2]];
  return { expiresIn, maxAge: Number(match[1]) * multiplier };
}

function getSessionCookieOptions() {
  const sameSite = (process.env.COOKIE_SAME_SITE || 'lax').toLowerCase();
  if (!['lax', 'strict', 'none'].includes(sameSite)) {
    throw new Error('COOKIE_SAME_SITE must be lax, strict, or none.');
  }
  const { maxAge } = getSessionLifetime();
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' || sameSite === 'none',
    sameSite,
    path: '/',
    maxAge,
  };
}

function clearSessionCookie(res) {
  const { maxAge: _maxAge, ...options } = getSessionCookieOptions();
  res.clearCookie(COOKIE_NAME, options);
}

module.exports = { COOKIE_NAME, getSessionLifetime, getSessionCookieOptions, clearSessionCookie };
