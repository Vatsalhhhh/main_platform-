/**
 * Centralized environment variable access.
 *
 * All process.env reads happen here so we fail fast at boot if a critical
 * variable is missing, instead of at request time deep inside business logic.
 *
 * Never log the values of these variables.
 */

type EnvShape = {
  // Shopify Storefront API (public-ish — used for customer-facing storefront)
  SHOPIFY_STORE_DOMAIN: string;
  SHOPIFY_STOREFRONT_API_TOKEN: string;
  SHOPIFY_STOREFRONT_API_VERSION: string;

  // Shopify Admin API (server-only — never expose to the client)
  SHOPIFY_ADMIN_API_TOKEN: string;
  SHOPIFY_ADMIN_API_VERSION: string;

  // Supabase
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  SUPABASE_ANON_KEY: string;

  // Cron / internal
  CRON_SECRET: string;

  // Optional — feature flags / misc
  NODE_ENV: "development" | "test" | "production";
  APP_BASE_URL: string;
};

function required(name: keyof EnvShape, value: string | undefined): string {
  if (!value || value.trim() === "") {
    // In dev we surface the missing-var so engineers see it.
    // In prod we throw so the process won't accept traffic in a broken state.
    const msg = `[env] Missing required environment variable: ${String(name)}`;
    if (process.env.NODE_ENV === "production") {
      throw new Error(msg);
    }
    // eslint-disable-next-line no-console
    console.warn(msg);
    return "";
  }
  return value;
}

export const env: EnvShape = {
  SHOPIFY_STORE_DOMAIN: required(
    "SHOPIFY_STORE_DOMAIN",
    process.env.SHOPIFY_STORE_DOMAIN,
  ),
  SHOPIFY_STOREFRONT_API_TOKEN: required(
    "SHOPIFY_STOREFRONT_API_TOKEN",
    process.env.SHOPIFY_STOREFRONT_API_TOKEN,
  ),
  SHOPIFY_STOREFRONT_API_VERSION:
    process.env.SHOPIFY_STOREFRONT_API_VERSION || "2024-10",

  SHOPIFY_ADMIN_API_TOKEN: required(
    "SHOPIFY_ADMIN_API_TOKEN",
    process.env.SHOPIFY_ADMIN_API_TOKEN,
  ),
  SHOPIFY_ADMIN_API_VERSION:
    process.env.SHOPIFY_ADMIN_API_VERSION || "2024-10",

  SUPABASE_URL: required("SUPABASE_URL", process.env.SUPABASE_URL),
  SUPABASE_SERVICE_ROLE_KEY: required(
    "SUPABASE_SERVICE_ROLE_KEY",
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  ),
  SUPABASE_ANON_KEY: required(
    "SUPABASE_ANON_KEY",
    process.env.SUPABASE_ANON_KEY,
  ),

  CRON_SECRET: required("CRON_SECRET", process.env.CRON_SECRET),

  NODE_ENV:
    (process.env.NODE_ENV as EnvShape["NODE_ENV"]) || "development",
  APP_BASE_URL: process.env.APP_BASE_URL || "http://localhost:3000",
};
