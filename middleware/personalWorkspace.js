const asyncHandler = require('../utils/asyncHandler');
const { ensurePersonalWorkspace } = require('../services/workspaces');

const requirePersonalWorkspace = asyncHandler(async (req, res, next) => {
  req.workspace = await ensurePersonalWorkspace(req.user);
  next();
});

module.exports = requirePersonalWorkspace;
