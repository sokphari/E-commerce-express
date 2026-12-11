const pool = require("../config/database");
const env = require("../config/env");

const SORT_COLUMNS = Object.freeze({
  label: "label",
  gross_units: "gross_units",
  net_units: "net_units",
  gross_sales: "gross_sales",
  net_sales: "net_sales_before_unallocated_discounts",
  orders: "orders",
  contribution: "sales_contribution_pct",
});
const GROUPS = {
  products: {
    key: "COALESCE(oi.product_id::text, 'snapshot:' || oi.product_name || ':' || oi.sku)",
    extra: "MAX(oi.product_id::text) AS product_id, MAX(oi.product_variant_id::text) AS variant_id, MAX(oi.product_name) AS product_name, MAX(oi.sku) AS sku, MAX(p.slug) AS product_reference, MAX(b.name) AS brand_name, MAX(c.name) AS category_name, MAX(pi.image_url) AS image_url",
  },
  variants: {
    key: "COALESCE(oi.product_variant_id::text, 'snapshot:' || oi.sku)",
    extra: "MAX(oi.product_id::text) AS product_id, MAX(oi.product_variant_id::text) AS variant_id, MAX(oi.product_name) AS product_name, MAX(oi.sku) AS sku, MAX(oi.variant_description) AS variant_description, MAX(pv.color) AS color, MAX(pv.storage) AS storage, MAX(pv.ram) AS ram, MAX(GREATEST(pv.stock_quantity-pv.unavailable_quantity-COALESCE(ar.reserved,0),0))::int AS current_available_stock, MAX(b.name) AS brand_name, MAX(c.name) AS category_name",
  },
  brands: {
    key: "COALESCE(p.brand_id::text, 'unassigned')",
    extra: "MAX(p.brand_id::text) AS brand_id, COUNT(DISTINCT oi.product_id)::int AS product_count",
    label: "COALESCE(MAX(b.name), 'Unassigned / historical brand unavailable')",
  },
  categories: {
    key: "COALESCE(p.category_id::text, 'uncategorized')",
    extra: "MAX(p.category_id::text) AS category_id, MAX(parent.name) AS parent_category, COUNT(DISTINCT oi.product_id)::int AS product_count",
    label: "COALESCE(MAX(c.name), 'Uncategorized / historical category unavailable')",
  },
};

function addDate(values, column, from, to, timezoneIndex) {
  const parts = [];
  if (from) {
    values.push(from);
    parts.push(column + " >= ($" + values.length + "::date::timestamp AT TIME ZONE $" + timezoneIndex + ")");
  }
  if (to) {
    values.push(to);
    parts.push(column + " < (($" + values.length + "::date + INTERVAL '1 day')::timestamp AT TIME ZONE $" + timezoneIndex + ")");
  }
  return parts.length ? " AND " + parts.join(" AND ") : "";
}

function context(range, filters = {}) {
  const values = [env.businessTimezone];
  const timeIndexes = {};
  if (range.from) { values.push(range.from); timeIndexes.from = values.length; }
  if (range.to) { values.push(range.to); timeIndexes.to = values.length; }
  const salesDate = [];
  const returnDate = [];
  if (timeIndexes.from) {
    salesDate.push("o.created_at >= ($" + timeIndexes.from + "::date::timestamp AT TIME ZONE $1)");
    returnDate.push("rf.processed_at >= ($" + timeIndexes.from + "::date::timestamp AT TIME ZONE $1)");
  }
  if (timeIndexes.to) {
    salesDate.push("o.created_at < (($" + timeIndexes.to + "::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)");
    returnDate.push("rf.processed_at < (($" + timeIndexes.to + "::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)");
  }
  const filtersSql = [];
  for (const [key, column] of [["brandId", "p.brand_id"], ["categoryId", "p.category_id"], ["productId", "oi.product_id"], ["variantId", "oi.product_variant_id"]]) {
    if (filters[key]) {
      values.push(filters[key]);
      filtersSql.push(column + "=$" + values.length + "::uuid");
    }
  }
  if (filters.search) {
    values.push("%" + filters.search.trim() + "%");
    const index = values.length;
    filtersSql.push("(oi.product_name ILIKE $" + index + " OR oi.sku ILIKE $" + index + " OR COALESCE(p.slug,'') ILIKE $" + index + ")");
  }
  const extra = filtersSql.length ? " AND " + filtersSql.join(" AND ") : "";
  if (!range.from && !range.to && filtersSql.length === 0) values.length = 0;
  return {
    values,
    salesWhere: [...salesDate, ...filtersSql].map((clause) => " AND " + clause).join(""),
    returnWhere: [...returnDate, ...filtersSql].map((clause) => " AND " + clause).join(""),
  };
}

