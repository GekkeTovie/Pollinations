import { parseJsonLoose } from './api';

export type PainterId = 'vera' | 'pip' | 'moss';

export interface PainterSpec {
  id: PainterId;
  name: string;
  role: string;
  blurb: string;
  /** Colours this painter may use, besides paper. */
  colors: string[];
  defaultColor: string;
  paper: string;
  accent: string;
}

/** Fixed studio palette. Colours are hex so the canvas and the UI agree. */
export const PALETTE: Record<string, string> = {
  ink: '#1d1a17',
  vermilion: '#b23a2a',
  tomato: '#e2532f',
  teal: '#1f7a7a',
  mustard: '#e0a92f',
  navy: '#24324d',
  sage: '#7d9a6b',
  clay: '#c07a56',
  sky: '#9db8b0',
  plum: '#7a4f6a',
};

export const PAINTERS: PainterSpec[] = [
  {
    id: 'vera',
    name: 'Vera Vellum',
    role: 'ink & wash',
    blurb: 'Confident pen lines, smoky ink washes, one red seal. She draws buildings and weather.',
    colors: ['ink', 'vermilion'],
    defaultColor: 'ink',
    paper: '#ece3cf',
    accent: '#b23a2a',
  },
  {
    id: 'pip',
    name: 'Pip Poster',
    role: 'flat gouache',
    blurb: 'Bold flat shapes, poster colours and a straight ruler. Pip loves night streets and big moons.',
    colors: ['ink', 'tomato', 'teal', 'mustard', 'navy'],
    defaultColor: 'navy',
    paper: '#f1e8d4',
    accent: '#e2532f',
  },
  {
    id: 'moss',
    name: 'Moss',
    role: 'botanical watercolour',
    blurb: 'Soft wet dabs, stems and leaves, patient layering. Moss paints gardens and windowsills.',
    colors: ['ink', 'sage', 'clay', 'sky', 'plum'],
    defaultColor: 'sage',
    paper: '#f0ead9',
    accent: '#7d9a6b',
  },
];

export function getPainter(id: string): PainterSpec {
  return PAINTERS.find((p) => p.id === id) ?? PAINTERS[0];
}

export const MAX_STROKES = 160;
export const MIN_STROKES = 3;

export type StrokeKind = 'line' | 'curve' | 'polygon' | 'ellipse' | 'hatch' | 'wash' | 'dot' | 'seal';

export const STROKE_KINDS: StrokeKind[] = ['line', 'curve', 'polygon', 'ellipse', 'hatch', 'wash', 'dot', 'seal'];

export type Point = [number, number];

interface StrokeBase {
  color: string;
}
export type Stroke =
  | (StrokeBase & { kind: 'line'; x1: number; y1: number; x2: number; y2: number; width: number })
  | (StrokeBase & { kind: 'curve'; points: Point[]; width: number })
  | (StrokeBase & { kind: 'polygon'; points: Point[]; fill: boolean; width: number })
  | (StrokeBase & { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill: boolean; width: number })
  | (StrokeBase & { kind: 'hatch'; x: number; y: number; w: number; h: number; angle: number; gap: number; width: number })
  | (StrokeBase & { kind: 'wash'; x: number; y: number; w: number; h: number; opacity: number })
  | (StrokeBase & { kind: 'dot'; x: number; y: number; r: number })
  | (StrokeBase & { kind: 'seal'; x: number; y: number; size: number; label: string });

export interface DrawingScript {
  title: string;
  painter: PainterId;
  strokes: Stroke[];
}

export interface ScriptCheck {
  ok: boolean;
  script: DrawingScript | null;
  error?: string;
  dropped: number;
  clamped: number;
  truncated: number;
}

