/**
 * GET  /api/cart           — fetch current cart (or null)
 * POST /api/cart           — create cart or add lines
 *   Body: { lines: [{ merchandiseId, quantity }, ...] }
 */

import { z } from "zod";
import { withErrorHandling } from "../../../lib/errors";
import { parseBody, gidSchema } from "../../../lib/validation";
import { readJson, ok, created } from "../../../lib/http";
import { writeLimiter, readLimiter, keyFromRequest } from "../../../lib/rate-limit";
import { addLines, getCart } from "../../../domains/cart/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LinesBody = z.object({
  lines: z
    .array(
      z.object({
        merchandiseId: gidSchema,
        quantity: z.number().int().positive().max(50),
      }),
    )
    .min(1)
    .max(50),
});

export const GET = withErrorHandling(async (req: Request) => {
  await readLimiter.limit(keyFromRequest(req, "cart-get"));
  const cart = await getCart();
  return ok({ cart });
});

export const POST = withErrorHandling(async (req: Request) => {
  await writeLimiter.limit(keyFromRequest(req, "cart-add"));
  const raw = await readJson(req);
  const body = parseBody(LinesBody, raw);
  const cart = await addLines(body.lines);
  return created({ cart });
});
