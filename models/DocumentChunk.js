const mongoose = require('mongoose');

const documentChunkSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
  attachmentId: { type: String, required: true, index: true },
  filename: { type: String, default: '' },
  chunkIndex: { type: Number, required: true },
  text: { type: String, required: true },
  pageNumber: { type: Number, default: null },
  embedding: { type: [Number], default: [] },
  processingStatus: {
    type: String,
    enum: ['pending', 'processing', 'completed', 'failed'],
    default: 'pending',
    index: true,
  },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false });

documentChunkSchema.index({ userId: 1, taskId: 1, attachmentId: 1 });

module.exports = mongoose.model('DocumentChunk', documentChunkSchema);
