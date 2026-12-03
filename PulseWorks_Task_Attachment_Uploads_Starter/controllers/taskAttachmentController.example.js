const mongoose = require('mongoose');
const Task = require('../models/Task');
const { uploadTaskImage } = require('../services/cloudinary');

async function addTaskAttachment(req, res, next) {
  try {
    const { taskId } = req.params;

    if (!mongoose.isValidObjectId(taskId)) {
      return res.status(400).json({ success: false, message: 'Invalid task ID.' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Choose an image file.' });
    }

    // IMPORTANT: Add your existing task ownership/authorization check here
    // before uploading, and preserve your project's access-control rules.

    const uploaded = await uploadTaskImage(req.file.buffer, req.file.originalname);

    const task = await Task.findByIdAndUpdate(
      taskId,
      {
        $push: {
          attachments: {
            url: uploaded.url,
            publicId: uploaded.publicId,
            originalName: req.file.originalname,
            mimeType: req.file.mimetype,
            size: req.file.size,
          },
        },
      },
      { new: true, runValidators: true }
    );

    if (!task) {
      return res.status(404).json({ success: false, message: 'Task not found.' });
    }

    return res.status(201).json({
      success: true,
      message: 'Task attachment uploaded successfully.',
      data: {
        attachment: {
          url: uploaded.url,
          publicId: uploaded.publicId,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          size: req.file.size,
        },
        task,
      },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { addTaskAttachment };
