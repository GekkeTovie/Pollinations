import { describe, expect, it } from 'vitest';
import {
  BURIED_TRIES,
  BRIDGE_TRIES,
  PASS_SCORE,
  TEMPERATURE_RANGES,
  advance,
  applyBridgeGuess,
  applyBuriedGuess,
  bridgeCrossed,
  bridgeLabel,
  bridgePoints,
  buriedPoints,
  cartographerNote,
  checkBridgeInput,
  checkBuriedInput,
  clamp,
  cosine,
  createDayProgress,
  dot,
  maxTotal,
  measureBridge,
  midpointVector,
  normalize,
  normalizeWord,
  temperatureFor,
  totalScore,
  validateWord,
} from './game';
import type { DayMap } from './deck';
import type { DayProgress } from './game';

const DAY: DayMap = {
  index: 1,
  bridges: [
    { id: 'd1-b1', left: 'ferry', right: 'moon', difficulty: 'gentle' },
    { id: 'd1-b2', left: 'library', right: 'campfire', difficulty: 'gentle' },
    { id: 'd1-b3', left: 'glacier', right: 'violin', difficulty: 'tricky' },
  ],
  buried: { id: 'd1-buried', word: 'lantern', difficulty: 'gentle' },
};

const e1 = [1, 0, 0, 0];
const e2 = [0, 1, 0, 0];

describe('vector math', () => {
  it('normalizes vectors and tolerates zero vectors', () => {
    expect(normalize([3, 4])).toEqual([0.6, 0.8]);
    expect(normalize([0, 0, 0])).toEqual([0, 0, 0]);
    expect(dot([1, 2, 3], [4, 5, 6])).toBe(32);
  });

  it('computes cosine similarity, with zero vectors giving 0', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1, 10);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0, 10);
    expect(cosine([1, 0], [-1, 0])).toBeCloseTo(-1, 10);
    expect(cosine([0, 0], [1, 0])).toBe(0);
  });

  it('builds the unit midpoint of two anchor directions', () => {
    const mid = midpointVector(e1, e2);
    expect(mid[0]).toBeCloseTo(Math.SQRT1_2, 10);
    expect(mid[1]).toBeCloseTo(Math.SQRT1_2, 10);
    expect(mid[2]).toBeCloseTo(0, 10);
    expect(Math.hypot(...mid)).toBeCloseTo(1, 10);
    // Scale of the anchors must not matter: only direction does.
    const scaled = midpointVector([10, 0, 0, 0], [0, 0.2, 0, 0]);
    expect(scaled[0]).toBeCloseTo(Math.SQRT1_2, 10);
    expect(scaled[1]).toBeCloseTo(Math.SQRT1_2, 10);
  });

  it('handles opposite anchors without NaN', () => {
    const mid = midpointVector([1, 0], [-1, 0]);
    expect(mid).toEqual([0, 0]);
    const result = measureBridge([1, 0], [1, 0], [-1, 0]);
    expect(Number.isFinite(result.score)).toBe(true);
    expect(result.score).toBe(0);
  });

  it('clamps values', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });
});

