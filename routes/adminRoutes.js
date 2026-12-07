const router = require('express').Router();
const { protect, authorizeRoles } = require('../middleware/auth');
const requirePersonalWorkspace = require('../middleware/personalWorkspace');
const { requireAllowedOrigin } = require('../middleware/security');
const adminController = require('../controllers/adminController');
const taskController = require('../controllers/taskController');
const userController = require('../controllers/userController');

router.use(protect, authorizeRoles('admin'), requirePersonalWorkspace);
router.get('/users', userController.listUsers);
router.get('/tasks', taskController.listTasks);
router.patch('/users/:id/role', requireAllowedOrigin, adminController.updateUserRole);

module.exports = router;
