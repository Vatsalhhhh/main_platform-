/**
 * PATCH  /api/admin/suppliers/skus/[id]
 * DELETE /api/admin/suppliers/skus/[id]
 */

import { z } from "zod";
import { withErrorHandling, badRequest } from "../../../../../../lib/errors";
import { parseBody } from "../../../../../../lib/validation";
import { readJson, ok, noContent } from "../../../../../../lib/http";
import { writeLimiter, keyFromRequest } from "../../../../../../lib/rate-limit";
import { requireCronAuth } from "../../../../../../lib/auth";
import {
  deleteSupplierSku,
  updateSupplierSku,
} from "../../../../../../domains/suppliers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IdSchema = z.string().uuid();

const PatchBody = z.object({
  supplierSku: z.string().min(1).max(120).optional(),
  supplierPrice: z.number().nonnegative().optional(),
  isPrimary: z.boolean().optional(),
  status: z.enum(["active", "inactive", "discontinued"]).optional(),
});

export const PATCH = withErrorHandling(
  async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
    requireCronAuth(req);
    await writeLimiter.limit(keyFromRequest(req, "admin-skus-update"));
    const { id } = await ctx.params;
    const idParsed = IdSchema.safeParse(id);
    if (!idParsed.success) throw badRequest("Invalid id");
    const raw = await readJson(req);
    const body = parseBody(PatchBody, raw);
    const sku = await updateSupplierSku(idParsed.data, {
      supplier_sku: body.supplierSku,
      supplier_price: body.supplierPrice,
      is_primary: body.isPrimary,
      status: body.status,
    });
    return ok({ sku });
  },
);

export const DELETE = withErrorHandling(
  async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
    requireCronAuth(req);
    await writeLimiter.limit(keyFromRequest(req, "admin-skus-delete"));
    const { id } = await ctx.params;
    const idParsed = IdSchema.safeParse(id);
    if (!idParsed.success) throw badRequest("Invalid id");
    await deleteSupplierSku(idParsed.data);
    return noContent();
  },
);
