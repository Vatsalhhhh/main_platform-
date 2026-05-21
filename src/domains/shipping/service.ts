/**
 * Shipping rate calculation.
 *
 * Given a destination province + cart subtotal + total weight, pick the
 * matching zone, then return all `active` rates whose constraints match.
 *
 * Rate formula: total = base_rate + per_kg_rate * weight_kg
 * Free-shipping rules are encoded as min_subtotal thresholds with a 0 base
 * and 0 per_kg (i.e. a $0 rate that requires the cart to clear the threshold).
 */

import { supabaseAdmin } from "../../lib/supabase";
import { badRequest, internalError, notFound } from "../../lib/errors";

export type ShippingRate = {
  id: string;
  shipping_zone_id: string;
  service_name: string;
  carrier: string;
  min_subtotal: number;
  max_weight_kg: number | null;
  base_rate: number;
  per_kg_rate: number;
  estimated_days_min: number;
  estimated_days_max: number;
  active: boolean;
};

export type RateQuote = {
  rate_id: string;
  service_name: string;
  carrier: string;
  amount: number;
  currency: string;
  estimated_days_min: number;
  estimated_days_max: number;
};

export async function quoteRates(input: {
  province_code: string;
  subtotal: number;
  weight_kg: number;
  currency?: string;
}): Promise<RateQuote[]> {
  if (input.subtotal < 0) throw badRequest("subtotal must be >= 0");
  if (input.weight_kg < 0) throw badRequest("weight_kg must be >= 0");
  const currency = input.currency || "CAD";

  const client = supabaseAdmin();

  const { data: zones, error: zoneErr } = await client
    .from("shipping_zones")
    .select("id, name, province_codes")
    .contains("province_codes", [input.province_code]);
  if (zoneErr) throw internalError(zoneErr);
  if (!zones || zones.length === 0) {
    throw notFound(`No shipping zone covers province ${input.province_code}`);
  }

  const zoneIds = (zones as Array<{ id: string }>).map((z) => z.id);
  const { data: rates, error: rateErr } = await client
    .from("shipping_rates")
    .select(
      "id, shipping_zone_id, service_name, carrier, min_subtotal, max_weight_kg, base_rate, per_kg_rate, estimated_days_min, estimated_days_max, active",
    )
    .in("shipping_zone_id", zoneIds)
    .eq("active", true);
  if (rateErr) throw internalError(rateErr);

  const eligible = (rates || []).filter((r) => {
    const rate = r as ShippingRate;
    if (input.subtotal < Number(rate.min_subtotal)) return false;
    if (rate.max_weight_kg != null && input.weight_kg > Number(rate.max_weight_kg)) {
      return false;
    }
    return true;
  }) as ShippingRate[];

  return eligible
    .map((r) => ({
      rate_id: r.id,
      service_name: r.service_name,
      carrier: r.carrier,
      amount: Number(r.base_rate) + Number(r.per_kg_rate) * input.weight_kg,
      currency,
      estimated_days_min: r.estimated_days_min,
      estimated_days_max: r.estimated_days_max,
    }))
    .sort((a, b) => a.amount - b.amount);
}
