/**
 * Fulfillment tracking service.
 *
 * Each Shopify order can have one or more fulfillment events tracked through
 * stages: `pending` -> `supplier_shipped` -> `in_transit` -> `out_for_delivery`
 *   -> `delivered`. Or `exception` for issues, `cancelled` for cancellations.
 *
 * Customer notifications are produced by Shopify when we create or update
 * the matching Fulfillment in the Admin API. We mirror tracking info into
 * Supabase so admin dashboards can show end-to-end status independently of
 * Shopify availability.
 */

import { supabaseAdmin } from "../../lib/supabase";
import {
  badRequest,
  conflict,
  internalError,
  notFound,
} from "../../lib/errors";

export type FulfillmentStage =
  | "pending"
  | "supplier_shipped"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "exception"
  | "cancelled";

const STAGE_ORDER: Record<FulfillmentStage, number> = {
  pending: 0,
  supplier_shipped: 1,
  in_transit: 2,
  out_for_delivery: 3,
  delivered: 4,
  exception: 5,
  cancelled: 5,
};

export type FulfillmentTracking = {
  id: string;
  shopify_order_gid: string;
  shopify_fulfillment_gid: string | null;
  purchase_order_id: string | null;
  stage: FulfillmentStage;
  carrier: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  customer_notified: boolean;
};

export async function listForOrder(
  shopify_order_gid: string,
): Promise<FulfillmentTracking[]> {
  const { data, error } = await supabaseAdmin()
    .from("fulfillment_tracking")
    .select(
      "id, shopify_order_gid, shopify_fulfillment_gid, purchase_order_id, stage, carrier, tracking_number, tracking_url, customer_notified",
    )
    .eq("shopify_order_gid", shopify_order_gid);
  if (error) throw internalError(error);
  return (data || []) as FulfillmentTracking[];
}

export async function createTracking(input: {
  shopify_order_gid: string;
  purchase_order_id?: string;
  shopify_fulfillment_gid?: string;
  stage?: FulfillmentStage;
  carrier?: string;
  tracking_number?: string;
  tracking_url?: string;
}): Promise<FulfillmentTracking> {
  if (!input.shopify_order_gid) throw badRequest("shopify_order_gid is required");
  const { data, error } = await supabaseAdmin()
    .from("fulfillment_tracking")
    .insert({
      shopify_order_gid: input.shopify_order_gid,
      purchase_order_id: input.purchase_order_id ?? null,
      shopify_fulfillment_gid: input.shopify_fulfillment_gid ?? null,
      stage: input.stage ?? "pending",
      carrier: input.carrier ?? null,
      tracking_number: input.tracking_number ?? null,
      tracking_url: input.tracking_url ?? null,
      customer_notified: false,
    })
    .select()
    .single();
  if (error) throw internalError(error);
  return data as FulfillmentTracking;
}

export async function updateStage(
  id: string,
  next: FulfillmentStage,
  patch: {
    carrier?: string;
    tracking_number?: string;
    tracking_url?: string;
    shopify_fulfillment_gid?: string;
    customer_notified?: boolean;
  } = {},
): Promise<FulfillmentTracking> {
  const client = supabaseAdmin();
  const { data: existing, error: getErr } = await client
    .from("fulfillment_tracking")
    .select(
      "id, shopify_order_gid, shopify_fulfillment_gid, purchase_order_id, stage, carrier, tracking_number, tracking_url, customer_notified",
    )
    .eq("id", id)
    .maybeSingle();
  if (getErr) throw internalError(getErr);
  if (!existing) throw notFound("Fulfillment tracking not found");

  const currentStage = (existing as FulfillmentTracking).stage;
  // Disallow regressing from delivered/cancelled back to earlier stages.
  if (
    (currentStage === "delivered" || currentStage === "cancelled") &&
    next !== currentStage
  ) {
    throw conflict(`Cannot transition from terminal stage ${currentStage}`);
  }
  // Allow same-stage updates (e.g. patching tracking number). Forward-only
  // beyond that.
  if (STAGE_ORDER[next] < STAGE_ORDER[currentStage] && next !== "exception") {
    throw conflict(`Cannot move from ${currentStage} backwards to ${next}`);
  }

  const { data, error } = await client
    .from("fulfillment_tracking")
    .update({ stage: next, ...patch })
    .eq("id", id)
    .eq("stage", currentStage) // optimistic concurrency
    .select()
    .single();
  if (error) throw internalError(error);
  if (!data) throw conflict("Fulfillment tracking was modified concurrently");
  return data as FulfillmentTracking;
}