function itemJoins() {
  return " FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN products p ON p.id=oi.product_id LEFT JOIN product_variants pv ON pv.id=oi.product_variant_id LEFT JOIN (SELECT product_variant_id,SUM(reserved_quantity)::int AS reserved FROM inventory_reservations WHERE status='ACTIVE' GROUP BY product_variant_id) ar ON ar.product_variant_id=pv.id LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN categories parent ON parent.id=c.parent_id LEFT JOIN (SELECT DISTINCT ON (product_id) product_id,image_url FROM product_images ORDER BY product_id,is_primary DESC,sort_order,created_at) pi ON pi.product_id=p.id ";
}

function pageParams(values, page, pageSize) {
  const copy = [...values];
  copy.push(pageSize);
  const limit = "$" + copy.length;
  copy.push((page - 1) * pageSize);
  return { values: copy, limit, offset: "$" + copy.length };
}

async function salesSummary(range) {
  const values = [env.businessTimezone, range.from || null, range.to || null];
  const salesRange = " AND ($2::date IS NULL OR o.created_at >= ($2::date::timestamp AT TIME ZONE $1)) AND ($3::date IS NULL OR o.created_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1))";
  const returnRange = " AND ($2::date IS NULL OR rf.processed_at >= ($2::date::timestamp AT TIME ZONE $1)) AND ($3::date IS NULL OR rf.processed_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1))";
  const result = await pool.query(
    "WITH eligible AS (SELECT o.id,o.subtotal,o.discount_amount,o.total_amount FROM orders o WHERE o.order_status='DELIVERED' AND NOT EXISTS (SELECT 1 FROM replacement_orders ro WHERE ro.fulfillment_order_id=o.id)" + salesRange + "), " +
    "sales AS (SELECT COUNT(*)::int AS completed_orders,COALESCE(SUM(e.discount_amount),0)::numeric(14,2) AS discounts,COALESCE(SUM(i.gross_sales),0)::numeric(14,2) AS gross_merchandise_sales,COALESCE(SUM(i.gross_units),0)::bigint AS gross_units,COALESCE(SUM(e.subtotal-e.discount_amount),0)::numeric(14,2) AS net_order_merchandise,CASE WHEN COUNT(*)=0 THEN NULL ELSE (SUM(e.subtotal-e.discount_amount)/COUNT(*))::numeric(14,2) END AS average_order_value FROM eligible e LEFT JOIN LATERAL(SELECT SUM(oi.line_total) AS gross_sales,SUM(oi.quantity) AS gross_units FROM order_items oi WHERE oi.order_id=e.id) i ON TRUE), " +
    "returns AS (SELECT COALESCE(SUM(rc.received_quantity),0)::bigint AS returned_units,COALESCE(SUM(LEAST(rf.amount,ri.unit_price_snapshot*rc.received_quantity)),0)::numeric(14,2) AS recognized_returns FROM refunds rf JOIN return_items ri ON ri.id=rf.return_item_id JOIN return_requests rr ON rr.id=ri.return_request_id JOIN return_receipts rc ON rc.return_item_id=ri.id WHERE rf.status='SUCCEEDED' AND rf.currency='USD' AND rr.status='COMPLETED' AND ri.approved_resolution IN ('FULL_REFUND','PARTIAL_REFUND')" + returnRange + ") " +
    "SELECT sales.*,returns.returned_units,returns.recognized_returns,(sales.gross_merchandise_sales-sales.discounts-returns.recognized_returns)::numeric(14,2) AS net_merchandise_sales,(sales.gross_units-returns.returned_units)::bigint AS net_units_sold,'USD'::text AS currency FROM sales CROSS JOIN returns",
    values
  );
  return {
    ...result.rows[0],
    definitions: {
      completedSalesOrders: "Orders currently DELIVERED, created in the selected range, excluding replacement fulfillment orders.",
      recognizedReturns: "Successful USD refund linked to a completed return case, physically received, with FULL_REFUND or PARTIAL_REFUND resolution; recognized at refunds.processed_at and capped at historical returned item value.",
      discounts: "Order-level discounts on completed sales. Discount allocations to individual products are unavailable.",
      averageOrderValue: "Average subtotal less order-level discounts for completed orders in the selected created-order cohort; excludes delivery fees and taxes.",
    },
  };
}

