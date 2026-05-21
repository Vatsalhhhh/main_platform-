/**
 * GET/POST /api/cron/abandoned-cart-sweep
 *
 * Called by a scheduled cron (Vercel Cron / external scheduler) with
 * `Authorization: Bearer $CRON_SECRET`.
 *
 * Finds carts idle for >30 minutes, increments the email-sent counter and
 * returns a list of carts to email. (Email send itself is handled by the
 * email worker — this route is purely the sweep step.)
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../../lib/errors";
import { parseQuery } from "../../../../../lib/validation";
import { ok } from "../../../../../lib/http";
import { requireCronAuth } from "../../../../../lib/auth";
import { logger } from "../../../../../lib/logger";
import {
  incrementRecoveryEmailCount,
  listDueForRecovery,
} from "../../../../../domains/abandoned-carts/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Query = z.object({
  minIdleMinutes: z.coerce.number().int().min(5).max(10080).default(30),
  maxEmailsSent: z.coerce.number().int().min(0).max(10).default(3),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

async function handle(req: Request) {
  requireCronAuth(req);
  const q = parseQuery(Query, new URL(req.url));
  const due = await listDueForRecovery({
    minIdleMinutes: q.minIdleMinutes,
    maxEmailsSent: q.maxEmailsSent,
    limit: q.limit,
  });

  // Optimistically bump the email-sent counter for each row we surface.
  // The downstream email worker is responsible for actually dispatching the
  // email; if it fails, the counter is still incremented (deliberate — we
  // prefer under-emailing on transient failures over double-emailing).
  const surfaced: typeof due = [];
  for (const c of due) {
    try {
      await incrementRecoveryEmailCount(c.id);
      surfaced.push(c);
    } catch (err) {
      logger.warn("abandoned_increment_failed", {
        id: c.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  logger.info("abandoned_cart_sweep", {
    found: due.length,
    surfaced: surfaced.length,
  });

  return ok({
    found: due.length,
    surfaced: surfaced.length,
    carts: surfaced.map((c) => ({
      id: c.id,
      shopifyCartId: c.shopify_cart_id,
      email: c.email,
      subtotal: c.subtotal,
      recoveryEmailsSent: c.recovery_emails_sent + 1,
      abandonedAt: c.abandoned_at,
    })),
  });
}

export const GET = withErrorHandling(handle);
export const POST = withErrorHandling(handle);
