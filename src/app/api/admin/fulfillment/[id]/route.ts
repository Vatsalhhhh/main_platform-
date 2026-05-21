/**
 * PATCH /api/admin/fulfillment/[id]
 *   Body: { stage, carrier?, trackingNumber?, trackingUrl?, shopifyFulfillmentGid?, customerNotified? }
 */

import { z } from "zod";
import { withErrorHandling, badRequest } from "../../../../../../lib/errors";
import { parseBody, gidSchema } from "../../../../../../lib/validation";
import { readJson, ok } from "../../../../../../lib/http";
import { writeLimiter, keyFromRequest } from "../../../../../../lib/rate-limit";
import { requireCronAuth } from "../../../../../../lib/auth";
import { updateStage } from "../../../../../../domains/fulfillment/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IdSchema = z.string().uuid();

const STAGES = [
  "pending",
  "supplier_shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "exception",
  "cancelled",
] as const;

const PatchBody = z.object({
  stage: z.enum(STAGES),
  carrier: z.string().max(80).optional(),
  trackingNumber: z.string().max(120).optional(),
  trackingUrl: z.string().url().max(2048).optional(),
  shopifyFulfillmentGid: gidSchema.optional(),
  customerNotified: z.boolean().optional(),
});

export const PATCH = withErrorHandling(
  async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
    requireCronAuth(req);
    await writeLimiter.limit(keyFromRequest(req, "admin-fulfillment-update"));
    const { id } = await ctx.params;
    const parsed = IdSchema.safeParse(id);
    if (!parsed.success) throw badRequest("Invalid id");
    const raw = await readJson(req);
    const body = parseBody(PatchBody, raw);
    const row = await updateStage(parsed.data, body.stage, {
      carrier: body.carrier,
      tracking_number: body.trackingNumber,
      tracking_url: body.trackingUrl,
      shopify_fulfillment_gid: body.shopifyFulfillmentGid,
      customer_notified: body.customerNotified,
    });
    return ok({ tracking: row });
  },
);
