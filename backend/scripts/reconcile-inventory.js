const pool = require("../src/config/database");

async function main() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await client.query(`
      WITH movement_totals AS (
        SELECT product_variant_id,
          COUNT(*) FILTER (WHERE quantity_before IS NULL OR quantity_after IS NULL)::int AS incomplete_movements,
          COALESCE(SUM(quantity_after - quantity_before) FILTER (WHERE quantity_before IS NOT NULL AND quantity_after IS NOT NULL), 0)::bigint AS audited_net_change,
          COUNT(*)::int AS movement_count
        FROM inventory_movements
        GROUP BY product_variant_id
      )
      SELECT v.id AS variant_id, v.sku, v.stock_quantity AS on_hand,
        v.unavailable_quantity, COALESCE(mt.audited_net_change,0) AS audited_net_change,
        COALESCE(mt.incomplete_movements,0) AS incomplete_movements,
        COALESCE(mt.movement_count,0) AS movement_count,
        v.stock_quantity <> COALESCE(mt.audited_net_change,0) AS stock_ledger_mismatch
      FROM product_variants v
      LEFT JOIN movement_totals mt ON mt.product_variant_id = v.id
      ORDER BY v.sku
    `);
    const orders = await client.query(`
      WITH order_quantities AS (
        SELECT o.id AS order_id, o.order_number, o.order_status, oi.product_variant_id,
          SUM(oi.quantity)::int AS ordered_quantity
        FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE o.inventory_mode = 'LEGACY_DEDUCTED' AND oi.product_variant_id IS NOT NULL
        GROUP BY o.id, o.order_number, o.order_status, oi.product_variant_id
      ), order_movements AS (
        SELECT reference_id AS order_id, product_variant_id,
          COALESCE(SUM(quantity) FILTER (WHERE type = 'SALE'),0)::int AS sale_movement_quantity,
          COALESCE(SUM(quantity) FILTER (WHERE type = 'ORDER_CANCEL'),0)::int AS cancellation_movement_quantity
        FROM inventory_movements
        WHERE reference_type = 'ORDER' AND type IN ('SALE','ORDER_CANCEL')
        GROUP BY reference_id, product_variant_id
      )
      SELECT oq.order_id, oq.order_number, oq.product_variant_id, oq.ordered_quantity,
        COALESCE(om.sale_movement_quantity,0) AS sale_movement_quantity,
        COALESCE(om.cancellation_movement_quantity,0) AS cancellation_movement_quantity
      FROM order_quantities oq LEFT JOIN order_movements om
        ON om.order_id = oq.order_id AND om.product_variant_id = oq.product_variant_id
      WHERE COALESCE(om.sale_movement_quantity,0) <> oq.ordered_quantity
        OR COALESCE(om.cancellation_movement_quantity,0) <>
          CASE WHEN oq.order_status = 'CANCELLED' THEN oq.ordered_quantity ELSE 0 END
      ORDER BY oq.order_number, oq.product_variant_id
    `);
    await client.query("COMMIT");
    const variants = result.rows.map((row) => ({
      ...row,
      on_hand: Number(row.on_hand),
      unavailable_quantity: Number(row.unavailable_quantity),
      audited_net_change: Number(row.audited_net_change),
      needsManualReview: Number(row.incomplete_movements) > 0 || row.stock_ledger_mismatch,
    }));
    const report = {
      generatedAt: new Date().toISOString(),
      summary: {
        variants: variants.length,
        variantsRequiringManualReview: variants.filter((row) => row.needsManualReview).length,
        legacyOrderMovementMismatches: orders.rowCount,
      },
      variants,
      legacyOrderMovementMismatches: orders.rows,
      note: "Read-only audit. It does not change stock or rewrite historical movements. Compare flagged variants with a physical count before production rollout.",
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (report.summary.variantsRequiringManualReview || report.summary.legacyOrderMovementMismatches) process.exitCode = 2;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`Inventory reconciliation failed: ${error.message}`);
  process.exitCode = 1;
  pool.end();
});
