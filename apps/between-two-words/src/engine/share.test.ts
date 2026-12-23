import { describe, expect, it } from 'vitest';
import type { DayMap } from './deck';
import { advance, applyBridgeGuess, applyBuriedGuess, createDayProgress, measureBridge } from './game';
import type { DayProgress } from './game';
import { shareText } from './share';
import { averageScore, recordResult, EMPTY_STATS } from './stats';

const DAY: DayMap = {
  index: 2,
  bridges: [
    { id: 'd2-b1', left: 'bread', right: 'memory', difficulty: 'gentle' },
    { id: 'd2-b2', left: 'ocean', right: 'clock', difficulty: 'tricky' },
    { id: 'd2-b3', left: 'detective', right: 'garden', difficulty: 'wild' },
  ],
  buried: { id: 'd2-buried', word: 'anchor', difficulty: 'tricky' },
};

const e1 = [1, 0, 0, 0];
const e2 = [0, 1, 0, 0];
const PASS = measureBridge([1, 1, 0, 0], e1, e2);
const LOW = measureBridge([1, 0.1, 0, 0], e1, e2);

describe('share grid', () => {
  it('renders tries, scores and marks for a finished day', () => {
    let progress: DayProgress = createDayProgress(DAY, '2026-12-23');
    progress = applyBridgeGuess(progress, 'harbour', PASS);
    progress = advance(progress);
    for (const word of ['bank', 'shore', 'dune', 'cliff']) progress = applyBridgeGuess(progress, word, LOW);
    progress = applyBridgeGuess(progress, 'harbour', PASS);
    progress = advance(progress);
    for (const word of ['bank', 'shore', 'dune', 'cliff', 'harbour']) progress = applyBridgeGuess(progress, word, LOW);
    progress = advance(progress);
    progress = applyBuriedGuess(progress, 'tide', 0.6, DAY.buried.word);
    progress = applyBuriedGuess(progress, 'anchor', 1, DAY.buried.word);
    const text = shareText(progress);
    const lines = text.split('\n');
    expect(lines[0]).toBe('Between Two Words · 2026-12-23');
    expect(lines[1]).toBe('Bridge 1 🟫⬜⬜⬜⬜ 100 ✓');
    expect(lines[2]).toBe('Bridge 2 🟫🟫🟫🟫🟫 100 ✓');
    expect(lines[3]).toBe('Bridge 3 🟫🟫🟫🟫🟫 0');
    expect(lines[4]).toBe('Buried   🟦🟦⬜⬜⬜⬜⬜ 87 ✓');
    expect(lines[5]).toBe('Map total: 287 / 400');
    expect(text).not.toContain('anchor');
    expect(text).not.toContain('harbour');
  });

  it('hides the buried line score while the round is still open', () => {
    let progress = createDayProgress(DAY, '2026-12-23');
    const text = shareText(progress);
    expect(text).toContain('Bridge 1 ⬜⬜⬜⬜⬜ 0');
    expect(text).toContain('Buried   ⬜⬜⬜⬜⬜⬜⬜ —');
    expect(text).toContain('Map total: 0 / 400');
  });
});

describe('stats', () => {
  it('records a result once per date', () => {
    const first = recordResult(EMPTY_STATS, '2026-12-23', 287);
    expect(first).toMatchObject({ played: 1, best: 287, totalScore: 287, streak: 1, bestStreak: 1, lastPlayed: '2026-12-23', lastScore: 287 });
    const again = recordResult(first, '2026-12-23', 10);
    expect(again).toBe(first);
    expect(averageScore(first)).toBe(287);
  });

  it('continues a streak on the next UTC day and resets after a gap', () => {
    let stats = recordResult(EMPTY_STATS, '2026-12-23', 250);
    stats = recordResult(stats, '2026-12-24', 310);
    expect(stats).toMatchObject({ played: 2, best: 310, streak: 2, bestStreak: 2, lastScore: 310 });
    stats = recordResult(stats, '2026-12-26', 120);
    expect(stats).toMatchObject({ played: 3, best: 310, streak: 1, bestStreak: 2, lastScore: 120 });
    expect(averageScore(stats)).toBe(Math.round((250 + 310 + 120) / 3));
    expect(averageScore(EMPTY_STATS)).toBe(0);
  });
});
