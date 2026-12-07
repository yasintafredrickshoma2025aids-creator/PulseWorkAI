const Workspace = require('../models/Workspace');
const WorkspaceMembership = require('../models/WorkspaceMembership');
const { Activity, Notification } = require('../models/workspaceModels');

function actorDetails(actor) {
  return {
    userId: actor._id,
    name: String(actor.name || 'Workspace member').slice(0, 80),
  };
}

function defaultNotificationTitle(eventType) {
  const formatted = String(eventType || 'workspace.activity')
    .replace(/^(?:task|workspace)\./, '')
    .replace(/[._]/g, ' ');
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

async function resolveDefaultNotificationRecipients(
  workspaceId,
  actorId,
  { workspaceModel = Workspace, membershipModel = WorkspaceMembership, includeSoloOwner = true } = {}
) {
  const workspace = await workspaceModel.findById(workspaceId).select('owner').lean();
  if (!workspace) throw new Error('Workspace no longer exists.');
  const activeMembers = await membershipModel.find({
    workspaceId,
    status: 'active',
  }).select('userId').lean();

  const allActiveIds = [
    ...new Set([
      String(workspace.owner),
      ...activeMembers.map((member) => String(member.userId)),
    ]),
  ];
  const otherMembers = allActiveIds.filter((id) => id !== String(actorId));
  if (otherMembers.length > 0) return otherMembers;
  return includeSoloOwner ? [String(workspace.owner)] : [];
}

async function publishWorkspaceEvent({
  io,
  workspaceId,
  actor,
  eventType,
  description,
  title = null,
  relatedTaskId = null,
  relatedResourceId = null,
  relatedResourceType = null,
  recipientIds = null,
  includeSoloOwner = true,
  dedupeKey,
  workspaceModel = Workspace,
  membershipModel = WorkspaceMembership,
  activityModel = Activity,
  notificationModel = Notification,
}) {
  if (!io || !workspaceId || !actor?._id || !eventType || !description || !dedupeKey) {
    throw new Error('Workspace event requires io, workspaceId, actor, eventType, description, and dedupeKey.');
  }

  const actorInfo = actorDetails(actor);
  const resourceId = relatedResourceId || relatedTaskId || null;
  const resourceType = relatedResourceType || (relatedTaskId ? 'task' : null);

  try {
    await activityModel.updateOne(
      { dedupeKey },
      {
        $setOnInsert: {
          workspaceId,
          actor: actorInfo,
          eventType,
          description: String(description).slice(0, 500),
          relatedTaskId,
          relatedResourceId: resourceId,
          relatedResourceType: resourceType,
          dedupeKey,
        },
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
  }

  const activity = await activityModel.findOne({ dedupeKey });
  if (!activity) throw new Error('Workspace activity could not be persisted.');

  const activityPayload = {
    _id: String(activity._id),
    workspaceId: String(activity.workspaceId),
    actor: { userId: String(activity.actor.userId), name: activity.actor.name },
    eventType: activity.eventType,
    description: activity.description,
    relatedTaskId: activity.relatedTaskId ? String(activity.relatedTaskId) : null,
    relatedResourceId: activity.relatedResourceId
      ? String(activity.relatedResourceId)
      : (activity.relatedTaskId ? String(activity.relatedTaskId) : null),
    relatedResourceType: activity.relatedResourceType || (activity.relatedTaskId ? 'task' : null),
    createdAt: activity.createdAt,
  };
  io.to(`workspace:${workspaceId}`).emit('activity:new', activityPayload);

  const targets = Array.isArray(recipientIds)
    ? [...new Set(recipientIds.map(String).filter(Boolean))]
    : await resolveDefaultNotificationRecipients(workspaceId, actor._id, {
      workspaceModel,
      membershipModel,
      includeSoloOwner,
    });

  const resolvedTitle = String(title || defaultNotificationTitle(eventType)).slice(0, 160);
  const notificationMessage = String(
    actorInfo.name ? `${actorInfo.name} ${description}` : description
  ).slice(0, 500);

  for (const recipientId of targets) {
    const notificationFilter = { eventId: activity._id, recipientId };
    let insertedNotification = false;
    try {
      const result = await notificationModel.updateOne(
        notificationFilter,
        {
          $setOnInsert: {
            workspaceId,
            recipientId,
            eventId: activity._id,
            actor: actorInfo,
            type: eventType,
            title: resolvedTitle,
            message: notificationMessage,
            relatedTaskId,
            relatedResourceId: resourceId,
            relatedResourceType: resourceType,
            readAt: null,
          },
        },
        { upsert: true, setDefaultsOnInsert: true }
      );
      insertedNotification = result.upsertedCount > 0;
    } catch (error) {
      if (error.code !== 11000) throw error;
    }

    const notification = await notificationModel.findOne(notificationFilter);
    if (!notification) throw new Error('Workspace notification could not be persisted.');

    if (insertedNotification) {
      const notificationPayload = {
        _id: String(notification._id),
        workspaceId: String(notification.workspaceId),
        recipientId: String(notification.recipientId),
        actor: { userId: String(notification.actor.userId), name: notification.actor.name },
        type: notification.type,
        title: notification.title,
        message: notification.message,
        relatedTaskId: notification.relatedTaskId ? String(notification.relatedTaskId) : null,
        relatedResourceId: notification.relatedResourceId
          ? String(notification.relatedResourceId)
          : (notification.relatedTaskId ? String(notification.relatedTaskId) : null),
        relatedResourceType: notification.relatedResourceType || (notification.relatedTaskId ? 'task' : null),
        readAt: notification.readAt,
        createdAt: notification.createdAt,
      };
      io.to(`user:${recipientId}`).emit('notification:new', notificationPayload);
      const unreadCount = await notificationModel.countDocuments({ recipientId, readAt: null });
      io.to(`user:${recipientId}`).emit('notification:count', { unreadCount });
    }
  }

  return activityPayload;
}

module.exports = {
  publishWorkspaceEvent,
  resolveDefaultNotificationRecipients,
};
