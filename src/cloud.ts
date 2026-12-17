/// <reference types="vite/client" />
import { getSupabaseClient } from './lib/supabaseClient';

export type CloudSession = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  user: { id: string; email?: string };
};

const baseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const cloudMode = import.meta.env.VITE_APP_MODE === 'cloud';
export const cloudConfigured = cloudMode && Boolean(baseUrl && publishableKey);
const SESSION_KEY = 'green-hills-cloud-session-v1';

export function readSession(): CloudSession | null {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as CloudSession | null;
    return session?.access_token && session.refresh_token && session.user?.id ? session : null;
  } catch { return null; }
}

export function saveSession(session: CloudSession | null) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

async function authRequest(path: string, body: unknown) {
  const response = await fetch(`${baseUrl}/auth/v1/${path}`, {
    method: 'POST', headers: { apikey: publishableKey!, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || 'Authentication request failed.');
  return data;
}

function toSession(data: any): CloudSession {
  if (!data.access_token || !data.refresh_token || !data.user?.id) throw new Error('The sign-in response was incomplete.');
  return { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600), user: data.user };
}

export async function signIn(email: string, password: string) {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error('Supabase URL and publishable key are not configured.');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  if (!data.session || !data.user) throw new Error('The sign-in response was incomplete.');
  return {
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
    expires_at: data.session.expires_at || Math.floor(Date.now() / 1000) + data.session.expires_in,
    user: { id: data.user.id, email: data.user.email },
  } satisfies CloudSession;
}

export async function refreshSession(session: CloudSession) {
  if (session.expires_at > Math.floor(Date.now() / 1000) + 90) return session;
  return toSession(await authRequest('token?grant_type=refresh_token', { refresh_token: session.refresh_token }));
}

export async function api<T>(path: string, session: CloudSession, options: RequestInit = {}): Promise<T> {
  const current = await refreshSession(readSession() || session);
  if (current !== session) saveSession(current);
  const headers = new Headers(options.headers);
  headers.set('apikey', publishableKey!);
  headers.set('Authorization', `Bearer ${current.access_token}`);
  if (options.body) headers.set('Content-Type', 'application/json');
  headers.set('Accept', 'application/json');
  const response = await fetch(`${baseUrl}/rest/v1/${path}`, { ...options, headers });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    if (response.status === 401) saveSession(null);
    throw new Error(detail.message || detail.error || `Cloud request failed (${response.status}).`);
  }
  return (response.status === 204 ? null : response.json()) as Promise<T>;
}

export type MemberRole = 'admin' | 'treasurer' | 'member';
