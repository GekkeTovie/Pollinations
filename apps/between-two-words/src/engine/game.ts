import type { DayMap, Difficulty } from './deck';

export const BRIDGE_TRIES = 5;
export const BURIED_TRIES = 7;
export const PASS_SCORE = 72;

/** Calibration of the bridge metric to 0-100. See community/scoring.md. */
export const BRIDGE_FLOOR = 0.35;
export const BRIDGE_CEILING = 0.62;

export type Temperature = 'glacial' | 'cold' | 'cool' | 'warm' | 'hot' | 'blazing';

export const TEMPERATURE_RANGES: Array<{ name: Temperature; min: number }> = [
  { name: 'blazing', min: 0.82 },
  { name: 'hot', min: 0.72 },
  { name: 'warm', min: 0.62 },
  { name: 'cool', min: 0.52 },
  { name: 'cold', min: 0.42 },
  { name: 'glacial', min: -Infinity },
];

export interface BridgeGuess {
  word: string;
  score: number;
  cosLeft: number;
  cosRight: number;
  cosMid: number;
  balance: number;
  bridge: number;
  passed: boolean;
  label: string;
}

export interface BridgeState {
  index: number;
  anchors: [string, string];
  difficulty: Difficulty;
  guesses: BridgeGuess[];
  status: 'open' | 'passed' | 'closed';
}

export type BuriedStatus = 'open' | 'solved' | 'missed';

export interface BuriedGuess {
  word: string;
  similarity: number;
  temperature: Temperature;
  rank: number;
  closest: boolean;
  solved: boolean;
}

export interface BuriedState {
  status: BuriedStatus;
  guesses: BuriedGuess[];
}

export type Phase = 'bridge' | 'buried' | 'done';

export interface DayProgress {
  dateKey: string;
  mapIndex: number;
  bridges: BridgeState[];
  currentBridge: number;
  buried: BuriedState;
  phase: Phase;
  finishedAt?: number;
  statsRecorded?: boolean;
}

// ---------- Vector math ----------

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function normalize(vector: number[]): number[] {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const length = Math.sqrt(sum);
  if (!Number.isFinite(length) || length === 0) return vector.map(() => 0);
  return vector.map((value) => value / length);
}

export function dot(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += a[i] * b[i];
  return sum;
}

/** Cosine similarity of two vectors. Zero vectors give 0. */
export function cosine(a: number[], b: number[]): number {
  const ua = normalize(a);
  const ub = normalize(b);
  return clamp(dot(ua, ub), -1, 1);
}

/** The unit vector of the midpoint of the two anchor directions. */
export function midpointVector(a: number[], b: number[]): number[] {
  const ua = normalize(a);
  const ub = normalize(b);
  const n = Math.min(ua.length, ub.length);
  const sum: number[] = [];
  for (let i = 0; i < n; i += 1) sum.push((ua[i] + ub[i]) / 2);
  return normalize(sum);
}

export interface BridgeMeasurement {
  cosLeft: number;
  cosRight: number;
  cosMid: number;
  balance: number;
  bridge: number;
  score: number;
}

/**
 * How good a guess is as a bridge between two anchors.
 * - cosMid: cosine between the guess and the normalized midpoint of the anchors.
 * - balance: 2*min(cL,cR)/(cL+cR). A word that hugs one anchor is unbalanced and scores low.
 * - bridge = cosMid * balance, mapped linearly from BRIDGE_FLOOR..BRIDGE_CEILING to 0..100.
 */
export function measureBridge(guess: number[], left: number[], right: number[]): BridgeMeasurement {
  const ug = normalize(guess);
  const ul = normalize(left);
  const ur = normalize(right);
  const cosLeft = clamp(dot(ug, ul), -1, 1);
  const cosRight = clamp(dot(ug, ur), -1, 1);
  const cosMid = clamp(dot(ug, midpointVector(left, right)), -1, 1);
  const sum = cosLeft + cosRight;
  const balance = sum > 0 ? clamp((2 * Math.min(cosLeft, cosRight)) / sum, 0, 1) : 0;
  const bridge = Math.max(0, cosMid * balance);
  const score = Math.round(100 * clamp((bridge - BRIDGE_FLOOR) / (BRIDGE_CEILING - BRIDGE_FLOOR), 0, 1));
  return { cosLeft, cosRight, cosMid, balance, bridge, score };
}

