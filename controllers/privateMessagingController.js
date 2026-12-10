const mongoose = require('mongoose');
const Message = require('../models/workspaceModels').Message;
const User = require('../models/User');
const Workspace = require('../models/Workspace');
const WorkspaceMembership = require('../models/WorkspaceMembership');
const asyncHandler = require('../utils/asyncHandler');
const { authorizeWorkspaceMember } = require('../services/workspaces');
const { assertConversationAccess, sendPrivateMessage, markConversationRead } = require('../services/privateMessaging');
const { publishWorkspaceEvent } = require('../realtime/publishWorkspaceEvent');
const { isValidEmail, normalizeEmail } = require('../utils/authValidation');

function pagination(req, res) {
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  const limit = req.query.limit === undefined ? 50 : Number(req.query.limit);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    res.status(400).json({ message: 'Page must be a positive integer and limit must be between 1 and 100.' });
    return null;
  }
  return { page, limit, skip: (page - 1) * limit };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function findInviteeByEmail(value, userModel = User) {
  const email = normalizeEmail(value);
  if (!isValidEmail(email)) {
    throw Object.assign(new Error('Enter a valid member email address.'), { statusCode: 400 });
  }

  const exactMatch = await userModel.findOne({ email }).select('_id name');
  if (exactMatch) return exactMatch;

  const legacyMatches = await userModel.find({
    email: { $regex: `^${escapeRegex(email)}$`, $options: 'i' },
  }).select('_id name').limit(2);
  if (legacyMatches.length > 1) {
    throw Object.assign(
      new Error('Multiple accounts use this email with different casing. Contact an administrator to resolve the duplicate accounts.'),
      { statusCode: 409 }
    );
  }
  return legacyMatches[0] || null;
}

async function workspaceMembers(workspaceId, includePending = false, isUserOnline = null) {
  const workspace = await Workspace.findById(workspaceId).select('owner name').lean();
  if (!workspace) return { members: [], pendingInvitations: [] };
  const [memberships, pendingMemberships] = await Promise.all([
    WorkspaceMembership.find({ workspaceId, status: 'active' }).select('userId').lean(),
    includePending
      ? WorkspaceMembership.find({ workspaceId, status: 'pending' }).select('userId createdAt').lean()
      : [],
  ]);
  const userIds = [...new Set([
    String(workspace.owner),
    ...memberships.map((item) => String(item.userId)),
    ...pendingMemberships.map((item) => String(item.userId)),
  ])];
  const users = await User.find({ _id: { $in: userIds } }).select(includePending ? 'name email' : 'name').lean();
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  const activeIds = new Set([String(workspace.owner), ...memberships.map((item) => String(item.userId))]);
  const members = users
    .filter((user) => activeIds.has(String(user._id)))
    .map((user) => ({
      _id: String(user._id),
      name: user.name,
      isOwner: String(user._id) === String(workspace.owner),
      online: typeof isUserOnline === 'function' ? Boolean(isUserOnline(user._id)) : false,
    }))
    .sort((left, right) => Number(right.isOwner) - Number(left.isOwner) || left.name.localeCompare(right.name));
  const pendingInvitations = pendingMemberships
    .map((membership) => {
      const invitee = usersById.get(String(membership.userId));
      return invitee ? {
        invitationId: String(membership._id),
        name: invitee.name,
        ...(includePending && invitee.email ? { email: invitee.email } : {}),
        createdAt: membership.createdAt,
      } : null;
    })
    .filter(Boolean);
  return { members, pendingInvitations };
}

