/** Pure geometry for the garden illustration. No DOM, easy to test. */

export const VIEW_W = 300;
export const VIEW_H = 380;
export const STEM_BASE_X = 150;
export const STEM_BASE_Y = 330;
export const STEM_TOP_Y = 74;

export interface Leaf {
  index: number;
  side: 'left' | 'right';
  x: number;
  y: number;
  angle: number;
  scale: number;
}

export interface Bloom {
  index: number;
  /** Which question (1-based) carries the aha. */
  question: number;
  x: number;
  y: number;
  size: number;
}

export interface DewDrop {
  x: number;
  y: number;
  r: number;
}

const MAX_LEAVES = 12;
const MAX_BLOOMS = 8;

/** Points along the stem from base (t=0) to tip (t=1), with a gentle S-curve and sway. */
export function stemPoint(t: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, t));
  const y = STEM_BASE_Y - (STEM_BASE_Y - STEM_TOP_Y) * clamped;
  const sway = Math.sin(clamped * Math.PI * 1.35) * 16 + clamped * 6;
  return { x: STEM_BASE_X + sway, y };
}

export function stemHeightFor(questionCount: number): number {
  const n = Math.max(0, Math.min(MAX_LEAVES, questionCount));
  if (n === 0) return 0;
  return Math.min(1, 0.2 + n * 0.125);
}

export function leavesFor(questionCount: number): Leaf[] {
  const n = Math.max(0, Math.min(MAX_LEAVES, questionCount));
  const height = stemHeightFor(questionCount);
  const leaves: Leaf[] = [];
  for (let i = 0; i < n; i += 1) {
    const frac = n === 1 ? 0.6 : 0.18 + (0.72 * i) / (n - 1);
    const p = stemPoint(height * frac);
    const side: Leaf['side'] = i % 2 === 0 ? 'left' : 'right';
    leaves.push({
      index: i,
      side,
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      angle: side === 'left' ? -34 + (i % 3) * 6 : 34 - (i % 3) * 6,
      scale: 0.82 + ((i * 7) % 5) * 0.05,
    });
  }
  return leaves;
}

/**
 * One bloom per "aha" the learner marked. Each aha remembers which question it
 * belongs to, so marking the same question twice is handled by the session model
 * (toggle). Blooms sit alternately near the stem tip and along it.
 */
export function bloomsFor(ahaQuestions: number[], questionCount: number): Bloom[] {
  const unique = Array.from(new Set(ahaQuestions.filter((q) => q >= 1 && q <= questionCount))).slice(0, MAX_BLOOMS);
  const top = stemPoint(stemHeightFor(questionCount));
  return unique.map((question, i) => {
    const t = Math.min(0.98, stemHeightFor(questionCount) * (0.45 + (0.5 * i) / Math.max(1, unique.length)));
    const along = stemPoint(t);
    const side = i % 2 === 0 ? -1 : 1;
    const useTip = i === 0;
    const x = useTip ? top.x : along.x + side * 20;
    const y = useTip ? top.y - 4 : along.y - 6;
    return { index: i, question, x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), size: 13 + (i % 3) * 1.5 };
  });
}

export function dewdropsFor(questionCount: number): DewDrop[] {
  if (questionCount < 3) return [];
  const count = Math.min(5, questionCount - 2);
  const drops: DewDrop[] = [];
  for (let i = 0; i < count; i += 1) {
    const d = leavesFor(questionCount)[i % Math.max(1, leavesFor(questionCount).length)];
    if (!d) break;
    drops.push({ x: d.x + (d.side === 'left' ? -10 : 10), y: d.y + 2.5, r: 1.8 + (i % 2) * 0.5 });
  }
  return drops;
}

export function flowerColour(index: number): string {
  const colours = ['#e0a458', '#d97b5a', '#e7c873', '#c98b9b', '#e8b06a'];
  return colours[index % colours.length];
}
