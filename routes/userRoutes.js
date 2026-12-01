const router = require('express').Router();
const { protect } = require('../middleware/auth');
const controller = require('../controllers/userController');
router.use(protect);
router.route('/').get(controller.listUsers);
router.route('/:id').get(controller.getUser).patch(controller.updateUser).delete(controller.deleteUser);
module.exports = router;
