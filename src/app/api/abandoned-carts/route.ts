/**
 * POST /api/abandoned-carts
 *   Body: { shopifyCartId, email?, sessionId?, lineItemsSnapshot, subtotal, lastStepReached? }
 *
 * Idempotent upsert keyed by shopifyCartId. Called by the checkout
 * frontend as the user progresses.
 */

import { z } from "zod";
import { withErrorHandling } from "../../../lib/errors";
import { parseBody, emailSchema } from "../../../lib/validation";
import { readJson, ok } from "../../../lib/http";
import { writeLimiter, keyFromRequest } from "../../../lib/rate-limit";
import { recordSnapshot } from "../../../domains/abandoned-carts/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  shopifyCartId: z.string().min(1).max(512),
  email: emailSchema.optional(),
  sessionId: z.string().max(128).optional(),
  lineItemsSnapshot: z.unknown(),
  subtotal: z.number().nonnegative(),
  lastStepReached: z
    .enum(["contact", "shipping", "payment", "review"])
    .optional(),
});

export const POST = withErrorHandling(async (req: Request) => {
  await writeLimiter.limit(keyFromRequest(req, "abandoned-snapshot"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const cart = await recordSnapshot({
    shopify_cart_id: body.shopifyCartId,
    email: body.email,
    session_id: body.sessionId,
    line_items_snapshot: body.lineItemsSnapshot,
    subtotal: body.subtotal,
    last_step_reached: body.lastStepReached,
  });
  return ok({ cart });
});
