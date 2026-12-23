import { describe, expect, it } from 'vitest';
import { ASSIGNMENTS } from '../data/assignments';
import {
  acceptedCount,
  averageScore,
  canAskForClarification,
  clockIn,
  createInitialState,
  finishWeeklyReview,
  firstTryCount,
  markClarified,
  recordReview,
  stampFor,
  totalPoints,
  weekClosed,
  type OfficeState,
} from './office';
import type { Review, WeeklyReview } from './review';

function review(overrides: Partial<Review> = {}): Review {
  return {
    accepted: true,
    score: 8,
    review: 'The toaster accepts. A tidy piece of filing.',
    remark: 'ACCEPTED. THE DIAL CONFESSES.',
    nextAssignmentHint: 'Tuesday brings paperclips.',
    ...overrides,
  };
}

const weekly: WeeklyReview = {
  headline: 'A Week of Adequate Filing',
  summary: 'Monday saw an apology to a toaster. Wednesday saw Brenda mastered. Friday saw a confession.',
  quote: 'It was the dial, not you',
  rating: 'Meets Expectations',
  promoted: false,
  closing: 'Report to Room 3B on Monday.',
};

/** Accept all five days in order. */
function playWeek(state: OfficeState): OfficeState {
  let next = state;
  for (let i = 0; i < ASSIGNMENTS.length; i += 1) {
    next = recordReview(next, review({ score: 8 + (i % 2), nextAssignmentHint: i === 4 ? '' : 'More tomorrow.' }));
  }
  return next;
}

describe('office state machine', () => {
  it('starts with five pending memos, clocked out', () => {
    const state = createInitialState();
    expect(state.entries).toHaveLength(5);
    expect(state.entries.every((entry) => entry.status === 'pending' && entry.revisions === 0 && entry.points === 0)).toBe(true);
    expect(state.currentIndex).toBe(0);
    expect(state.phase).toBe('desk');
    expect(state.clockedIn).toBe(false);
    expect(totalPoints(state)).toBe(0);
    expect(weekClosed(state)).toBe(false);
  });

  it('clocks in', () => {
    expect(clockIn(createInitialState()).clockedIn).toBe(true);
  });

  it('accepts a first submission: points with bonus, advances the day', () => {
    const state = recordReview(createInitialState(), review({ score: 8 }));
    expect(state.entries[0].status).toBe('accepted');
    expect(state.entries[0].revisions).toBe(1);
    expect(state.entries[0].score).toBe(8);
    expect(state.entries[0].points).toBe(85);
    expect(state.currentIndex).toBe(1);
    expect(state.phase).toBe('desk');
    expect(totalPoints(state)).toBe(85);
    expect(acceptedCount(state)).toBe(1);
    expect(firstTryCount(state)).toBe(1);
    expect(averageScore(state)).toBe(8);
  });

  it('rejects a first submission: one revision on the same memo, no points yet', () => {
    const state = recordReview(createInitialState(), review({ accepted: false, score: 4, remark: 'RETURNED. COUNT THE LINES.' }));
    expect(state.entries[0].status).toBe('revise');
    expect(state.entries[0].revisions).toBe(1);
    expect(state.entries[0].points).toBe(0);
    expect(state.currentIndex).toBe(0);
    expect(state.phase).toBe('desk');
    expect(totalPoints(state)).toBe(0);
  });

  it('accepts a revised submission: no first-time bonus, then advances', () => {
    let state = recordReview(createInitialState(), review({ accepted: false, score: 4 }));
    state = recordReview(state, review({ accepted: true, score: 9 }));
    expect(state.entries[0].status).toBe('accepted');
    expect(state.entries[0].revisions).toBe(2);
    expect(state.entries[0].points).toBe(90);
    expect(state.currentIndex).toBe(1);
    expect(firstTryCount(state)).toBe(0);
    expect(acceptedCount(state)).toBe(1);
  });

  it('rejects a second time: closed with half points, advances', () => {
    let state = recordReview(createInitialState(), review({ accepted: false, score: 5 }));
    state = recordReview(state, review({ accepted: false, score: 6, remark: 'RETURNED. FILED ANYWAY.' }));
    expect(state.entries[0].status).toBe('closed');
    expect(state.entries[0].revisions).toBe(2);
    expect(state.entries[0].points).toBe(30);
    expect(state.currentIndex).toBe(1);
    expect(acceptedCount(state)).toBe(0);
    expect(state.phase).toBe('desk');
  });

  it('ignores a review when no memo is open (week done)', () => {
    const done = playWeek(createInitialState());
    expect(done.phase).toBe('week-done');
    expect(recordReview(done, review())).toBe(done);
  });

  it('ignores a review for a closed or accepted entry', () => {
    const state = recordReview(createInitialState(), review());
    const again = recordReview({ ...state, currentIndex: 0 }, review());
    expect(again.currentIndex).toBe(0);
    expect(again.entries[0].score).toBe(8);
  });

  it('finishes a week after five accepted memos and opens the quarterly review', () => {
    const done = playWeek(createInitialState());
    expect(done.currentIndex).toBe(5);
    expect(done.phase).toBe('week-done');
    expect(weekClosed(done)).toBe(true);
    expect(acceptedCount(done)).toBe(5);
    expect(firstTryCount(done)).toBe(5);
    expect(totalPoints(done)).toBe(85 + 95 + 85 + 95 + 85);
    const finished = finishWeeklyReview(done, weekly);
    expect(finished.phase).toBe('review-done');
    expect(finished.weekly?.headline).toBe(weekly.headline);
  });

  it('ignores a weekly review before the week is done', () => {
    const state = createInitialState();
    expect(finishWeeklyReview(state, weekly)).toBe(state);
  });

  it('allows one clarification per open memo only', () => {
    const state = clockIn(createInitialState());
    expect(canAskForClarification(state, 'mon-toaster')).toBe(true);
    const asked = markClarified(state, 'mon-toaster');
    expect(canAskForClarification(asked, 'mon-toaster')).toBe(false);
    expect(markClarified(asked, 'mon-toaster')).toBe(asked);
    const accepted = recordReview(asked, review());
    expect(canAskForClarification(accepted, 'mon-toaster')).toBe(false);
    expect(canAskForClarification(accepted, 'tue-motto')).toBe(true);
  });

  it('maps entry states to rubber stamps', () => {
    const pending = createInitialState().entries[0];
    expect(stampFor(pending)).toEqual({ label: 'On the desk', tone: 'ink' });
    const revise = recordReview(createInitialState(), review({ accepted: false })).entries[0];
    expect(stampFor(revise)).toEqual({ label: 'Returned — revise', tone: 'orange' });
    let second = recordReview(createInitialState(), review({ accepted: false }));
    second = recordReview(second, review({ accepted: false }));
    expect(stampFor(second.entries[0])).toEqual({ label: 'Filed — returned', tone: 'red' });
    const accepted = recordReview(createInitialState(), review()).entries[0];
    expect(stampFor(accepted)).toEqual({ label: 'Filed — accepted', tone: 'green' });
  });

  it('treats a week of closed memos as finished too', () => {
    let state = createInitialState();
    for (let i = 0; i < 5; i += 1) {
      state = recordReview(state, review({ accepted: false, score: 4 }));
      state = recordReview(state, review({ accepted: false, score: 4 }));
    }
    expect(state.phase).toBe('week-done');
    expect(weekClosed(state)).toBe(true);
    expect(totalPoints(state)).toBe(5 * 20);
    expect(acceptedCount(state)).toBe(0);
  });
});
