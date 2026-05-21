/**
 * GET   /api/admin/purchase-orders/[id]            — fetch with items
 * PATCH /api/admin/purchase-orders/[id]            — transition status
 *   Body: { status: "placed" | "in_transit" | "received" | "closed" | "cancelled" }
 */

import { z } from "zod";
import { withErrorHandling, badRequest } from "../../../../../../lib/errors";
import { parseBody } from "../../../../../../lib/validation";
import { readJson, ok } from "../../../../../../lib/http";
import { writeLimiter, readLimiter, keyFromRequest } from "../../../../../../lib/rate-limit";
import { requireCronAuth } from "../../../../../../lib/auth";
import {
  getPurchaseOrder,
  transitionStatus,
} from "../../../../../../domains/purchase-orders/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IdSchema = z.string().uuid();
const PatchBody = z.object({
  status: z.enum(["placed", "in_transit", "received", "closed", "cancelled"]),
});

export const GET = withErrorHandling(
  async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
    requireCronAuth(req);
    await readLimiter.limit(keyFromRequest(req, "admin-po-get"));
    const { id } = await ctx.params;
    const parsed = IdSchema.safeParse(id);
    if (!parsed.success) throw badRequest("Invalid id");
    const po = await getPurchaseOrder(parsed.data);
    return ok({ purchaseOrder: po });
  },
);

export const PATCH = withErrorHandling(
  async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
    requireCronAuth(req);
    await writeLimiter.limit(keyFromRequest(req, "admin-po-transition"));
    const { id } = await ctx.params;
    const parsed = IdSchema.safeParse(id);
    if (!parsed.success) throw badRequest("Invalid id");
    const raw = await readJson(req);
    const body = parseBody(PatchBody, raw);
    const po = await transitionStatus(parsed.data, body.status);
    return ok({ purchaseOrder: po });
  },
);