describe('bridge scoring curve', () => {
  it('gives a perfect midpoint word a full 100', () => {
    const m = measureBridge([1, 1, 0, 0], e1, e2);
    expect(m.cosLeft).toBeCloseTo(Math.SQRT1_2, 6);
    expect(m.cosRight).toBeCloseTo(Math.SQRT1_2, 6);
    expect(m.cosMid).toBeCloseTo(1, 6);
    expect(m.balance).toBeCloseTo(1, 6);
    expect(m.bridge).toBeCloseTo(1, 6);
    expect(m.score).toBe(100);
    expect(m.score).toBeGreaterThanOrEqual(PASS_SCORE);
  });

  it('keeps a word that hugs one anchor low, even when its cosine to the midpoint is high', () => {
    const m = measureBridge(e1, e1, e2);
    expect(m.cosLeft).toBeCloseTo(1, 6);
    expect(m.cosRight).toBeCloseTo(0, 6);
    expect(m.cosMid).toBeCloseTo(Math.SQRT1_2, 6);
    expect(m.balance).toBeCloseTo(0, 6);
    expect(m.score).toBe(0);
    expect(m.score).toBeLessThan(PASS_SCORE);
  });

  it('scores a word next to the midpoint above the pass mark and a one-sided word below it', () => {
    const nearMid = measureBridge([1, 0.9, 0, 0], e1, e2);
    expect(nearMid.score).toBeGreaterThanOrEqual(PASS_SCORE);
    const oneSided = measureBridge([1, 0.1, 0, 0], e1, e2);
    expect(oneSided.score).toBeLessThan(PASS_SCORE);
    expect(nearMid.score).toBeGreaterThan(oneSided.score);
  });

  it('maps the floor and the ceiling exactly to 0 and 100', () => {
    // Construct a measurement through the public API: floor is 0.35, ceiling 0.62.
    const flat = measureBridge([0, 0, 1, 0], e1, e2);
    expect(flat.cosMid).toBeCloseTo(0, 6);
    expect(flat.score).toBe(0);
    const perfect = measureBridge(midpointVector(e1, e2), e1, e2);
    expect(perfect.score).toBe(100);
    // Monotonic: moving closer to the midpoint never lowers the score.
    const steps = [0.1, 0.3, 0.5, 0.7, 0.9, 1].map((t) => measureBridge([1, t, 0, 0], e1, e2).score);
    for (let i = 1; i < steps.length; i += 1) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1]);
  });

  it('labels bridge scores', () => {
    expect(bridgeLabel(PASS_SCORE)).toContain('crossed');
    expect(bridgeLabel(PASS_SCORE - 1)).toContain('nearly');
    expect(bridgeLabel(25)).toContain('Cool');
    expect(bridgeLabel(24)).toContain('Off the path');
  });
});

describe('word input', () => {
  it('normalizes words', () => {
    expect(normalizeWord('  Harbour!! ')).toBe('harbour');
    expect(normalizeWord('ICE   Cream')).toBe('ice cream');
    expect(normalizeWord('‘evening’')).toBe('evening');
  });

  it('validates input', () => {
    expect(validateWord('harbour')).toEqual({ ok: true, word: 'harbour' });
    expect(validateWord('ice cream')).toEqual({ ok: true, word: 'ice cream' });
    expect(validateWord('   ').ok).toBe(false);
    expect(validateWord('a').ok).toBe(false);
    expect(validateWord('123').ok).toBe(false);
    expect(validateWord('one two three four').ok).toBe(false);
    expect(validateWord('x'.repeat(40)).ok).toBe(false);
  });

  it('treats repeats and anchor words as free guesses', () => {
    let progress = createDayProgress(DAY, '2026-12-23');
    const anchor = checkBridgeInput(progress, 'ferry');
    expect(anchor.kind).toBe('anchor');
    const invalid = checkBridgeInput(progress, '');
    expect(invalid.kind).toBe('invalid');
    const ready = checkBridgeInput(progress, 'Harbour');
    expect(ready).toEqual({ kind: 'ready', word: 'harbour' });

    progress = applyBridgeGuess(progress, 'harbour', measureBridge([1, 1, 0, 0], e1, e2));
    expect(progress.bridges[0].status).toBe('passed');
    expect(progress.bridges[0].guesses).toHaveLength(1);
    // A duplicate on an open bridge is reported as free and does not change the state.
    const openProgress = createDayProgress(DAY, '2026-12-23');
    const low = measureBridge([1, 0.1, 0, 0], e1, e2);
    const afterOne = applyBridgeGuess(openProgress, 'boat', low);
    expect(afterOne.bridges[0].guesses).toHaveLength(1);
    expect(afterOne.bridges[0].status).toBe('open');
    expect(checkBridgeInput(afterOne, 'Boat').kind).toBe('duplicate');
  });

  it('validates buried-word input and treats repeats as free', () => {
    let progress = createDayProgress(DAY, '2026-12-23');
    progress = { ...progress, phase: 'buried' };
    // The sealed word itself is a valid guess: it solves the round.
    expect(checkBuriedInput(progress, 'lantern')).toEqual({ kind: 'ready', word: 'lantern' });
    expect(checkBuriedInput(progress, 'candle')).toEqual({ kind: 'ready', word: 'candle' });
    const after = applyBuriedGuess(progress, 'candle', 0.7, DAY.buried.word);
    expect(after.buried.guesses).toHaveLength(1);
    expect(checkBuriedInput(after, 'candle').kind).toBe('duplicate');
  });
});

