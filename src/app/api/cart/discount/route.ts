/**
 * POST /api/cart/discount
 *   Body: { codes: string[] }   // pass [] to clear
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody } from "../../../../lib/validation";
import { readJson, ok } from "../../../../lib/http";
import { writeLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { applyDiscountCodes } from "../../../../domains/cart/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  codes: z.array(z.string().min(1).max(64)).max(10),
});

export const POST = withErrorHandling(async (req: Request) => {
  await writeLimiter.limit(keyFromRequest(req, "cart-discount"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const cart = await applyDiscountCodes(body.codes);
  return ok({ cart });
});
