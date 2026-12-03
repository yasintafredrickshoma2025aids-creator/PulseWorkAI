const router = require('express').Router();
const { register, login, currentUser, logout } = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { authLimiter, requireAllowedOrigin } = require('../middleware/security');
router.post('/register', authLimiter, requireAllowedOrigin, register);
router.post('/login', authLimiter, requireAllowedOrigin, login);
router.post('/logout', requireAllowedOrigin, logout);
router.get('/me', protect, currentUser);
module.exports = router;
