import { describe, expect, it } from 'vitest';
import trialDeck from '../../community/trials.json';
import {
  GUESTS,
  ROUNDS_PER_SITTING,
  allTrials,
  buildScoreboard,
  dailySitting,
  drawSitting,
  freeSitting,
  guestScore,
  mulberry32,
  sittingGuestScores,
  sittingShareText,
  utcDayKey,
  validateDeck,
} from './trials';

describe('trial deck', () => {
  it('validates the shipped community/trials.json', () => {
    const deck = validateDeck(trialDeck);
    expect(deck).not.toBeNull();
    expect(deck!.trials.length).toBe(40);
    expect(deck!.trials.filter((t) => t.mode === 'line').length).toBe(24);
    expect(deck!.trials.filter((t) => t.mode === 'doodle').length).toBe(16);
    expect(new Set(deck!.trials.map((t) => t.id)).size).toBe(40);
  });

  it('rejects broken decks', () => {
    expect(validateDeck(null)).toBeNull();
    expect(validateDeck({ trials: 'nope' })).toBeNull();
    expect(validateDeck({ trials: [{ id: 'bad id', mode: 'line', title: 'T', brief: 'B' }] })).toBeNull();
    // duplicate ids
    expect(
      validateDeck({
        trials: [
          { id: 'line-01', mode: 'line', title: 'One', brief: 'Brief' },
          { id: 'line-01', mode: 'line', title: 'Two', brief: 'Brief' },
        ],
      }),
    ).toBeNull();
    // missing doodles
    expect(
      validateDeck({
        trials: [
          { id: 'line-01', mode: 'line', title: 'One', brief: 'Brief' },
          { id: 'line-02', mode: 'line', title: 'Two', brief: 'Brief' },
          { id: 'line-03', mode: 'line', title: 'Three', brief: 'Brief' },
        ],
      }),
    ).toBeNull();
  });

  it('every trial has a title and brief of usable length', () => {
    for (const trial of allTrials()) {
      expect(trial.title.length).toBeGreaterThan(8);
      expect(trial.brief.length).toBeGreaterThan(15);
    }
  });
});

