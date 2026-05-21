/**
 * Canadian tax computation.
 *
 * For a given province + subtotal, look up the *currently effective* tax
 * record and compute GST/PST/HST/QST. Rates that have expired (effective_to
 * in the past) are excluded; the active row is the one whose date window
 * contains today.
 *
 * NOTE: This is the gross/source-of-truth pass. Shopify also computes tax
 * at checkout — these endpoints are for cart-stage estimates and admin
 * tooling, not the authoritative invoice.
 */

import { supabaseAdmin } from "../../lib/supabase";
import { badRequest, internalError, notFound } from "../../lib/errors";

export type ProvinceTaxRate = {
  id: string;
  province_code: string;
  gst_rate: number;
  pst_rate: number;
  hst_rate: number;
  qst_rate: number;
  effective_from: string;
  effective_to: string | null;
};

export type TaxBreakdown = {
  province_code: string;
  subtotal: number;
  gst: number;
  pst: number;
  hst: number;
  qst: number;
  total_tax: number;
  total: number;
  currency: string;
};

export async function computeTax(input: {
  province_code: string;
  subtotal: number;
  currency?: string;
}): Promise<TaxBreakdown> {
  if (input.subtotal < 0) throw badRequest("subtotal must be >= 0");
  const currency = input.currency || "CAD";
  const today = new Date().toISOString().slice(0, 10);

  const client = supabaseAdmin();
  const { data, error } = await client
    .from("province_tax_rates")
    .select(
      "id, province_code, gst_rate, pst_rate, hst_rate, qst_rate, effective_from, effective_to",
    )
    .eq("province_code", input.province_code)
    .lte("effective_from", today)
    .order("effective_from", { ascending: false })
    .limit(5);
  if (error) throw internalError(error);

  const active = (data || []).find((r) => {
    const row = r as ProvinceTaxRate;
    return !row.effective_to || row.effective_to >= today;
  }) as ProvinceTaxRate | undefined;

  if (!active) {
    throw notFound(`No active tax rates for province ${input.province_code}`);
  }

  const gst = round2(input.subtotal * Number(active.gst_rate));
  const pst = round2(input.subtotal * Number(active.pst_rate));
  const hst = round2(input.subtotal * Number(active.hst_rate));
  const qst = round2(input.subtotal * Number(active.qst_rate));
  const total_tax = round2(gst + pst + hst + qst);
  const total = round2(input.subtotal + total_tax);

  return {
    province_code: input.province_code,
    subtotal: round2(input.subtotal),
    gst,
    pst,
    hst,
    qst,
    total_tax,
    total,
    currency,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
