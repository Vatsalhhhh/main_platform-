/**
 * GET  /api/admin/fulfillment?orderGid=<gid>   — list tracking rows for a Shopify order
 * POST /api/admin/fulfillment                  — create a tracking row
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../../lib/errors";
import { parseBody, parseQuery, gidSchema } from "../../../../../lib/validation";
import { readJson, ok, created } from "../../../../../lib/http";
import { writeLimiter, readLimiter, keyFromRequest } from "../../../../../lib/rate-limit";
import { requireCronAuth } from "../../../../../lib/auth";
import {
  createTracking,
  listForOrder,
} from "../../../../../domains/fulfillment/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Query = z.object({ orderGid: gidSchema });

const STAGES = [
  "pending",
  "supplier_shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "exception",
  "cancelled",
] as const;

const Body = z.object({
  shopifyOrderGid: gidSchema,
  purchaseOrderId: z.string().uuid().optional(),
  shopifyFulfillmentGid: gidSchema.optional(),
  stage: z.enum(STAGES).optional(),
  carrier: z.string().max(80).optional(),
  trackingNumber: z.string().max(120).optional(),
  trackingUrl: z.string().url().max(2048).optional(),
});

export const GET = withErrorHandling(async (req: Request) => {
  requireCronAuth(req);
  await readLimiter.limit(keyFromRequest(req, "admin-fulfillment-list"));
  const q = parseQuery(Query, new URL(req.url));
  const rows = await listForOrder(q.orderGid);
  return ok({ tracking: rows });
});

export const POST = withErrorHandling(async (req: Request) => {
  requireCronAuth(req);
  await writeLimiter.limit(keyFromRequest(req, "admin-fulfillment-create"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const row = await createTracking({
    shopify_order_gid: body.shopifyOrderGid,
    purchase_order_id: body.purchaseOrderId,
    shopify_fulfillment_gid: body.shopifyFulfillmentGid,
    stage: body.stage,
    carrier: body.carrier,
    tracking_number: body.trackingNumber,
    tracking_url: body.trackingUrl,
  });
  return created({ tracking: row });
});
