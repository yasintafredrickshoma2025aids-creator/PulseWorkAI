const express = require('express');
const router = express.Router();
const { uploadTaskAttachment } = require('../middleware/taskAttachmentUpload');
const { addTaskAttachment } = require('../controllers/taskAttachmentController');

// Merge into your existing task router.
// Place your existing authentication middleware BEFORE uploadTaskAttachment.
// Example:
// router.post('/:taskId/attachments', requireAuth, uploadTaskAttachment.single('attachment'), addTaskAttachment);

router.post(
  '/:taskId/attachments',
  uploadTaskAttachment.single('attachment'),
  addTaskAttachment
);

module.exports = router;
