/**
 * GET /api/catalog/collections/[handle]?first=24&after=<cursor>
 */

import { z } from "zod";
import { withErrorHandling, badRequest } from "../../../../../lib/errors";
import { ok } from "../../../../../lib/http";
import { parseQuery } from "../../../../../lib/validation";
import { readLimiter, keyFromRequest } from "../../../../../lib/rate-limit";
import { getCollectionByHandle } from "../../../../../domains/catalog/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Query = z.object({
  first: z.coerce.number().int().min(1).max(50).default(24),
  after: z.string().max(512).optional(),
});

const HandleSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9-]+$/i, "Invalid handle");

export const GET = withErrorHandling(
  async (req: Request, ctx: { params: Promise<{ handle: string }> }) => {
    await readLimiter.limit(keyFromRequest(req, "catalog-collection"));
    const { handle: rawHandle } = await ctx.params;
    const parsed = HandleSchema.safeParse(rawHandle);
    if (!parsed.success) throw badRequest("Invalid collection handle");
    const q = parseQuery(Query, new URL(req.url));
    const result = await getCollectionByHandle(parsed.data, q);
    return ok(result);
  },
);
