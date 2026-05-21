/**
 * Inventory sync.
 *
 * Supplier feeds (CSV/API) update our `supplier_skus.supplier_price` and
 * we maintain inventory levels in Shopify via the Admin API. We log every
 * change to `inventory_sync_log` for auditability.
 *
 * Concurrency: pushes to Shopify are idempotent (setting absolute level).
 * We guard against thrash by skipping pushes where new_qty == previous_qty.
 */

import { supabaseAdmin } from "../../lib/supabase";
import { adminFetch } from "../../lib/shopify/admin";
import { internalError, notFound, badRequest, upstreamError } from "../../lib/errors";
import { logger } from "../../lib/logger";

const INVENTORY_SET = /* GraphQL */ `
  mutation InventorySetOnHand($input: InventorySetOnHandQuantitiesInput!) {
    inventorySetOnHandQuantities(input: $input) {
      userErrors { field message code }
      inventoryAdjustmentGroup { createdAt reason }
    }
  }
`;

export type SyncEvent = {
  supplier_sku_id: string;
  sync_source: "supplier_feed" | "manual" | "shopify_webhook" | "cron";
  new_qty: number;
  /** Shopify inventory_item_id (numeric) — required to push to Shopify. */
  inventory_item_id?: string;
  /** Shopify location_id (numeric) — required to push to Shopify. */
  location_id?: string;
};

export type SyncResult = {
  log_id: number;
  previous_qty: number | null;
  new_qty: number;
  pushed_to_shopify: boolean;
  error_message: string | null;
};

export async function recordAndPush(event: SyncEvent): Promise<SyncResult> {
  if (!Number.isInteger(event.new_qty) || event.new_qty < 0) {
    throw badRequest("new_qty must be a non-negative integer");
  }
  const client = supabaseAdmin();

  // Get last known qty for this supplier_sku — used purely for logging.
  const { data: lastLog, error: lastErr } = await client
    .from("inventory_sync_log")
    .select("new_qty")
    .eq("supplier_sku_id", event.supplier_sku_id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastErr) throw internalError(lastErr);
  const previous_qty =
    (lastLog as { new_qty: number } | null)?.new_qty ?? null;

  // Confirm the supplier_sku exists — otherwise we'd write orphan log rows.
  const { data: skuRow, error: skuErr } = await client
    .from("supplier_skus")
    .select("id, shopify_variant_gid")
    .eq("id", event.supplier_sku_id)
    .maybeSingle();
  if (skuErr) throw internalError(skuErr);
  if (!skuRow) throw notFound("supplier_sku not found");

  let pushed = false;
  let pushErr: string | null = null;
  let pushedAt: string | null = null;

  const shouldPush =
    event.inventory_item_id &&
    event.location_id &&
    previous_qty !== event.new_qty;

  if (shouldPush) {
    try {
      type Resp = {
        inventorySetOnHandQuantities: {
          userErrors: Array<{ field: string[] | null; message: string; code: string | null }>;
        };
      };
      const data = await adminFetch<Resp>(INVENTORY_SET, {
        input: {
          reason: "correction",
          setQuantities: [
            {
              inventoryItemId: `gid://shopify/InventoryItem/${event.inventory_item_id}`,
              locationId: `gid://shopify/Location/${event.location_id}`,
              quantity: event.new_qty,
            },
          ],
        },
      });
      const errs = data.inventorySetOnHandQuantities.userErrors;
      if (errs.length > 0) {
        pushErr = errs.map((e) => e.message).join("; ");
        logger.warn("inventory_push_user_errors", { errors: errs });
      } else {
        pushed = true;
        pushedAt = new Date().toISOString();
      }
    } catch (err) {
      pushErr = err instanceof Error ? err.message : String(err);
      logger.error("inventory_push_failed", { message: pushErr });
      // Don't throw — we still want to record the attempt in the log.
    }
  }

  const { data: logRow, error: logErr } = await client
    .from("inventory_sync_log")
    .insert({
      supplier_sku_id: event.supplier_sku_id,
      sync_source: event.sync_source,
      previous_qty,
      new_qty: event.new_qty,
      pushed_to_shopify: pushed,
      shopify_push_at: pushedAt,
      error_message: pushErr,
    })
    .select("id")
    .single();
  if (logErr) throw internalError(logErr);

  if (shouldPush && !pushed && pushErr) {
    // Surface a 502 to the caller so they can retry, but the log row is
    // already persisted for visibility.
    throw upstreamError("Inventory push to Shopify failed", { message: pushErr });
  }

  return {
    log_id: (logRow as { id: number }).id,
    previous_qty,
    new_qty: event.new_qty,
    pushed_to_shopify: pushed,
    error_message: pushErr,
  };
}

export async function recentSyncLog(opts: {
  supplier_sku_id?: string;
  limit?: number;
}): Promise<
  Array<{
    id: number;
    supplier_sku_id: string;
    sync_source: string;
    previous_qty: number | null;
    new_qty: number;
    pushed_to_shopify: boolean;
    shopify_push_at: string | null;
    error_message: string | null;
    created_at: string;
  }>
> {
  let q = supabaseAdmin()
    .from("inventory_sync_log")
    .select(
      "id, supplier_sku_id, sync_source, previous_qty, new_qty, pushed_to_shopify, shopify_push_at, error_message, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(Math.min(opts.limit ?? 50, 200));
  if (opts.supplier_sku_id) q = q.eq("supplier_sku_id", opts.supplier_sku_id);
  const { data, error } = await q;
  if (error) throw internalError(error);
  return (data || []) as Awaited<ReturnType<typeof recentSyncLog>>;
}
