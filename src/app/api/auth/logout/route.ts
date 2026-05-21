/**
 * POST /api/auth/logout
 *
 * Invalidates the Shopify customer access token and clears the cookie.
 * Idempotent: returns 200 even if no session existed.
 */

import { withErrorHandling } from "../../../../lib/errors";
import { ok } from "../../../../lib/http";
import { clearAuthCookie, getAuthToken, logoutToken } from "../../../../lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withErrorHandling(async () => {
  const token = await getAuthToken();
  if (token) await logoutToken(token);
  await clearAuthCookie();
  return ok({ ok: true });
});
