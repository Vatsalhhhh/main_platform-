/**
 * Purchase Order (PO) service.
 *
 * A PO is created when North Tap places an order with a supplier (typically
 * after a Shopify customer order is paid). The PO lifecycle:
 *
 *   draft -> placed -> in_transit -> received -> closed
 *                                 -> cancelled
 *
 * Status transitions are guarded; illegal moves return 409.
 */

import { supabaseAdmin } from "../../lib/supabase";
import { conflict, internalError, notFound, badRequest } from "../../lib/errors";

export type PoStatus =
  | "draft"
  | "placed"
  | "in_transit"
  | "received"
  | "closed"
  | "cancelled";

const ALLOWED_TRANSITIONS: Record<PoStatus, PoStatus[]> = {
  draft: ["placed", "cancelled"],
  placed: ["in_transit", "cancelled"],
  in_transit: ["received", "cancelled"],
  received: ["closed"],
  closed: [],
  cancelled: [],
};

export type PurchaseOrder = {
  id: string;
  po_number: string;
  supplier_id: string;
  shopify_order_gid: string | null;
  status: PoStatus;
  total_cost: number;
  currency: string;
  placed_at: string | null;
  notes: string | null;
};

export type PurchaseOrderItem = {
  id: string;
  purchase_order_id: string;
  supplier_sku_id: string;
  qty: number;
  unit_cost: number;
  currency: string;
};

export type PurchaseOrderWithItems = PurchaseOrder & {
  items: PurchaseOrderItem[];
};

export async function listPurchaseOrders(opts: {
  status?: PoStatus;
  supplier_id?: string;
  limit?: number;
  offset?: number;
}): Promise<PurchaseOrder[]> {
  let q = supabaseAdmin()
    .from("purchase_orders")
    .select(
      "id, po_number, supplier_id, shopify_order_gid, status, total_cost, currency, placed_at, notes",
    )
    .order("placed_at", { ascending: false, nullsFirst: false });
  if (opts.status) q = q.eq("status", opts.status);
  if (opts.supplier_id) q = q.eq("supplier_id", opts.supplier_id);
  q = q.range(opts.offset ?? 0, (opts.offset ?? 0) + Math.min(opts.limit ?? 25, 100) - 1);
  const { data, error } = await q;
  if (error) throw internalError(error);
  return (data || []) as PurchaseOrder[];
}

export async function getPurchaseOrder(id: string): Promise<PurchaseOrderWithItems> {
  const client = supabaseAdmin();
  const { data: po, error: poErr } = await client
    .from("purchase_orders")
    .select(
      "id, po_number, supplier_id, shopify_order_gid, status, total_cost, currency, placed_at, notes",
    )
    .eq("id", id)
    .maybeSingle();
  if (poErr) throw internalError(poErr);
  if (!po) throw notFound("Purchase order not found");

  const { data: items, error: itemsErr } = await client
    .from("purchase_order_items")
    .select("id, purchase_order_id, supplier_sku_id, qty, unit_cost, currency")
    .eq("purchase_order_id", id);
  if (itemsErr) throw internalError(itemsErr);

  return { ...(po as PurchaseOrder), items: (items || []) as PurchaseOrderItem[] };
}

export async function createPurchaseOrder(input: {
  supplier_id: string;
  shopify_order_gid?: string;
  currency: string;
  notes?: string;
  items: Array<{ supplier_sku_id: string; qty: number; unit_cost: number }>;
}): Promise<PurchaseOrderWithItems> {
  if (!input.items || input.items.length === 0) {
    throw badRequest("Purchase order must contain at least one item");
  }
  for (const it of input.items) {
    if (!Number.isInteger(it.qty) || it.qty <= 0) {
      throw badRequest("Item qty must be a positive integer");
    }
    if (typeof it.unit_cost !== "number" || it.unit_cost < 0) {
      throw badRequest("Item unit_cost must be >= 0");
    }
  }

  const total = input.items.reduce((sum, it) => sum + it.qty * it.unit_cost, 0);
  const client = supabaseAdmin();
  const poNumber = await generatePoNumber();

  const { data: po, error: poErr } = await client
    .from("purchase_orders")
    .insert({
      po_number: poNumber,
      supplier_id: input.supplier_id,
      shopify_order_gid: input.shopify_order_gid ?? null,
      status: "draft" as PoStatus,
      total_cost: total,
      currency: input.currency,
      notes: input.notes ?? null,
    })
    .select()
    .single();
  if (poErr) throw internalError(poErr);

  const itemsToInsert = input.items.map((it) => ({
    purchase_order_id: (po as PurchaseOrder).id,
    supplier_sku_id: it.supplier_sku_id,
    qty: it.qty,
    unit_cost: it.unit_cost,
    currency: input.currency,
  }));
  const { data: items, error: itemsErr } = await client
    .from("purchase_order_items")
    .insert(itemsToInsert)
    .select();
  if (itemsErr) {
    // Compensating delete — if items fail, we don't want a half-built PO.
    await client.from("purchase_orders").delete().eq("id", (po as PurchaseOrder).id);
    throw internalError(itemsErr);
  }

  return {
    ...(po as PurchaseOrder),
    items: (items || []) as PurchaseOrderItem[],
  };
}

export async function transitionStatus(
  id: string,
  next: PoStatus,
): Promise<PurchaseOrder> {
  const client = supabaseAdmin();
  const { data: existing, error: getErr } = await client
    .from("purchase_orders")
    .select(
      "id, po_number, supplier_id, shopify_order_gid, status, total_cost, currency, placed_at, notes",
    )
    .eq("id", id)
    .maybeSingle();
  if (getErr) throw internalError(getErr);
  if (!existing) throw notFound("Purchase order not found");

  const current = (existing as PurchaseOrder).status;
  if (!ALLOWED_TRANSITIONS[current].includes(next)) {
    throw conflict(
      `Illegal status transition: ${current} -> ${next}`,
    );
  }

  const patch: Record<string, unknown> = { status: next };
  if (next === "placed") patch.placed_at = new Date().toISOString();

  const { data, error } = await client
    .from("purchase_orders")
    .update(patch)
    .eq("id", id)
    .eq("status", current) // optimistic concurrency
    .select()
    .single();
  if (error) throw internalError(error);
  if (!data) throw conflict("Purchase order was modified concurrently");
  return data as PurchaseOrder;
}

async function generatePoNumber(): Promise<string> {
  // Format: PO-YYYYMMDD-XXXXXX where XXXXXX is a random base36 chunk.
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  const rand = Math.floor(Math.random() * 36 ** 6)
    .toString(36)
    .toUpperCase()
    .padStart(6, "0");
  return `PO-${ymd}-${rand}`;
}