export function bridgeLabel(score: number): string {
  if (score >= PASS_SCORE) return 'On the ridge — bridge crossed';
  if (score >= 50) return 'Warm — nearly between';
  if (score >= 25) return 'Cool — nearer one bank';
  return 'Off the path';
}

export function temperatureFor(similarity: number): Temperature {
  for (const band of TEMPERATURE_RANGES) {
    if (similarity >= band.min) return band.name;
  }
  return 'glacial';
}

// ---------- Word input ----------

export type InputCheck =
  | { kind: 'ready'; word: string }
  | { kind: 'invalid'; reason: string }
  | { kind: 'duplicate'; reason: string }
  | { kind: 'anchor'; reason: string };

/** Lowercase, trim, collapse spaces and drop wrapping punctuation. */
export function normalizeWord(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z' -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s'-]+|[\s'-]+$/g, '')
    .trim();
}

export const WORD_PATTERN = /^[a-z][a-z' -]{1,29}$/;

export function validateWord(raw: string): { ok: true; word: string } | { ok: false; reason: string } {
  const word = normalizeWord(raw);
  if (!word) return { ok: false, reason: 'Write one word on the line.' };
  if (word.length > 30) return { ok: false, reason: 'That is longer than 30 characters. Keep it short.' };
  if (!/^[a-z][a-z'-]*( [a-z][a-z'-]*){0,2}$/.test(word)) {
    return { ok: false, reason: 'Use letters only: one word, or up to three short words.' };
  }
  if (word.replace(/[^a-z]/g, '').length < 2) return { ok: false, reason: 'Use at least two letters.' };
  return { ok: true, word };
}

/** Input check for a bridge guess. Repeats and anchor words are free and do not use a try. */
export function checkBridgeInput(progress: DayProgress, raw: string): InputCheck {
  const checked = validateWord(raw);
  if (!checked.ok) return { kind: 'invalid', reason: checked.reason };
  const state = progress.bridges[progress.currentBridge];
  if (!state) return { kind: 'invalid', reason: 'There is no open bridge.' };
  if (state.status !== 'open') return { kind: 'invalid', reason: 'This bridge is already settled.' };
  if (normalizeWord(state.anchors[0]) === checked.word || normalizeWord(state.anchors[1]) === checked.word) {
    return { kind: 'anchor', reason: `"${checked.word}" is already pinned on the map as an anchor. Free guess — try another word.` };
  }
  if (state.guesses.some((guess) => guess.word === checked.word)) {
    return { kind: 'duplicate', reason: `"${checked.word}" is already on the map for this bridge. Free guess — try another word.` };
  }
  return { kind: 'ready', word: checked.word };
}

/** Input check for a buried-word guess. Repeats are free and do not use a shovel. */
export function checkBuriedInput(progress: DayProgress, raw: string): InputCheck {
  const checked = validateWord(raw);
  if (!checked.ok) return { kind: 'invalid', reason: checked.reason };
  if (progress.buried.status !== 'open') return { kind: 'invalid', reason: 'The buried word is already settled.' };
  if (progress.buried.guesses.some((guess) => guess.word === checked.word)) {
    return { kind: 'duplicate', reason: `"${checked.word}" is already dug up. Free dig — try another word.` };
  }
  return { kind: 'ready', word: checked.word };
}

// ---------- State transitions ----------

export function createDayProgress(day: DayMap, dateKey: string): DayProgress {
  return {
    dateKey,
    mapIndex: day.index,
    bridges: day.bridges.map((bridge, index) => ({
      index,
      anchors: [bridge.left, bridge.right],
      difficulty: bridge.difficulty,
      guesses: [],
      status: 'open',
    })),
    currentBridge: 0,
    buried: { status: 'open', guesses: [] },
    phase: 'bridge',
  };
}

