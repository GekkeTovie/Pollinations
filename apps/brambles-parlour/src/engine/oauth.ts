import { ENTER_BASE } from './api';

const AUTH_KEY = 'app_auth_v1';
const PENDING_KEY = 'app_oauth_pending_v1';
const DRAFT_KEY = 'app_draft_v1';
const EXPIRY_SKEW_MS = 30_000;

export interface AuthUser {
  name?: string;
  username?: string;
  picture?: string;
}

export interface AuthSession {
  token: string;
  expiresAt: number;
  user?: AuthUser;
}

interface PendingSignIn {
  verifier: string;
  state: string;
  redirectUri: string;
  clientId?: string;
  createdAt: number;
}

export interface SignInOutcome {
  auth?: AuthSession;
  error?: string;
}

function storage(kind: 'session' | 'local'): Storage | null {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(store: Storage | null, key: string): T | null {
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomToken(byteLength = 48): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/** Optional publishable App Key. Without it, sign-in still works and shows this site's hostname. */
export function getAppKey(): string | undefined {
  const raw = import.meta.env.VITE_POLLINATIONS_APP_KEY;
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  return value.startsWith('pk_') ? value : undefined;
}

/** The redirect URI must match the App Key allowlist exactly when an App Key is used. */
export function callbackUri(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

function cleanCallbackQuery(): void {
  const { pathname, hash } = window.location;
  window.history.replaceState(null, '', `${pathname}${hash}`);
}

/** What the parlour asks for on the consent screen. Text and vision answers live in the text category. */
export const SIGN_IN_SCOPE = 'profile usage';
export const SIGN_IN_MODELS = 'text';
export const SIGN_IN_BUDGET = '3';
export const SIGN_IN_EXPIRY = '7';

export interface AuthorizeUrlInput {
  redirectUri: string;
  state: string;
  codeChallenge: string;
  clientId?: string;
}

/** Pure builder for the Pollinations authorize URL. No secrets go in the URL. */
export function buildAuthorizeUrl({ redirectUri, state, codeChallenge, clientId }: AuthorizeUrlInput): string {
  const params = new URLSearchParams({
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SIGN_IN_SCOPE,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    models: SIGN_IN_MODELS,
    budget: SIGN_IN_BUDGET,
    expiry: SIGN_IN_EXPIRY,
  });
  if (clientId) params.set('client_id', clientId);
  return `${ENTER_BASE}/authorize?${params.toString()}`;
}

export async function beginSignIn(): Promise<void> {
  if (!window.crypto?.subtle) {
    throw new Error('This browser cannot start a secure sign-in. Open the site over HTTPS or on localhost.');
  }
  const verifier = randomToken(64);
  const state = randomToken(24);
  const redirectUri = callbackUri();
  const clientId = getAppKey();
  const pending: PendingSignIn = {
    verifier,
    state,
    redirectUri,
    clientId,
    createdAt: Date.now(),
  };
  const session = storage('session');
  if (!session) throw new Error('This browser is blocking session storage, which sign-in needs.');
  session.setItem(PENDING_KEY, JSON.stringify(pending));

  const url = buildAuthorizeUrl({
    redirectUri,
    state,
    codeChallenge: await pkceChallenge(verifier),
    clientId,
  });
  window.location.assign(url);
}

async function fetchUser(token: string): Promise<AuthUser | undefined> {
  try {
    const response = await fetch(`${ENTER_BASE}/api/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return undefined;
    const data = (await response.json()) as Record<string, unknown>;
    const name = typeof data.name === 'string' ? data.name : undefined;
    const username =
      typeof data.preferred_username === 'string' ? data.preferred_username : undefined;
    const picture = typeof data.picture === 'string' ? data.picture : undefined;
    return { name, username, picture };
  } catch {
    return undefined;
  }
}

/** Handle ?code=...&state=... on return from Pollinations. Returns null when there is no callback. */
export async function completeSignInFromUrl(): Promise<SignInOutcome | null> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const oauthError = params.get('error');
  const returnedState = params.get('state');
  if (!code && !oauthError) return null;

  const session = storage('session');
  const pending = readJson<PendingSignIn>(session, PENDING_KEY);
  session?.removeItem(PENDING_KEY);
  cleanCallbackQuery();

  if (!pending) {
    return {
      error: 'That sign-in link has expired or belongs to another tab. Sign in again; your work is still here.',
    };
  }
  if (Date.now() - pending.createdAt > 15 * 60_000) {
    return { error: 'That sign-in took too long. Try again; your work is still here.' };
  }
  if (returnedState !== pending.state) {
    return { error: 'The sign-in response did not match this tab. Try again; your work is still here.' };
  }
  if (oauthError) {
    return {
      error:
        oauthError === 'access_denied'
          ? 'Sign-in was cancelled. Your work is still here.'
          : 'Pollinations could not complete the sign-in. Try again.',
    };
  }
  if (!code) return { error: 'Pollinations did not return a sign-in code. Try again.' };

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: pending.redirectUri,
    code_verifier: pending.verifier,
  });
  if (pending.clientId) body.set('client_id', pending.clientId);

  let response: Response;
  try {
    response = await fetch(`${ENTER_BASE}/api/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch {
    return { error: 'Could not reach Pollinations to finish sign-in. Check your connection and try again.' };
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    // Use the status-based message below.
  }

  if (!response.ok) {
    const codeName = typeof payload.error === 'string' ? payload.error : '';
    if (codeName === 'invalid_grant') {
      return { error: 'That sign-in code has already been used or expired. Sign in again; your work is still here.' };
    }
    return { error: 'Pollinations could not finish sign-in. Try again; your work is still here.' };
  }

  const token = payload.access_token;
  if (typeof token !== 'string' || !token.startsWith('sk_')) {
    return { error: 'Pollinations returned an unexpected sign-in reply. Try again.' };
  }
  const expiresIn =
    typeof payload.expires_in === 'number' && Number.isFinite(payload.expires_in) && payload.expires_in > 0
      ? payload.expires_in
      : 3600;
  const user = await fetchUser(token);
  const auth: AuthSession = {
    token,
    expiresAt: Date.now() + expiresIn * 1000,
    user,
  };
  saveAuth(auth);
  return { auth };
}

export function saveAuth(auth: AuthSession): void {
  const session = storage('session');
  try {
    session?.setItem(AUTH_KEY, JSON.stringify(auth));
  } catch {
    // If session storage is full, the in-memory token still works for this page.
  }
}

export function getAuth(): AuthSession | null {
  const session = storage('session');
  const auth = readJson<AuthSession>(session, AUTH_KEY);
  if (!auth || typeof auth.token !== 'string' || !auth.token.startsWith('sk_')) return null;
  if (typeof auth.expiresAt !== 'number' || auth.expiresAt <= Date.now() + EXPIRY_SKEW_MS) {
    session?.removeItem(AUTH_KEY);
    return null;
  }
  return auth;
}

export function clearAuth(): void {
  try {
    storage('session')?.removeItem(AUTH_KEY);
  } catch {
    // Nothing else to clear.
  }
}

/** Keep the player's text across the OAuth redirect. The draft is not tied to money or identity. */
export function saveDraft(text: string): void {
  try {
    storage('session')?.setItem(DRAFT_KEY, text);
  } catch {
    // A lost draft is not fatal; the player can retype.
  }
}

export function loadDraft(): string | null {
  try {
    return storage('session')?.getItem(DRAFT_KEY) ?? null;
  } catch {
    return null;
  }
}

export function clearDraft(): void {
  try {
    storage('session')?.removeItem(DRAFT_KEY);
  } catch {
    // Nothing to clear.
  }
}
