const router = require('express').Router();
const { protect } = require('../middleware/auth');
const { requireAllowedOrigin } = require('../middleware/security');
const {
  requireWorkspaceMember,
  requireWorkspaceOwner,
} = require('../middleware/workspaceMembership');
const controller = require('../controllers/workspaceController');
const privateMessagingController = require('../controllers/privateMessagingController');

router.use(protect);
router.get('/me', controller.getPersonalWorkspace);
router.get('/messaging', privateMessagingController.listMessagingWorkspaces);
router.get('/invitations', privateMessagingController.listInvitations);
router.post('/invitations/:invitationId/accept', requireAllowedOrigin, privateMessagingController.acceptInvitation);
router.post('/invitations/:invitationId/reject', requireAllowedOrigin, privateMessagingController.rejectInvitation);
router.get('/notifications', controller.listUserNotifications);
router.patch('/notifications/read-all', requireAllowedOrigin, controller.markAllNotificationsRead);
router.patch('/notifications/:notificationId/read', requireAllowedOrigin, controller.markNotificationRead);
router.post('/:workspaceId/invitations', requireWorkspaceOwner, requireAllowedOrigin, privateMessagingController.createInvitation);
router.get('/:workspaceId/members', requireWorkspaceMember, privateMessagingController.listWorkspaceMembers);
router.get('/:workspaceId/conversations', requireWorkspaceMember, privateMessagingController.listConversations);
router.get('/:workspaceId/conversations/:userId/messages', requireWorkspaceMember, privateMessagingController.getPrivateConversation);
router.post('/:workspaceId/conversations/:userId/messages', requireWorkspaceMember, requireAllowedOrigin, privateMessagingController.sendPrivate);
router.patch('/:workspaceId/conversations/:userId/read', requireWorkspaceMember, requireAllowedOrigin, privateMessagingController.markPrivateRead);
router.get('/:workspaceId/activity', requireWorkspaceMember, controller.listActivity);
router.get('/:workspaceId/notifications', requireWorkspaceMember, controller.listNotifications);
router.get('/:workspaceId/messages', requireWorkspaceMember, controller.listMessages);
router.post('/:workspaceId/messages', requireWorkspaceMember, requireAllowedOrigin, controller.sendWorkspaceMessage);

module.exports = router;
