/**
 * Abandoned cart tracking & recovery.
 *
 * Flow:
 *  1. As the customer progresses through checkout, the frontend POSTs
 *     snapshot updates here (`recordSnapshot`). We dedupe on shopify_cart_id.
 *  2. A cron sweep (see app/api/cron/abandoned-cart-sweep) finds carts
 *     idle for >30 minutes and queues recovery emails.
 *  3. On order paid webhook, we call `markRecovered` with the order GID.
 */

import { supabaseAdmin } from "../../lib/supabase";
import { badRequest, internalError, notFound } from "../../lib/errors";

export type AbandonedCart = {
  id: string;
  shopify_cart_id: string;
  email: string | null;
  session_id: string | null;
  line_items_snapshot: unknown;
  subtotal: number;
  last_step_reached: string | null;
  recovery_emails_sent: number;
  recovered: boolean;
  recovered_order_gid: string | null;
  first_seen_at: string;
  abandoned_at: string;
};

export async function recordSnapshot(input: {
  shopify_cart_id: string;
  email?: string;
  session_id?: string;
  line_items_snapshot: unknown;
  subtotal: number;
  last_step_reached?: string;
}): Promise<AbandonedCart> {
  if (!input.shopify_cart_id) throw badRequest("shopify_cart_id is required");
  if (input.subtotal < 0) throw badRequest("subtotal must be >= 0");

  const client = supabaseAdmin();
  const now = new Date().toISOString();

  // Upsert on shopify_cart_id. We update abandoned_at on every snapshot so
  // it always reflects last activity; first_seen_at is preserved by
  // ON CONFLICT DO UPDATE (we only set it on insert via default).
  const { data, error } = await client
    .from("abandoned_carts")
    .upsert(
      {
        shopify_cart_id: input.shopify_cart_id,
        email: input.email ?? null,
        session_id: input.session_id ?? null,
        line_items_snapshot: input.line_items_snapshot,
        subtotal: input.subtotal,
        last_step_reached: input.last_step_reached ?? null,
        abandoned_at: now,
      },
      { onConflict: "shopify_cart_id" },
    )
    .select()
    .single();
  if (error) throw internalError(error);
  return data as AbandonedCart;
}

export async function listDueForRecovery(opts: {
  minIdleMinutes?: number;
  maxEmailsSent?: number;
  limit?: number;
}): Promise<AbandonedCart[]> {
  const idle = opts.minIdleMinutes ?? 30;
  const maxEmails = opts.maxEmailsSent ?? 3;
  const cutoff = new Date(Date.now() - idle * 60_000).toISOString();
  const { data, error } = await supabaseAdmin()
    .from("abandoned_carts")
    .select("*")
    .eq("recovered", false)
    .not("email", "is", null)
    .lt("abandoned_at", cutoff)
    .lt("recovery_emails_sent", maxEmails)
    .order("abandoned_at", { ascending: true })
    .limit(Math.min(opts.limit ?? 100, 500));
  if (error) throw internalError(error);
  return (data || []) as AbandonedCart[];
}

export async function incrementRecoveryEmailCount(id: string): Promise<void> {
  const client = supabaseAdmin();
  const { data: row, error: getErr } = await client
    .from("abandoned_carts")
    .select("recovery_emails_sent")
    .eq("id", id)
    .maybeSingle();
  if (getErr) throw internalError(getErr);
  if (!row) throw notFound("Abandoned cart not found");
  const current = (row as { recovery_emails_sent: number }).recovery_emails_sent;
  const { error } = await client
    .from("abandoned_carts")
    .update({ recovery_emails_sent: current + 1 })
    .eq("id", id)
    .eq("recovery_emails_sent", current); // optimistic concurrency
  if (error) throw internalError(error);
}

export async function markRecovered(input: {
  shopify_cart_id: string;
  recovered_order_gid: string;
}): Promise<void> {
  const { error } = await supabaseAdmin()
    .from("abandoned_carts")
    .update({
      recovered: true,
      recovered_order_gid: input.recovered_order_gid,
    })
    .eq("shopify_cart_id", input.shopify_cart_id);
  if (error) throw internalError(error);
}
