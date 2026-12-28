/**
 * Tab-only lesson draft.
 *
 * The lesson you type is kept in sessionStorage so a sign-in round trip (or a
 * mistaken refresh) does not wipe your work. It is never sent anywhere, never
 * put in localStorage and is gone when the tab closes. No recordings are made.
 */
import {
  isLessonKind,
  MAX_ANSWER,
  MAX_CORRECTION,
  MAX_NOTES,
  MAX_TOPIC,
  TRIAL_LIMIT,
  type Attempt,
  type LessonKind,
  type Phase,
  type Verdict,
  type ZibExchange,
} from './lesson';

export const LESSON_KEY = 'tz_lesson_v1';

export interface LessonSnapshot {
  phase: Phase;
  topic: string;
  kind: LessonKind;
  notes: string;
  exchanges: ZibExchange[];
  attempts: Attempt[];
  correctionDraft: string;
  trialUsed: number;
}

const PHASES: Phase[] = ['setup', 'teach', 'try', 'card'];
const VERDICTS: Verdict[] = ['nailed', 'close', 'nope'];

function getStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function asString(value: unknown, max: number): string | null {
  return typeof value === 'string' ? value.slice(0, max) : null;
}

/** Validate and cap a parsed snapshot. Returns null when it cannot be trusted. */
export function sanitizeSnapshot(value: unknown): LessonSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.phase !== 'string' || !PHASES.includes(raw.phase as Phase)) return null;
  if (!isLessonKind(raw.kind)) return null;
  const topic = asString(raw.topic, MAX_TOPIC);
  const notes = asString(raw.notes, MAX_NOTES);
  const correctionDraft = asString(raw.correctionDraft, MAX_CORRECTION) ?? '';
  if (topic === null || notes === null) return null;
  if (!Array.isArray(raw.exchanges) || !Array.isArray(raw.attempts)) return null;
  if (raw.exchanges.length > 2 || raw.attempts.length > 2) return null;

  const exchanges: ZibExchange[] = [];
  for (const item of raw.exchanges) {
    if (!item || typeof item !== 'object') return null;
    const ex = item as Record<string, unknown>;
    const reaction = asString(ex.reaction, 400);
    if (reaction === null) return null;
    if (ex.question !== null && typeof ex.question !== 'string') return null;
    if (ex.answer !== null && typeof ex.answer !== 'string') return null;
    exchanges.push({
      reaction,
      question: ex.question === null ? null : (ex.question as string).slice(0, 300),
      answer: ex.answer === null ? null : (ex.answer as string).slice(0, MAX_ANSWER),
    });
  }

  const attempts: Attempt[] = [];
  for (const item of raw.attempts) {
    if (!item || typeof item !== 'object') return null;
    const at = item as Record<string, unknown>;
    const text = asString(at.text, 2000);
    const remember = asString(at.remember, 400);
    if (text === null || remember === null) return null;
    if (at.correction !== null && typeof at.correction !== 'string') return null;
    if (at.verdict !== null && (typeof at.verdict !== 'string' || !VERDICTS.includes(at.verdict as Verdict))) return null;
    attempts.push({
      text,
      remember,
      correction: at.correction === null ? null : (at.correction as string).slice(0, MAX_CORRECTION),
      verdict: at.verdict as Verdict | null,
    });
  }

  const trialRaw = typeof raw.trialUsed === 'number' && Number.isFinite(raw.trialUsed) ? Math.round(raw.trialUsed) : 0;
  const trialUsed = Math.min(TRIAL_LIMIT, Math.max(0, trialRaw));

  return {
    phase: raw.phase as Phase,
    topic,
    kind: raw.kind,
    notes,
    exchanges,
    attempts,
    correctionDraft,
    trialUsed,
  };
}

export function loadLessonSnapshot(): LessonSnapshot | null {
  const store = getStore();
  if (!store) return null;
  try {
    const raw = store.getItem(LESSON_KEY);
    if (!raw) return null;
    return sanitizeSnapshot(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveLessonSnapshot(snapshot: LessonSnapshot): void {
  const store = getStore();
  if (!store) return;
  try {
    store.setItem(LESSON_KEY, JSON.stringify(snapshot));
  } catch {
    // A full or blocked store is not fatal; the lesson stays in memory.
  }
}

export function clearLessonSnapshot(): void {
  const store = getStore();
  if (!store) return;
  try {
    store.removeItem(LESSON_KEY);
  } catch {
    // Nothing else to clear.
  }
}
