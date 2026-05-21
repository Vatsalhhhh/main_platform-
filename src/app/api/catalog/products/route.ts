/**
 * GET /api/catalog/products
 *
 * Query: ?first=24&after=<cursor>&query=<text>&sortKey=BEST_SELLING&reverse=false
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseQuery } from "../../../../lib/validation";
import { ok } from "../../../../lib/http";
import { readLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { listProducts } from "../../../../domains/catalog/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Query = z.object({
  first: z.coerce.number().int().min(1).max(50).default(24),
  after: z.string().max(512).optional(),
  query: z.string().max(256).optional(),
  sortKey: z
    .enum(["TITLE", "PRICE", "BEST_SELLING", "CREATED_AT", "RELEVANCE"])
    .default("BEST_SELLING"),
  reverse: z.coerce.boolean().default(false),
});

export const GET = withErrorHandling(async (req: Request) => {
  await readLimiter.limit(keyFromRequest(req, "catalog-list"));
  const url = new URL(req.url);
  const q = parseQuery(Query, url);
  const result = await listProducts({
    first: q.first,
    after: q.after,
    query: q.query,
    sortKey: q.sortKey,
    reverse: q.reverse,
  });
  return ok(result);
});
