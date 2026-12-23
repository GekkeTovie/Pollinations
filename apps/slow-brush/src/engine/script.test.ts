import { describe, expect, it } from 'vitest';
import {
  buildSequence,
  describeCurrent,
  easeInOut,
  getPainter,
  MAX_STROKES,
  normalizeSeed,
  parseScriptReply,
  progressAt,
  sequenceFingerprint,
  strokeCounts,
  validateScript,
  validateStroke,
  type DrawingScript,
} from './script';

const vera = getPainter('vera');
const pip = getPainter('pip');

function counter() {
  return { dropped: 0, clamped: 0 };
}

describe('validateStroke', () => {
  it('accepts a good line and clamps coordinates', () => {
    const c = counter();
    const s = validateStroke({ kind: 'line', color: 'ink', x1: -20, y1: 50, x2: 140, y2: 30, width: 2 }, vera, c);
    expect(s).toMatchObject({ kind: 'line', color: 'ink', x1: 0, y1: 50, x2: 100, y2: 30, width: 2 });
    expect(c.clamped).toBe(1);
    expect(c.dropped).toBe(0);
  });

  it('rejects unknown kinds', () => {
    const c = counter();
    expect(validateStroke({ kind: 'splash', color: 'ink', x: 1, y: 1 }, vera, c)).toBeNull();
    expect(c.dropped).toBe(1);
  });

  it('rejects colours outside the palette and colours the painter may not use', () => {
    const c = counter();
    expect(validateStroke({ kind: 'dot', color: 'neon', x: 1, y: 1, r: 1 }, vera, c)).toBeNull();
    expect(validateStroke({ kind: 'dot', color: 'tomato', x: 1, y: 1, r: 1 }, vera, c)).toBeNull();
    expect(validateStroke({ kind: 'dot', color: 'ink', x: 1, y: 1, r: 1 }, pip, c)).not.toBeNull();
    expect(c.dropped).toBe(2);
  });

  it('clamps sizes and rejects a stroke with too few points', () => {
    const c = counter();
    const dot = validateStroke({ kind: 'dot', color: 'ink', x: 50, y: 50, r: 99 }, vera, c);
    expect(dot).toMatchObject({ kind: 'dot', r: 12 });
    const short = validateStroke({ kind: 'polygon', color: 'ink', points: [[1, 1], [2, 2]] }, vera, c);
    expect(short).toBeNull();
    const curve = validateStroke({ kind: 'curve', color: 'ink', points: [[1, 1], [2, 2], [3, 3]], width: 99 }, vera, c);
    expect(curve).toMatchObject({ kind: 'curve', width: 6 });
  });

  it('caps polygon points at 14 and curve points at 8', () => {
    const many = Array.from({ length: 20 }, (_, i) => [i * 4, i * 4]);
    const poly = validateStroke({ kind: 'polygon', color: 'ink', points: many, fill: false }, vera, counter());
    expect(poly && poly.kind === 'polygon' && poly.points.length).toBe(14);
    const curve = validateStroke({ kind: 'curve', color: 'ink', points: many }, vera, counter());
    expect(curve && curve.kind === 'curve' && curve.points.length).toBe(8);
  });

  it('sanitises seal labels', () => {
    const seal = validateStroke({ kind: 'seal', color: 'vermilion', x: 80, y: 80, size: 7, label: 'v!v 9' }, vera, counter());
    expect(seal).toMatchObject({ kind: 'seal', label: 'VV9' });
    const empty = validateStroke({ kind: 'seal', color: 'vermilion', x: 80, y: 80 }, vera, counter());
    expect(empty).toMatchObject({ label: 'V' });
  });

  it('clamps hatch, wash and ellipse values', () => {
    const c = counter();
    const hatch = validateStroke({ kind: 'hatch', color: 'ink', x: 10, y: 10, w: 30, h: 20, angle: 400, gap: 0.1, width: 9 }, vera, c);
    expect(hatch).toMatchObject({ angle: 90, gap: 0.8, width: 3 });
    const wash = validateStroke({ kind: 'wash', color: 'ink', x: 10, y: 10, w: 30, h: 20, opacity: 3 }, vera, c);
    expect(wash).toMatchObject({ opacity: 0.7 });
  });
});

