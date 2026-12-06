function sanitizeInventoryMovement(movement) {
  if (!movement) return null;

  return {
    id: movement.id,
    productVariantId: movement.product_variant_id,
    type: movement.type,
    quantity: movement.quantity,
    quantityBefore: movement.quantity_before,
    quantityAfter: movement.quantity_after,
    referenceType: movement.reference_type,
    referenceId: movement.reference_id,
    note: movement.note,
    externalReference: movement.external_reference,
    createdBy: movement.created_by,
    createdByName: movement.actor_first_name ? `${movement.actor_first_name} ${movement.actor_last_name || ""}`.trim() : null,
    createdAt: movement.created_at,
    variant: movement.sku
      ? {
          id: movement.product_variant_id,
          sku: movement.sku,
          color: movement.color,
          storage: movement.storage,
          ram: movement.ram,
        }
      : null,
    product: movement.product_name
      ? {
          id: movement.product_id,
          name: movement.product_name,
          slug: movement.product_slug,
        }
      : null,
  };
}

module.exports = {
  sanitizeInventoryMovement,
};
