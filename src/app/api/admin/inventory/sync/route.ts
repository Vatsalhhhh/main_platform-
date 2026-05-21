/**
 * POST /api/admin/inventory/sync
 *   Body: {
 *     supplierSkuId, syncSource, newQty,
 *     inventoryItemId?, locationId?
 *   }
 *
 * GET /api/admin/inventory/sync?supplierSkuId=&limit=
 *   Returns the recent sync log entries.
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../../lib/errors";
import { parseBody, parseQuery } from "../../../../../lib/validation";
import { readJson, ok, accepted } from "../../../../../lib/http";
import { writeLimiter, readLimiter, keyFromRequest } from "../../../../../lib/rate-limit";
import { requireCronAuth } from "../../../../../lib/auth";
import { recentSyncLog, recordAndPush } from "../../../../../domains/inventory/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  supplierSkuId: z.string().uuid(),
  syncSource: z.enum(["supplier_feed", "manual", "shopify_webhook", "cron"]),
  newQty: z.number().int().min(0),
  inventoryItemId: z.string().regex(/^\d+$/).optional(),
  locationId: z.string().regex(/^\d+$/).optional(),
});

const Query = z.object({
  supplierSkuId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const POST = withErrorHandling(async (req: Request) => {
  requireCronAuth(req);
  await writeLimiter.limit(keyFromRequest(req, "admin-inventory-sync"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const result = await recordAndPush({
    supplier_sku_id: body.supplierSkuId,
    sync_source: body.syncSource,
    new_qty: body.newQty,
    inventory_item_id: body.inventoryItemId,
    location_id: body.locationId,
  });
  return accepted({ result });
});

export const GET = withErrorHandling(async (req: Request) => {
  requireCronAuth(req);
  await readLimiter.limit(keyFromRequest(req, "admin-inventory-log"));
  const q = parseQuery(Query, new URL(req.url));
  const entries = await recentSyncLog({
    supplier_sku_id: q.supplierSkuId,
    limit: q.limit,
  });
  return ok({ entries });
});
