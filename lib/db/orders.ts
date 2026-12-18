// ============================================================================
// Customer Purchase Orders Repository (Direct SQL)
// ============================================================================

import { sql } from "@/lib/db";
import { getQuotationById } from "@/lib/db/quotations";
import { logAudit } from "@/lib/db/audit";
import {
  getTodayLocalDate,
  toIsoDateSlice,
  validateIsoCalendarDate,
  validateOptionalIsoCalendarDate,
} from "@/lib/date-utils";

export interface OrderLineItem {
  id: string;
  quotationItemId: string | null;
  itemId: string | null;
  lineNumber: number;
  description: string;
  unit: string;
  brand?: string | null;
  discountPercent?: number;
  quantityOrdered: number;
  quantityDelivered: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  clientId: string;
  clientCode?: string;
  clientName?: string;
  quotationId: string;
  quotationReference?: string;
  clientPoNumber: string;
  poDate: string;
  expectedDeliveryDate: string | null;
  status: "PENDING" | "CONFIRMED" | "PARTIALLY_DELIVERED" | "COMPLETED" | "CANCELLED";
  currency: string;
  subtotal: number;
  globalDiscountPercent?: number;
  globalDiscountAmount?: number;
  vatRate: number;
  vatAmount: number;
  total: number;
  notes: string | null;
  cancellationReason: string | null;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
  items?: OrderLineItem[];
}

export async function getOrders(options?: {
  clientId?: string;
  status?: string;
  search?: string;
}): Promise<OrderRecord[]> {
  const clientId = options?.clientId || null;
  const status = options?.status || null;
  const searchTerm = options?.search?.trim() ? `%${options.search.trim().toLowerCase()}%` : null;

  const rows = await sql`
    SELECT 
      o.id,
      o.order_number as "orderNumber",
      o.client_id as "clientId",
      c.code as "clientCode",
      c.name as "clientName",
      o.quotation_id as "quotationId",
      q.internal_reference as "quotationReference",
      o.client_po_number as "clientPoNumber",
      o.po_date::text as "poDate",
      o.expected_delivery_date::text as "expectedDeliveryDate",
      o.status,
      o.currency,
      o.subtotal::float as subtotal,
      COALESCE((to_jsonb(o)->>'global_discount_percent')::float, 0.0) as "globalDiscountPercent",
      COALESCE((to_jsonb(o)->>'global_discount_amount')::float, 0.0) as "globalDiscountAmount",
      o.vat_rate::float as "vatRate",
      o.vat_amount::float as "vatAmount",
      o.total::float as total,
      o.notes,
      o.cancellation_reason as "cancellationReason",
      o.created_by as "createdBy",
      u.full_name as "createdByName",
      o.created_at as "createdAt",
      o.updated_at as "updatedAt"
    FROM orders o
    JOIN clients c ON o.client_id = c.id
    JOIN quotations q ON o.quotation_id = q.id
    LEFT JOIN users u ON o.created_by = u.id
    WHERE (${clientId}::uuid IS NULL OR o.client_id = ${clientId}::uuid)
      AND (${status}::text IS NULL OR o.status = ${status})
      AND (${searchTerm}::text IS NULL OR 
           LOWER(o.order_number) LIKE ${searchTerm} OR 
           LOWER(o.client_po_number) LIKE ${searchTerm} OR 
           LOWER(c.name) LIKE ${searchTerm})
    ORDER BY o.created_at DESC
  `;

  return rows as unknown as OrderRecord[];
}

