const jwt = require('jsonwebtoken');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { COOKIE_NAME, clearSessionCookie } = require('../utils/sessionCookie');

const protect = asyncHandler(async (req, res, next) => {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ message: 'Authentication required.' });
  if (!process.env.JWT_SECRET) return res.status(500).json({ message: 'Authentication is not configured.' });
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (_error) {
    clearSessionCookie(res);
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }
  const user = await User.findById(payload.sub).select('+tokenVersion');
  if (!user || (payload.version || 0) !== user.tokenVersion) {
    clearSessionCookie(res);
    return res.status(401).json({ message: 'Session is no longer valid.' });
  }
  req.user = user;
  next();
});

function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission to access this resource.' });
    }
    return next();
  };
}

module.exports = { protect, authorizeRoles };
