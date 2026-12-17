/// <reference types="vite/client" />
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
    typeof session.refresh_token === 'string' && session.refresh_token.length > 0 &&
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
  // GoTrue's password grant normally returns a flat session object. Accept the
  // SDK-style { session, user } envelope too, in case a proxy/wrapper supplied it.
  const authSession = data?.session && typeof data.session === 'object' ? data.session : data;
  const authUser = data?.user ?? authSession?.user;
  const now = Math.floor(Date.now() / 1000);
  const suppliedExpiresAt = Number(authSession?.expires_at ?? data?.expires_at);
  const expiresIn = Number(authSession?.expires_in ?? data?.expires_in);
  const expiresAt = Number.isFinite(suppliedExpiresAt) && suppliedExpiresAt > now
    ? suppliedExpiresAt
    : now + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600);
  const sessionCandidate: unknown = {
    access_token: authSession?.access_token ?? data?.access_token,
    refresh_token: authSession?.refresh_token ?? data?.refresh_token,
    expires_at: expiresAt,
    user: { id: authUser?.id, email: typeof authUser?.email === 'string' ? authUser.email : undefined },
  };
  if (!isValidSession(sessionCandidate)) {
    const fields = sessionCandidate as Record<string, any>;
    const user = fields.user as Record<string, unknown> | undefined;
    const missing = [
      !(typeof fields.access_token === 'string' && fields.access_token.length > 20) && 'access token',
      !(typeof fields.refresh_token === 'string' && fields.refresh_token.length > 0) && 'refresh token',
      !(typeof user?.id === 'string' && user.id.length > 0) && 'user ID',
    ].filter(Boolean);
    // Log only shape metadata; authentication tokens and account details are sensitive.
    console.error('Supabase password grant returned an incomplete session', {
      responseFields: data && typeof data === 'object' ? Object.keys(data) : [],
      sessionFields: authSession && typeof authSession === 'object' ? Object.keys(authSession) : [],
      hasAccessToken: typeof fields.access_token === 'string' && fields.access_token.length > 20,
      hasRefreshToken: typeof fields.refresh_token === 'string' && fields.refresh_token.length > 0,
      hasUserId: typeof user?.id === 'string' && user.id.length > 0,
    });
    throw new Error(`AUTH_SESSION_FIELDS_MISSING:${missing.join(', ') || 'unknown fields'}`);
  }
  return sessionCandidate;
}

function describeSignInFailure(error: unknown): string {
  const failure = error as { name?: string; message?: string; status?: number; code?: string };
  const message = (failure?.message || '').toLowerCase();
  const code = (failure?.code || '').toLowerCase();
  const status = failure?.status;

  if (failure?.message?.startsWith('AUTH_SESSION_FIELDS_MISSING:')) {
    const missing = failure.message.slice('AUTH_SESSION_FIELDS_MISSING:'.length);
    return `Supabase accepted the sign-in request, but its response is missing ${missing}. Ask the administrator to check the Auth response and project settings.`;
  }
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
  try {
    // Use Supabase's documented password grant response directly. The auth SDK
    // was rejecting successful token responses before the app could normalize
    // them into its tab-scoped session format.
    return toSession(await authRequest('token?grant_type=password', { email, password }));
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
  if (response.status === 204) return null as T;
  const responseBody = await response.text();
  if (!responseBody.trim()) return null as T;
  try {
    return JSON.parse(responseBody) as T;
  } catch {
    throw new Error('The shared ledger returned an unreadable response. No import confirmation was received; reload the page and check the expense list before retrying.');
  }
}

// Public guest mode is intentionally limited to report data. The matching
// Supabase migration grants anon column-level SELECT only for these fields.
export async function guestRead<T>(resource: 'expenses' | 'society_config'): Promise<T> {
  if (!cloudConfigured || !supabaseUrl || !supabasePublishableKey) {
    throw new Error(supabaseConfigError || 'Public guest access is not configured.');
  }
  const query = resource === 'expenses'
    ? 'expenses?select=id,transaction_date,accounting_month,paid_by_block,vendor,category,amount_paise&order=transaction_date.desc'
    : 'society_config?select=id,block_a_flats,block_b_flats,block_c_flats&id=eq.true&limit=1';
  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/rest/v1/${query}`, {
      method: 'GET',
      headers: { apikey: supabasePublishableKey, Accept: 'application/json' },
      credentials: 'omit', redirect: 'error', cache: 'no-store',
    });
  } catch {
    throw new Error('Could not connect to the public report. Check your connection and try again.');
  }
  if (!response.ok) {
    throw new Error(response.status === 401 || response.status === 403
      ? 'Public guest reports are not enabled yet. Ask the administrator to apply the public guest-read migration.'
      : 'The public report could not be loaded. Please try again later.');
  }
  const body = await response.text();
  if (!body.trim()) return [] as T;
  try { return JSON.parse(body) as T; }
  catch { throw new Error('The public report returned an unreadable response. Please try again later.'); }
}

export type MemberRole = 'admin' | 'treasurer' | 'member';