const listMessagingWorkspaces = asyncHandler(async (req, res) => {
  const memberships = await WorkspaceMembership.find({
    userId: req.user._id,
    status: 'active',
  }).select('workspaceId').lean();
  const workspaceIds = [...new Set([
    ...memberships.map((membership) => String(membership.workspaceId)),
  ])].filter((id) => mongoose.isValidObjectId(id));
  const workspaces = await Workspace.find({
    $or: [
      { owner: req.user._id },
      { _id: { $in: workspaceIds } },
    ],
  }).select('name owner').lean();
  const accessibleWorkspaceIds = workspaces.map((workspace) => workspace._id);
  const [unreadRows, activeMemberRows] = await Promise.all([
    Message.aggregate([
      {
        $match: {
          workspaceId: { $in: accessibleWorkspaceIds },
          recipientId: req.user._id,
          senderId: { $exists: true },
          readAt: null,
        },
      },
      { $group: { _id: '$workspaceId', unreadCount: { $sum: 1 } } },
    ]),
    WorkspaceMembership.find({
      workspaceId: { $in: accessibleWorkspaceIds },
      status: 'active',
    }).select('workspaceId userId').lean(),
  ]);
  const unreadByWorkspace = new Map(unreadRows.map((row) => [String(row._id), row.unreadCount]));
  const memberIdsByWorkspace = new Map(
    workspaces.map((workspace) => [String(workspace._id), new Set([String(workspace.owner)])])
  );
  for (const row of activeMemberRows) {
    memberIdsByWorkspace.get(String(row.workspaceId))?.add(String(row.userId));
  }
  res.json({
    workspaces: workspaces.map((workspace) => ({
      _id: String(workspace._id),
      name: workspace.name,
      ownerId: String(workspace.owner),
      isOwner: String(workspace.owner) === String(req.user._id),
      memberCount: memberIdsByWorkspace.get(String(workspace._id))?.size || 1,
      unreadCount: unreadByWorkspace.get(String(workspace._id)) || 0,
    })),
  });
});

const listWorkspaceMembers = asyncHandler(async (req, res) => {
  const isOwner = await Workspace.exists({ _id: req.params.workspaceId, owner: req.user._id });
  const isUserOnline = req.app.get('io')?.isUserOnline;
  const result = await workspaceMembers(req.params.workspaceId, Boolean(isOwner), isUserOnline);
  res.json({ members: result.members, pendingInvitations: result.pendingInvitations });
});

const listConversations = asyncHandler(async (req, res) => {
  const workspaceId = new mongoose.Types.ObjectId(req.params.workspaceId);
  const userId = new mongoose.Types.ObjectId(req.user._id);
  const { members } = await workspaceMembers(workspaceId);
  const summaries = await Message.aggregate([
    {
      $match: {
        workspaceId,
        senderId: { $exists: true },
        recipientId: { $exists: true },
        $or: [{ senderId: userId }, { recipientId: userId }],
      },
    },
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $group: {
        _id: { $cond: [{ $eq: ['$senderId', userId] }, '$recipientId', '$senderId'] },
        lastMessage: {
          $first: {
            _id: '$_id',
            senderId: '$senderId',
            content: '$content',
            readAt: '$readAt',
            createdAt: '$createdAt',
          },
        },
        unreadCount: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ['$recipientId', userId] }, { $eq: ['$readAt', null] }] },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);
  const summaryByMember = new Map(summaries.map((summary) => [String(summary._id), summary]));
  const conversations = members
    .filter((member) => member._id !== String(req.user._id))
    .map((member) => {
      const summary = summaryByMember.get(member._id);
      return {
        ...member,
        lastMessage: summary?.lastMessage || null,
        unreadCount: summary?.unreadCount || 0,
      };
    })
    .sort((left, right) =>
      new Date(right.lastMessage?.createdAt || 0) - new Date(left.lastMessage?.createdAt || 0) ||
      left.name.localeCompare(right.name)
    );
  res.json({ conversations });
});

const getPrivateConversation = asyncHandler(async (req, res) => {
  const access = await assertConversationAccess(
    req.user,
    req.params.userId,
    req.params.workspaceId,
    authorizeWorkspaceMember
  );
  const page = pagination(req, res);
  if (!page) return;
  const filter = {
    workspaceId: req.params.workspaceId,
    senderId: { $exists: true },
    recipientId: { $exists: true },
    $or: [
      { senderId: req.user._id, recipientId: req.params.userId },
      { senderId: req.params.userId, recipientId: req.user._id },
    ],
  };
  const [messages, total] = await Promise.all([
    Message.find(filter).sort({ createdAt: -1, _id: -1 }).skip(page.skip).limit(page.limit).lean(),
    Message.countDocuments(filter),
  ]);
  res.json({
    conversationWith: String(access.otherUserId),
    messages: messages.reverse(),
    page: page.page,
    limit: page.limit,
    total,
    pages: Math.ceil(total / page.limit),
  });
});

