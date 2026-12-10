const Workspace = require('../models/Workspace');
const WorkspaceMembership = require('../models/WorkspaceMembership');
const User = require('../models/User');

async function ensurePersonalWorkspace(user) {
  let workspace = user.workspaceId
    ? await Workspace.findOne({ _id: user.workspaceId, owner: user._id })
    : null;

  if (!workspace) {
    workspace = await Workspace.findOneAndUpdate(
      { owner: user._id },
      { $setOnInsert: { owner: user._id, name: `${user.name}'s Workspace` } },
      { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
    );
  }

  if (!user.workspaceId || user.workspaceId.toString() !== workspace._id.toString()) {
    user.workspaceId = workspace._id;
    await user.save();
  }

  return workspace;
}

async function authorizeWorkspace(user, workspaceId) {
  if (!user?._id) return false;
  return Boolean(await Workspace.exists({ _id: workspaceId, owner: user._id }));
}

async function authorizeWorkspaceMember(
  user,
  workspaceId,
  {
    workspaceModel = Workspace,
    membershipModel = WorkspaceMembership,
    userModel = User,
  } = {}
) {
  if (!user?._id) return false;
  if (!await userModel.exists({ _id: user._id })) return false;
  if (await workspaceModel.exists({ _id: workspaceId, owner: user._id })) return true;
  return Boolean(await membershipModel.exists({
    workspaceId,
    userId: user._id,
    status: 'active',
  }));
}

async function getWorkspaceCoMemberIds(
  userId,
  {
    workspaceModel = Workspace,
    membershipModel = WorkspaceMembership,
  } = {}
) {
  if (!userId) return [];
  const [ownedWorkspaces, memberRows] = await Promise.all([
    workspaceModel.find({ owner: userId }).select('_id').lean(),
    membershipModel.find({ userId, status: 'active' }).select('workspaceId').lean(),
  ]);
  const workspaceIds = [
    ...new Set([
      ...ownedWorkspaces.map((workspace) => String(workspace._id)),
      ...memberRows.map((row) => String(row.workspaceId)),
    ]),
  ];
  if (!workspaceIds.length) return [];

  const [workspaces, activeMembers] = await Promise.all([
    workspaceModel.find({ _id: { $in: workspaceIds } }).select('owner').lean(),
    membershipModel.find({ workspaceId: { $in: workspaceIds }, status: 'active' }).select('userId').lean(),
  ]);
  const coMemberIds = new Set([
    ...workspaces.map((workspace) => String(workspace.owner)),
    ...activeMembers.map((member) => String(member.userId)),
  ]);
  coMemberIds.delete(String(userId));
  return [...coMemberIds];
}

module.exports = {
  ensurePersonalWorkspace,
  authorizeWorkspace,
  authorizeWorkspaceMember,
  getWorkspaceCoMemberIds,
};
