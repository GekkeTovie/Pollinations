import { describe, expect, it } from 'vitest';
import {
  bloomsFor,
  dewdropsFor,
  flowerColour,
  leavesFor,
  stemHeightFor,
  stemPoint,
  VIEW_H,
  VIEW_W,
} from './garden';

describe('stem geometry', () => {
  it('runs from the base up to the top with a gentle sway', () => {
    const base = stemPoint(0);
    const top = stemPoint(1);
    expect(base.y).toBeGreaterThan(top.y);
    expect(Math.abs(base.x - top.x)).toBeGreaterThan(4);
    expect(top.y).toBeLessThan(VIEW_H * 0.3);
  });

  it('clamps outside 0..1', () => {
    expect(stemPoint(-1)).toEqual(stemPoint(0));
    expect(stemPoint(4)).toEqual(stemPoint(1));
  });

  it('grows taller with more questions, up to a cap', () => {
    expect(stemHeightFor(0)).toBe(0);
    expect(stemHeightFor(1)).toBeLessThan(stemHeightFor(3));
    expect(stemHeightFor(12)).toBe(1);
    expect(stemHeightFor(40)).toBe(1);
  });
});

describe('leaves: one per Quill question', () => {
  it('has no leaves before any question', () => {
    expect(leavesFor(0)).toEqual([]);
  });

  it('adds exactly one leaf per question, alternating sides', () => {
    const three = leavesFor(3);
    expect(three).toHaveLength(3);
    expect(three.map((leaf) => leaf.side)).toEqual(['left', 'right', 'left']);
  });

  it('keeps every leaf inside the illustration', () => {
    for (let n = 1; n <= 14; n += 1) {
      for (const leaf of leavesFor(n)) {
        expect(leaf.x).toBeGreaterThan(10);
        expect(leaf.x).toBeLessThan(VIEW_W - 10);
        expect(leaf.y).toBeGreaterThan(20);
        expect(leaf.y).toBeLessThan(VIEW_H - 20);
        expect(Math.abs(leaf.angle)).toBeLessThan(45);
      }
    }
  });

  it('caps the drawing at twelve leaves', () => {
    expect(leavesFor(30)).toHaveLength(12);
  });
});

describe('blooms: one per marked aha', () => {
  it('returns nothing when no aha is marked', () => {
    expect(bloomsFor([], 4)).toEqual([]);
  });

  it('places one bloom per aha and remembers its question', () => {
    const blooms = bloomsFor([1, 4], 4);
    expect(blooms).toHaveLength(2);
    expect(blooms.map((bloom) => bloom.question)).toEqual([1, 4]);
    for (const bloom of blooms) {
      expect(bloom.x).toBeGreaterThan(0);
      expect(bloom.x).toBeLessThan(VIEW_W);
      expect(bloom.y).toBeGreaterThan(0);
      expect(bloom.y).toBeLessThan(VIEW_H);
      expect(bloom.size).toBeGreaterThan(10);
    }
  });

  it('ignores duplicates and question numbers that do not exist', () => {
    const blooms = bloomsFor([2, 2, 9, 0], 4);
    expect(blooms).toHaveLength(1);
    expect(blooms[0].question).toBe(2);
  });
});

describe('dewdrops and colours', () => {
  it('adds dewdrops only once the plant has three leaves', () => {
    expect(dewdropsFor(2)).toEqual([]);
    expect(dewdropsFor(4).length).toBeGreaterThan(0);
  });

  it('cycles through the flower colours', () => {
    expect(flowerColour(0)).toBe(flowerColour(5));
    expect(flowerColour(0)).not.toBe(flowerColour(1));
  });
});
