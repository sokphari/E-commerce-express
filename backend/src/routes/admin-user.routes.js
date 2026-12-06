/**
 * @openapi
 * /api/v1/admin/users:
 *   get:
 *     tags: [Admin Users]
 *     summary: List users with search, filters, sorting, and pagination
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Paginated user list }
 *   post:
 *     tags: [Admin Users]
 *     summary: Create a customer or administrator account
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: User created }
 * /api/v1/admin/users/stats:
 *   get:
 *     tags: [Admin Users]
 *     summary: Get user account statistics
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: User statistics }
 * /api/v1/admin/users/{id}:
 *   get:
 *     tags: [Admin Users]
 *     summary: Get user details and order totals
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: User details }
 *   patch:
 *     tags: [Admin Users]
 *     summary: Update user profile, role, or status
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: User updated }
 *   delete:
 *     tags: [Admin Users]
 *     summary: Archive user without deleting order history
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: User archived }
 * /api/v1/admin/users/{id}/status:
 *   patch:
 *     tags: [Admin Users]
 *     summary: Activate, suspend, or block a user and revoke refresh sessions
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: User status updated }
 * /api/v1/admin/users/{id}/password-reset:
 *   post:
 *     tags: [Admin Users]
 *     summary: Set a new user password and revoke existing sessions
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Password reset }
 */

const express = require("express");
const controller = require("../controllers/admin-user.controller");
const validate = require("../middleware/validate.middleware");
const {
  adminUserListSchema,
  createAdminUserSchema,
  updateAdminUserSchema,
  adminUserIdSchema,
  adminUserStatusSchema,
  adminUserPasswordResetSchema,
} = require("../validators/admin-user.validator");

const router = express.Router();

router.get("/stats", controller.getStats);
router.get("/", validate(adminUserListSchema), controller.listUsers);
router.post("/", validate(createAdminUserSchema), controller.createUser);
router.get("/:id", validate(adminUserIdSchema), controller.getUser);
router.patch("/:id", validate(updateAdminUserSchema), controller.updateUser);
router.patch("/:id/status", validate(adminUserStatusSchema), controller.setStatus);
router.post("/:id/password-reset", validate(adminUserPasswordResetSchema), controller.resetPassword);
router.delete("/:id", validate(adminUserIdSchema), controller.archiveUser);

module.exports = router;
