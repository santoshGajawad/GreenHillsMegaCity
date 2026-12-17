/// <reference types="vite/client" />

function normalizeSupabaseUrl(value: string | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value);
    const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    if (url.protocol !== 'https:' && !(import.meta.env.DEV && localHost && url.protocol === 'http:')) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function isPublishableSupabaseKey(value: string | undefined): boolean {
  if (!value) return false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(value)) return true;
  if (value.startsWith('sb_secret_')) return false;

  // Supabase's legacy anon key is a JWT whose role claim is `anon`.
  // Reject service-role JWTs so a privileged key cannot be bundled by mistake.
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '='));
    return JSON.parse(decoded).role === 'anon';
  } catch {
    return false;
  }
}

export const supabaseUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
export const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const supabaseConfigured = Boolean(supabaseUrl && isPublishableSupabaseKey(supabasePublishableKey));

export const supabaseConfigError = !supabaseUrl
  ? 'Set a valid HTTPS Supabase project URL in this deployment.'
  : !isPublishableSupabaseKey(supabasePublishableKey)
    ? 'Set a Supabase publishable key (or legacy anon key). Secret and service-role keys are not allowed in the browser.'
    : '';
