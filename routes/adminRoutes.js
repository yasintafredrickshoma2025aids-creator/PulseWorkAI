const router = require('express').Router();
const { protect, authorizeRoles } = require('../middleware/auth');
const { requireAllowedOrigin } = require('../middleware/security');
const adminController = require('../controllers/adminController');
const taskController = require('../controllers/taskController');
const userController = require('../controllers/userController');

router.use(protect, authorizeRoles('admin'));
router.get('/users', userController.listUsers);
router.get('/tasks', taskController.listTasks);
router.patch('/users/:id/role', requireAllowedOrigin, adminController.updateUserRole);

module.exports = router;
