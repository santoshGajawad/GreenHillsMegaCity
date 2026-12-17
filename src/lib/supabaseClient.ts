/// <reference types="vite/client" />
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseConfigured, supabasePublishableKey, supabaseUrl } from './supabaseConfig';

let clientPromise: Promise<SupabaseClient> | null = null;

// Load the authentication SDK only when a member signs in. Session storage
// remains managed in cloud.ts so there is a single session copy.
export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  const url = supabaseUrl;
  const key = supabasePublishableKey;
  if (!supabaseConfigured || !url || !key) return null;
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }));
  return clientPromise;
}
