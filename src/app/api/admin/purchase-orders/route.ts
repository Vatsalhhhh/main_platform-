/**
 * GET  /api/admin/purchase-orders?status=&supplierId=&limit=&offset=
 * POST /api/admin/purchase-orders
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../../lib/errors";
import { parseBody, parseQuery, gidSchema } from "../../../../../lib/validation";
import { readJson, ok, created } from "../../../../../lib/http";
import { writeLimiter, readLimiter, keyFromRequest } from "../../../../../lib/rate-limit";
import { requireCronAuth } from "../../../../../lib/auth";
import {
  createPurchaseOrder,
  listPurchaseOrders,
} from "../../../../../domains/purchase-orders/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES = [
  "draft",
  "placed",
  "in_transit",
  "received",
  "closed",
  "cancelled",
] as const;

const Query = z.object({
  status: z.enum(STATUSES).optional(),
  supplierId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

const Body = z.object({
  supplierId: z.string().uuid(),
  shopifyOrderGid: gidSchema.optional(),
  currency: z.string().length(3),
  notes: z.string().max(2000).optional(),
  items: z
    .array(
      z.object({
        supplierSkuId: z.string().uuid(),
        qty: z.number().int().positive().max(100000),
        unitCost: z.number().nonnegative(),
      }),
    )
    .min(1)
    .max(500),
});

export const GET = withErrorHandling(async (req: Request) => {
  requireCronAuth(req);
  await readLimiter.limit(keyFromRequest(req, "admin-po-list"));
  const q = parseQuery(Query, new URL(req.url));
  const purchaseOrders = await listPurchaseOrders({
    status: q.status,
    supplier_id: q.supplierId,
    limit: q.limit,
    offset: q.offset,
  });
  return ok({ purchaseOrders });
});

export const POST = withErrorHandling(async (req: Request) => {
  requireCronAuth(req);
  await writeLimiter.limit(keyFromRequest(req, "admin-po-create"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const po = await createPurchaseOrder({
    supplier_id: body.supplierId,
    shopify_order_gid: body.shopifyOrderGid,
    currency: body.currency,
    notes: body.notes,
    items: body.items.map((i) => ({
      supplier_sku_id: i.supplierSkuId,
      qty: i.qty,
      unit_cost: i.unitCost,
    })),
  });
  return created({ purchaseOrder: po });
});