export async function getOrderById(id: string): Promise<OrderRecord | null> {
  const rows = await sql`
    SELECT 
      o.id,
      o.order_number as "orderNumber",
      o.client_id as "clientId",
      c.code as "clientCode",
      c.name as "clientName",
      c.email as "clientEmail",
      c.phone as "clientPhone",
      o.quotation_id as "quotationId",
      q.internal_reference as "quotationReference",
      o.client_po_number as "clientPoNumber",
      o.po_date::text as "poDate",
      o.expected_delivery_date::text as "expectedDeliveryDate",
      o.status,
      o.currency,
      o.subtotal::float as subtotal,
      COALESCE((to_jsonb(o)->>'global_discount_percent')::float, 0.0) as "globalDiscountPercent",
      COALESCE((to_jsonb(o)->>'global_discount_amount')::float, 0.0) as "globalDiscountAmount",
      o.vat_rate::float as "vatRate",
      o.vat_amount::float as "vatAmount",
      o.total::float as total,
      o.notes,
      o.cancellation_reason as "cancellationReason",
      o.created_by as "createdBy",
      u.full_name as "createdByName",
      o.created_at as "createdAt",
      o.updated_at as "updatedAt"
    FROM orders o
    JOIN clients c ON o.client_id = c.id
    JOIN quotations q ON o.quotation_id = q.id
    LEFT JOIN users u ON o.created_by = u.id
    WHERE o.id = ${id}
    LIMIT 1
  `;

  if (!rows || rows.length === 0) return null;
  const order = rows[0] as unknown as OrderRecord;

  let itemRows: unknown[] = [];
  try {
    itemRows = await sql`
      SELECT 
        id,
        quotation_item_id as "quotationItemId",
        item_id as "itemId",
        line_number as "lineNumber",
        description_snapshot as "description",
        unit_snapshot as "unit",
        brand_snapshot as "brand",
        COALESCE(discount_percent_snapshot, 0)::float as "discountPercent",
        quantity_ordered::float as "quantityOrdered",
        quantity_delivered::float as "quantityDelivered",
        unit_price_snapshot::float as "unitPrice",
        line_subtotal::float as "lineTotal"
      FROM order_items
      WHERE order_id = ${id}
      ORDER BY line_number ASC
    `;
  } catch {
    try {
      itemRows = await sql`
        SELECT 
          oi.id,
          oi.quotation_item_id as "quotationItemId",
          oi.item_id as "itemId",
          oi.line_number as "lineNumber",
          oi.description_snapshot as "description",
          oi.unit_snapshot as "unit",
          it.brand as "brand",
          0::float as "discountPercent",
          oi.quantity_ordered::float as "quantityOrdered",
          oi.quantity_delivered::float as "quantityDelivered",
          oi.unit_price_snapshot::float as "unitPrice",
          oi.line_subtotal::float as "lineTotal"
        FROM order_items oi
        LEFT JOIN items it ON oi.item_id = it.id
        WHERE oi.order_id = ${id}
        ORDER BY oi.line_number ASC
      `;
    } catch (fallbackErr) {
      console.error("[DB] getOrderById fallback query failed:", fallbackErr);
      throw fallbackErr;
    }
  }

  order.items = itemRows as unknown as OrderLineItem[];
  return order;
}

export interface SelectedPoItemInput {
  quotationItemId: string;
  quantity: number;
}

