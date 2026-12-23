import type { Verdict } from './prompts';

export const DAILY_KEY = 'brambles_parlour_daily_v1';
export const LOG_KEY = 'brambles_parlour_log_v1';
export const MAX_LOG = 8;

export interface DailyProgress {
  dayKey: string;
  /** Index of the trial in progress, 0..4. */
  round: number;
  playerScores: Array<number | null>;
  verdicts: Array<Verdict | null>;
  entries: string[];
}

export interface LogEntry {
  kind: 'daily' | 'free';
  seed: string;
  dayKey: string;
  playerName: string;
  playerScores: number[];
  total: number;
  rank: number;
  finishedAt: string;
}

function defaultStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(store: Storage | null, key: string): T | null {
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function blankProgress(dayKey: string): DailyProgress {
  return { dayKey, round: 0, playerScores: [null, null, null, null, null], verdicts: [null, null, null, null, null], entries: ['', '', '', '', ''] };
}

/** Load today's saved progress. A saved day that is not today is ignored (the board is wiped for the new sitting). */
export function loadDailyProgress(dayKey: string, store: Storage | null = defaultStore()): DailyProgress {
  const saved = readJson<DailyProgress>(store, DAILY_KEY);
  const base = blankProgress(dayKey);
  if (!saved || saved.dayKey !== dayKey) return base;
  const round = typeof saved.round === 'number' && saved.round >= 0 && saved.round <= 5 ? Math.floor(saved.round) : 0;
  const playerScores = base.playerScores.map((_, i) => {
    const v = saved.playerScores?.[i];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  });
  const verdicts = base.verdicts.map((_, i) => {
    const v = saved.verdicts?.[i];
    return v && typeof v === 'object' && typeof v.score === 'number' && typeof v.why === 'string' ? v : null;
  });
  const entries = base.entries.map((_, i) => (typeof saved.entries?.[i] === 'string' ? saved.entries[i] : ''));
  return { dayKey, round, playerScores, verdicts, entries };
}

export function saveDailyProgress(progress: DailyProgress, store: Storage | null = defaultStore()): void {
  try {
    store?.setItem(DAILY_KEY, JSON.stringify(progress));
  } catch {
    // A full storage must never stop the game.
  }
}

export function clearDailyProgress(store: Storage | null = defaultStore()): void {
  try {
    store?.removeItem(DAILY_KEY);
  } catch {
    // Nothing to clear.
  }
}

export function loadLog(store: Storage | null = defaultStore()): LogEntry[] {
  const raw = readJson<unknown>(store, LOG_KEY);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is LogEntry => {
      if (!item || typeof item !== 'object') return false;
      const r = item as Record<string, unknown>;
      return (r.kind === 'daily' || r.kind === 'free') && typeof r.total === 'number' && Array.isArray(r.playerScores) && typeof r.finishedAt === 'string';
    })
    .slice(0, MAX_LOG);
}

/** Add a finished sitting to the visitors' book. Newest first, at most MAX_LOG entries. */
export function appendLog(entry: LogEntry, store: Storage | null = defaultStore()): LogEntry[] {
  const next = [entry, ...loadLog(store)].slice(0, MAX_LOG);
  try {
    store?.setItem(LOG_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors; the in-memory list still shows this sitting.
  }
  return next;
}

/** Remember an unfinished answer across the OAuth redirect (string draft slot from oauth.ts). */
export function parseDraft<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
