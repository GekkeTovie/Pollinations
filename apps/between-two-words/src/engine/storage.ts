import type { DayProgress } from './game';
import type { Stats } from './stats';

export const DAY_KEY = 'btw_day_v1';
export const STATS_KEY = 'btw_stats_v1';

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readJson<T>(key: string): T | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): void {
  const s = store();
  if (!s) return;
  try {
    s.setItem(key, JSON.stringify(value));
  } catch {
    // A full or blocked storage must not stop the game.
  }
}

export function loadDay(dateKey: string): DayProgress | null {
  const saved = readJson<DayProgress>(DAY_KEY);
  if (!saved || typeof saved !== 'object') return null;
  if (saved.dateKey !== dateKey) return null;
  if (!Array.isArray(saved.bridges) || !saved.buried || !Array.isArray(saved.buried.guesses)) return null;
  return saved;
}

export function saveDay(progress: DayProgress): void {
  writeJson(DAY_KEY, progress);
}

export function loadStats(): Stats | null {
  const saved = readJson<Stats>(STATS_KEY);
  if (!saved || typeof saved !== 'object' || typeof saved.played !== 'number') return null;
  if (!Array.isArray(saved.recentDates)) return { ...saved, recentDates: [] };
  return saved;
}

export function saveStats(stats: Stats): void {
  writeJson(STATS_KEY, stats);
}