export async function createOrderFromQuotation(data: {
  quotationId: string;
  clientPoNumber: string;
  poDate?: string;
  expectedDeliveryDate?: string;
  notes?: string;
  selectedItems?: SelectedPoItemInput[];
  userId: string;
}): Promise<OrderRecord> {
  // 1. Fetch & validate quotation
  const quote = await getQuotationById(data.quotationId);
  if (!quote) throw new Error("Devis introuvable.");

  if (quote.status !== "VALIDATED") {
    throw new Error(
      `Impossible de créer un bon de commande : le devis ${quote.internalReference} a le statut ${quote.status}. Il doit être VALIDÉ.`
    );
  }

  if (!quote.items || quote.items.length === 0) {
    throw new Error("Le devis ne contient aucune ligne.");
  }

  // 2. Always inherit all items and full quantities from the finalized quotation
  const itemsToInsert = quote.items.map((item) => ({
    quotationItemId: item.id || null,
    itemId: item.itemId || null,
    lineNumber: item.lineNumber,
    description: item.description,
    unit: item.unit,
    brand: item.brand || null,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    discountPercent: item.discountPercent || 0,
    lineSubtotal: item.lineSubtotal,
  }));

  // Inherit exact commercial totals & global discount from the finalized quotation (no double-discount)
  const subtotal = quote.subtotal;
  const globalDiscountPercent = quote.globalDiscountPercent ?? 0;
  const globalDiscountAmount = quote.globalDiscountAmount ?? 0;
  const vatRate = quote.vatRate ?? 16.0;
  const vatAmount = quote.vatAmount;
  const total = quote.total;

  // 3. Concurrency-safe sequential order numbering
  const currentYear = new Date().getFullYear();
  let orderNumber: string;
  try {
    const yearCode = "0" + String(currentYear).slice(-2);
    const counterRows = await sql`
      INSERT INTO document_counters (doc_type, year, current_val)
      VALUES ('ORDER', ${currentYear}, 1)
      ON CONFLICT (doc_type, year)
      DO UPDATE SET current_val = document_counters.current_val + 1, updated_at = NOW()
      RETURNING current_val;
    `;
    const nextSeq = counterRows[0]?.current_val ?? 1;
    orderNumber = `${String(nextSeq).padStart(3, "0")}/${yearCode}/BC`;
  } catch {
    const yearCode = "0" + String(currentYear).slice(-2);
    const countRows = await sql`
      SELECT COUNT(*)::int as count FROM orders WHERE EXTRACT(YEAR FROM created_at) = ${currentYear}
    `;
    const nextSeq = (countRows[0].count as number) + 1;
    orderNumber = `${String(nextSeq).padStart(3, "0")}/${yearCode}/BC`;
  }

  let poDateStr = getTodayLocalDate();
  if (data.poDate !== undefined && data.poDate !== null && data.poDate !== "") {
    const poCheck = validateIsoCalendarDate(data.poDate, "PO Date");
    if (!poCheck.ok) throw new Error(poCheck.error);
    poDateStr = poCheck.value;
  }

  const expectedCheck = validateOptionalIsoCalendarDate(
    data.expectedDeliveryDate,
    "Expected Delivery Date",
  );
  if (!expectedCheck.ok) throw new Error(expectedCheck.error);
  const expectedDeliveryDateStr = expectedCheck.value;
  if (expectedDeliveryDateStr && expectedDeliveryDateStr < poDateStr) {
    throw new Error("Expected Delivery Date cannot precede PO Date.");
  }

  // 4. Insert order header (with fallback if migration 008 columns not yet applied)
  let orderRows;
  try {
    orderRows = await sql`
      INSERT INTO orders (
        order_number, client_id, quotation_id, client_po_number,
        po_date, expected_delivery_date, status, currency,
        subtotal, global_discount_percent, global_discount_amount,
        vat_rate, vat_amount, total, notes, created_by
      )
      VALUES (
        ${orderNumber},
        ${quote.clientId},
        ${quote.id},
        ${data.clientPoNumber.trim()},
        ${poDateStr}::date,
        ${expectedDeliveryDateStr},
        'CONFIRMED',
        ${quote.currency},
        ${subtotal},
        ${globalDiscountPercent},
        ${globalDiscountAmount},
        ${vatRate},
        ${vatAmount},
        ${total},
        ${data.notes?.trim() || null},
        ${data.userId}
      )
      RETURNING id;
    `;
  } catch (err: unknown) {
    const dbErr = err as { code?: string; message?: string };
    const isMissingMigrationCol =
      dbErr?.code === "42703" || Boolean(dbErr?.message?.includes("global_discount_"));
    if (!isMissingMigrationCol) throw err;
    orderRows = await sql`
      INSERT INTO orders (
        order_number, client_id, quotation_id, client_po_number,
        po_date, expected_delivery_date, status, currency,
        subtotal, vat_rate, vat_amount, total, notes, created_by
      )
      VALUES (
        ${orderNumber},
        ${quote.clientId},
        ${quote.id},
        ${data.clientPoNumber.trim()},
        ${poDateStr}::date,
        ${expectedDeliveryDateStr},
        'CONFIRMED',
        ${quote.currency},
        ${subtotal},
        ${vatRate},
        ${vatAmount},
        ${total},
        ${data.notes?.trim() || null},
        ${data.userId}
      )
      RETURNING id;
    `;
  }

  const orderId = orderRows[0].id as string;

  // 5. Insert lines with snapshots (with compatibility fallback if migration 005 is not yet applied)
  for (const item of itemsToInsert) {
    try {
      await sql`
        INSERT INTO order_items (
          order_id, quotation_item_id, item_id, line_number,
          description_snapshot, unit_snapshot, quantity_ordered,
          quantity_delivered, unit_price_snapshot, line_subtotal,
          brand_snapshot, discount_percent_snapshot
        )
        VALUES (
          ${orderId},
          ${item.quotationItemId},
          ${item.itemId},
          ${item.lineNumber},
          ${item.description},
          ${item.unit},
          ${item.quantity},
          0,
          ${item.unitPrice},
          ${item.lineSubtotal},
          ${item.brand},
          ${item.discountPercent}
        )
      `;
    } catch (insertErr) {
      console.warn("[DB] order_items insert with brand/discount snapshot failed. Retrying with pre-005 schema:", insertErr);
      await sql`
        INSERT INTO order_items (
          order_id, quotation_item_id, item_id, line_number,
          description_snapshot, unit_snapshot, quantity_ordered,
          quantity_delivered, unit_price_snapshot, line_subtotal
        )
        VALUES (
          ${orderId},
          ${item.quotationItemId},
          ${item.itemId},
          ${item.lineNumber},
          ${item.description},
          ${item.unit},
          ${item.quantity},
          0,
          ${item.unitPrice},
          ${item.lineSubtotal}
        )
      `;
    }
  }

  // 6. Audit log
  await logAudit({
    userId: data.userId,
    action: "ORDER_CREATED_FROM_QUOTATION",
    entityType: "ORDER",
    entityId: orderId,
    details: {
      orderNumber,
      clientPoNumber: data.clientPoNumber,
      quotationReference: quote.internalReference,
      itemsAcceptedCount: itemsToInsert.length,
      subtotal,
      total,
    },
  });

  const created = await getOrderById(orderId);
  return created!;
}

