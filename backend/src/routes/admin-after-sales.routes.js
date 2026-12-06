/**
 * @openapi
 * tags:
 *   - name: Admin After-Sales
 *     description: Administrator return, inspection, warranty and service-policy operations.
 * /api/v1/admin/after-sales/returns:
 *   get:
 *     tags: [Admin After-Sales]
 *     summary: Search and paginate return requests
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: search
 *         schema: { type: string }
 *       - in: query
 *         name: status
 *         schema: { type: string }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1 }
 *     responses:
 *       200: { description: Return request page }
 *       403: { description: Admin role required }
 * /api/v1/admin/after-sales/returns/{id}/receive:
 *   post:
 *     tags: [Admin After-Sales]
 *     summary: Record physical receipt and place returned stock into unavailable quarantine
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Received return case }
 *       409: { description: Invalid case state or repeated receipt }
 * /api/v1/admin/after-sales/warranty-claims/{id}/complete:
 *   post:
 *     tags: [Admin After-Sales]
 *     summary: Record repair completion after a passed quality check
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Claim ready for customer return }
 *       409: { description: Repair state or quality check is incomplete }
 */
const express=require("express");
const c=require("../controllers/after-sales.controller");
const validate=require("../middleware/validate.middleware");
const v=require("../validators/after-sales.validator");
const router=express.Router();
router.get("/stats",c.stats);
router.get("/returns",validate(v.listSchema),c.adminList);
router.get("/returns/:id",validate(v.idSchema),c.adminDetail);
router.post("/returns/:id/review",validate(v.action),c.transition("review"));
router.post("/returns/:id/approve",validate(v.action),c.transition("approve"));
router.post("/returns/:id/reject",validate(v.action),c.transition("reject"));
router.post("/returns/:id/receive",validate(v.receive),c.receive);
router.post("/returns/:id/inspect",validate(v.inspect),c.inspect);
router.get("/policies/returns",c.policies);
router.post("/policies/returns",validate(v.policyCreate),c.createPolicy);
router.patch("/policies/returns/:id",validate(v.policyUpdate),c.updatePolicy);
router.get("/warranties",validate(v.listSchema),c.adminWarranties);
router.get("/warranty-claims",validate(v.listSchema),c.adminClaims);
router.get("/warranty-claims/:id",validate(v.idSchema),c.adminClaimDetail);
router.post("/warranty-claims/:id/approve",validate(v.action),c.transitionClaim("approve"));
router.post("/warranty-claims/:id/reject",validate(v.action),c.transitionClaim("reject"));
router.post("/warranty-claims/:id/receive-device",validate(v.action),c.transitionClaim("receive-device"));
router.post("/warranty-claims/:id/diagnose",validate(v.claimAction),c.transitionClaim("diagnose"));
router.post("/warranty-claims/:id/repair",validate(v.claimAction),c.transitionClaim("repair"));
router.post("/warranty-claims/:id/complete",validate(v.claimAction),c.transitionClaim("complete"));
router.get("/policies/warranties",c.warrantyPolicies);
router.post("/policies/warranties",validate(v.warrantyPolicy),c.createWarrantyPolicy);
router.patch("/policies/warranties/:id",validate(v.warrantyPolicyPatch),c.updateWarrantyPolicy);
module.exports=router;