async function performance(range, filters = {}, dimension = "products", options = {}) {
  const group = GROUPS[dimension];
  if (!group) throw Object.assign(new Error("Unsupported sales dimension"), { statusCode: 422 });
  const c = context(range, filters);
  const keySales = group.key;
  const keyReturns = group.key;
  const labelSales = group.label || "MAX(oi.product_name)";
  const labelReturns = group.label || "MAX(oi.product_name)";
  const commonJoins = itemJoins();
  const base = "WITH sales AS (SELECT " + keySales + " AS report_key, " + labelSales + " AS label, " + group.extra +
    ", SUM(oi.quantity)::bigint AS gross_units, SUM(oi.line_total)::numeric(14,2) AS gross_sales, COUNT(DISTINCT o.id)::int AS orders" +
    commonJoins + " WHERE o.order_status='DELIVERED' AND NOT EXISTS (SELECT 1 FROM replacement_orders ro WHERE ro.fulfillment_order_id=o.id)" + c.salesWhere + " GROUP BY " + keySales + "), " +
    "returns AS (SELECT " + keyReturns + " AS report_key, " + labelReturns + " AS label, " + group.extra +
    ", SUM(rc.received_quantity)::bigint AS returned_units, SUM(LEAST(rf.amount,ri.unit_price_snapshot*rc.received_quantity))::numeric(14,2) AS recognized_returns" +
    commonJoins + " JOIN return_items ri ON ri.order_item_id=oi.id JOIN return_requests rr ON rr.id=ri.return_request_id JOIN return_receipts rc ON rc.return_item_id=ri.id JOIN refunds rf ON rf.return_item_id=ri.id " +
    " WHERE rf.status='SUCCEEDED' AND rf.currency='USD' AND rr.status='COMPLETED' AND ri.approved_resolution IN ('FULL_REFUND','PARTIAL_REFUND')" + c.returnWhere + " GROUP BY " + keyReturns + "), " +
    "all_rows AS (SELECT COALESCE(s.report_key,r.report_key) AS report_key, COALESCE(s.label,r.label) AS label, " +
    "COALESCE(s.gross_units,0)::bigint AS gross_units, COALESCE(r.returned_units,0)::bigint AS returned_units, " +
    "(COALESCE(s.gross_units,0)-COALESCE(r.returned_units,0))::bigint AS net_units, COALESCE(s.gross_sales,0)::numeric(14,2) AS gross_sales, " +
    "COALESCE(r.recognized_returns,0)::numeric(14,2) AS recognized_returns, (COALESCE(s.gross_sales,0)-COALESCE(r.recognized_returns,0))::numeric(14,2) AS net_sales_before_unallocated_discounts, " +
    "COALESCE(s.orders,0)::int AS orders" +
    (dimension === "products" ? ", COALESCE(s.product_id,r.product_id) AS product_id, COALESCE(s.product_reference,r.product_reference) AS product_reference, COALESCE(s.brand_name,r.brand_name) AS brand_name, COALESCE(s.category_name,r.category_name) AS category_name, COALESCE(s.image_url,r.image_url) AS image_url" : "") +
    (dimension === "variants" ? ", COALESCE(s.product_id,r.product_id) AS product_id, COALESCE(s.product_name,r.product_name) AS product_name, COALESCE(s.sku,r.sku) AS sku, COALESCE(s.variant_description,r.variant_description) AS variant_description, COALESCE(s.color,r.color) AS color, COALESCE(s.storage,r.storage) AS storage, COALESCE(s.ram,r.ram) AS ram, COALESCE(s.current_available_stock,r.current_available_stock,0)::int AS current_available_stock, COALESCE(s.brand_name,r.brand_name) AS brand_name, COALESCE(s.category_name,r.category_name) AS category_name" : "") +
    (dimension === "brands" ? ", COALESCE(s.brand_id,r.brand_id) AS brand_id, COALESCE(s.product_count,r.product_count,0)::int AS product_count" : "") +
    (dimension === "categories" ? ", COALESCE(s.category_id,r.category_id) AS category_id, COALESCE(s.parent_category,r.parent_category) AS parent_category, COALESCE(s.product_count,r.product_count,0)::int AS product_count" : "") +
    " FROM sales s FULL OUTER JOIN returns r USING(report_key)) ";
  const totalResult = await pool.query(base + "SELECT COUNT(*)::int AS total FROM all_rows", c.values);
  const total = totalResult.rows[0].total;
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = options.export ? 10001 : Math.min(100, Math.max(1, Number(options.pageSize) || 25));
  const sortColumn = SORT_COLUMNS[options.sort] || SORT_COLUMNS.gross_sales;
  const direction = options.direction === "asc" ? "ASC" : "DESC";
  const safeOrder = sortColumn + " " + direction + ", label ASC";
  const pagination = pageParams(c.values, page, pageSize);
  const rows = await pool.query(base + "SELECT all_rows.*, CASE WHEN SUM(net_sales_before_unallocated_discounts) OVER()=0 THEN NULL ELSE ROUND(net_sales_before_unallocated_discounts / SUM(net_sales_before_unallocated_discounts) OVER() * 100,2) END AS sales_contribution_pct FROM all_rows ORDER BY " + safeOrder + " LIMIT " + pagination.limit + " OFFSET " + pagination.offset, pagination.values);
  return { data: rows.rows, pagination: { page, pageSize, totalItems: total, totalPages: Math.ceil(total / pageSize) } };
}

