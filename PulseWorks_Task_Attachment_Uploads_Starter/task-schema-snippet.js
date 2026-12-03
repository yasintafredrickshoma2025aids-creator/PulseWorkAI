// Merge this sub-schema/field into your existing models/Task.js.
// Do not replace your existing Task model.

const taskAttachmentSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: true,
      validate: {
        validator: (value) => typeof value === 'string' && value.startsWith('https://'),
        message: 'Attachment URL must use HTTPS.',
      },
    },
    publicId: { type: String, required: true },
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true, max: 5 * 1024 * 1024 },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

// Add this field inside your existing Task schema definition:
// attachments: { type: [taskAttachmentSchema], default: [] },
