/**
 * POST /api/auth/register
 *
 * Body: { email, password, firstName?, lastName?, acceptsMarketing? }
 * Creates a Shopify customer, then immediately issues an access token.
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody, emailSchema, passwordSchema } from "../../../../lib/validation";
import { readJson, created } from "../../../../lib/http";
import { authLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { registerCustomer } from "../../../../domains/customers/registration";
import { loginWithPassword, setAuthCookie } from "../../../../lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  email: emailSchema,
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  acceptsMarketing: z.boolean().optional(),
});

export const POST = withErrorHandling(async (req: Request) => {
  await authLimiter.limit(keyFromRequest(req, "register-ip"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);

  const customer = await registerCustomer(body);
  // Auto-login so the client doesn't need a second round trip.
  const token = await loginWithPassword(body.email, body.password);
  await setAuthCookie(token);

  return created({ customer, expiresAt: token.expiresAt });
});
