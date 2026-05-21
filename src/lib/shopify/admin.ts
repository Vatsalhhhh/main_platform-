/**
 * Shopify Admin API client.
 *
 * SERVER ONLY. Uses the Admin API access token, which has broad privileges
 * (inventory writes, fulfillment creation, order reads). This must never be
 * imported into client components or shipped to the browser.
 */

import { env } from "../env";
import { upstreamError } from "../errors";
import { logger } from "../logger";

type GqlResponse<T> = {
  data?: T;
  errors?: Array<{ message: string; extensions?: unknown }>;
};

const ENDPOINT = `https://${env.SHOPIFY_STORE_DOMAIN}/admin/api/${env.SHOPIFY_ADMIN_API_VERSION}/graphql.json`;

export async function adminFetch<T>(
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Shopify-Access-Token": env.SHOPIFY_ADMIN_API_TOKEN,
      },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
    });
  } catch (err) {
    logger.error("admin_network_error", {
      message: err instanceof Error ? err.message : String(err),
    });
    throw upstreamError("Admin API unreachable", err);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    logger.error("admin_http_error", {
      status: res.status,
      body: text.slice(0, 1000),
    });
    throw upstreamError("Admin API error", { status: res.status, text });
  }

  const json = (await res.json()) as GqlResponse<T>;
  if (json.errors && json.errors.length > 0) {
    logger.error("admin_graphql_error", { errors: json.errors });
    throw upstreamError("Admin API returned errors", json.errors);
  }
  if (!json.data) {
    throw upstreamError("Admin API returned no data");
  }
  return json.data;
}