const KINDS = new Set<string>(STROKE_KINDS);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function optNum(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampUnit(value: unknown, min = 0, max = 100): { value: number; clamped: boolean } {
  const n = num(value, min);
  const c = clamp(n, min, max);
  return { value: c, clamped: c !== n };
}

function readPoint(raw: unknown, counter: { clamped: number }): Point | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const x = num(raw[0], NaN);
  const y = num(raw[1], NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const cx = clamp(x, 0, 100);
  const cy = clamp(y, 0, 100);
  if (cx !== x || cy !== y) counter.clamped += 1;
  return [round2(cx), round2(cy)];
}

function readPoints(raw: unknown, min: number, max: number, counter: { clamped: number }): Point[] | null {
  if (!Array.isArray(raw)) return null;
  const points: Point[] = [];
  for (const item of raw.slice(0, max)) {
    const point = readPoint(item, counter);
    if (point) points.push(point);
  }
  if (points.length < min) return null;
  return points;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Validate and sanitise one raw stroke for a painter. Returns null when the stroke is unusable. */
export function validateStroke(
  raw: unknown,
  painter: PainterSpec,
  counter: { dropped: number; clamped: number },
): Stroke | null {
  if (!raw || typeof raw !== 'object') {
    counter.dropped += 1;
    return null;
  }
  const r = raw as Record<string, unknown>;
  const kind = typeof r.kind === 'string' ? r.kind.toLowerCase() : '';
  if (!KINDS.has(kind)) {
    counter.dropped += 1;
    return null;
  }
  const color = typeof r.color === 'string' ? r.color.toLowerCase() : '';
  if (!painter.colors.includes(color)) {
    counter.dropped += 1;
    return null;
  }

  switch (kind as StrokeKind) {
    case 'line': {
      const x1 = clampUnit(r.x1, 0, 100);
      const y1 = clampUnit(r.y1, 0, 100);
      const x2 = clampUnit(r.x2, 0, 100);
      const y2 = clampUnit(r.y2, 0, 100);
      if (x1.clamped || y1.clamped || x2.clamped || y2.clamped) counter.clamped += 1;
      const w = clamp(num(r.width, 1), 0.3, 6);
      if (w !== num(r.width, 1)) counter.clamped += 1;
      return { kind: 'line', color, x1: x1.value, y1: y1.value, x2: x2.value, y2: y2.value, width: w };
    }
    case 'curve': {
      const points = readPoints(r.points, 2, 8, counter);
      if (!points) {
        counter.dropped += 1;
        return null;
      }
      const rawW = num(r.width, 1);
      const w = clamp(rawW, 0.3, 6);
      if (w !== rawW) counter.clamped += 1;
      return { kind: 'curve', color, points, width: w };
    }
    case 'polygon': {
      const points = readPoints(r.points, 3, 14, counter);
      if (!points) {
        counter.dropped += 1;
        return null;
      }
      const rawW = num(r.width, 0.8);
      const w = clamp(rawW, 0.3, 6);
      if (w !== rawW) counter.clamped += 1;
      return { kind: 'polygon', color, points, fill: r.fill === true, width: w };
    }
    case 'ellipse': {
      const cx = clampUnit(r.cx, 0, 100);
      const cy = clampUnit(r.cy, 0, 100);
      const rawRx = num(r.rx, 5);
      const rawRy = num(r.ry, 5);
      const rx = clamp(rawRx, 0.3, 60);
      const ry = clamp(rawRy, 0.3, 60);
      if (cx.clamped || cy.clamped) counter.clamped += 1;
      if (rx !== rawRx || ry !== rawRy) counter.clamped += 1;
      const rawW = num(r.width, 0.8);
      const w = clamp(rawW, 0.3, 6);
      if (w !== rawW) counter.clamped += 1;
      return { kind: 'ellipse', color, cx: cx.value, cy: cy.value, rx, ry, fill: r.fill === true, width: w };
    }
    case 'hatch': {
      const x = clampUnit(r.x, 0, 100);
      const y = clampUnit(r.y, 0, 100);
      const rawW = num(r.w, 10);
      const rawH = num(r.h, 10);
      const w = clamp(rawW, 0.5, 100);
      const h = clamp(rawH, 0.5, 100);
      if (x.clamped || y.clamped || w !== rawW || h !== rawH) counter.clamped += 1;
      const rawAngle = num(r.angle, -35);
      const angle = clamp(rawAngle, -90, 90);
      const rawGap = num(r.gap, 2.2);
      const gap = clamp(rawGap, 0.8, 8);
      const rawLine = num(r.width, 0.6);
      const width = clamp(rawLine, 0.2, 3);
      if (angle !== rawAngle || gap !== rawGap || width !== rawLine) counter.clamped += 1;
      return { kind: 'hatch', color, x: x.value, y: y.value, w, h, angle, gap, width };
    }
    case 'wash': {
      const x = clampUnit(r.x, 0, 100);
      const y = clampUnit(r.y, 0, 100);
      const rawW = num(r.w, 20);
      const rawH = num(r.h, 20);
      const w = clamp(rawW, 0.5, 100);
      const h = clamp(rawH, 0.5, 100);
      if (x.clamped || y.clamped || w !== rawW || h !== rawH) counter.clamped += 1;
      const rawOpacity = num(r.opacity, 0.22);
      const opacity = clamp(rawOpacity, 0.05, 0.7);
      if (opacity !== rawOpacity) counter.clamped += 1;
      return { kind: 'wash', color, x: x.value, y: y.value, w, h, opacity: round2(opacity) };
    }
    case 'dot': {
      const x = clampUnit(r.x, 0, 100);
      const y = clampUnit(r.y, 0, 100);
      const rawR = num(r.r, 1);
      const rad = clamp(rawR, 0.3, 12);
      if (x.clamped || y.clamped || rad !== rawR) counter.clamped += 1;
      return { kind: 'dot', color, x: x.value, y: y.value, r: rad };
    }
    case 'seal': {
      const x = clampUnit(r.x, 0, 100);
      const y = clampUnit(r.y, 0, 100);
      const rawSize = num(r.size, 6);
      const size = clamp(rawSize, 2.5, 12);
      if (x.clamped || y.clamped || size !== rawSize) counter.clamped += 1;
      const rawLabel = typeof r.label === 'string' ? r.label.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
      const label = (rawLabel || painter.name.slice(0, 1)).slice(0, 3);
      return { kind: 'seal', color, x: x.value, y: y.value, size, label };
    }
  }
}

/** Validate a whole script (already parsed JSON or the raw object the model returned). */
export function validateScript(raw: unknown, painterId: PainterId): ScriptCheck {
  const painter = getPainter(painterId);
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  const counter = { dropped: 0, clamped: 0 };
  if (!record) {
    return { ok: false, script: null, error: 'The painter did not send a script.', dropped: 0, clamped: 0, truncated: 0 };
  }
  const rawStrokes = Array.isArray(record.strokes) ? record.strokes : [];
  const strokes: Stroke[] = [];
  for (const item of rawStrokes) {
    const stroke = validateStroke(item, painter, counter);
    if (stroke) strokes.push(stroke);
  }
  const truncated = Math.max(0, strokes.length - MAX_STROKES);
  const kept = strokes.slice(0, MAX_STROKES);
  if (kept.length < MIN_STROKES) {
    return {
      ok: false,
      script: null,
      error: 'The painter sent too few usable strokes. Try a new sitting.',
      dropped: counter.dropped,
      clamped: counter.clamped,
      truncated: 0,
    };
  }
  const rawTitle = typeof record.title === 'string' ? record.title.trim().replace(/\s+/g, ' ') : '';
  const title = (rawTitle || 'Untitled study').slice(0, 70);
  return {
    ok: true,
    script: { title, painter: painterId, strokes: kept },
    dropped: counter.dropped,
    clamped: counter.clamped,
    truncated,
  };
}

/** Parse the model's raw text reply into a checked script. */
export function parseScriptReply(text: string, painterId: PainterId): ScriptCheck {
  const parsed = parseJsonLoose<unknown>(text);
  if (parsed === null) {
    return { ok: false, script: null, error: 'The reply was not valid JSON.', dropped: 0, clamped: 0, truncated: 0 };
  }
  return validateScript(parsed, painterId);
}

// ---------------------------------------------------------------------------
// Timing

export const STROKE_WEIGHT_MS: Record<StrokeKind, number> = {
  line: 150,
  curve: 200,
  polygon: 230,
  ellipse: 200,
  hatch: 280,
  wash: 340,
  dot: 70,
  seal: 420,
};

export interface TimedStroke {
  index: number;
  stroke: Stroke;
  startMs: number;
  durationMs: number;
  endMs: number;
  /** Seeded wobble in [-1, 1] used for small brush and timeline variations. */
  wobble: number;
}

export interface Sequence {
  seed: number;
  steps: TimedStroke[];
  totalMs: number;
}

export const MIN_GAP_MS = 35;
export const MAX_GAP_MS = 80;

/** Small deterministic PRNG (mulberry32). */
export function makeRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 20261223;
  return Math.abs(Math.trunc(seed)) % 2147483647;
}

/** Same script + same seed always gives the same timeline. */
export function buildSequence(script: DrawingScript, seed: number): Sequence {
  const normalized = normalizeSeed(seed);
  const rng = makeRng(normalized + script.strokes.length * 7919);
  const steps: TimedStroke[] = [];
  let cursor = 0;
  script.strokes.forEach((stroke, index) => {
    const wobble = Math.round((rng() * 2 - 1) * 1000) / 1000;
    const base = STROKE_WEIGHT_MS[stroke.kind];
    const durationMs = Math.max(30, Math.round(base * (1 + wobble * 0.14)));
    const gap = Math.round(MIN_GAP_MS + rng() * (MAX_GAP_MS - MIN_GAP_MS));
    const startMs = cursor + (index === 0 ? 0 : gap);
    const endMs = startMs + durationMs;
    steps.push({ index, stroke, startMs, durationMs, endMs, wobble });
    cursor = endMs;
  });
  return { seed: normalized, steps, totalMs: cursor };
}

export function easeInOut(t: number): number {
  const p = clamp(t, 0, 1);
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
}

/** How far along the whole painting is at `ms`: count done, current index and its 0..1 progress. */
export function progressAt(sequence: Sequence, ms: number): { done: number; current: number; progress: number } {
  if (ms >= sequence.totalMs) return { done: sequence.steps.length, current: -1, progress: 1 };
  const steps = sequence.steps;
  let done = 0;
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    if (ms >= step.endMs) {
      done = i + 1;
      continue;
    }
    if (ms >= step.startMs) {
      return { done, current: i, progress: (ms - step.startMs) / step.durationMs };
    }
    return { done, current: -1, progress: 0 };
  }
  return { done: steps.length, current: -1, progress: 1 };
}

