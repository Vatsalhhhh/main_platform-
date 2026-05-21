/**
 * Customer authentication helpers.
 *
 * Authentication is delegated entirely to Shopify's Storefront Customer API.
 * We never store passwords locally — Shopify owns identity. Our role is:
 *
 *   1. Exchange email+password for a `customerAccessToken`.
 *   2. Set that token in an httpOnly cookie scoped to the site.
 *   3. On each protected request, read the cookie and ask Shopify "who is
 *      this?" via the `customer` query.
 *
 * This keeps PCI/secret surface area minimal.
 */

import { cookies } from "next/headers";
import { storefrontFetch } from "./shopify/storefront";
import { unauthorized } from "./errors";

const COOKIE_NAME = "nt_customer_token";
// Shopify customer access tokens have a configurable lifetime; we cap our
// cookie to 7 days and re-issue on activity.
const COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 7;

type CustomerAccessToken = {
  accessToken: string;
  expiresAt: string;
};

const CUSTOMER_ACCESS_TOKEN_CREATE = /* GraphQL */ `
  mutation customerAccessTokenCreate($input: CustomerAccessTokenCreateInput!) {
    customerAccessTokenCreate(input: $input) {
      customerAccessToken {
        accessToken
        expiresAt
      }
      customerUserErrors {
        code
        field
        message
      }
    }
  }
`;

const CUSTOMER_ACCESS_TOKEN_DELETE = /* GraphQL */ `
  mutation customerAccessTokenDelete($customerAccessToken: String!) {
    customerAccessTokenDelete(customerAccessToken: $customerAccessToken) {
      deletedAccessToken
      userErrors {
        field
        message
      }
    }
  }
`;

const CUSTOMER_QUERY = /* GraphQL */ `
  query customer($customerAccessToken: String!) {
    customer(customerAccessToken: $customerAccessToken) {
      id
      email
      firstName
      lastName
      phone
      displayName
    }
  }
`;

export type AuthCustomer = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  displayName: string | null;
};

export async function loginWithPassword(
  email: string,
  password: string,
): Promise<CustomerAccessToken> {
  type Resp = {
    customerAccessTokenCreate: {
      customerAccessToken: CustomerAccessToken | null;
      customerUserErrors: Array<{ code: string; message: string; field: string[] | null }>;
    };
  };
  const data = await storefrontFetch<Resp>(CUSTOMER_ACCESS_TOKEN_CREATE, {
    input: { email, password },
  });
  const result = data.customerAccessTokenCreate;
  if (!result.customerAccessToken) {
    // Do NOT echo Shopify's specific error — uniformly say "invalid".
    throw unauthorized("Invalid email or password");
  }
  return result.customerAccessToken;
}

export async function logoutToken(accessToken: string): Promise<void> {
  try {
    await storefrontFetch(CUSTOMER_ACCESS_TOKEN_DELETE, {
      customerAccessToken: accessToken,
    });
  } catch {
    // Best-effort. If Shopify rejects (e.g. already expired) we still want
    // to clear the cookie on our side.
  }
}

export async function setAuthCookie(token: CustomerAccessToken): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE_NAME, token.accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE_SEC,
  });
}

export async function clearAuthCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getAuthToken(): Promise<string | null> {
  const jar = await cookies();
  const c = jar.get(COOKIE_NAME);
  return c?.value || null;
}

/**
 * Resolve the calling customer from the cookie. Throws 401 if unauthenticated.
 */
export async function requireCustomer(): Promise<{
  token: string;
  customer: AuthCustomer;
}> {
  const token = await getAuthToken();
  if (!token) throw unauthorized();
  type Resp = { customer: AuthCustomer | null };
  const data = await storefrontFetch<Resp>(CUSTOMER_QUERY, {
    customerAccessToken: token,
  });
  if (!data.customer) throw unauthorized("Session expired");
  return { token, customer: data.customer };
}

/**
 * Cron / internal-only authorization. Compares the bearer token against
 * the CRON_SECRET in constant time.
 */
export function requireCronAuth(req: Request): void {
  const header = req.headers.get("authorization") || "";
  const expected = `Bearer ${process.env.CRON_SECRET || ""}`;
  if (
    header.length !== expected.length ||
    !timingSafeEqual(header, expected)
  ) {
    throw unauthorized("Invalid cron credentials");
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}
