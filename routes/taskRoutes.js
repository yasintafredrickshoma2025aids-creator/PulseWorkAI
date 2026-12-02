const router = require('express').Router();
const { protect } = require('../middleware/auth');
const { uploadTaskAttachment } = require('../middleware/taskAttachmentUpload');
const controller = require('../controllers/taskController');
router.use(protect);
router.route('/').get(controller.listTasks).post(controller.createTask);
router.post('/:id/attachments', controller.authorizeTaskAttachment, uploadTaskAttachment, controller.addTaskAttachment);
router.route('/:id').get(controller.getTask).patch(controller.updateTask).delete(controller.deleteTask);
module.exports = router;
