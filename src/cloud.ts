/// <reference types="vite/client" />
import { getSupabaseClient } from './lib/supabaseClient';
import { supabaseConfigError, supabaseConfigured, supabasePublishableKey, supabaseUrl } from './lib/supabaseConfig';

export type CloudSession = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  user: { id: string; email?: string };
};

export const cloudMode = import.meta.env.VITE_APP_MODE === 'cloud';
export const cloudConfigured = cloudMode && supabaseConfigured;
export const productionCloudMisconfigured = import.meta.env.PROD && !cloudMode;
export { supabaseConfigError };

const SESSION_KEY = 'green-hills-cloud-session-v1';
const AUTH_REQUIRED_EVENT = 'green-hills-auth-required';
let memorySession: CloudSession | null = null;
const refreshRequests = new Map<string, Promise<CloudSession>>();

function isValidSession(value: unknown): value is CloudSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as Partial<CloudSession>;
  return typeof session.access_token === 'string' && session.access_token.length > 20 &&
    typeof session.refresh_token === 'string' && session.refresh_token.length > 20 &&
    Number.isSafeInteger(session.expires_at) && Number(session.expires_at) > 0 &&
    typeof session.user?.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(session.user.id) &&
    (session.user.email === undefined || typeof session.user.email === 'string');
}

function clearLegacyPersistentSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* Storage may be unavailable. */ }
}

export function readSession(): CloudSession | null {
  clearLegacyPersistentSession();
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return memorySession;
    const session: unknown = JSON.parse(raw);
    if (isValidSession(session)) {
      memorySession = session;
      return session;
    }
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Fall back to this page's memory only if browser storage is disabled.
  }
  return memorySession;
}

export function saveSession(session: CloudSession | null) {
  memorySession = isValidSession(session) ? session : null;
  clearLegacyPersistentSession();
  try {
    if (memorySession) sessionStorage.setItem(SESSION_KEY, JSON.stringify(memorySession));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // The in-memory session remains usable until this page is closed.
  }
}

function expireSession() {
  saveSession(null);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
}

async function authRequest(path: string, body: unknown, accessToken?: string) {
  if (!supabaseUrl || !supabasePublishableKey || !supabaseConfigured) {
    throw new Error(supabaseConfigError || 'Supabase authentication is not configured.');
  }
  const headers = new Headers({ apikey: supabasePublishableKey, 'Content-Type': 'application/json' });
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const response = await fetch(`${supabaseUrl}/auth/v1/${path}`, {
    method: 'POST', headers, body: JSON.stringify(body), credentials: 'omit', redirect: 'error', cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.msg || data.message || data.error_description || 'Authentication request failed.') as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return data;
}

function toSession(data: any): CloudSession {
  const session = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
    user: { id: data.user?.id, email: data.user?.email },
  };
  if (!isValidSession(session)) throw new Error('The authentication response was incomplete. Please sign in again.');
  return session;
}

export async function signIn(email: string, password: string) {
  if (!cloudConfigured) throw new Error(supabaseConfigError || 'Shared sign-in is not configured.');
  try {
    const supabase = await getSupabaseClient();
    if (!supabase) throw new Error(supabaseConfigError || 'Shared sign-in is not configured.');
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const status = (error as typeof error & { status?: number }).status;
      if (status === 429) throw new Error('Too many sign-in attempts. Wait a while, then try again.');
      if (status === 400 || status === 401 || error.code === 'invalid_credentials') {
        throw new Error('Unable to sign in: email or password is incorrect, or this account has not been created by the society administrator.');
      }
      if (status && status >= 500) throw new Error('Could not reach Supabase sign-in. Check that the Supabase project is active.');
      throw new Error('Sign-in could not be completed. Check the hosted Supabase settings and try again.');
    }
    if (!data.session || !data.user) throw new Error('Unable to sign in. Please try again.');
    const session = {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at || Math.floor(Date.now() / 1000) + data.session.expires_in,
      user: { id: data.user.id, email: data.user.email },
    };
    if (!isValidSession(session)) throw new Error('The authentication response was incomplete. Please sign in again.');
    return session;
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith('Unable to sign in') || error.message.startsWith('Too many sign-in') || error.message.startsWith('Could not reach Supabase') || error.message.startsWith('Sign-in could not'))) throw error;
    const failure = error as { name?: string; message?: string; status?: number; code?: string };
    if (failure.status === 429) throw new Error('Too many sign-in attempts. Wait a while, then try again.');
    if (failure.status === 400 || failure.status === 401 || failure.code === 'invalid_credentials') {
      throw new Error('Email or password is incorrect, or this account has not been created by the society administrator.');
    }
    if (failure.name === 'TypeError' && /dynamically imported module|module script/i.test(failure.message || '')) {
      throw new Error('The sign-in module did not load. Refresh the page; if this continues, the latest deployment may still be updating.');
    }
    if (failure.name === 'AuthRetryableFetchError' || /failed to fetch|network|timed out/i.test(failure.message || '')) {
      throw new Error('Could not reach Supabase sign-in. Check that the Supabase project is active and that the hosted URL and publishable key are correct.');
    }
    throw new Error('Sign-in is temporarily unavailable. Please try again later.');
  }
}

