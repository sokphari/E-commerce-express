const express = require('express');
const controller = require('../controllers/product-comparison.controller');
const validate = require('../middleware/validate.middleware');
const { attributeSchema, updateAttributeSchema, categoryAttributesSchema, attributeIdSchema } = require('../validators/product-comparison.validator');

const router = express.Router({ mergeParams: true });
router.get('/', validate(categoryAttributesSchema), controller.listAttributes);
router.post('/', validate(attributeSchema), controller.createAttribute);
router.patch('/:id', validate(updateAttributeSchema), controller.updateAttribute);
router.delete('/:id', validate(attributeIdSchema), controller.deleteAttribute);
module.exports = router;