const sendPrivate = asyncHandler(async (req, res) => {
  const result = await sendPrivateMessage({
    io: req.app.get('io'),
    sender: req.user,
    recipientId: req.params.userId,
    workspaceId: req.params.workspaceId,
    content: req.body?.content,
  });
  res.status(201).json(result);
});

const markPrivateRead = asyncHandler(async (req, res) => {
  const result = await markConversationRead({
    io: req.app.get('io'),
    user: req.user,
    otherUserId: req.params.userId,
    workspaceId: req.params.workspaceId,
  });
  res.json(result);
});

const createInvitation = asyncHandler(async (req, res) => {
  let invitee;
  try {
    invitee = await findInviteeByEmail(req.body?.email);
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
    throw error;
  }
  if (!invitee) {
    return res.status(404).json({
      message: 'No account matches that email address in this PulseWorks database. Register that user first before inviting them.',
    });
  }
  if (String(invitee._id) === String(req.user._id)) {
    return res.status(400).json({
      message: 'You cannot invite yourself. The email you entered belongs to your currently signed-in account.',
    });
  }

  const existing = await WorkspaceMembership.findOne({
    workspaceId: req.params.workspaceId,
    userId: invitee._id,
  });
  if (existing && existing.status !== 'rejected') {
    return res.status(409).json({
      message: existing.status === 'active' ? 'This user is already a workspace member.' : 'An invitation is already pending.',
    });
  }

  let invitation;
  try {
    if (existing && existing.status === 'rejected') {
      invitation = await WorkspaceMembership.findOneAndUpdate(
        { _id: existing._id, status: 'rejected' },
        {
          $set: {
            invitedBy: req.user._id,
            status: 'pending',
            acceptedAt: null,
            rejectedAt: null,
          },
        },
        { returnDocument: 'after' }
      );
    } else {
      invitation = await WorkspaceMembership.create({
        workspaceId: req.params.workspaceId,
        userId: invitee._id,
        invitedBy: req.user._id,
        status: 'pending',
      });
    }
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'An invitation or membership already exists for this user.' });
    }
    throw error;
  }
  if (!invitation) {
    return res.status(409).json({ message: 'An invitation or membership already exists for this user.' });
  }
  const workspace = await Workspace.findById(req.params.workspaceId).select('name');
  const payload = {
    _id: String(invitation._id),
    workspace: { _id: String(workspace._id), name: workspace.name },
    invitedBy: { _id: String(req.user._id), name: req.user.name },
  };
  const io = req.app.get('io');
  io.to(`user:${invitee._id}`).emit('workspace:invitation:new', payload);
  await publishWorkspaceEvent({
    io,
    workspaceId: workspace._id,
    actor: req.user,
    eventType: 'workspace.member_invited',
    title: 'Workspace invitation',
    description: `invited ${invitee.name} to ${workspace.name}`,
    relatedResourceId: invitation._id,
    relatedResourceType: 'membership',
    recipientIds: [String(invitee._id)],
    dedupeKey: `workspace:${workspace._id}:invited:${invitation._id}:${Date.now()}`,
  });
  res.status(201).json({ invitation: payload });
});

const listInvitations = asyncHandler(async (req, res) => {
  const invitations = await WorkspaceMembership.find({ userId: req.user._id, status: 'pending' })
    .populate('workspaceId', 'name owner')
    .populate('invitedBy', 'name')
    .sort({ createdAt: -1 })
    .lean();
  res.json({
    invitations: invitations.filter((item) => item.workspaceId).map((item) => ({
      _id: String(item._id),
      workspace: {
        _id: String(item.workspaceId._id),
        name: item.workspaceId.name,
        ownerId: String(item.workspaceId.owner),
      },
      invitedBy: item.invitedBy ? { name: item.invitedBy.name } : null,
      createdAt: item.createdAt,
    })),
  });
});

