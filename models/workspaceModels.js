const mongoose = require('mongoose');

const { Schema } = mongoose;

const actorSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
}, { _id: false });

const activitySchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  actor: { type: actorSchema, required: true },
  eventType: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, required: true, trim: true, maxlength: 500 },
  relatedTaskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  relatedResourceId: { type: Schema.Types.ObjectId, default: null },
  relatedResourceType: { type: String, trim: true, maxlength: 40, default: null },
  dedupeKey: { type: String, required: true, unique: true, maxlength: 220 },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });

activitySchema.index({ workspaceId: 1, createdAt: -1, _id: -1 });

const notificationSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  recipientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  eventId: { type: Schema.Types.ObjectId, ref: 'WorkspaceActivity', required: true },
  actor: { type: actorSchema, required: true },
  type: { type: String, required: true, trim: true, maxlength: 80 },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 500 },
  relatedTaskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  relatedResourceId: { type: Schema.Types.ObjectId, default: null },
  relatedResourceType: { type: String, trim: true, maxlength: 40, default: null },
  readAt: { type: Date, default: null },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });

notificationSchema.index({ eventId: 1, recipientId: 1 }, { unique: true });
notificationSchema.index({ recipientId: 1, readAt: 1, createdAt: -1 });

const messageSchema = new Schema({
  workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  sender: { type: actorSchema, required: true },
  senderId: { type: Schema.Types.ObjectId, ref: 'User' },
  recipientId: { type: Schema.Types.ObjectId, ref: 'User' },
  content: { type: String, trim: true, maxlength: 2000 },
  readAt: { type: Date, default: null },
  text: { type: String, trim: true, maxlength: 2000 },
}, { timestamps: { createdAt: true, updatedAt: false }, versionKey: false });

messageSchema.index({ workspaceId: 1, createdAt: -1, _id: -1 });
messageSchema.index({ workspaceId: 1, senderId: 1, recipientId: 1, createdAt: -1, _id: -1 });
messageSchema.index({ workspaceId: 1, recipientId: 1, senderId: 1, createdAt: -1, _id: -1 });
messageSchema.index({ workspaceId: 1, recipientId: 1, readAt: 1 });
messageSchema.pre('validate', function validateMessageKind() {
  const isPrivate = this.senderId || this.recipientId || this.content !== undefined;
  if (isPrivate) {
    if (!this.senderId) this.invalidate('senderId', 'Private messages require a sender.');
    if (!this.recipientId) this.invalidate('recipientId', 'Private messages require a recipient.');
    if (!this.content) this.invalidate('content', 'Private messages require content.');
  } else if (!this.text) {
    this.invalidate('text', 'Workspace messages require text.');
  }
});

const Activity = mongoose.models.WorkspaceActivity ||
  mongoose.model('WorkspaceActivity', activitySchema);
const Notification = mongoose.models.WorkspaceNotification ||
  mongoose.model('WorkspaceNotification', notificationSchema);
const Message = mongoose.models.WorkspaceMessage ||
  mongoose.model('WorkspaceMessage', messageSchema);

module.exports = { Activity, Notification, Message };