async function salesTrends(range, groupBy = "day") {
  const interval = { day: "day", week: "week", month: "month", year: "year" }[groupBy] || "day";
  const values = [env.businessTimezone];
  const orderDate = [];
  const refundDate = [];
  if (range.from) { values.push(range.from); orderDate.push("o.created_at >= ($" + values.length + "::date::timestamp AT TIME ZONE $1)"); refundDate.push("rf.processed_at >= ($" + values.length + "::date::timestamp AT TIME ZONE $1)"); }
  if (range.to) { values.push(range.to); orderDate.push("o.created_at < (($" + values.length + "::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)"); refundDate.push("rf.processed_at < (($" + values.length + "::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)"); }
  const ordersWhere = orderDate.length ? " AND " + orderDate.join(" AND ") : "";
  const refundsWhere = refundDate.length ? " AND " + refundDate.join(" AND ") : "";
  const sql = "WITH sales AS (SELECT DATE_TRUNC('" + interval + "',o.created_at AT TIME ZONE $1) AS bucket, SUM(oi.line_total)::numeric(14,2) AS gross_sales, SUM(o.discount_amount)::numeric(14,2) AS discounts, COUNT(DISTINCT o.id)::int AS orders, SUM(oi.quantity)::bigint AS units " +
    "FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.order_status='DELIVERED' AND NOT EXISTS (SELECT 1 FROM replacement_orders ro WHERE ro.fulfillment_order_id=o.id)" + ordersWhere + " GROUP BY 1), " +
    "returns AS (SELECT DATE_TRUNC('" + interval + "',rf.processed_at AT TIME ZONE $1) AS bucket, SUM(LEAST(rf.amount,ri.unit_price_snapshot*rc.received_quantity))::numeric(14,2) AS recognized_returns, SUM(rc.received_quantity)::bigint AS returned_units " +
    "FROM refunds rf JOIN return_items ri ON ri.id=rf.return_item_id JOIN return_requests rr ON rr.id=ri.return_request_id JOIN return_receipts rc ON rc.return_item_id=ri.id WHERE rf.status='SUCCEEDED' AND rf.currency='USD' AND rr.status='COMPLETED' AND ri.approved_resolution IN ('FULL_REFUND','PARTIAL_REFUND')" + refundsWhere + " GROUP BY 1) " +
    "SELECT COALESCE(s.bucket,r.bucket)::date AS bucket, COALESCE(s.gross_sales,0)::numeric(14,2) AS gross_sales, COALESCE(s.discounts,0)::numeric(14,2) AS discounts, COALESCE(r.recognized_returns,0)::numeric(14,2) AS recognized_returns, (COALESCE(s.gross_sales,0)-COALESCE(s.discounts,0)-COALESCE(r.recognized_returns,0))::numeric(14,2) AS net_merchandise_sales, COALESCE(s.orders,0)::int AS orders, COALESCE(s.units,0)::bigint AS gross_units, COALESCE(r.returned_units,0)::bigint AS returned_units FROM sales s FULL OUTER JOIN returns r USING(bucket) ORDER BY bucket";
  return (await pool.query(sql, values)).rows;
}

