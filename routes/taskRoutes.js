const router = require('express').Router();
const { protect } = require('../middleware/auth');
const controller = require('../controllers/taskController');
router.use(protect);
router.route('/').get(controller.listTasks).post(controller.createTask);
router.route('/:id').get(controller.getTask).patch(controller.updateTask).delete(controller.deleteTask);
module.exports = router;
