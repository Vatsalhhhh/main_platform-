/**
 * GET /api/customers/me/orders?first=20&after=<cursor>
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../../lib/errors";
import { parseQuery } from "../../../../../lib/validation";
import { ok } from "../../../../../lib/http";
import { readLimiter, keyFromRequest } from "../../../../../lib/rate-limit";
import { requireCustomer } from "../../../../../lib/auth";
import { listOrders } from "../../../../../domains/customers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Query = z.object({
  first: z.coerce.number().int().min(1).max(50).default(20),
  after: z.string().max(512).optional(),
});

export const GET = withErrorHandling(async (req: Request) => {
  await readLimiter.limit(keyFromRequest(req, "me-orders"));
  const { token } = await requireCustomer();
  const q = parseQuery(Query, new URL(req.url));
  const result = await listOrders(token, q);
  return ok(result);
});