export function applyBridgeGuess(progress: DayProgress, word: string, measurement: BridgeMeasurement): DayProgress {
  const current = progress.bridges[progress.currentBridge];
  if (!current || current.status !== 'open') return progress;
  const passed = measurement.score >= PASS_SCORE;
  const guess: BridgeGuess = {
    word,
    score: measurement.score,
    cosLeft: measurement.cosLeft,
    cosRight: measurement.cosRight,
    cosMid: measurement.cosMid,
    balance: measurement.balance,
    bridge: measurement.bridge,
    passed,
    label: bridgeLabel(measurement.score),
  };
  const guesses = [...current.guesses, guess];
  const status: BridgeState['status'] = passed ? 'passed' : guesses.length >= BRIDGE_TRIES ? 'closed' : 'open';
  const bridges = progress.bridges.map((bridge, index) => (index === progress.currentBridge ? { ...bridge, guesses, status } : bridge));
  return { ...progress, bridges };
}

export function applyBuriedGuess(progress: DayProgress, word: string, similarity: number, secret: string): DayProgress {
  if (progress.buried.status !== 'open') return progress;
  const previous = progress.buried.guesses;
  const clamped = clamp(similarity, -1, 1);
  const rank = 1 + previous.filter((guess) => guess.similarity > clamped).length;
  const closest = previous.every((guess) => clamped > guess.similarity);
  const solved = normalizeWord(word) === normalizeWord(secret);
  const guess: BuriedGuess = {
    word: normalizeWord(word),
    similarity: clamped,
    temperature: solved ? 'blazing' : temperatureFor(clamped),
    rank,
    closest,
    solved,
  };
  const guesses = [...previous, guess];
  const status: BuriedStatus = solved ? 'solved' : guesses.length >= BURIED_TRIES ? 'missed' : 'open';
  return { ...progress, buried: { status, guesses } };
}

/** Move from a settled bridge or buried round to the next phase. */
export function advance(progress: DayProgress): DayProgress {
  if (progress.phase === 'bridge') {
    const current = progress.bridges[progress.currentBridge];
    if (!current || current.status === 'open') return progress;
    if (progress.currentBridge < progress.bridges.length - 1) {
      return { ...progress, currentBridge: progress.currentBridge + 1 };
    }
    return { ...progress, phase: 'buried' };
  }
  if (progress.phase === 'buried') {
    if (progress.buried.status === 'open') return progress;
    return { ...progress, phase: 'done', finishedAt: progress.finishedAt ?? Date.now() };
  }
  return progress;
}

// ---------- Scoring ----------

export function bridgePoints(state: BridgeState): number {
  return state.guesses.reduce((best, guess) => Math.max(best, guess.score), 0);
}

export function bridgeCrossed(state: BridgeState): boolean {
  return state.status === 'passed';
}

/** Buried word points: 100, 87, 73, 60, 47, 33, 20 for 1..7 guesses; 0 if missed. */
export function buriedPoints(state: BuriedState): number {
  if (state.status !== 'solved') return 0;
  const used = Math.max(1, state.guesses.length);
  return Math.max(20, Math.round(100 - (80 * (used - 1)) / (BURIED_TRIES - 1)));
}

export function maxTotal(bridgeCount: number): number {
  return bridgeCount * 100 + 100;
}

export function totalScore(progress: DayProgress): number {
  const bridges = progress.bridges.reduce((sum, bridge) => sum + bridgePoints(bridge), 0);
  return bridges + buriedPoints(progress.buried);
}

export function cartographerNote(total: number, max: number): string {
  const ratio = max > 0 ? total / max : 0;
  if (ratio >= 0.9) return 'A map worthy of the top drawer. You read the ridge as if you drew it yourself.';
  if (ratio >= 0.72) return 'Fine bearings. The bridges held and the buried word did not stay buried for long.';
  if (ratio >= 0.5) return 'A sound chart, with a few coastlines still in pencil. Tomorrow the country changes.';
  if (ratio >= 0.25) return 'The compass needle wandered, but you found the road. Every map rewards a second look.';
  return 'A rough first survey — no shame in it. The Cartographer redraws the country at midnight UTC.';
}

export function shareGridLine(filled: number, total: number): string {
  return '🟫'.repeat(clamp(filled, 0, total)) + '⬜'.repeat(clamp(total - filled, 0, total));
}

export function buriedGridLine(filled: number, total: number): string {
  return '🟦'.repeat(clamp(filled, 0, total)) + '⬜'.repeat(clamp(total - filled, 0, total));
}
