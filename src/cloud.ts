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
    Number.isFinite(session.expires_at) && Number(session.expires_at) > 0 &&
    typeof session.user?.id === 'string' && session.user.id.length > 0 &&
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
    user: { id: data.user?.id, email: typeof data.user?.email === 'string' ? data.user.email : undefined },
  };
  if (!isValidSession(session)) throw new Error('The authentication response was incomplete. Please sign in again.');
  return session;
}

function describeSignInFailure(error: unknown): string {
  const failure = error as { name?: string; message?: string; status?: number; code?: string };
  const message = (failure?.message || '').toLowerCase();
  const code = (failure?.code || '').toLowerCase();
  const status = failure?.status;

  if (failure?.name === 'AuthInvalidTokenResponseError' || message.includes('auth session or user missing') || message.includes('authentication response was incomplete')) {
    return 'Supabase did not return a complete sign-in session. Ask the administrator to verify Email/Password sign-in, confirm this account is active, and check the Supabase Auth logs and deployment project settings.';
  }
  if (status === 429) return 'Too many sign-in attempts. Wait a while, then try again.';
  if (code === 'invalid_api_key' || /invalid api key/.test(message)) {
    return 'Supabase rejected the website key. The administrator must check the hosting publishable key.';
  }
  if (status === 400 || status === 401 || code === 'invalid_credentials') {
    return 'Email or password is incorrect, or this account has not been created by the society administrator.';
  }
  if (failure?.name === 'TypeError' && /dynamically imported module|module script/i.test(message)) {
    return 'The sign-in module did not load. Hard-refresh this page and try again.';
  }
  if (status && status >= 500 || failure?.name === 'AuthRetryableFetchError' ||
      ['TypeError', 'AbortError', 'NetworkError'].includes(failure?.name || '') ||
      /failed to fetch|load failed|network|timed out|connection/i.test(message)) {
    return 'The browser could not complete the Supabase sign-in request. The Supabase endpoint is responding; check the account, password, and email confirmation.';
  }
  // Log only error metadata; never log an email, password, or token.
  console.error('Green Hills sign-in failure', { name: failure?.name || 'unknown', status: status || null, code: code || null });
  return `Sign-in could not be completed (AUTH-${status || failure?.name || 'UNKNOWN'}). Ask the administrator to check Supabase Auth and the browser console.`;
}

export async function signIn(email: string, password: string) {
  if (!cloudConfigured) throw new Error(supabaseConfigError || 'Shared sign-in is not configured.');
  let supabase;
  try {
    supabase = await getSupabaseClient();
  } catch (error) {
    throw new Error(describeSignInFailure(error));
  }
  if (!supabase) throw new Error(supabaseConfigError || 'Shared sign-in is not configured.');

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const authSession = data.session;
    const authUser = data.user || authSession?.user;
    if (!authSession || !authUser?.id) {
      console.error('Incomplete Supabase sign-in response', {
        hasSession: Boolean(authSession),
        hasUser: Boolean(authUser),
        responseFields: data && typeof data === 'object' ? Object.keys(data) : [],
        sessionFields: authSession && typeof authSession === 'object' ? Object.keys(authSession) : [],
      });
      throw new Error('The authentication response was incomplete.');
    }
    const now = Math.floor(Date.now() / 1000);
    const suppliedExpiresAt = Number(authSession.expires_at);
    const expiresIn = Number(authSession.expires_in);
    const expiresAt = Number.isFinite(suppliedExpiresAt) && suppliedExpiresAt > now
      ? suppliedExpiresAt
      : now + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600);
    const sessionCandidate: unknown = {
      access_token: authSession.access_token,
      refresh_token: authSession.refresh_token,
      expires_at: expiresAt,
      user: { id: authUser.id, email: typeof authUser.email === 'string' ? authUser.email : undefined },
    };
    if (!isValidSession(sessionCandidate)) {
      const fields = sessionCandidate as Record<string, any>;
      const candidateUser = fields.user as Record<string, unknown> | undefined;
      console.error('Supabase sign-in returned an invalid session shape', {
        hasAccessToken: typeof fields.access_token === 'string' && fields.access_token.length > 20,
        hasRefreshToken: typeof fields.refresh_token === 'string' && fields.refresh_token.length > 20,
        hasUserId: typeof candidateUser?.id === 'string' && candidateUser.id.length > 0,
        hasValidExpiry: Number.isFinite(fields.expires_at) && Number(fields.expires_at) > now,
      });
      throw new Error('The authentication response was incomplete.');
    }
    return sessionCandidate;
  } catch (error) {
    throw new Error(describeSignInFailure(error));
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
