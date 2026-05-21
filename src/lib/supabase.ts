/**
 * Supabase client factory.
 *
 * We expose two clients:
 *
 *  - `supabaseAdmin()` uses the SERVICE_ROLE key and bypasses RLS. Use this
 *    ONLY inside server-only code paths (route handlers, server actions,
 *    cron jobs). Never import this into a client component.
 *
 *  - `supabaseAnon()` uses the anon key and respects RLS. Use it when you
 *    want database-side authorization to be enforced.
 *
 * The clients are singletons per-process to avoid leaking connections.
 */

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let adminClient: SupabaseClient | null = null;
let anonClient: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (!adminClient) {
    adminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { "x-app-context": "north-tap-server" } },
    });
  }
  return adminClient;
}

export function supabaseAnon(): SupabaseClient {
  if (!anonClient) {
    anonClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return anonClient;
}
