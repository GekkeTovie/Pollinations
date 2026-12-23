import { ASSIGNMENTS } from '../data/assignments';
import { pointsFor, type Review, type WeeklyReview } from './review';

export type EntryStatus = 'pending' | 'revise' | 'accepted' | 'closed';
export type OfficePhase = 'desk' | 'week-done' | 'review-done';

export interface Entry {
  assignmentId: string;
  /** Last submitted text. Empty until the first submission. */
  deliverable: string;
  /** Number of submissions so far (0, 1 or 2). */
  revisions: number;
  status: EntryStatus;
  score: number | null;
  review: string | null;
  remark: string | null;
  /** ORACLE-9's teasing line about tomorrow, when the memo was accepted. */
  hint: string | null;
  points: number;
}

export interface OfficeState {
  version: 1;
  clockedIn: boolean;
  currentIndex: number;
  entries: Entry[];
  /** Assignment ids whose one clarification memo has been sent. */
  clarified: string[];
  phase: OfficePhase;
  weekly: WeeklyReview | null;
}

export function createInitialState(): OfficeState {
  return {
    version: 1,
    clockedIn: false,
    currentIndex: 0,
    entries: ASSIGNMENTS.map((task) => ({
      assignmentId: task.id,
      deliverable: '',
      revisions: 0,
      status: 'pending',
      score: null,
      review: null,
      remark: null,
      hint: null,
      points: 0,
    })),
    clarified: [],
    phase: 'desk',
    weekly: null,
  };
}

export function clockIn(state: OfficeState): OfficeState {
  return { ...state, clockedIn: true };
}

export function markClarified(state: OfficeState, assignmentId: string): OfficeState {
  if (state.clarified.includes(assignmentId)) return state;
  return { ...state, clarified: [...state.clarified, assignmentId] };
}

export function canAskForClarification(state: OfficeState, assignmentId: string): boolean {
  const entry = state.entries.find((item) => item.assignmentId === assignmentId);
  if (!entry) return false;
  if (entry.status !== 'pending' && entry.status !== 'revise') return false;
  return !state.clarified.includes(assignmentId);
}

export function totalPoints(state: OfficeState): number {
  return state.entries.reduce((sum, entry) => sum + entry.points, 0);
}

export function acceptedCount(state: OfficeState): number {
  return state.entries.filter((entry) => entry.status === 'accepted').length;
}

export function firstTryCount(state: OfficeState): number {
  return state.entries.filter((entry) => entry.status === 'accepted' && entry.revisions === 1).length;
}

export function averageScore(state: OfficeState): number {
  const scored = state.entries.filter((entry) => typeof entry.score === 'number');
  if (scored.length === 0) return 0;
  return scored.reduce((sum, entry) => sum + (entry.score ?? 0), 0) / scored.length;
}

/**
 * Record ORACLE-9's review on the current assignment.
 *
 * - Accepted: filed, points = score * 10 (+5 when filed on first submission), move to the next day.
 * - Rejected on first submission: status "revise"; the clerk keeps the desk for one revision.
 * - Rejected on the revised submission: status "closed"; half points; move to the next day.
 * - After Friday: phase becomes "week-done" and the quarterly review can be requested.
 */
export function recordReview(state: OfficeState, review: Review): OfficeState {
  if (state.phase !== 'desk') return state;
  if (state.currentIndex < 0 || state.currentIndex >= state.entries.length) return state;
  const entry = state.entries[state.currentIndex];
  if (!entry) return state;
  if (entry.status !== 'pending' && entry.status !== 'revise') return state;

  const score = Math.min(10, Math.max(0, Math.round(review.score)));
  const entries = state.entries.slice();
  let nextIndex = state.currentIndex;

  if (review.accepted) {
    const points = pointsFor(true, score, entry.revisions);
    entries[state.currentIndex] = {
      ...entry,
      status: 'accepted',
      revisions: entry.revisions + 1,
      score,
      review: review.review,
      remark: review.remark,
      hint: review.nextAssignmentHint.trim() ? review.nextAssignmentHint.trim() : null,
      points,
    };
    nextIndex = state.currentIndex + 1;
  } else if (entry.revisions === 0) {
    entries[state.currentIndex] = {
      ...entry,
      status: 'revise',
      revisions: 1,
      score,
      review: review.review,
      remark: review.remark,
      hint: null,
      points: 0,
    };
  } else {
    entries[state.currentIndex] = {
      ...entry,
      status: 'closed',
      revisions: 2,
      score,
      review: review.review,
      remark: review.remark,
      hint: null,
      points: pointsFor(false, score, 2),
    };
    nextIndex = state.currentIndex + 1;
  }

  const done = nextIndex >= entries.length;
  return {
    ...state,
    entries,
    currentIndex: done ? entries.length : nextIndex,
    phase: done ? 'week-done' : 'desk',
  };
}

export function finishWeeklyReview(state: OfficeState, weekly: WeeklyReview): OfficeState {
  if (state.phase !== 'week-done') return state;
  return { ...state, weekly, phase: 'review-done' };
}

export type StampTone = 'ink' | 'green' | 'orange' | 'red';

export function stampFor(entry: Entry): { label: string; tone: StampTone } {
  switch (entry.status) {
    case 'accepted':
      return { label: 'Filed — accepted', tone: 'green' };
    case 'revise':
      return { label: 'Returned — revise', tone: 'orange' };
    case 'closed':
      return { label: 'Filed — returned', tone: 'red' };
    default:
      return { label: 'On the desk', tone: 'ink' };
  }
}

/** The week is closed when all five entries have a final status. */
export function weekClosed(state: OfficeState): boolean {
  return state.entries.every((entry) => entry.status === 'accepted' || entry.status === 'closed');
}