/** Human-friendly description of what the painter is doing right now. */
export function describeCurrent(sequence: Sequence, ms: number): string {
  const { done, current, progress } = progressAt(sequence, ms);
  if (current < 0) return done >= sequence.steps.length ? 'Finished' : `Stroke ${done} of ${sequence.steps.length}`;
  const kind = sequence.steps[current].stroke.kind;
  return `Stroke ${current + 1} of ${sequence.steps.length}: ${kind} (${Math.round(progress * 100)}%)`;
}

/** Stable fingerprint of a timeline, used by tests to prove determinism. */
export function sequenceFingerprint(sequence: Sequence): string {
  const parts = sequence.steps.map((s) => `${s.stroke.kind}:${s.startMs}:${s.durationMs}:${s.wobble}`);
  return `${sequence.seed}|${sequence.totalMs}|${parts.join(',')}`;
}

export function strokeCounts(script: DrawingScript): Record<StrokeKind, number> {
  const counts: Record<StrokeKind, number> = {
    line: 0,
    curve: 0,
    polygon: 0,
    ellipse: 0,
    hatch: 0,
    wash: 0,
    dot: 0,
    seal: 0,
  };
  for (const stroke of script.strokes) counts[stroke.kind] += 1;
  return counts;
}

export { optNum as optionalNumber };