async function slowProducts(range, filters = {}, options = {}) {
  const c = context(range, filters);
  const query = "WITH sold AS (SELECT oi.product_id,SUM(oi.quantity)::bigint AS units_sold,SUM(oi.line_total)::numeric(14,2) AS gross_sales FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN products p ON p.id=oi.product_id LEFT JOIN product_variants pv ON pv.id=oi.product_variant_id LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN categories parent ON parent.id=c.parent_id WHERE o.order_status='DELIVERED' AND NOT EXISTS(SELECT 1 FROM replacement_orders ro WHERE ro.fulfillment_order_id=o.id) AND oi.product_id IS NOT NULL" + c.salesWhere + " GROUP BY oi.product_id), stock AS (SELECT v.product_id,SUM(GREATEST(v.stock_quantity-v.unavailable_quantity-COALESCE(r.reserved,0),0))::int AS available_stock FROM product_variants v LEFT JOIN (SELECT product_variant_id,SUM(reserved_quantity)::int AS reserved FROM inventory_reservations WHERE status='ACTIVE' GROUP BY product_variant_id) r ON r.product_variant_id=v.id WHERE v.status='ACTIVE' GROUP BY v.product_id), candidates AS (SELECT p.id,p.name,p.slug AS product_reference,b.name AS brand_name,c.name AS category_name,p.created_at,COALESCE(s.units_sold,0)::bigint AS gross_units,COALESCE(s.gross_sales,0)::numeric(14,2) AS gross_sales,COALESCE(st.available_stock,0)::int AS available_stock,DATE_PART('day',NOW()-p.created_at)::int AS days_since_listed,CASE WHEN COALESCE(s.units_sold,0)=0 AND COALESCE(st.available_stock,0)=0 THEN 'OUT_OF_STOCK_NO_SALES' WHEN COALESCE(s.units_sold,0)=0 AND p.created_at >= NOW()-INTERVAL '14 days' THEN 'NEWLY_LISTED_NO_SALES' WHEN COALESCE(s.units_sold,0)=0 THEN 'NO_SALES_IN_PERIOD' ELSE 'LOWEST_SALES_IN_PERIOD' END AS sales_classification FROM products p LEFT JOIN sold s ON s.product_id=p.id LEFT JOIN stock st ON st.product_id=p.id LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id WHERE p.deleted_at IS NULL AND p.status='ACTIVE' AND COALESCE(st.available_stock,0)>0) ";
  const candidateFilters=[];
  let filterIndex=1+(range.from?1:0)+(range.to?1:0);
  for (const [key,column] of [["brandId","p.brand_id"],["categoryId","p.category_id"],["productId","p.id"]]) { if(filters[key]){filterIndex+=1;candidateFilters.push(column+"=$"+filterIndex+"::uuid");} }
  if(filters.variantId){filterIndex+=1;candidateFilters.push("EXISTS(SELECT 1 FROM product_variants pvx WHERE pvx.product_id=p.id AND pvx.id=$"+filterIndex+"::uuid)");}
  if(filters.search){filterIndex+=1;candidateFilters.push("(p.name ILIKE $"+filterIndex+" OR p.slug ILIKE $"+filterIndex+")");}
  if(range.to){const endIndex=1+(range.from?1:0)+1;candidateFilters.push("p.created_at < (($"+endIndex+"::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)");}
  const candidateWhere=candidateFilters.length?" AND "+candidateFilters.join(" AND "):"";
  const count = await pool.query(query + "SELECT COUNT(*)::int AS total FROM candidates WHERE TRUE"+candidateWhere, c.values);
  const page = Math.max(1, Number(options.page) || 1); const pageSize = options.export ? 10001 : Math.min(100, Math.max(1, Number(options.pageSize) || 25)); const pg=pageParams(c.values,page,pageSize);
  const rows = await pool.query(query + "SELECT *,COUNT(*) OVER()::int AS total_candidates FROM candidates WHERE TRUE"+candidateWhere+" ORDER BY gross_units ASC,gross_sales ASC,name ASC LIMIT " + pg.limit + " OFFSET " + pg.offset,pg.values);
  return { data:rows.rows,pagination:{page,pageSize,totalItems:count.rows[0].total,totalPages:Math.ceil(count.rows[0].total/pageSize)},observationDays:range.from&&range.to?Math.floor((Date.parse(range.to+'T00:00:00Z')-Date.parse(range.from+'T00:00:00Z'))/86400000)+1:null,note:"Only currently available active products are classified; out-of-stock products are excluded from slow-selling results." };
}

async function salesBreakdowns(range) {
  const values=[env.businessTimezone,range.from||null,range.to||null];
  const filter=" AND ($2::date IS NULL OR o.created_at >= ($2::date::timestamp AT TIME ZONE $1)) AND ($3::date IS NULL OR o.created_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1))";
  const weekdays=await pool.query("SELECT EXTRACT(ISODOW FROM o.created_at AT TIME ZONE $1)::int AS weekday,TO_CHAR(o.created_at AT TIME ZONE $1,'Dy') AS weekday_name,SUM(oi.line_total)::numeric(14,2) AS gross_sales,SUM(oi.quantity)::bigint AS units FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.order_status='DELIVERED' AND NOT EXISTS(SELECT 1 FROM replacement_orders ro WHERE ro.fulfillment_order_id=o.id)"+filter+" GROUP BY 1,2 ORDER BY 1",values);
  const hourly=await pool.query("SELECT EXTRACT(HOUR FROM o.created_at AT TIME ZONE $1)::int AS local_hour,SUM(oi.line_total)::numeric(14,2) AS gross_sales,COUNT(DISTINCT o.id)::int AS orders FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE o.order_status='DELIVERED' AND NOT EXISTS(SELECT 1 FROM replacement_orders ro WHERE ro.fulfillment_order_id=o.id)"+filter+" GROUP BY 1 ORDER BY 1",values);
  return { weekdays:weekdays.rows,hourly:hourly.rows,timezone:env.businessTimezone };
}

async function orderSummary(range) {
  const values = range.from || range.to ? [env.businessTimezone] : [];
  let date = "";
  if (range.from) { values.push(range.from); date += " AND o.created_at >= ($" + values.length + "::date::timestamp AT TIME ZONE $1)"; }
  if (range.to) { values.push(range.to); date += " AND o.created_at < (($" + values.length + "::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)"; }
  const q = await pool.query(
    "WITH cohort AS (SELECT * FROM orders o WHERE TRUE" + date + "), completed AS (SELECT order_id,MIN(created_at) AS completed_at FROM order_status_history WHERE to_status='DELIVERED' GROUP BY order_id) " +
    "SELECT COUNT(*)::int AS total_orders, COUNT(*) FILTER (WHERE order_status='PENDING')::int AS pending_orders, COUNT(*) FILTER (WHERE order_status='CONFIRMED')::int AS confirmed_orders, COUNT(*) FILTER (WHERE order_status='PROCESSING')::int AS processing_orders, COUNT(*) FILTER (WHERE order_status='DELIVERED')::int AS completed_orders, COUNT(*) FILTER (WHERE order_status='CANCELLED')::int AS cancelled_orders, " +
    "CASE WHEN COUNT(*)=0 THEN NULL ELSE ROUND(COUNT(*) FILTER (WHERE order_status='DELIVERED')::numeric/COUNT(*)*100,2) END AS completion_rate, CASE WHEN COUNT(*)=0 THEN NULL ELSE ROUND(COUNT(*) FILTER (WHERE order_status='CANCELLED')::numeric/COUNT(*)*100,2) END AS cancellation_rate, " +
    "CASE WHEN COUNT(*) FILTER (WHERE order_status='DELIVERED')=0 THEN NULL ELSE (SUM(subtotal-discount_amount) FILTER (WHERE order_status='DELIVERED')/COUNT(*) FILTER (WHERE order_status='DELIVERED'))::numeric(14,2) END AS average_order_value, AVG(EXTRACT(EPOCH FROM (completed.completed_at-cohort.created_at))/3600) FILTER (WHERE completed.completed_at IS NOT NULL)::numeric(12,2) AS avg_hours_to_delivery " +
    "FROM cohort LEFT JOIN completed ON completed.order_id=cohort.id",
    values
  );
  return q.rows[0];
}

