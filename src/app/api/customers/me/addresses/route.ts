/**
 * POST /api/customers/me/addresses — add a new mailing address
 */

import { z } from "zod";
import { withErrorHandling } from "../../../../../lib/errors";
import { parseBody, provinceCodeSchema } from "../../../../../lib/validation";
import { readJson, created } from "../../../../../lib/http";
import { writeLimiter, keyFromRequest } from "../../../../../lib/rate-limit";
import { requireCustomer } from "../../../../../lib/auth";
import { createAddress } from "../../../../../domains/customers/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  address1: z.string().trim().min(1).max(200),
  address2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(120),
  provinceCode: provinceCodeSchema,
  countryCodeV2: z.string().length(2).regex(/^[A-Z]{2}$/),
  zip: z.string().trim().min(3).max(20),
  phone: z.string().trim().max(40).optional(),
});

export const POST = withErrorHandling(async (req: Request) => {
  await writeLimiter.limit(keyFromRequest(req, "addresses-create"));
  const { token } = await requireCustomer();
  const raw = await readJson(req);
  const body = parseBody(Body, raw);
  const address = await createAddress(token, {
    firstName: body.firstName ?? null,
    lastName: body.lastName ?? null,
    address1: body.address1,
    address2: body.address2 ?? null,
    city: body.city,
    provinceCode: body.provinceCode,
    countryCodeV2: body.countryCodeV2,
    zip: body.zip,
    phone: body.phone ?? null,
  });
  return created({ address });
});