describe('daily and free sittings', () => {
  it('gives the same five trials for the same day to everyone', () => {
    const a = dailySitting('2026-12-23');
    const b = dailySitting('2026-12-23');
    expect(a.map((t) => t.id)).toEqual(b.map((t) => t.id));
  });

  it('changes the sitting when the UTC day changes', () => {
    const a = dailySitting('2026-12-23').map((t) => t.id);
    const b = dailySitting('2026-12-24').map((t) => t.id);
    expect(a).not.toEqual(b);
  });

  it('draws 3 One Line and 2 Doodle in a fixed rhythm', () => {
    for (let day = 1; day <= 28; day += 1) {
      const key = `2026-12-${String(day).padStart(2, '0')}`;
      const sitting = dailySitting(key);
      expect(sitting.length).toBe(ROUNDS_PER_SITTING);
      expect(sitting.map((t) => t.mode)).toEqual(['line', 'doodle', 'line', 'line', 'doodle']);
      expect(new Set(sitting.map((t) => t.id)).size).toBe(5);
    }
  });

  it('free play uses its own seed and is repeatable', () => {
    const a = freeSitting('table-7').map((t) => t.id);
    const b = freeSitting('table-7').map((t) => t.id);
    expect(a).toEqual(b);
    expect(a.length).toBe(5);
  });

  it('drawSitting works on a tiny custom deck', () => {
    const source = [
      { id: 'line-1', mode: 'line' as const, title: 'L1', brief: 'Brief one' },
      { id: 'line-2', mode: 'line' as const, title: 'L2', brief: 'Brief two' },
      { id: 'line-3', mode: 'line' as const, title: 'L3', brief: 'Brief three' },
      { id: 'doodle-1', mode: 'doodle' as const, title: 'D1', brief: 'Brief four' },
      { id: 'doodle-2', mode: 'doodle' as const, title: 'D2', brief: 'Brief five' },
    ];
    const sitting = drawSitting('x', source);
    expect(sitting.map((t) => t.mode)).toEqual(['line', 'doodle', 'line', 'line', 'doodle']);
  });

  it('utcDayKey is a UTC YYYY-MM-DD date', () => {
    expect(utcDayKey(new Date('2026-12-23T23:59:59Z'))).toBe('2026-12-23');
    expect(utcDayKey(new Date('2026-12-23T22:30:00-05:00'))).toBe('2026-12-24');
  });

  it('mulberry32 is deterministic and in [0,1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 10; i += 1) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('guests', () => {
  it('the Dog always scores 2', () => {
    const dog = GUESTS.find((g) => g.id === 'dog')!;
    for (let i = 0; i < 20; i += 1) {
      expect(guestScore(dog, `seed-${i}`, `line-0${(i % 9) + 1}`)).toBe(2);
    }
  });

  it('guest scores stay within each character range and repeat for the same trial', () => {
    const trials = dailySitting('2026-12-23');
    const seed = 'bramble:2026-12-23';
    const first = sittingGuestScores(seed, trials);
    const second = sittingGuestScores(seed, trials);
    expect(first).toEqual(second);
    for (const guest of GUESTS) {
      expect(first[guest.id].length).toBe(5);
      for (const score of first[guest.id]) {
        expect(score).toBeGreaterThanOrEqual(guest.min);
        expect(score).toBeLessThanOrEqual(guest.max);
      }
    }
  });
});

describe('scoreboard', () => {
  const trials = dailySitting('2026-12-23');
  const guestTotals = sittingGuestScores('bramble:2026-12-23', trials);

  it('sums totals and ranks highest first', () => {
    const rows = buildScoreboard({ playerName: 'Ada', trials, guestTotals, playerScores: [10, 10, 10, 10, 10] });
    expect(rows[0].isPlayer).toBe(true);
    expect(rows[0].name).toBe('Ada');
    expect(rows[0].total).toBe(50);
    expect(rows[0].rank).toBe(1);
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i - 1].total).toBeGreaterThanOrEqual(rows[i].total);
    }
  });

  it('unplayed rounds count as 0 and stay null in the cells', () => {
    const rows = buildScoreboard({ playerName: '', trials, guestTotals, playerScores: [8, null, null, null, null] });
    const me = rows.find((r) => r.isPlayer)!;
    expect(me.name).toBe('The New Guest');
    expect(me.total).toBe(8);
    expect(me.scores).toEqual([8, null, null, null, null]);
    expect(rows.reduce((n, r) => n + r.total, 0)).toBe(8 + Object.values(guestTotals).reduce((s, list) => s + list.reduce((a, b) => a + b, 0), 0));
  });

  it('shares ranks on equal totals', () => {
    const zero = Object.fromEntries(GUESTS.map((g) => [g.id, [0, 0, 0, 0, 0]]));
    const rows = buildScoreboard({ playerName: 'Ada', trials, guestTotals: zero, playerScores: [0, 0, 0, 0, 0] });
    expect(rows.every((r) => r.rank === 1)).toBe(true);
  });

  it('has six rows: player plus five guests', () => {
    const rows = buildScoreboard({ playerName: 'Ada', trials, guestTotals, playerScores: [1, 2, 3, 4, 5] });
    expect(rows.length).toBe(6);
    expect(rows.find((r) => r.id === 'dog')!.total).toBe(10);
  });

  it('builds share text with total, marks and place', () => {
    const scores = [8, 6.5, 7, 9, 4];
    const rows = buildScoreboard({ playerName: 'Ada', trials, guestTotals, playerScores: scores });
    const text = sittingShareText('2026-12-23', 'Ada', rows, trials, scores);
    expect(text).toContain('2026-12-23');
    expect(text).toContain('Ada: 34.5/50 (8-6.5-7-9-4)');
    expect(text).toContain(`place ${rows.find((r) => r.isPlayer)!.rank} of 6`);
  });
});