const acceptInvitation = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.invitationId)) {
    return res.status(400).json({ message: 'Invalid invitation ID.' });
  }
  const existing = await WorkspaceMembership.findOne({ _id: req.params.invitationId }).select('userId status').lean();
  if (!existing) {
    return res.status(404).json({ message: 'Pending invitation not found.' });
  }
  if (String(existing.userId) !== String(req.user._id)) {
    return res.status(403).json({ message: 'You cannot accept an invitation intended for another user.' });
  }
  const invitation = await WorkspaceMembership.findOneAndUpdate(
    { _id: req.params.invitationId, userId: req.user._id, status: 'pending' },
    { $set: { status: 'active', acceptedAt: new Date(), rejectedAt: null } },
    { returnDocument: 'after' }
  ).populate('workspaceId', 'name owner');
  if (!invitation?.workspaceId) return res.status(404).json({ message: 'Pending invitation not found.' });

  const payload = {
    workspace: {
      _id: String(invitation.workspaceId._id),
      name: invitation.workspaceId.name,
      ownerId: String(invitation.workspaceId.owner),
    },
    member: { _id: String(req.user._id), name: req.user.name },
  };
  const activeMemberships = await WorkspaceMembership.find({
    workspaceId: invitation.workspaceId._id,
    status: 'active',
  }).select('userId').lean();
  const recipientIds = new Set([
    String(invitation.workspaceId.owner),
    String(req.user._id),
    ...activeMemberships.map((membership) => String(membership.userId)),
  ]);
  const io = req.app.get('io');
  for (const recipientId of recipientIds) {
    io.to(`user:${recipientId}`).emit('workspace:member:joined', payload);
  }
  await publishWorkspaceEvent({
    io,
    workspaceId: invitation.workspaceId._id,
    actor: req.user,
    eventType: 'workspace.member_joined',
    title: 'Workspace member joined',
    description: `joined ${invitation.workspaceId.name}`,
    relatedResourceId: invitation._id,
    relatedResourceType: 'membership',
    includeSoloOwner: false,
    dedupeKey: `workspace:${invitation.workspaceId._id}:joined:${req.user._id}:${invitation.acceptedAt.getTime()}`,
  });
  res.json({ message: 'Workspace invitation accepted.', ...payload });
});

const rejectInvitation = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.invitationId)) {
    return res.status(400).json({ message: 'Invalid invitation ID.' });
  }
  const existing = await WorkspaceMembership.findOne({ _id: req.params.invitationId }).select('userId status').lean();
  if (!existing) {
    return res.status(404).json({ message: 'Pending invitation not found.' });
  }
  if (String(existing.userId) !== String(req.user._id)) {
    return res.status(403).json({ message: 'You cannot reject an invitation intended for another user.' });
  }
  const invitation = await WorkspaceMembership.findOneAndUpdate(
    { _id: req.params.invitationId, userId: req.user._id, status: 'pending' },
    { $set: { status: 'rejected', rejectedAt: new Date() } },
    { returnDocument: 'after' }
  ).populate('workspaceId', 'name owner');
  if (!invitation?.workspaceId) return res.status(404).json({ message: 'Pending invitation not found.' });

  const payload = {
    invitationId: String(invitation._id),
    workspace: {
      _id: String(invitation.workspaceId._id),
      name: invitation.workspaceId.name,
      ownerId: String(invitation.workspaceId.owner),
    },
    invitee: { _id: String(req.user._id), name: req.user.name },
  };
  const io = req.app.get('io');
  io.to(`user:${invitation.workspaceId.owner}`).emit('workspace:invitation:rejected', payload);
  io.to(`user:${req.user._id}`).emit('workspace:invitation:rejected', payload);
  await publishWorkspaceEvent({
    io,
    workspaceId: invitation.workspaceId._id,
    actor: req.user,
    eventType: 'workspace.invitation_declined',
    title: 'Workspace invitation declined',
    description: `declined the invitation to ${invitation.workspaceId.name}`,
    relatedResourceId: invitation._id,
    relatedResourceType: 'membership',
    recipientIds: [String(invitation.workspaceId.owner)],
    dedupeKey: `workspace:${invitation.workspaceId._id}:declined:${req.user._id}:${invitation.rejectedAt.getTime()}`,
  });
  res.json({ message: 'Workspace invitation declined.', ...payload });
});

module.exports = {
  findInviteeByEmail,
  listMessagingWorkspaces,
  listWorkspaceMembers,
  listConversations,
  getPrivateConversation,
  sendPrivate,
  markPrivateRead,
  createInvitation,
  listInvitations,
  acceptInvitation,
  rejectInvitation,
};
