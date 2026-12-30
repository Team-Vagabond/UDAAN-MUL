import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

// Created on first use, so importing this file never needs a database key.
function lazy(make: () => SupabaseClient): SupabaseClient {
  let client: SupabaseClient | null = null;
  return new Proxy({} as SupabaseClient, {
    get(_target, prop) {
      client ??= make();
      const value = Reflect.get(client, prop);
      return typeof value === 'function' ? value.bind(client) : value;
    },
  });
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };

// Service-role client — server only. Bypasses RLS.
export const admin = lazy(() => createClient(env.supabaseUrl, env.supabaseServiceKey, options));

// Anon client for read-only browser-safe access (not currently used client-side,
// all reads are proxied through API routes for a single source of truth).
export const anon = lazy(() => createClient(env.supabaseUrl, env.supabaseAnonKey, options));
