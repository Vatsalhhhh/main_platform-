/**
 * POST /api/auth/recover
 *
 * Body: { email }
 * Always returns 200 to prevent account enumeration.
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody, emailSchema } from "../../../../lib/validation";
import { readJson, ok } from "../../../../lib/http";
import { authLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { requestPasswordRecovery } from "../../../../domains/customers/registration";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ email: emailSchema });

export const POST = withErrorHandling(async (req: Request) => {
  await authLimiter.limit(keyFromRequest(req, "recover-ip"));
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  await authLimiter.limit(`recover-email:${body.email}`);
  await requestPasswordRecovery(body.email);
  // Uniform success response — never indicate whether the email exists.
  return ok({ ok: true });
});
