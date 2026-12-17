import { readSession, refreshSession, saveSession, type CloudSession } from './cloud';
import { supabasePublishableKey, supabaseUrl } from './lib/supabaseConfig';

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
const BUCKET = 'expense-receipts';
const TYPES: Record<string, { mime: string; extension: string }> = {
  'application/pdf': { mime: 'application/pdf', extension: 'pdf' },
  'image/jpeg': { mime: 'image/jpeg', extension: 'jpg' },
  'image/png': { mime: 'image/png', extension: 'png' },
  'image/heic': { mime: 'image/heic', extension: 'heic' },
  'image/heif': { mime: 'image/heif', extension: 'heif' },
};

function receiptType(file: File) {
  const extension = file.name.toLowerCase().split('.').pop() || '';
  const byExtension = Object.values(TYPES).find(type => type.extension === extension || (extension === 'jpeg' && type.extension === 'jpg'));
  const normalizedMime = file.type.toLowerCase().split(';')[0].trim();
  const byMime = TYPES[normalizedMime];
  // Mobile browsers sometimes report an empty or generic MIME type for HEIC.
  // Use a recognized filename extension first, then fall back to the browser MIME.
  const type = byExtension || byMime;
  if (!type) {
    throw new Error('Choose a PDF, JPG, PNG, HEIC, or HEIF file.');
  }
  return type;
}

export function validateReceipt(file: File) {
  if (!file || file.size <= 0) throw new Error('The selected file is empty. Choose another file.');
  if (file.size > RECEIPT_MAX_BYTES) throw new Error('The file is larger than 10 MB. Choose a smaller image or PDF.');
  return receiptType(file);
}

async function activeSession(): Promise<CloudSession> {
  const stored = readSession();
  if (!stored || !supabaseUrl || !supabasePublishableKey) throw new Error('Your sign-in session is unavailable. Sign in again before uploading.');
  try {
    const current = await refreshSession(stored);
    if (current !== stored) saveSession(current);
    return current;
  } catch {
    throw new Error('Your sign-in session expired. Sign in again, then retry the upload.');
  }
}

function encodedPath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function uploadAttempt(file: File, path: string, mime: string, token: string, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${supabaseUrl}/storage/v1/object/${BUCKET}/${encodedPath(path)}`);
    xhr.timeout = 120_000;
    xhr.setRequestHeader('apikey', supabasePublishableKey);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', mime);
    xhr.setRequestHeader('x-upsert', 'true');
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.min(99, Math.round(event.loaded / event.total * 100))); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { onProgress(100); resolve(); return; }
      const retryable = xhr.status === 408 || xhr.status === 429 || xhr.status >= 500;
      let detail = '';
      try { detail = JSON.parse(xhr.responseText)?.message || JSON.parse(xhr.responseText)?.error || ''; } catch { /* use status text */ }
      if (xhr.status === 401) reject(new Error('Your sign-in session expired. Sign in again, then retry the upload.'));
      else if (xhr.status === 403) reject(new Error('Upload denied. Confirm your account is an active treasurer or administrator and that the receipt Storage migration is installed.'));
      else if (xhr.status === 413) reject(new Error('The file is larger than the Storage limit. Choose a smaller file (maximum 10 MB).'));
      else if (xhr.status === 400 || xhr.status === 415) reject(new Error(detail || 'Storage rejected this file type. Choose a PDF, JPG, PNG, HEIC, or HEIF and confirm the receipt migration is installed.'));
      else if (retryable) reject(Object.assign(new Error('Temporary upload service error. Retrying…'), { retryable: true }));
      else reject(new Error(detail || `Supabase Storage rejected the upload (HTTP ${xhr.status}). Check the file type and Storage policy.`));
    };
    xhr.onerror = () => reject(Object.assign(new Error('Network connection interrupted during upload.'), { retryable: true }));
    xhr.ontimeout = () => reject(Object.assign(new Error('The upload took too long. Check your connection and retry.'), { retryable: true }));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(file);
  });
}

export async function uploadReceipt(file: File, expenseId: string, onProgress: (percent: number) => void): Promise<string> {
  const type = validateReceipt(file);
  const session = await activeSession();
  const path = `${session.user.id}/${expenseId}/${crypto.randomUUID()}.${type.extension}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await uploadAttempt(file, path, type.mime, session.access_token, onProgress);
      return path;
    } catch (error) {
      const retryable = Boolean((error as { retryable?: boolean })?.retryable);
      if (!retryable || attempt === 2) {
        if (retryable) throw new Error('Upload failed after 3 attempts. Check your mobile data or Wi-Fi connection and try again.');
        throw error;
      }
      onProgress(0);
      await new Promise(resolve => window.setTimeout(resolve, 800 * (attempt + 1)));
      if (!navigator.onLine) throw new Error('You appear to be offline. Reconnect and retry the upload.');
    }
  }
  throw new Error('Upload could not be completed. Please try again.');
}

export async function signedReceiptUrl(path: string): Promise<string> {
  if (!/^[0-9a-f-]+\/[0-9a-f-]+\/[a-z0-9-]+\.(pdf|jpg|png|heic|heif)$/i.test(path)) throw new Error('This receipt link is invalid.');
  const session = await activeSession();
  const response = await fetch(`${supabaseUrl}/storage/v1/object/sign/${BUCKET}/${encodedPath(path)}`, {
    method: 'POST', credentials: 'omit', cache: 'no-store',
    headers: { apikey: supabasePublishableKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 60 }),
  });
  if (!response.ok) {
    if (response.status === 403) throw new Error('You do not have permission to view this receipt, or the Storage migration is not installed.');
    throw new Error(`Could not open receipt (HTTP ${response.status}). Check your connection and try again.`);
  }
  const result = await response.json();
  const signed = String(result.signedURL || '');
  return signed.startsWith('/object/') ? `${supabaseUrl}/storage/v1${signed}` : new URL(signed, `${supabaseUrl}/storage/v1/`).toString();
}

export async function deleteReceipt(path: string) {
  const session = await activeSession();
  const response = await fetch(`${supabaseUrl}/storage/v1/object/${BUCKET}/${encodedPath(path)}`, {
    method: 'DELETE', credentials: 'omit', cache: 'no-store',
    headers: { apikey: supabasePublishableKey, Authorization: `Bearer ${session.access_token}` },
  });
  if (!response.ok && response.status !== 404) throw new Error('The new receipt was uploaded, but could not be removed after the expense save failed. Ask an administrator to review private Storage files.');
}
