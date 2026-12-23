import type { MiraVerdict } from './prompts';

export const HISTORY_KEY = 'mira_history_v1';
export const MAX_HISTORY = 6;

export interface FittingRecord {
  id: string;
  /** ISO timestamp. */
  at: string;
  garmentId: string;
  garmentLabel: string;
  fitId: string;
  fitLabel: string;
  verdict: MiraVerdict;
  /** Thumbnail of the shopper's own photo. */
  beforeThumb: string;
  /** Thumbnail of the try-on result. */
  afterThumb: string;
  /** True when the entry is only a trial note (no picture). */
  trial?: boolean;
}

/** Keep the newest entries, at most MAX_HISTORY, newest first. */
export function trimHistory(list: FittingRecord[], max = MAX_HISTORY): FittingRecord[] {
  return [...list]
    .filter((item) => item && typeof item.id === 'string' && typeof item.at === 'string')
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, Math.max(0, max));
}

export function addToHistory(list: FittingRecord[], record: FittingRecord, max = MAX_HISTORY): FittingRecord[] {
  return trimHistory([record, ...list.filter((item) => item.id !== record.id)], max);
}

function isRecord(value: unknown): value is FittingRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.at !== 'string') return false;
  if (typeof r.garmentId !== 'string' || typeof r.fitId !== 'string') return false;
  if (typeof r.afterThumb !== 'string' || typeof r.beforeThumb !== 'string') return false;
  const v = r.verdict as Record<string, unknown> | null;
  if (!v || typeof v.headline !== 'string' || typeof v.verdict !== 'string' || typeof v.tip !== 'string') return false;
  return typeof v.fitScore === 'number';
}

/** Read saved fittings, dropping anything malformed. */
export function parseHistory(raw: string | null): FittingRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return trimHistory(parsed.filter(isRecord));
  } catch {
    return [];
  }
}

export function loadHistory(): FittingRecord[] {
  try {
    return parseHistory(window.localStorage.getItem(HISTORY_KEY));
  } catch {
    return [];
  }
}

export function saveHistory(list: FittingRecord[]): void {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(trimHistory(list)));
  } catch {
    // Storage may be full or blocked; the fitting still works for this visit.
  }
}

export function clearHistory(): void {
  try {
    window.localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Nothing else to do.
  }
}
