/**
 * Shopify Storefront API client.
 *
 * This client is meant for customer-facing operations: catalog reads, cart
 * mutations, customer auth. It uses the public Storefront API token.
 *
 * IMPORTANT: never send the Admin token through this client.
 */

import { env } from "../env";
import { upstreamError } from "../errors";
import { logger } from "../logger";

type GqlResponse<T> = {
  data?: T;
  errors?: Array<{ message: string; extensions?: unknown }>;
};

export type StorefrontRequestOpts = {
  /** Customer access token returned by `customerAccessTokenCreate`. */
  customerAccessToken?: string;
  /** Optional buyer IP forwarding for personalization/abuse signals. */
  buyerIp?: string;
};

const ENDPOINT = `https://${env.SHOPIFY_STORE_DOMAIN}/api/${env.SHOPIFY_STOREFRONT_API_VERSION}/graphql.json`;

export async function storefrontFetch<T>(
  query: string,
  variables: Record<string, unknown> = {},
  opts: StorefrontRequestOpts = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-Shopify-Storefront-Access-Token": env.SHOPIFY_STOREFRONT_API_TOKEN,
  };
  if (opts.buyerIp) headers["Shopify-Storefront-Buyer-IP"] = opts.buyerIp;

  // Customer-scoped queries take the customerAccessToken inside the GraphQL
  // variables (not headers). Callers pass it via variables already; we leave
  // the header out by design.

  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify({ query, variables }),
      // Storefront responses are not safely cacheable across customers.
      cache: "no-store",
    });
  } catch (err) {
    logger.error("storefront_network_error", {
      message: err instanceof Error ? err.message : String(err),
    });
    throw upstreamError("Storefront API unreachable", err);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    logger.error("storefront_http_error", {
      status: res.status,
      body: text.slice(0, 1000),
    });
    throw upstreamError("Storefront API error", { status: res.status, text });
  }

  const json = (await res.json()) as GqlResponse<T>;
  if (json.errors && json.errors.length > 0) {
    logger.error("storefront_graphql_error", { errors: json.errors });
    throw upstreamError("Storefront API returned errors", json.errors);
  }
  if (!json.data) {
    throw upstreamError("Storefront API returned no data");
  }
  return json.data;
}