describe('validateScript', () => {
  const base = [
    { kind: 'wash', color: 'ink', x: 0, y: 0, w: 100, h: 40, opacity: 0.2 },
    { kind: 'line', color: 'ink', x1: 10, y1: 10, x2: 90, y2: 90, width: 1 },
    { kind: 'dot', color: 'vermilion', x: 50, y: 50, r: 2 },
  ];

  it('accepts a valid script and keeps its title', () => {
    const res = validateScript({ title: '  Tower   at dusk ', strokes: base }, 'vera');
    expect(res.ok).toBe(true);
    expect(res.script?.title).toBe('Tower at dusk');
    expect(res.script?.strokes).toHaveLength(3);
  });

  it('drops bad strokes and reports how many', () => {
    const res = validateScript({ title: 'Mix', strokes: [...base, { kind: 'blob', color: 'ink' }, { kind: 'dot', color: 'teal', x: 1, y: 1 }] }, 'vera');
    expect(res.ok).toBe(true);
    expect(res.script?.strokes).toHaveLength(3);
    expect(res.dropped).toBe(2);
  });

  it('fails when fewer than three usable strokes remain', () => {
    const res = validateScript({ title: 'Thin', strokes: base.slice(0, 2) }, 'vera');
    expect(res.ok).toBe(false);
    expect(res.script).toBeNull();
    expect(res.error).toMatch(/too few/i);
  });

  it('fails on non-objects and empty input', () => {
    expect(validateScript(null, 'vera').ok).toBe(false);
    expect(validateScript({ strokes: [] }, 'vera').ok).toBe(false);
  });

  it('caps strokes at MAX_STROKES and reports the truncation', () => {
    const many = Array.from({ length: MAX_STROKES + 12 }, (_, i) => ({ kind: 'dot', color: 'ink', x: i % 100, y: 50, r: 1 }));
    const res = validateScript({ title: 'Dots', strokes: many }, 'vera');
    expect(res.ok).toBe(true);
    expect(res.script?.strokes).toHaveLength(MAX_STROKES);
    expect(res.truncated).toBe(12);
  });

  it('parses fenced JSON replies', () => {
    const reply = 'Sure! ```json\n' + JSON.stringify({ title: 'Fenced', strokes: base }) + '\n```';
    const res = parseScriptReply(reply, 'vera');
    expect(res.ok).toBe(true);
    expect(res.script?.title).toBe('Fenced');
  });

  it('rejects a non-JSON reply', () => {
    const res = parseScriptReply('I painted a lovely tower', 'vera');
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/JSON/i);
  });

  it('forces the painter id onto the script', () => {
    const res = validateScript({ title: 'Pip?', painter: 'vera', strokes: base.slice(0, 3) }, 'vera');
    expect(res.script?.painter).toBe('vera');
  });
});

describe('timing and sequence', () => {
  const script: DrawingScript = {
    title: 'Test',
    painter: 'vera',
    strokes: [
      { kind: 'wash', color: 'ink', x: 0, y: 0, w: 100, h: 40, opacity: 0.2 },
      { kind: 'line', color: 'ink', x1: 10, y1: 10, x2: 90, y2: 90, width: 1 },
      { kind: 'dot', color: 'vermilion', x: 50, y: 50, r: 2 },
      { kind: 'seal', color: 'vermilion', x: 86, y: 88, size: 7, label: 'VV' },
    ],
  };

  it('is deterministic for the same script and seed', () => {
    const a = sequenceFingerprint(buildSequence(script, 123));
    const b = sequenceFingerprint(buildSequence(script, 123));
    expect(a).toBe(b);
    const c = sequenceFingerprint(buildSequence(script, 124));
    expect(a).not.toBe(c);
  });

  it('keeps every step in order and within the total', () => {
    const seq = buildSequence(script, 42);
    expect(seq.steps).toHaveLength(4);
    let previousEnd = 0;
    for (const step of seq.steps) {
      expect(step.startMs).toBeGreaterThanOrEqual(previousEnd);
      expect(step.endMs).toBe(step.startMs + step.durationMs);
      expect(step.durationMs).toBeGreaterThan(0);
      previousEnd = step.endMs;
    }
    expect(seq.totalMs).toBe(previousEnd);
  });

  it('normalises seeds', () => {
    expect(normalizeSeed(NaN)).toBe(20261223);
    expect(normalizeSeed(-5)).toBe(5);
    expect(normalizeSeed(12.9)).toBe(12);
  });

  it('reports progress across the timeline', () => {
    const seq = buildSequence(script, 7);
    expect(progressAt(seq, 0)).toEqual({ done: 0, current: 0, progress: 0 });
    const first = seq.steps[0];
    const mid = progressAt(seq, first.startMs + first.durationMs / 2);
    expect(mid.current).toBe(0);
    expect(mid.progress).toBeCloseTo(0.5, 5);
    const after = progressAt(seq, seq.steps[1].endMs);
    expect(after).toEqual({ done: 2, current: -1, progress: 0 });
    expect(progressAt(seq, seq.totalMs + 100)).toEqual({ done: 4, current: -1, progress: 1 });
  });

  it('describes the current stroke in plain words', () => {
    const seq = buildSequence(script, 7);
    expect(describeCurrent(seq, 0)).toMatch(/Stroke 1 of 4/);
    expect(describeCurrent(seq, seq.totalMs)).toBe('Finished');
  });

  it('eases from 0 to 1 with symmetry', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 6);
    expect(easeInOut(0.25)).toBeCloseTo(0.125, 6);
    expect(easeInOut(-3)).toBe(0);
    expect(easeInOut(9)).toBe(1);
  });

  it('counts strokes by kind', () => {
    const counts = strokeCounts(script);
    expect(counts).toEqual({ line: 1, curve: 0, polygon: 0, ellipse: 0, hatch: 0, wash: 1, dot: 1, seal: 1 });
  });
});
