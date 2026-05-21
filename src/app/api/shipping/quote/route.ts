/**
 * POST /api/shipping/quote
 *   Body: { provinceCode, subtotal, weightKg, currency? }
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody, provinceCodeSchema } from "../../../../lib/validation";
import { readJson, ok } from "../../../../lib/http";
import { readLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { quoteRates } from "../../../../domains/shipping/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  provinceCode: provinceCodeSchema,
  subtotal: z.number().nonnegative(),
  weightKg: z.number().nonnegative(),
  currency: z.string().length(3).optional(),
});

export const POST = withErrorHandling(async (req: Request) => {
  await readLimiter.limit(keyFromRequest(req, "shipping-quote"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const rates = await quoteRates({
    province_code: body.provinceCode,
    subtotal: body.subtotal,
    weight_kg: body.weightKg,
    currency: body.currency,
  });
  return ok({ rates });
});
