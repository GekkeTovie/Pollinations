import { ASSIGNMENTS } from '../data/assignments';
import { RATINGS, type Rating, type WeeklyReview } from './review';
import { createInitialState, type Entry, type EntryStatus, type OfficePhase, type OfficeState } from './office';

const STATE_KEY = 'prompt_office_state_v1';
const DRAFT_PREFIX = 'prompt_office_draft_v1';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isEntryStatus(value: unknown): value is EntryStatus {
  return value === 'pending' || value === 'revise' || value === 'accepted' || value === 'closed';
}

function isPhase(value: unknown): value is OfficePhase {
  return value === 'desk' || value === 'week-done' || value === 'review-done';
}

function readWeekly(value: unknown): WeeklyReview | null {
  if (!value || typeof value !== 'object') return null;
  const w = value as Record<string, unknown>;
  if (typeof w.headline !== 'string' || typeof w.summary !== 'string' || typeof w.quote !== 'string' || typeof w.closing !== 'string') return null;
  if (typeof w.rating !== 'string' || !RATINGS.includes(w.rating as Rating)) return null;
  if (typeof w.promoted !== 'boolean') return null;
  return { headline: w.headline, summary: w.summary, quote: w.quote, rating: w.rating as Rating, promoted: w.promoted, closing: w.closing };
}

function readEntry(value: unknown, index: number): Entry | null {
  if (!value || typeof value !== 'object') return null;
  const e = value as Record<string, unknown>;
  const fallback = ASSIGNMENTS[index];
  if (!fallback) return null;
  if (!isEntryStatus(e.status)) return null;
  if (typeof e.deliverable !== 'string') return null;
  const revisions = typeof e.revisions === 'number' && Number.isFinite(e.revisions) ? Math.min(2, Math.max(0, Math.floor(e.revisions))) : 0;
  const score = typeof e.score === 'number' && Number.isFinite(e.score) ? Math.min(10, Math.max(0, Math.round(e.score))) : null;
  const review = typeof e.review === 'string' ? e.review : null;
  const remark = typeof e.remark === 'string' ? e.remark : null;
  const hint = typeof e.hint === 'string' && e.hint.trim() ? e.hint : null;
  const points = typeof e.points === 'number' && Number.isFinite(e.points) ? Math.max(0, Math.floor(e.points)) : 0;
  return { assignmentId: fallback.id, deliverable: e.deliverable, revisions, status: e.status, score, review, remark, hint, points };
}

/** Load and validate saved office state. Corrupt or foreign state falls back to a fresh week. */
export function loadState(): OfficeState {
  const store = storage();
  if (!store) return createInitialState();
  try {
    const raw = store.getItem(STATE_KEY);
    if (!raw) return createInitialState();
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (!data || data.version !== 1) return createInitialState();
    if (!Array.isArray(data.entries) || data.entries.length !== ASSIGNMENTS.length) return createInitialState();
    const entries = data.entries.map((item, index) => readEntry(item, index));
    if (entries.some((entry) => entry === null)) return createInitialState();
    const cleanEntries = entries as Entry[];
    const phaseValid = isPhase(data.phase);
    const phase: OfficePhase = phaseValid ? (data.phase as OfficePhase) : 'desk';
    const weekly = phase === 'review-done' ? readWeekly(data.weekly) : null;
    const currentIndexRaw = typeof data.currentIndex === 'number' ? Math.floor(data.currentIndex) : 0;
    const currentIndex = Math.min(Math.max(currentIndexRaw, 0), ASSIGNMENTS.length);
    const clarified = Array.isArray(data.clarified) ? data.clarified.filter((id): id is string => typeof id === 'string' && ASSIGNMENTS.some((a) => a.id === id)) : [];
    return {
      version: 1,
      clockedIn: data.clockedIn === true,
      currentIndex,
      entries: cleanEntries,
      clarified,
      phase: phase === 'review-done' && !weekly ? 'week-done' : phase,
      weekly,
    };
  } catch {
    return createInitialState();
  }
}

export function saveState(state: OfficeState): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the page state still works for this visit.
  }
}

export function draftKey(assignmentId: string, attempt: number): string {
  return `${DRAFT_PREFIX}:${assignmentId}:${attempt}`;
}

export function loadDraft(assignmentId: string, attempt: number): string {
  const store = storage();
  if (!store) return '';
  try {
    return store.getItem(draftKey(assignmentId, attempt)) ?? '';
  } catch {
    return '';
  }
}

export function saveDraftFor(assignmentId: string, attempt: number, text: string): void {
  const store = storage();
  if (!store) return;
  try {
    if (text) store.setItem(draftKey(assignmentId, attempt), text);
    else store.removeItem(draftKey(assignmentId, attempt));
  } catch {
    // A lost draft is not fatal; the clerk can retype.
  }
}
