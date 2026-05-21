/**
 * PATCH /api/cart/lines    — update line quantities
 *   Body: { lines: [{ id, quantity }, ...] }
 * DELETE /api/cart/lines   — remove lines
 *   Body: { lineIds: string[] }
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody } from "../../../../lib/validation";
import { readJson, ok } from "../../../../lib/http";
import { writeLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { removeLines, updateLines } from "../../../../domains/cart/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UpdateBody = z.object({
  lines: z
    .array(
      z.object({
        id: z.string().min(1).max(512),
        quantity: z.number().int().min(0).max(50),
      }),
    )
    .min(1)
    .max(50),
});

const DeleteBody = z.object({
  lineIds: z.array(z.string().min(1).max(512)).min(1).max(50),
});

export const PATCH = withErrorHandling(async (req: Request) => {
  await writeLimiter.limit(keyFromRequest(req, "cart-update"));
  const raw = await readJson(req);
  const body = parseBody(UpdateBody, raw);
  const cart = await updateLines(body.lines);
  return ok({ cart });
});

export const DELETE = withErrorHandling(async (req: Request) => {
  await writeLimiter.limit(keyFromRequest(req, "cart-delete"));
  const raw = await readJson(req);
  const body = parseBody(DeleteBody, raw);
  const cart = await removeLines(body.lineIds);
  return ok({ cart });
});
