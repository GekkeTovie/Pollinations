import { describe, expect, it } from 'vitest';
import {
  ANCHOR_LEFT,
  ANCHOR_RIGHT,
  BURIED_CENTRE,
  CHART_HEIGHT,
  CHART_WIDTH,
  bridgePinFor,
  bridgePinPosition,
  buriedPinPosition,
  buriedRadius,
  ridgePath,
  wordAngle,
} from './chart';
import { measureBridge } from './game';

const e1 = [1, 0, 0, 0];
const e2 = [0, 1, 0, 0];

describe('bridge chart positions', () => {
  it('puts the best pin at the ridge crest (y=76) and a zero pin at the baseline (y=236)', () => {
    const perfect = bridgePinPosition({ cosLeft: 0.707, cosRight: 0.707, score: 100 });
    expect(perfect.x).toBe(200);
    expect(perfect.y).toBe(76);
    const zero = bridgePinPosition({ cosLeft: 1, cosRight: 0, score: 0 });
    expect(zero.y).toBe(236);
    // A one-sided pin leans to its own bank.
    expect(zero.x).toBeLessThan(100);
    const otherSide = bridgePinPosition({ cosLeft: 0, cosRight: 1, score: 0 });
    expect(otherSide.x).toBeGreaterThan(300);
  });

  it('keeps every pin inside the chart and deterministic', () => {
    const samples = [
      { cosLeft: 0, cosRight: 0, score: 50 },
      { cosLeft: 2, cosRight: -3, score: 250 },
      { cosLeft: -1, cosRight: -1, score: -10 },
      { cosLeft: 0.4, cosRight: 0.5, score: 42 },
    ];
    for (const sample of samples) {
      const pin = bridgePinPosition(sample);
      expect(pin.x).toBeGreaterThanOrEqual(70);
      expect(pin.x).toBeLessThanOrEqual(330);
      expect(pin.y).toBeGreaterThanOrEqual(76);
      expect(pin.y).toBeLessThanOrEqual(236);
      expect(bridgePinPosition(sample)).toEqual(pin);
    }
  });

  it('plots a real measurement consistently with measureBridge', () => {
    const left = e1;
    const right = e2;
    const guess = [1, 1, 0, 0];
    const measurement = measureBridge(guess, left, right);
    const pin = bridgePinFor(guess, left, right);
    expect(pin).toEqual(bridgePinPosition(measurement));
    expect(pin.x).toBe(200);
    expect(pin.y).toBe(76);
  });

  it('keeps anchors and crest inside the viewBox', () => {
    for (const point of [ANCHOR_LEFT, ANCHOR_RIGHT, BURIED_CENTRE]) {
      expect(point.x).toBeGreaterThan(0);
      expect(point.x).toBeLessThan(CHART_WIDTH);
      expect(point.y).toBeGreaterThan(0);
      expect(point.y).toBeLessThan(CHART_HEIGHT);
    }
    expect(ridgePath()).toContain('M 18 250');
    expect(ridgePath()).toContain('382 250');
  });
});

describe('buried chart positions', () => {
  it('moves pins towards the centre as similarity rises', () => {
    const radii = [0.1, 0.3, 0.5, 0.7, 0.9, 1].map(buriedRadius);
    for (let i = 1; i < radii.length; i += 1) expect(radii[i]).toBeLessThan(radii[i - 1]);
    expect(buriedRadius(1)).toBe(0);
    expect(buriedRadius(0)).toBe(132);
    expect(buriedRadius(0.25)).toBe(132);
  });

  it('gives deterministic angles in [0, 2π)', () => {
    for (const word of ['lantern', 'candle', 'a', 'longer word', 'z']) {
      const angle = wordAngle(word);
      expect(angle).toBeGreaterThanOrEqual(0);
      expect(angle).toBeLessThan(Math.PI * 2);
      expect(wordAngle(word)).toBe(angle);
    }
    expect(wordAngle('lantern')).not.toBe(wordAngle('candle'));
  });

  it('places a solved guess at the centre and keeps every pin in bounds', () => {
    const solved = buriedPinPosition('lantern', 1);
    expect(solved.x).toBeCloseTo(BURIED_CENTRE.x, 0);
    expect(solved.y).toBeCloseTo(BURIED_CENTRE.y, 0);
    for (const word of ['candle', 'lamp', 'torch', 'light', 'beacon', 'telescope']) {
      const pin = buriedPinPosition(word, 0.4);
      expect(pin.x).toBeGreaterThanOrEqual(0);
      expect(pin.x).toBeLessThanOrEqual(CHART_WIDTH);
      expect(pin.y).toBeGreaterThanOrEqual(0);
      expect(pin.y).toBeLessThanOrEqual(CHART_HEIGHT);
    }
  });
});
