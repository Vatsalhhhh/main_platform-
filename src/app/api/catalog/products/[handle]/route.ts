/**
 * GET /api/catalog/products/[handle]
 */

import { z } from "zod";
import { withErrorHandling, badRequest } from "../../../../../lib/errors";
import { ok } from "../../../../../lib/http";
import { readLimiter, keyFromRequest } from "../../../../../lib/rate-limit";
import { getProductByHandle } from "../../../../../domains/catalog/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HandleSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9-]+$/i, "Invalid handle");

export const GET = withErrorHandling(
  async (req: Request, ctx: { params: Promise<{ handle: string }> }) => {
    await readLimiter.limit(keyFromRequest(req, "catalog-detail"));
    const { handle: rawHandle } = await ctx.params;
    const parsed = HandleSchema.safeParse(rawHandle);
    if (!parsed.success) throw badRequest("Invalid product handle");
    const product = await getProductByHandle(parsed.data);
    return ok({ product });
  },
);