async function orderTrends(range, groupBy = "day") {
  const interval = { day: "day", week: "week", month: "month", year: "year" }[groupBy] || "day";
  const values = [env.businessTimezone];
  let where = "";
  if (range.from) { values.push(range.from); where += " AND o.created_at >= ($" + values.length + "::date::timestamp AT TIME ZONE $1)"; }
  if (range.to) { values.push(range.to); where += " AND o.created_at < (($" + values.length + "::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)"; }
  return (await pool.query("SELECT DATE_TRUNC('" + interval + "',o.created_at AT TIME ZONE $1)::date AS bucket, COUNT(*)::int AS total_orders, COUNT(*) FILTER (WHERE order_status='DELIVERED')::int AS completed_orders, COUNT(*) FILTER (WHERE order_status='CANCELLED')::int AS cancelled_orders, COUNT(*) FILTER (WHERE order_status IN ('PENDING','CONFIRMED','PROCESSING'))::int AS open_orders FROM orders o WHERE TRUE" + where + " GROUP BY 1 ORDER BY 1", values)).rows;
}

async function orderBreakdowns(range) {
  const values = [env.businessTimezone, range.from || null, range.to || null];
  const bounds = " AND ($2::date IS NULL OR o.created_at >= ($2::date::timestamp AT TIME ZONE $1)) AND ($3::date IS NULL OR o.created_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1))";
  const paymentMethods = await pool.query("WITH cohort AS (SELECT o.id,o.order_status FROM orders o WHERE TRUE" + bounds + ") SELECT COALESCE(p.payment_method,'Unknown') AS payment_method,COUNT(DISTINCT c.id)::int AS orders,COUNT(DISTINCT c.id) FILTER(WHERE c.order_status='DELIVERED')::int AS delivered_orders FROM cohort c LEFT JOIN payments p ON p.order_id=c.id GROUP BY 1 ORDER BY orders DESC,payment_method", values);
  const deliveryMethods = await pool.query("WITH cohort AS (SELECT o.id,o.order_status FROM orders o WHERE TRUE" + bounds + ") SELECT COALESCE(s.delivery_method,'Unknown') AS delivery_method,COUNT(DISTINCT c.id)::int AS orders,COUNT(DISTINCT c.id) FILTER(WHERE c.order_status='DELIVERED')::int AS delivered_orders FROM cohort c LEFT JOIN shipments s ON s.order_id=c.id GROUP BY 1 ORDER BY orders DESC,delivery_method", values);
  return { paymentMethods: paymentMethods.rows, deliveryMethods: deliveryMethods.rows, cohort: "Orders created in the selected local date range; replacement fulfillment orders are operationally included." };
}

