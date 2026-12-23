import { validateScript, type DrawingScript, type PainterId } from './script';

export const WALL_KEY = 'slowbrush_wall_v1';
export const WALL_LIMIT = 6;

export interface WallEntry {
  id: string;
  title: string;
  painter: PainterId;
  prompt: string;
  seed: number;
  createdAt: number;
  script: DrawingScript;
}

export interface WallStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStorage(): WallStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Read the studio wall. Invalid or old entries are dropped silently. */
export function loadWall(storage: WallStorage | null = browserStorage()): WallEntry[] {
  if (!storage) return [];
  let raw: unknown;
  try {
    const text = storage.getItem(WALL_KEY);
    if (!text) return [];
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const out: WallEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const painter = r.painter === 'vera' || r.painter === 'pip' || r.painter === 'moss' ? (r.painter as PainterId) : null;
    if (!painter) continue;
    const checked = validateScript(r.script, painter);
    if (!checked.ok || !checked.script) continue;
    out.push({
      id: typeof r.id === 'string' ? r.id.slice(0, 60) : `entry-${out.length}`,
      title: typeof r.title === 'string' ? r.title.slice(0, 70) : checked.script.title,
      painter,
      prompt: typeof r.prompt === 'string' ? r.prompt.slice(0, 200) : '',
      seed: typeof r.seed === 'number' && Number.isFinite(r.seed) ? Math.trunc(r.seed) : 1,
      createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0,
      script: checked.script,
    });
  }
  return out.slice(0, WALL_LIMIT);
}

/** Add one finished painting to the wall. Newest first, at most six, one entry per seed + title + painter. */
export function addToWall(entries: WallEntry[], entry: WallEntry, limit = WALL_LIMIT): WallEntry[] {
  const keyOf = (e: WallEntry) => `${e.painter}|${e.title}|${e.seed}`;
  const rest = entries.filter((e) => keyOf(e) !== keyOf(entry) && e.id !== entry.id);
  return [entry, ...rest].slice(0, limit);
}

export function saveWall(entries: WallEntry[], storage: WallStorage | null = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(WALL_KEY, JSON.stringify(entries.slice(0, WALL_LIMIT)));
    return true;
  } catch {
    return false;
  }
}

export function makeWallId(now: number, seed: number): string {
  return `w-${now.toString(36)}-${Math.abs(seed).toString(36)}-${Math.floor(Math.random() * 46656).toString(36)}`;
}
