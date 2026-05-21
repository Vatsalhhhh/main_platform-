/**
 * POST /api/tax/quote
 *   Body: { provinceCode, subtotal, currency? }
 *
 * Estimate-only. Authoritative tax is computed by Shopify at checkout.
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody, provinceCodeSchema } from "../../../../lib/validation";
import { readJson, ok } from "../../../../lib/http";
import { readLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { computeTax } from "../../../../domains/tax/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  provinceCode: provinceCodeSchema,
  subtotal: z.number().nonnegative(),
  currency: z.string().length(3).optional(),
});

export const POST = withErrorHandling(async (req: Request) => {
  await readLimiter.limit(keyFromRequest(req, "tax-quote"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const tax = await computeTax({
    province_code: body.provinceCode,
    subtotal: body.subtotal,
    currency: body.currency,
  });
  return ok({ tax });
});