async function cancellations(range, filters = {}, options = {}) {
  const values = range.from || range.to ? [env.businessTimezone] : [];
  let where = " WHERE h.action='cancel' AND h.to_status='CANCELLED'";
  if (range.from) { values.push(range.from); where += " AND h.created_at >= ($" + values.length + "::date::timestamp AT TIME ZONE $1)"; }
  if (range.to) { values.push(range.to); where += " AND h.created_at < (($" + values.length + "::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1)"; }
  if (filters.search) { values.push("%" + filters.search.trim() + "%"); where += " AND (o.order_number ILIKE $" + values.length + " OR h.reason ILIKE $" + values.length + ")"; }
  const page = Math.max(1, Number(options.page) || 1); const pageSize = options.export ? 10001 : Math.min(100, Math.max(1, Number(options.pageSize) || 25));
  const count = await pool.query("SELECT COUNT(*)::int AS total FROM order_status_history h JOIN orders o ON o.id=h.order_id" + where, values);
  values.push(pageSize); const limit = "$" + values.length; values.push((page-1)*pageSize); const offset = "$" + values.length;
  const rows = await pool.query(
    "SELECT o.id AS order_id,o.order_number,o.user_id AS customer_reference,o.total_amount,o.payment_status,h.from_fulfillment_status AS fulfillment_status_at_cancellation,h.reason AS cancellation_reason,h.changed_by AS cancelled_by,h.created_at AS cancelled_at,o.created_at AS ordered_at,(EXTRACT(EPOCH FROM (h.created_at-o.created_at))/3600)::numeric(12,2) AS hours_to_cancellation, CONCAT_WS(' ',actor.first_name,actor.last_name) AS cancelled_by_name, COALESCE((SELECT STRING_AGG(DISTINCT p.payment_method,', ' ORDER BY p.payment_method) FROM payments p WHERE p.order_id=o.id),'Unknown') AS payment_methods, (SELECT STRING_AGG(DISTINCT pal.to_status::text,', ' ORDER BY pal.to_status::text) FROM payments px JOIN payment_audit_logs pal ON pal.payment_id=px.id AND pal.created_at<=h.created_at AND pal.created_at=(SELECT MAX(pal2.created_at) FROM payment_audit_logs pal2 WHERE pal2.payment_id=px.id AND pal2.created_at<=h.created_at) WHERE px.order_id=o.id) AS payment_status_at_cancellation " +
    "FROM order_status_history h JOIN orders o ON o.id=h.order_id LEFT JOIN users actor ON actor.id=h.changed_by" + where + " ORDER BY h.created_at DESC,o.order_number LIMIT " + limit + " OFFSET " + offset,
    values
  );
  return { data: rows.rows, pagination: { page, pageSize, totalItems: count.rows[0].total, totalPages: Math.ceil(count.rows[0].total/pageSize) } };
}

async function cancellationSummary(range) {
  const values=[env.businessTimezone,range.from||null,range.to||null];
  const filter=" AND ($2::date IS NULL OR o.created_at >= ($2::date::timestamp AT TIME ZONE $1)) AND ($3::date IS NULL OR o.created_at < (($3::date + INTERVAL '1 day')::timestamp AT TIME ZONE $1))";
  const cohort="WITH cohort AS (SELECT o.*, (SELECT h.created_at FROM order_status_history h WHERE h.order_id=o.id AND h.action='cancel' AND h.to_status='CANCELLED' ORDER BY h.created_at DESC LIMIT 1) AS cancelled_at, (SELECT h.reason FROM order_status_history h WHERE h.order_id=o.id AND h.action='cancel' AND h.to_status='CANCELLED' ORDER BY h.created_at DESC LIMIT 1) AS cancellation_reason, (SELECT h.changed_by FROM order_status_history h WHERE h.order_id=o.id AND h.action='cancel' AND h.to_status='CANCELLED' ORDER BY h.created_at DESC LIMIT 1) AS cancelled_by, (SELECT STRING_AGG(DISTINCT pp.payment_method,', ' ORDER BY pp.payment_method) FROM payments pp WHERE pp.order_id=o.id) AS payment_methods FROM orders o WHERE TRUE"+filter+") ";
  const totals=await pool.query(cohort+"SELECT COUNT(*)::int AS total_orders,COUNT(*) FILTER(WHERE order_status='CANCELLED')::int AS cancelled_orders,COALESCE(SUM(total_amount) FILTER(WHERE order_status='CANCELLED'),0)::numeric(14,2) AS cancelled_order_value,CASE WHEN COUNT(*)=0 THEN NULL ELSE ROUND(COUNT(*) FILTER(WHERE order_status='CANCELLED')::numeric/COUNT(*)*100,2) END AS cancellation_rate,AVG(EXTRACT(EPOCH FROM (cancelled_at-created_at))/3600) FILTER(WHERE cancelled_at IS NOT NULL)::numeric(12,2) AS avg_hours_before_cancellation FROM cohort",values);
  const reasons=await pool.query(cohort+"SELECT COALESCE(cancellation_reason,'Reason not recorded') AS reason,COUNT(*)::int AS cancellations,COALESCE(SUM(total_amount),0)::numeric(14,2) AS cancelled_order_value FROM cohort WHERE order_status='CANCELLED' GROUP BY 1 ORDER BY cancellations DESC,reason",values);
  const methods=await pool.query(cohort+"SELECT COALESCE(payment_methods,'Unknown') AS payment_methods,COUNT(*)::int AS orders,COUNT(*) FILTER(WHERE order_status='CANCELLED')::int AS cancelled_orders,CASE WHEN COUNT(*)=0 THEN NULL ELSE ROUND(COUNT(*) FILTER(WHERE order_status='CANCELLED')::numeric/COUNT(*)*100,2) END AS cancellation_rate FROM cohort GROUP BY 1 ORDER BY orders DESC",values);
  return { ...totals.rows[0],reasons:reasons.rows,paymentMethods:methods.rows,cohortDefinition:"Orders created within the selected range; current order status is used for completion/cancellation rates. Cancellation-event list is filtered by cancellation timestamp." };
}

