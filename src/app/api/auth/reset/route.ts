/**
 * POST /api/auth/reset
 *
 * Body: { resetUrl, password }
 * Consumes the password-reset link Shopify emailed the customer and signs
 * them in.
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody, passwordSchema } from "../../../../lib/validation";
import { readJson, ok } from "../../../../lib/http";
import { authLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { resetPasswordByUrl } from "../../../../domains/customers/registration";
import { setAuthCookie } from "../../../../lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  resetUrl: z.string().url().max(2048),
  password: passwordSchema,
});

export const POST = withErrorHandling(async (req: Request) => {
  await authLimiter.limit(keyFromRequest(req, "reset-ip"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);

  const token = await resetPasswordByUrl(body);
  await setAuthCookie(token);
  return ok({ expiresAt: token.expiresAt });
});
