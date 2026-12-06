const express=require('express');
const c=require('../controllers/recommendation.controller');
const validate=require('../middleware/validate.middleware');
const v=require('../validators/recommendation.validator');
const router=express.Router();
/**
 * @openapi
 * /api/v1/admin/recommendations:
 *   get:
 *     tags: [Admin Recommendations]
 *     summary: Read recommendation settings, aggregate usage, and curated associations
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Aggregate recommendation settings and association data }
 *       403: { description: Administrator role required }
 * /api/v1/admin/recommendations/settings:
 *   patch:
 *     tags: [Admin Recommendations]
 *     summary: Update recommendation scoring and retention settings
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Updated recommendation settings }
 * /api/v1/admin/recommendations/associations:
 *   post:
 *     tags: [Admin Recommendations]
 *     summary: Configure a manually verified product relationship
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Product relationship created }
 * /api/v1/admin/recommendations/associations/{id}:
 *   delete:
 *     tags: [Admin Recommendations]
 *     summary: Remove a manually configured product relationship
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Product relationship removed }
 */
router.get('/',c.adminSettings);
router.patch('/settings',validate(v.adminSettingsSchema),c.updateAdminSettings);
router.post('/associations',validate(v.associationSchema),c.createAssociation);
router.delete('/associations/:id',validate(v.associationIdSchema),c.deleteAssociation);
module.exports=router;
