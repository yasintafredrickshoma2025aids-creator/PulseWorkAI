const mongoose = require('mongoose');
const Workspace = require('../models/Workspace');
const asyncHandler = require('../utils/asyncHandler');
const { authorizeWorkspaceMember } = require('../services/workspaces');

const requireWorkspaceMember = asyncHandler(async (req, res, next) => {
  const { workspaceId } = req.params;
  if (!mongoose.isValidObjectId(workspaceId)) {
    return res.status(400).json({ message: 'Invalid workspace ID.' });
  }
  if (!await authorizeWorkspaceMember(req.user, workspaceId)) {
    return res.status(403).json({ message: 'Workspace membership is required.' });
  }
  return next();
});

const requireWorkspaceOwner = asyncHandler(async (req, res, next) => {
  const { workspaceId } = req.params;
  if (!mongoose.isValidObjectId(workspaceId)) {
    return res.status(400).json({ message: 'Invalid workspace ID.' });
  }
  if (!await Workspace.exists({ _id: workspaceId, owner: req.user._id })) {
    return res.status(403).json({ message: 'Only the workspace owner can invite members.' });
  }
  return next();
});

module.exports = { requireWorkspaceMember, requireWorkspaceOwner };
