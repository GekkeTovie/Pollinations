import type { ArchiveEntry, SittingState } from './types';

/** Minimal Storage shape so tests can pass a Map-backed fake. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PANEL_PREFIX = 'rarity_panel_v1';
const SITTING_PREFIX = 'rarity_sitting_v1';
const ARCHIVE_KEY = 'rarity_archive_v1';
const MAX_ARCHIVE = 30;

export function browserStore(): KeyValueStore | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readJson<T>(store: KeyValueStore | null, key: string): T | null {
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(store: KeyValueStore | null, key: string, value: unknown): void {
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    // A full or blocked localStorage must never break the sitting.
  }
}

export function panelKey(dateKey: string, questionId: string): string {
  return `${PANEL_PREFIX}:${dateKey}:${questionId}`;
}

export function loadPanel(store: KeyValueStore | null, dateKey: string, questionId: string): string[] | null {
  const value = readJson<unknown>(store, panelKey(dateKey, questionId));
  if (!Array.isArray(value)) return null;
  const answers = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  return answers.length === 24 ? answers : null;
}

export function savePanel(store: KeyValueStore | null, dateKey: string, questionId: string, answers: string[]): void {
  if (answers.length !== 24) return;
  writeJson(store, panelKey(dateKey, questionId), answers.slice(0, 24));
}

export function sittingKey(dateKey: string): string {
  return `${SITTING_PREFIX}:${dateKey}`;
}

export function loadSitting(store: KeyValueStore | null, dateKey: string): SittingState | null {
  const value = readJson<SittingState>(store, sittingKey(dateKey));
  if (!value || typeof value !== 'object') return null;
  if (value.dateKey !== dateKey || typeof value.sittingId !== 'string' || !Array.isArray(value.records)) return null;
  return value;
}

export function saveSitting(store: KeyValueStore | null, state: SittingState): void {
  writeJson(store, sittingKey(state.dateKey), state);
}

export function clearSitting(store: KeyValueStore | null, dateKey: string): void {
  if (!store) return;
  try {
    store.removeItem(sittingKey(dateKey));
  } catch {
    // ignore
  }
}

export function archiveKey(): string {
  return ARCHIVE_KEY;
}

export function loadArchive(store: KeyValueStore | null): ArchiveEntry[] {
  const value = readJson<unknown>(store, ARCHIVE_KEY);
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is ArchiveEntry => Boolean(item && typeof item === 'object' && typeof (item as ArchiveEntry).dateKey === 'string' && typeof (item as ArchiveEntry).total === 'number'))
    .filter((item) => !item.specimen)
    .sort((a, b) => (a.dateKey < b.dateKey ? 1 : -1))
    .slice(0, MAX_ARCHIVE);
}

/** Save (or replace) one night in the archive, newest first, keeping the last 30 nights. */
export function saveArchiveEntry(store: KeyValueStore | null, entry: ArchiveEntry): ArchiveEntry[] {
  if (entry.specimen) return loadArchive(store);
  const others = loadArchive(store).filter((item) => item.dateKey !== entry.dateKey);
  const next = [entry, ...others]
    .sort((a, b) => (a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : b.completedAt - a.completedAt))
    .slice(0, MAX_ARCHIVE);
  writeJson(store, ARCHIVE_KEY, next);
  return next;
}

/** Simple in-memory store used by unit tests. */
export function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}
