const mongoose = require('mongoose');

const taskAttachmentSchema = new mongoose.Schema({
  url: {
    type: String,
    required: true,
    validate: {
      validator: (value) => typeof value === 'string' && value.startsWith('https://'),
      message: 'Attachment URL must use HTTPS.',
    },
  },
  publicId: { type: String, required: true },
  originalName: { type: String, required: true, maxlength: 255 },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true, min: 1, max: 5 * 1024 * 1024 },
  uploadedAt: { type: Date, default: Date.now },
}, { _id: true });

const taskSchema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  activityVersion: { type: Number, default: 0, select: false },
  title: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 5000, default: '' },
  status: { type: String, enum: ['todo', 'in-progress', 'completed'], default: 'todo' },
  priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  dueDate: { type: Date, default: null },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  attachments: { type: [taskAttachmentSchema], default: [] },
}, { timestamps: true, versionKey: false });

taskSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.activityVersion;
    return ret;
  },
});

module.exports = mongoose.model('Task', taskSchema);
