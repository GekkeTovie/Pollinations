import { clamp, measureBridge } from './game';

/** Chart space is 400 x 300. All positions are in these units. */
export const CHART_WIDTH = 400;
export const CHART_HEIGHT = 300;

export const ANCHOR_LEFT = { x: 54, y: 214 };
export const ANCHOR_RIGHT = { x: 346, y: 214 };
export const RIDGE_CREST = { x: 200, y: 76 };
export const BURIED_CENTRE = { x: 200, y: 156 };

export interface Point {
  x: number;
  y: number;
}

/** Pin position for a bridge guess between the two anchors. */
export function bridgePinPosition(measurement: { cosLeft: number; cosRight: number; score: number }): Point {
  const sum = measurement.cosLeft + measurement.cosRight;
  const lean = sum > 0 ? (measurement.cosRight - measurement.cosLeft) / sum : 0;
  const x = clamp(200 + 124 * lean, 70, 330);
  const y = clamp(236 - 160 * (clamp(measurement.score, 0, 100) / 100), 76, 236);
  return { x: round1(x), y: round1(y) };
}

export function bridgePinFor(guess: number[], left: number[], right: number[]): Point {
  return bridgePinPosition(measureBridge(guess, left, right));
}

/** Deterministic angle (0..2PI) for a word, so pins never jump between renders. */
export function wordAngle(word: string): number {
  let hash = 2166136261;
  for (let i = 0; i < word.length; i += 1) {
    hash ^= word.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return ((hash % 3600) / 3600) * Math.PI * 2;
}

/** Ring radius for a buried-word guess: 0 at similarity 1 (the centre), 132 at 0.25 or lower. */
export function buriedRadius(similarity: number): number {
  const closeness = clamp((similarity - 0.25) / 0.75, 0, 1);
  return 132 - 132 * closeness;
}

export function buriedPinPosition(word: string, similarity: number): Point {
  const angle = wordAngle(word);
  const radius = buriedRadius(similarity);
  return {
    x: round1(BURIED_CENTRE.x + Math.cos(angle) * radius * 0.98),
    y: round1(BURIED_CENTRE.y + Math.sin(angle) * radius * 0.78),
  };
}

/** SVG path of a gentle hill with the two anchor feet at y=214 and the crest at x=200. */
export function ridgePath(): string {
  return `M 18 250 C 78 250 112 214 ${ANCHOR_LEFT.x} ${ANCHOR_LEFT.y} C 130 214 168 76 ${RIDGE_CREST.x} ${RIDGE_CREST.y} C 232 76 270 214 ${ANCHOR_RIGHT.x} ${ANCHOR_RIGHT.y} C 288 214 322 250 382 250`;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