export async function refreshSession(session: CloudSession, force = false): Promise<CloudSession> {
  if (!force && session.expires_at > Math.floor(Date.now() / 1000) + 90) return session;
  const inFlight = refreshRequests.get(session.refresh_token);
  if (inFlight) return inFlight;
  const request = authRequest('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
    .then(toSession)
    .catch(error => {
      const status = (error as { status?: number })?.status;
      if ([400, 401, 403].includes(status ?? 0)) expireSession();
      throw error;
    })
    .finally(() => refreshRequests.delete(session.refresh_token));
  refreshRequests.set(session.refresh_token, request);
  return request;
}

export async function revokeSession(session: CloudSession | null) {
  if (!session || !supabaseUrl || !supabasePublishableKey || !supabaseConfigured) return;
  try { await authRequest('logout', {}, session.access_token); }
  catch { /* Local sign-out always succeeds even if the network is offline. */ }
}

function friendlyApiError(status: number, detail: any) {
  if (status === 401) return 'Your sign-in session has expired. Please sign in again.';
  if (status === 403) return 'Your account does not have permission to perform this action.';
  if (status === 409) return 'This record changed elsewhere. Reload the page and try again.';
  if (status === 400 && typeof detail?.message === 'string' && /invalid|check constraint|required/i.test(detail.message)) {
    return 'The entry was rejected because one or more values are invalid. Check the date, block, amount, and text lengths.';
  }
  return 'The shared ledger could not complete that request. Please try again or contact the administrator.';
}

export async function api<T>(path: string, session: CloudSession, options: RequestInit = {}): Promise<T> {
  if (!cloudConfigured || !supabaseUrl || !supabasePublishableKey) throw new Error(supabaseConfigError || 'Shared data is not configured.');
  if (!/^[a-z_]+(?:\?.*)?$/.test(path)) throw new Error('The requested data operation is not allowed.');

  const stored = readSession();
  if (!stored || stored.user.id !== session.user.id) {
    expireSession();
    throw new Error('Your sign-in session is no longer available. Please sign in again.');
  }

  let current: CloudSession;
  try {
    current = await refreshSession(stored);
    if (readSession()?.user.id !== current.user.id) throw new Error('The session ended. Please sign in again.');
    if (current !== stored) saveSession(current);
  } catch {
    expireSession();
    throw new Error('Your sign-in session expired. Please sign in again.');
  }

  const headers = new Headers(options.headers);
  headers.set('apikey', supabasePublishableKey);
  headers.set('Authorization', `Bearer ${current.access_token}`);
  headers.set('Accept', 'application/json');
  if (options.body) headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      ...options, headers, credentials: 'omit', redirect: 'error', cache: 'no-store',
    });
  } catch {
    throw new Error('Could not connect to the shared ledger. Check your connection and try again.');
  }
  if (response.status === 401) {
    expireSession();
    throw new Error('Your sign-in session has expired. Please sign in again.');
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(friendlyApiError(response.status, detail));
  }
  return (response.status === 204 ? null : response.json()) as Promise<T>;
}

export type MemberRole = 'admin' | 'treasurer' | 'member';
