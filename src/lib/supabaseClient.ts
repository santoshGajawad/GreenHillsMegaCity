/// <reference types="vite/client" />
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
let clientPromise: Promise<import('@supabase/supabase-js').SupabaseClient> | null = null;

// The app manages refresh tokens in cloud.ts. Load the SDK only when a member
// signs in, and avoid storing a second session copy.
export async function getSupabaseClient() {
  if (!supabaseUrl || !supabaseKey) return null;
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }));
  return clientPromise;
}