async function discounts(range, filters = {}, options = {}) {
  const c = context(range, filters);
  const base = "WITH discount_orders AS (SELECT o.id,o.order_number,o.subtotal,o.discount_amount,o.total_amount,o.order_status,o.payment_status,o.created_at,o.user_id, STRING_AGG(DISTINCT oi.product_name, ', ' ORDER BY oi.product_name) AS product_names, STRING_AGG(DISTINCT oi.sku, ', ' ORDER BY oi.sku) AS skus, COALESCE((SELECT STRING_AGG(DISTINCT p2.payment_method,', ' ORDER BY p2.payment_method) FROM payments p2 WHERE p2.order_id=o.id),'Unknown') AS payment_methods " +
    "FROM orders o LEFT JOIN order_items oi ON oi.order_id=o.id LEFT JOIN products p ON p.id=oi.product_id WHERE o.discount_amount>0" + c.salesWhere + " GROUP BY o.id) ";
  const count = await pool.query(base + "SELECT COUNT(*)::int AS total FROM discount_orders", c.values);
  const page = Math.max(1, Number(options.page) || 1); const pageSize = Math.min(100, Math.max(1, Number(options.pageSize) || 25));
  const pg = pageParams(c.values,page,pageSize);
  const rows = await pool.query(base + "SELECT d.*, 'UNATTRIBUTED_ORDER_LEVEL' AS discount_source, NULL::text AS discount_type, NULL::numeric AS item_discount_allocation FROM discount_orders d ORDER BY d.created_at DESC LIMIT " + pg.limit + " OFFSET " + pg.offset,pg.values);
  const summary = await pool.query(base + "SELECT COUNT(*)::int AS discounted_orders,COALESCE(SUM(discount_amount),0)::numeric(14,2) AS total_discounts,AVG(discount_amount)::numeric(14,2) AS average_discount FROM discount_orders",c.values);
  return { data: rows.rows, pagination: { page,pageSize,totalItems:count.rows[0].total,totalPages:Math.ceil(count.rows[0].total/pageSize) }, summary:summary.rows[0] };
}

async function transactions(range, filters = {}, options = {}) {
  const c = context(range, filters);
  const base = "WITH return_adjustments AS (SELECT ri.order_item_id,SUM(LEAST(rf.amount,ri.unit_price_snapshot*rc.received_quantity))::numeric(14,2) AS return_amount,SUM(rc.received_quantity)::int AS returned_units FROM refunds rf JOIN return_items ri ON ri.id=rf.return_item_id JOIN return_requests rr ON rr.id=ri.return_request_id JOIN return_receipts rc ON rc.return_item_id=ri.id WHERE rf.status='SUCCEEDED' AND rf.currency='USD' AND rr.status='COMPLETED' AND ri.approved_resolution IN ('FULL_REFUND','PARTIAL_REFUND')" +
    addDate(c.values,"rf.processed_at",range.from,range.to,1) + " GROUP BY ri.order_item_id), items AS (SELECT o.id AS order_id,o.order_number,o.user_id AS customer_reference,o.created_at AS sales_recognition_date,o.order_status,CASE WHEN ROW_NUMBER() OVER(PARTITION BY o.id ORDER BY oi.id)=1 THEN o.discount_amount ELSE 0 END::numeric(14,2) AS unallocated_order_discount,oi.id AS order_item_id,oi.product_id,oi.product_variant_id,oi.product_name,oi.sku,oi.variant_description,oi.unit_price,oi.quantity,oi.line_total,COALESCE(r.return_amount,0)::numeric(14,2) AS recognized_return_amount,COALESCE(r.returned_units,0)::int AS returned_units,(oi.line_total-COALESCE(r.return_amount,0))::numeric(14,2) AS net_sales_before_unallocated_discounts FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN return_adjustments r ON r.order_item_id=oi.id WHERE o.order_status='DELIVERED' AND NOT EXISTS(SELECT 1 FROM replacement_orders ro WHERE ro.fulfillment_order_id=o.id)" +
    c.salesWhere + ") ";
  const count = await pool.query(base + "SELECT COUNT(*)::int AS total FROM items", c.values);
  const page = Math.max(1, Number(options.page) || 1); const pageSize = options.export ? 10001 : Math.min(100, Math.max(1, Number(options.pageSize) || 25)); const pg=pageParams(c.values,page,pageSize);
  const rows=await pool.query(base+"SELECT * FROM items ORDER BY sales_recognition_date DESC,order_number,sku LIMIT "+pg.limit+" OFFSET "+pg.offset,pg.values);
  return { data:rows.rows,pagination:{page,pageSize,totalItems:count.rows[0].total,totalPages:Math.ceil(count.rows[0].total/pageSize)} };
}

module.exports = { salesSummary, performance, salesTrends, salesBreakdowns, slowProducts, orderSummary, orderTrends, orderBreakdowns, cancellations, cancellationSummary, discounts, transactions };
