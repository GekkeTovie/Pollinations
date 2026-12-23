import rawDeck from '../../community/question-deck.json';
import type { Deck, Question, Sitting } from './types';

const MS_PER_DAY = 86_400_000;

/** The deck is imported straight from community/question-deck.json so the repo file is the single source. */
export const deck = rawDeck as unknown as Deck;

/** UTC date key like 2026-12-23. */
export function dateKeyUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Whole days since 1970-01-01 for a YYYY-MM-DD key. */
export function dayNumberFor(dateKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return NaN;
  const [, y, m, d] = match;
  const date = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return Math.floor(date / MS_PER_DAY);
}

export interface PickedSitting {
  sitting: Sitting;
  /** Index in the deck, 0-based. */
  index: number;
  /** Display number, 1-based. */
  number: number;
}

/** Same UTC day, same sitting, for everyone. */
export function pickSitting(deckValue: Deck, dateKey: string): PickedSitting {
  if (!deckValue.sittings.length) throw new Error('The question deck is empty.');
  const day = dayNumberFor(dateKey);
  const index = ((Number.isFinite(day) ? day : 0) % deckValue.sittings.length + deckValue.sittings.length) % deckValue.sittings.length;
  return { sitting: deckValue.sittings[index], index, number: index + 1 };
}

/** Check a deck file: sittings, questions, ids and marking notes. Returns a list of problems (empty = valid). */
export function validateDeck(value: unknown): string[] {
  const problems: string[] = [];
  if (!value || typeof value !== 'object') return ['Deck is not an object.'];
  const sittings = (value as Record<string, unknown>).sittings;
  if (!Array.isArray(sittings)) return ['Deck has no sittings array.'];
  if (sittings.length < 30) problems.push(`Deck needs at least 30 sittings, found ${sittings.length}.`);
  const sittingIds = new Set<string>();
  const questionIds = new Set<string>();
  sittings.forEach((sitting, si) => {
    if (!sitting || typeof sitting !== 'object') {
      problems.push(`Sitting ${si + 1} is not an object.`);
      return;
    }
    const s = sitting as Record<string, unknown>;
    if (typeof s.id !== 'string' || !s.id.trim()) problems.push(`Sitting ${si + 1} has no id.`);
    else if (sittingIds.has(s.id)) problems.push(`Duplicate sitting id ${s.id}.`);
    else sittingIds.add(s.id);
    if (typeof s.title !== 'string' || !s.title.trim()) problems.push(`Sitting ${si + 1} has no title.`);
    if (typeof s.theme !== 'string' || !s.theme.trim()) problems.push(`Sitting ${si + 1} has no theme.`);
    const questions = s.questions;
    if (!Array.isArray(questions) || questions.length !== 5) {
      problems.push(`Sitting ${s.id ?? si + 1} must have exactly 5 questions.`);
      return;
    }
    questions.forEach((question, qi) => {
      const q = question as Partial<Question> | null;
      const label = `${s.id ?? si + 1} question ${qi + 1}`;
      if (!q || typeof q !== 'object') {
        problems.push(`${label} is not an object.`);
        return;
      }
      if (typeof q.id !== 'string' || !q.id.trim()) problems.push(`${label} has no id.`);
      else if (questionIds.has(q.id)) problems.push(`Duplicate question id ${q.id}.`);
      else questionIds.add(q.id);
      if (typeof q.prompt !== 'string' || q.prompt.trim().length < 8) problems.push(`${label} has no prompt.`);
      if (typeof q.markingNotes !== 'string' || q.markingNotes.trim().length < 8) problems.push(`${label} has no marking notes.`);
    });
  });
  return problems;
}

/** Human date for a date key, e.g. "23 December 2026". */
export function formatDateKey(dateKey: string): string {
  const day = dayNumberFor(dateKey);
  if (!Number.isFinite(day)) return dateKey;
  const date = new Date(day * MS_PER_DAY);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Short date for share cards, e.g. "23 Dec 2026". */
export function shortDateKey(dateKey: string): string {
  const day = dayNumberFor(dateKey);
  if (!Number.isFinite(day)) return dateKey;
  const date = new Date(day * MS_PER_DAY);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** The UTC date key `offset` days from `dateKey`. */
export function shiftDateKey(dateKey: string, offsetDays: number): string {
  const day = dayNumberFor(dateKey);
  if (!Number.isFinite(day)) return dateKey;
  return dateKeyUtc(new Date((day + offsetDays) * MS_PER_DAY));
}
