/**
 * GET  /api/admin/suppliers/skus?variantGid=<gid> — list suppliers for a variant
 * POST /api/admin/suppliers/skus                 — create a supplier SKU mapping
 *
 * Admin endpoints are gated by the CRON_SECRET bearer token. (Once we add
 * an admin user system, swap this for a proper role-based check.)
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../../lib/errors";
import { parseBody, parseQuery, gidSchema } from "../../../../../lib/validation";
import { readJson, ok, created } from "../../../../../lib/http";
import { writeLimiter, readLimiter, keyFromRequest } from "../../../../../lib/rate-limit";
import { requireCronAuth } from "../../../../../lib/auth";
import {
  createSupplierSku,
  listByVariant,
} from "../../../../../domains/suppliers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Query = z.object({ variantGid: gidSchema });

const Body = z.object({
  supplierId: z.string().uuid(),
  shopifyVariantGid: gidSchema,
  shopifyProductGid: gidSchema.optional(),
  supplierSku: z.string().min(1).max(120),
  supplierPrice: z.number().nonnegative(),
  isPrimary: z.boolean(),
  status: z.enum(["active", "inactive", "discontinued"]).optional(),
});

export const GET = withErrorHandling(async (req: Request) => {
  requireCronAuth(req);
  await readLimiter.limit(keyFromRequest(req, "admin-skus-list"));
  const q = parseQuery(Query, new URL(req.url));
  const skus = await listByVariant(q.variantGid);
  return ok({ skus });
});

export const POST = withErrorHandling(async (req: Request) => {
  requireCronAuth(req);
  await writeLimiter.limit(keyFromRequest(req, "admin-skus-create"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const sku = await createSupplierSku({
    supplier_id: body.supplierId,
    shopify_variant_gid: body.shopifyVariantGid,
    shopify_product_gid: body.shopifyProductGid,
    supplier_sku: body.supplierSku,
    supplier_price: body.supplierPrice,
    is_primary: body.isPrimary,
    status: body.status,
  });
  return created({ sku });
});
