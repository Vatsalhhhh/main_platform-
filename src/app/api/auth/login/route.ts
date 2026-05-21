/**
 * POST /api/auth/login
 *
 * Body: { email, password }
 * Sets httpOnly cookie `nt_customer_token` on success.
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody, emailSchema, passwordSchema } from "../../../../lib/validation";
import { readJson, ok } from "../../../../lib/http";
import { loginWithPassword, setAuthCookie } from "../../../../lib/auth";
import { authLimiter, keyFromRequest } from "../../../../lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ email: emailSchema, password: passwordSchema });

export const POST = withErrorHandling(async (req: Request) => {
  // Per-IP and per-email rate limits to blunt credential stuffing.
  await authLimiter.limit(keyFromRequest(req, "login-ip"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  await authLimiter.limit(`login-email:${body.email}`);

  const token = await loginWithPassword(body.email, body.password);
  await setAuthCookie(token);
  return ok({ expiresAt: token.expiresAt });
});
