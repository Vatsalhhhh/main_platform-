/**
 * GET   /api/customers/me   — authenticated customer profile
 * PATCH /api/customers/me   — update profile (firstName, lastName, phone, acceptsMarketing)
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../lib/errors";
import { parseBody } from "../../../../lib/validation";
import { readJson, ok } from "../../../../lib/http";
import { readLimiter, writeLimiter, keyFromRequest } from "../../../../lib/rate-limit";
import { requireCustomer } from "../../../../lib/auth";
import { getProfile, updateProfile } from "../../../../domains/customers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PatchBody = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  acceptsMarketing: z.boolean().optional(),
});

export const GET = withErrorHandling(async (req: Request) => {
  await readLimiter.limit(keyFromRequest(req, "me-get"));
  const { token } = await requireCustomer();
  const profile = await getProfile(token);
  return ok({ profile });
});

export const PATCH = withErrorHandling(async (req: Request) => {
  await writeLimiter.limit(keyFromRequest(req, "me-patch"));
  const { token } = await requireCustomer();
  const raw = await readJson(req);
  const body = parseBody(PatchBody, raw);
  const profile = await updateProfile(token, body);
  return ok({ profile });
});
