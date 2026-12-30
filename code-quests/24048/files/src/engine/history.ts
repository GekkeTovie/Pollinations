import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate';
import { stateSchema } from './schemas';
import { emptyState, type TownState } from './types';
import { MAX_EDITIONS } from './simulate';

export const STORAGE_KEY = 'sikkel-town-v1';
export const HASH_KEY = 's';
export const MAX_SHARE_EDITIONS = MAX_EDITIONS;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Trim to the shared ledger limit, then compress the full state into a URL-safe token. */
export function encodeState(state: TownState): string {
  const trimmed: TownState = {
    ...state,
    editions: state.editions.slice(-MAX_SHARE_EDITIONS),
  };
  const json = JSON.stringify(trimmed);
  const zipped = zlibSync(strToU8(json), { level: 9 });
  return toBase64Url(zipped);
}

export function decodeState(token: string): TownState | null {
  if (!token || token.length > 200_000) return null;
  try {
    const json = strFromU8(unzlibSync(fromBase64Url(token)));
    const parsed = stateSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readShareToken(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  return params.get(HASH_KEY);
}

export function shareUrlFor(state: TownState, origin: string, pathname: string): string {
  const token = encodeState(state);
  return `${origin}${pathname}#${HASH_KEY}=${token}`;
}

export function loadStoredState(): TownState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = stateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveStoredState(state: TownState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearStoredState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable in private windows; the in-memory town still works.
  }
}

export interface InitialTown {
  state: TownState;
  source: 'shared' | 'saved' | 'fresh';
  notice: string | null;
  /** The town from the share link, waiting for the visitor to choose. Null when there is no valid share link. */
  pendingShare: TownState | null;
  /** The town already saved in this browser, if any. */
  saved: TownState | null;
}

export function loadInitialTown(): InitialTown {
  if (typeof window === 'undefined') {
    return { state: emptyState(), source: 'fresh', notice: null, pendingShare: null, saved: null };
  }
  const saved = loadStoredState();
  const token = readShareToken(window.location.hash);
  if (token) {
    const shared = decodeState(token);
    if (shared) {
      // Show the shared town but save nothing yet: the visitor chooses first.
      return {
        state: shared,
        source: 'shared',
        notice: null,
        pendingShare: shared,
        saved,
      };
    }
    const fallback = saved ?? emptyState();
    return {
      state: fallback,
      source: fallback.editions.length > 0 ? 'saved' : 'fresh',
      notice: "That share link was damaged, so Sikkel opened this browser's own copy instead.",
      pendingShare: null,
      saved,
    };
  }
  if (saved) return { state: saved, source: 'saved', notice: null, pendingShare: null, saved };
  return { state: emptyState(), source: 'fresh', notice: null, pendingShare: null, saved: null };
}

export function inviteText(state: TownState, url: string): string {
  if (state.day === 0) {
    return `I found a small polder town called Sikkel aan de Vaart. You write one rule; eight neighbours show you what happens. Try it: ${url}`;
  }
  const latest = state.editions[state.editions.length - 1];
  const headline = latest ? ` The latest front page: “${latest.paper.headline}”.` : '';
  return `I have been writing rules for Sikkel aan de Vaart, a made-up polder town. It is on day ${state.day}.${headline} Read the paper and write the next rule: ${url}`;
}
