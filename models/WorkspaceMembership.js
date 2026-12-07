const mongoose = require('mongoose');

const membershipSchema = new mongoose.Schema({
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['pending', 'active', 'rejected'], default: 'pending', required: true },
  acceptedAt: { type: Date, default: null },
  rejectedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

membershipSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });
membershipSchema.index({ userId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('WorkspaceMembership', membershipSchema);