describe('bridge rounds', () => {
  const low = measureBridge([1, 0.1, 0, 0], e1, e2);
  const mid = measureBridge([1, 0.32, 0, 0], e1, e2);
  const high = measureBridge([1, 1, 0, 0], e1, e2);

  it('closes a bridge after five tries without a pass and keeps the best score', () => {
    let progress = createDayProgress(DAY, '2026-12-23');
    const words = ['aa', 'ab', 'ac', 'ad'];
    for (const word of words) progress = applyBridgeGuess(progress, word, low);
    expect(progress.bridges[0].guesses).toHaveLength(4);
    expect(progress.bridges[0].status).toBe('open');
    progress = applyBridgeGuess(progress, 'ae', { ...low, score: 31 });
    expect(progress.bridges[0].status).toBe('closed');
    expect(bridgeCrossed(progress.bridges[0])).toBe(false);
    expect(bridgePoints(progress.bridges[0])).toBe(31);
    expect(progress.bridges[0].guesses).toHaveLength(BRIDGE_TRIES);
    // Further guesses are ignored.
    const again = applyBridgeGuess(progress, 'af', high);
    expect(again).toBe(progress);
  });

  it('passes as soon as a guess reaches the pass mark', () => {
    let progress = createDayProgress(DAY, '2026-12-23');
    progress = applyBridgeGuess(progress, 'boat', low);
    progress = applyBridgeGuess(progress, 'sail', mid);
    expect(progress.bridges[0].status).toBe('open');
    progress = applyBridgeGuess(progress, 'harbour', high);
    expect(progress.bridges[0].status).toBe('passed');
    expect(progress.bridges[0].guesses).toHaveLength(3);
    expect(bridgeCrossed(progress.bridges[0])).toBe(true);
    expect(bridgePoints(progress.bridges[0])).toBe(high.score);
    expect(progress.bridges[1].guesses).toHaveLength(0);
  });

  it('does not advance an open bridge', () => {
    const progress = createDayProgress(DAY, '2026-12-23');
    expect(advance(progress)).toBe(progress);
  });
});

