const mongoose = require('mongoose');
const { Message } = require('../models/workspaceModels');
const { authorizeWorkspaceMember } = require('./workspaces');
const { publishWorkspaceEvent } = require('../realtime/publishWorkspaceEvent');

function requestError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function actorDetails(user) {
  return {
    userId: String(user._id || user.id || ''),
    name: String(user.name || 'Workspace member').slice(0, 80),
  };
}

async function sendWorkspaceChatMessage({
  io,
  sender,
  workspaceId,
  text,
  messageModel = Message,
  isWorkspaceMember = authorizeWorkspaceMember,
  publishEvent = publishWorkspaceEvent,
}) {
  if (!io) throw new Error('Socket.IO is not available.');
  const normalizedWorkspaceId = String(workspaceId || '');
  const normalizedText = typeof text === 'string' ? text.trim() : '';
  if (!mongoose.isValidObjectId(normalizedWorkspaceId) || !normalizedText || normalizedText.length > 2000) {
    throw requestError(400, 'A valid workspace and message (1–2000 characters) are required.');
  }
  if (!await isWorkspaceMember(sender, normalizedWorkspaceId)) {
    throw requestError(403, 'Join an authorized workspace before sending messages.');
  }

  const actor = actorDetails(sender);
  const saved = await messageModel.create({
    workspaceId: normalizedWorkspaceId,
    sender: { userId: sender._id, name: actor.name },
    text: normalizedText,
  });

  const message = {
    _id: String(saved._id),
    workspaceId: normalizedWorkspaceId,
    sender: actor,
    text: saved.text,
    createdAt: saved.createdAt,
  };

  io.to(`workspace:${normalizedWorkspaceId}`).emit('chat:new', message);

  const preview = normalizedText.length > 80 ? `${normalizedText.slice(0, 77)}...` : normalizedText;
  await publishEvent({
    io,
    workspaceId: normalizedWorkspaceId,
    actor: sender,
    eventType: 'workspace.message_sent',
    title: 'New workspace message',
    description: `sent a message in team chat: "${preview}"`,
    relatedResourceId: saved._id,
    relatedResourceType: 'message',
    includeSoloOwner: false,
    dedupeKey: `workspace:${normalizedWorkspaceId}:chat:${saved._id}`,
  });

  return { message };
}

module.exports = {
  sendWorkspaceChatMessage,
};