export async function updateOrderStatus(
  id: string,
  status: "PENDING" | "CONFIRMED" | "PARTIALLY_DELIVERED" | "COMPLETED" | "CANCELLED",
  userId: string,
  cancellationReason?: string
): Promise<OrderRecord | null> {
  const current = await getOrderById(id);
  if (!current) throw new Error("Commande introuvable.");

  if (current.status === "CANCELLED") {
    throw new Error("Une commande annulée ne peut plus être modifiée.");
  }

  await sql`
    UPDATE orders
    SET 
      status = ${status},
      cancellation_reason = COALESCE(${cancellationReason ?? null}, cancellation_reason),
      updated_by = ${userId},
      updated_at = NOW()
    WHERE id = ${id}
  `;

  await logAudit({
    userId,
    action: `ORDER_STATUS_${status}`,
    entityType: "ORDER",
    entityId: id,
    details: {
      previousStatus: current.status,
      newStatus: status,
      cancellationReason,
    },
  });

  return getOrderById(id);
}

export async function updateOrderDates(data: {
  orderId: string;
  poDate: string;
  expectedDeliveryDate?: string | null;
  expectedUpdatedAt?: string;
  userId: string;
}): Promise<{
  order: OrderRecord;
  previousPoDate: string;
  previousExpectedDeliveryDate: string | null;
}> {
  const poCheck = validateIsoCalendarDate(data.poDate, "PO Date");
  if (!poCheck.ok) throw new Error(poCheck.error);
  const expectedCheck = validateOptionalIsoCalendarDate(
    data.expectedDeliveryDate,
    "Expected Delivery Date",
  );
  if (!expectedCheck.ok) throw new Error(expectedCheck.error);
  if (expectedCheck.value && expectedCheck.value < poCheck.value) {
    throw new Error("Expected Delivery Date cannot precede PO Date.");
  }

  const current = await getOrderById(data.orderId);
  if (!current) throw new Error("Purchase order not found.");

  if (current.status === "CANCELLED") {
    throw new Error("Cancelled purchase orders cannot have their dates modified.");
  }

  if (data.expectedUpdatedAt && current.updatedAt) {
    const expectedTime = new Date(data.expectedUpdatedAt).getTime();
    const currentTime = new Date(current.updatedAt).getTime();
    if (
      !isNaN(expectedTime) &&
      !isNaN(currentTime) &&
      Math.abs(currentTime - expectedTime) > 1000
    ) {
      throw new Error(
        "This purchase order was modified by another user. Please reload the page.",
      );
    }
  }

  const previousPoDate = toIsoDateSlice(current.poDate);
  const previousExpectedDeliveryDate = current.expectedDeliveryDate
    ? toIsoDateSlice(current.expectedDeliveryDate)
    : null;

  await sql`
    UPDATE orders
    SET
      po_date                = ${poCheck.value}::date,
      expected_delivery_date = ${expectedCheck.value},
      updated_by             = ${data.userId},
      updated_at             = NOW()
    WHERE id = ${data.orderId}
  `;

  const updated = await getOrderById(data.orderId);
  if (!updated) throw new Error("Purchase order not found after update.");

  return {
    order: updated,
    previousPoDate,
    previousExpectedDeliveryDate,
  };
}

export async function getOrderDeliveryNotes(orderId: string) {
  const { getDeliveryNotes } = await import("@/lib/db/delivery-notes");
  return getDeliveryNotes({ orderId });
}