describe('buried word', () => {
  it('maps similarity to temperature buckets', () => {
    expect(temperatureFor(1)).toBe('blazing');
    expect(temperatureFor(0.82)).toBe('blazing');
    expect(temperatureFor(0.819)).toBe('hot');
    expect(temperatureFor(0.72)).toBe('hot');
    expect(temperatureFor(0.62)).toBe('warm');
    expect(temperatureFor(0.52)).toBe('cool');
    expect(temperatureFor(0.42)).toBe('cold');
    expect(temperatureFor(0.41)).toBe('glacial');
    expect(temperatureFor(-0.2)).toBe('glacial');
    for (const band of TEMPERATURE_RANGES) expect(temperatureFor(band.min)).toBe(band.name);
  });

  it('ranks guesses and marks the closest so far', () => {
    let progress = createDayProgress(DAY, '2026-12-23');
    progress = { ...progress, phase: 'buried' };
    progress = applyBuriedGuess(progress, 'candle', 0.7, 'lantern');
    expect(progress.buried.guesses[0]).toMatchObject({ rank: 1, closest: true, temperature: 'warm', solved: false });
    progress = applyBuriedGuess(progress, 'telescope', 0.4, 'lantern');
    expect(progress.buried.guesses[1]).toMatchObject({ rank: 2, closest: false, temperature: 'glacial' });
    progress = applyBuriedGuess(progress, 'lamp', 0.8, 'lantern');
    expect(progress.buried.guesses[2]).toMatchObject({ rank: 1, closest: true, temperature: 'hot' });
    // The previous closest guess is no longer closest, and its stored record stays as it was.
    expect(progress.buried.guesses[0].closest).toBe(true);
  });

  it('solves on the exact word and scores fewer digs higher', () => {
    // Exact match ignores case and wrapping punctuation.
    const solvedFirst = applyBuriedGuess({ ...createDayProgress(DAY, '2026-12-23'), phase: 'buried' }, 'Lantern!', 0.99, 'lantern');
    expect(solvedFirst.buried.status).toBe('solved');
    expect(solvedFirst.buried.guesses[0]).toMatchObject({ solved: true, temperature: 'blazing', word: 'lantern' });
    expect(buriedPoints(solvedFirst.buried)).toBe(100);

    let slow: DayProgress = { ...createDayProgress(DAY, '2026-12-23'), phase: 'buried' };
    for (const [word, sim] of [
      ['candle', 0.6],
      ['lamp', 0.65],
      ['torch', 0.55],
    ] as const) {
      slow = applyBuriedGuess(slow, word, sim, 'lantern');
    }
    slow = applyBuriedGuess(slow, 'lantern', 1, 'lantern');
    expect(buriedPoints(slow.buried)).toBe(Math.round(100 - (80 * 3) / 6));
  });

  it('misses after seven digs and scores 0', () => {
    let progress: DayProgress = { ...createDayProgress(DAY, '2026-12-23'), phase: 'buried' };
    for (let i = 0; i < BURIED_TRIES; i += 1) {
      progress = applyBuriedGuess(progress, `guess${String.fromCharCode(97 + i)}`, 0.3 + i * 0.01, 'lantern');
    }
    expect(progress.buried.guesses).toHaveLength(BURIED_TRIES);
    expect(progress.buried.status).toBe('missed');
    expect(buriedPoints(progress.buried)).toBe(0);
    const stuck = applyBuriedGuess(progress, 'lantern', 1, 'lantern');
    expect(stuck).toBe(progress);
  });
});

describe('phase flow and totals', () => {
  it('walks bridge 1 → 2 → 3 → buried → done and ignores double advances', () => {
    let progress = createDayProgress(DAY, '2026-12-23');
    const pass = measureBridge([1, 1, 0, 0], e1, e2);
    expect(advance(progress)).toBe(progress);
    for (let bridge = 0; bridge < 3; bridge += 1) {
      progress = applyBridgeGuess(progress, 'harbour', pass);
      expect(progress.phase).toBe('bridge');
      progress = advance(progress);
      if (bridge < 2) {
        expect(progress.currentBridge).toBe(bridge + 1);
        expect(progress.phase).toBe('bridge');
      }
    }
    expect(progress.phase).toBe('buried');
    expect(advance(progress)).toBe(progress);
    progress = applyBuriedGuess(progress, 'lantern', 1, 'lantern');
    progress = advance(progress);
    expect(progress.phase).toBe('done');
    expect(progress.finishedAt).toBeTypeOf('number');
    expect(advance(progress)).toBe(progress);
    expect(totalScore(progress)).toBe(400);
    expect(maxTotal(progress.bridges.length)).toBe(400);
  });

  it('sums a partially played day', () => {
    let progress = createDayProgress(DAY, '2026-12-23');
    progress = applyBridgeGuess(progress, 'boat', measureBridge([1, 0.1, 0, 0], e1, e2));
    progress = { ...progress, currentBridge: 1, bridges: progress.bridges.map((b, i) => (i === 0 ? b : b)) };
    expect(totalScore(progress)).toBe(bridgePoints(progress.bridges[0]));
    expect(totalScore(progress)).toBeLessThan(maxTotal(3));
  });

  it('writes a Cartographer note for each band', () => {
    expect(cartographerNote(400, 400)).toContain('top drawer');
    expect(cartographerNote(300, 400)).toContain('Fine bearings');
    expect(cartographerNote(220, 400)).toContain('sound chart');
    expect(cartographerNote(120, 400)).toContain('compass needle');
    expect(cartographerNote(20, 400)).toContain('rough first survey');
  });
});
