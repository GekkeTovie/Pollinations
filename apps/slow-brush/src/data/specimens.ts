import { getPainter, validateScript, type DrawingScript, type PainterId } from '../engine/script';

/**
 * Hand-written studio specimens. They make zero network calls and let a signed-out visitor
 * watch the renderer paint before signing in. Each one is checked by the same validator the
 * model's script goes through.
 */
interface SpecimenSpec {
  id: string;
  title: string;
  painter: PainterId;
  prompt: string;
  seed: number;
  note: string;
  raw: unknown;
}

export interface Specimen {
  id: string;
  title: string;
  painter: PainterId;
  prompt: string;
  seed: number;
  note: string;
  script: DrawingScript;
}

const RAW_SPECIMENS: SpecimenSpec[] = [
  {
    id: 'vera-lighthouse',
    title: 'Lighthouse in fog',
    painter: 'vera',
    prompt: 'a lighthouse in fog',
    seed: 4711,
    note: 'Vera Vellum, ink & wash. Hand-written specimen script, 24 strokes.',
    raw: {
      title: 'Lighthouse in fog',
      strokes: [
        { kind: 'wash', color: 'ink', x: 0, y: 0, w: 100, h: 34, opacity: 0.06 },
        { kind: 'wash', color: 'ink', x: 2, y: 28, w: 96, h: 14, opacity: 0.1 },
        { kind: 'wash', color: 'ink', x: 0, y: 52, w: 100, h: 18, opacity: 0.07 },
        { kind: 'wash', color: 'ink', x: 74, y: 12, w: 24, h: 26, opacity: 0.12 },
        { kind: 'wash', color: 'ink', x: 4, y: 78, w: 36, h: 9, opacity: 0.24 },
        { kind: 'wash', color: 'ink', x: 44, y: 42, w: 12, h: 38, opacity: 0.14 },
        { kind: 'polygon', color: 'ink', points: [[45, 80], [47.5, 40], [52.5, 40], [55, 80]], fill: false, width: 1.5 },
        { kind: 'line', color: 'ink', x1: 44, y1: 40, x2: 56, y2: 40, width: 2.4 },
        { kind: 'polygon', color: 'ink', points: [[47, 40], [47.8, 31], [52.2, 31], [53, 40]], fill: false, width: 1.2 },
        { kind: 'line', color: 'ink', x1: 46.6, y1: 31, x2: 53.4, y2: 31, width: 2.2 },
        { kind: 'line', color: 'ink', x1: 50, y1: 31, x2: 50, y2: 26, width: 1.1 },
        { kind: 'line', color: 'vermilion', x1: 47, y1: 33, x2: 18, y2: 15, width: 0.9 },
        { kind: 'line', color: 'vermilion', x1: 53, y1: 33, x2: 84, y2: 14, width: 0.9 },
        { kind: 'dot', color: 'vermilion', x: 49, y: 35, r: 3.2 },
        { kind: 'line', color: 'vermilion', x1: 41, y1: 35, x2: 22, y2: 23, width: 0.5 },
        { kind: 'curve', color: 'ink', points: [[45.5, 48], [48.5, 46.5], [51.5, 48.5], [54.5, 47]], width: 0.7 },
        { kind: 'hatch', color: 'ink', x: 5, y: 84, w: 88, h: 9, angle: 0, gap: 2.6, width: 0.55 },
        { kind: 'curve', color: 'ink', points: [[8, 86], [20, 84.4], [34, 86.2], [46, 85]], width: 1.1 },
        { kind: 'curve', color: 'ink', points: [[58, 88], [70, 86.2], [82, 88], [94, 86.4]], width: 1.1 },
        { kind: 'curve', color: 'ink', points: [[26, 18], [28, 16.6], [30, 18]], width: 0.7 },
        { kind: 'curve', color: 'ink', points: [[62, 22], [64, 20.6], [66.5, 22]], width: 0.7 },
        { kind: 'curve', color: 'ink', points: [[72, 26], [74, 25], [75.8, 26]], width: 0.6 },
        { kind: 'dot', color: 'ink', x: 20, y: 78, r: 2.4 },
        { kind: 'seal', color: 'vermilion', x: 87, y: 88, size: 7, label: 'VV' },
      ],
    },
  },
  {
    id: 'pip-tram',
    title: 'The last tram',
    painter: 'pip',
    prompt: 'the last tram',
    seed: 812,
    note: 'Pip Poster, flat gouache. Hand-written specimen script, 30 strokes.',
    raw: {
      title: 'The last tram',
      strokes: [
        { kind: 'wash', color: 'navy', x: 0, y: 0, w: 100, h: 60, opacity: 0.42 },
        { kind: 'ellipse', color: 'mustard', cx: 80, cy: 17, rx: 7.5, ry: 7.5, fill: true, width: 0.5 },
        { kind: 'wash', color: 'ink', x: 0, y: 73, w: 100, h: 27, opacity: 0.55 },
        { kind: 'polygon', color: 'navy', points: [[2, 58], [2, 36], [14, 36], [14, 46], [24, 46], [24, 26], [36, 26], [36, 58]], fill: true, width: 0.5 },
        { kind: 'polygon', color: 'ink', points: [[74, 58], [74, 40], [86, 40], [86, 32], [98, 32], [98, 58]], fill: true, width: 0.5 },
        { kind: 'dot', color: 'mustard', x: 8, y: 42, r: 1.3 },
        { kind: 'dot', color: 'mustard', x: 18, y: 52, r: 1.3 },
        { kind: 'dot', color: 'mustard', x: 28, y: 34, r: 1.6 },
        { kind: 'dot', color: 'mustard', x: 32, y: 44, r: 1.3 },
        { kind: 'dot', color: 'mustard', x: 80, y: 46, r: 1.3 },
        { kind: 'dot', color: 'mustard', x: 92, y: 38, r: 1.5 },
        { kind: 'dot', color: 'mustard', x: 46, y: 12, r: 0.9 },
        { kind: 'dot', color: 'mustard', x: 58, y: 20, r: 0.8 },
        { kind: 'dot', color: 'mustard', x: 24, y: 14, r: 0.8 },
        { kind: 'polygon', color: 'tomato', points: [[20, 50], [62, 50], [67, 58], [65, 69], [17, 69], [15, 58]], fill: true, width: 0.6 },
        { kind: 'line', color: 'navy', x1: 19, y1: 50, x2: 63, y2: 50, width: 1.8 },
        { kind: 'polygon', color: 'mustard', points: [[23, 54], [33, 54], [33, 63], [21, 63]], fill: true, width: 0.4 },
        { kind: 'polygon', color: 'mustard', points: [[37, 54], [45, 54], [45, 63], [35, 63]], fill: true, width: 0.4 },
        { kind: 'polygon', color: 'mustard', points: [[49, 54], [57, 54], [57, 63], [47, 63]], fill: true, width: 0.4 },
        { kind: 'line', color: 'ink', x1: 65, y1: 58, x2: 84, y2: 38, width: 1 },
        { kind: 'dot', color: 'mustard', x: 84, y: 37, r: 1.6 },
        { kind: 'ellipse', color: 'ink', cx: 27, cy: 71, rx: 5, ry: 5, fill: true, width: 0.4 },
        { kind: 'ellipse', color: 'ink', cx: 57, cy: 71, rx: 5, ry: 5, fill: true, width: 0.4 },
        { kind: 'dot', color: 'mustard', x: 27, y: 71, r: 1.6 },
        { kind: 'dot', color: 'mustard', x: 57, y: 71, r: 1.6 },
        { kind: 'line', color: 'ink', x1: 4, y1: 78, x2: 98, y2: 75, width: 1.3 },
        { kind: 'line', color: 'ink', x1: 4, y1: 83, x2: 98, y2: 80, width: 1.3 },
        { kind: 'line', color: 'teal', x1: 8, y1: 93, x2: 92, y2: 90, width: 2 },
        { kind: 'dot', color: 'tomato', x: 64, y: 61, r: 1.7 },
        { kind: 'seal', color: 'tomato', x: 86, y: 88, size: 7, label: 'PP' },
      ],
    },
  },
  {
    id: 'moss-pears',
    title: 'Three pears on a windowsill',
    painter: 'moss',
    prompt: 'three pears on a windowsill',
    seed: 2299,
    note: 'Moss, botanical watercolour. Hand-written specimen script, 42 strokes.',
    raw: {
      title: 'Three pears on a windowsill',
      strokes: [
        { kind: 'wash', color: 'sky', x: 0, y: 4, w: 100, h: 52, opacity: 0.3 },
        { kind: 'wash', color: 'sky', x: 60, y: 10, w: 34, h: 22, opacity: 0.16 },
        { kind: 'wash', color: 'clay', x: 0, y: 66, w: 100, h: 22, opacity: 0.32 },
        { kind: 'wash', color: 'clay', x: 0, y: 84, w: 100, h: 8, opacity: 0.24 },
        { kind: 'line', color: 'ink', x1: 12, y1: 8, x2: 12, y2: 86, width: 1.2 },
        { kind: 'line', color: 'ink', x1: 88, y1: 8, x2: 88, y2: 86, width: 1.2 },
        { kind: 'line', color: 'ink', x1: 12, y1: 20, x2: 88, y2: 20, width: 1.2 },
        { kind: 'wash', color: 'sage', x: 19, y: 44, w: 24, h: 28, opacity: 0.26 },
        { kind: 'ellipse', color: 'sage', cx: 31, cy: 59, rx: 10.5, ry: 13.5, fill: true, width: 0.5 },
        { kind: 'wash', color: 'sage', x: 23, y: 48, w: 11, h: 18, opacity: 0.2 },
        { kind: 'ellipse', color: 'clay', cx: 53, cy: 55, rx: 10.5, ry: 14.5, fill: true, width: 0.5 },
        { kind: 'wash', color: 'clay', x: 45, y: 45, w: 12, h: 18, opacity: 0.22 },
        { kind: 'ellipse', color: 'sage', cx: 74, cy: 61, rx: 9.5, ry: 12.5, fill: true, width: 0.5 },
        { kind: 'wash', color: 'plum', x: 67, y: 52, w: 12, h: 19, opacity: 0.16 },
        { kind: 'curve', color: 'ink', points: [[31, 45], [31.6, 41], [33.5, 37.5]], width: 1 },
        { kind: 'curve', color: 'ink', points: [[53, 40.5], [53.4, 36], [55.4, 33]], width: 1 },
        { kind: 'curve', color: 'ink', points: [[74, 48.5], [75, 44], [77.4, 41]], width: 1 },
        { kind: 'polygon', color: 'sage', points: [[33.5, 37.5], [39, 35], [37.5, 40.5]], fill: true, width: 0.5 },
        { kind: 'polygon', color: 'plum', points: [[55.4, 33], [60.5, 31.5], [58.4, 36.5]], fill: true, width: 0.5 },
        { kind: 'polygon', color: 'sage', points: [[77.4, 41], [83, 40.5], [80.4, 45]], fill: true, width: 0.5 },
        { kind: 'curve', color: 'ink', points: [[26, 56], [29, 53.5], [32.5, 53]], width: 0.6 },
        { kind: 'curve', color: 'ink', points: [[48, 52], [51, 49.5], [54.5, 49]], width: 0.6 },
        { kind: 'curve', color: 'ink', points: [[70, 58], [73, 56], [76.5, 55.5]], width: 0.6 },
        { kind: 'wash', color: 'ink', x: 20, y: 74, w: 12, h: 4, opacity: 0.14 },
        { kind: 'wash', color: 'ink', x: 46, y: 73, w: 12, h: 4, opacity: 0.14 },
        { kind: 'wash', color: 'ink', x: 66, y: 75, w: 12, h: 4, opacity: 0.14 },
        { kind: 'dot', color: 'sky', x: 22, y: 30, r: 1.5 },
        { kind: 'dot', color: 'sky', x: 66, y: 26, r: 1.8 },
        { kind: 'dot', color: 'sky', x: 78, y: 34, r: 1.2 },
        { kind: 'dot', color: 'clay', x: 28, y: 66, r: 1.1 },
        { kind: 'dot', color: 'clay', x: 55, y: 63, r: 1.2 },
        { kind: 'dot', color: 'sage', x: 39, y: 70, r: 1 },
        { kind: 'dot', color: 'sage', x: 62, y: 73, r: 1.1 },
        { kind: 'dot', color: 'plum', x: 70, y: 68, r: 0.9 },
        { kind: 'dot', color: 'plum', x: 33, y: 38.5, r: 1.1 },
        { kind: 'dot', color: 'sage', x: 15, y: 46, r: 1.6 },
        { kind: 'dot', color: 'sage', x: 84, y: 52, r: 1.8 },
        { kind: 'curve', color: 'sage', points: [[14, 44], [16, 40], [19, 39]], width: 0.9 },
        { kind: 'curve', color: 'sage', points: [[82, 54], [84, 49], [87, 47]], width: 0.9 },
        { kind: 'line', color: 'ink', x1: 22, y1: 86, x2: 80, y2: 86, width: 0.8 },
        { kind: 'seal', color: 'plum', x: 84, y: 89, size: 7, label: 'M' },
      ],
    },
  },
];

export const SPECIMENS: Specimen[] = RAW_SPECIMENS.map((spec) => {
  const checked = validateScript(spec.raw, spec.painter);
  if (!checked.ok || !checked.script) throw new Error(`Specimen ${spec.id} failed validation: ${checked.error ?? 'unknown'}`);
  return {
    id: spec.id,
    title: spec.title,
    painter: spec.painter,
    prompt: spec.prompt,
    seed: spec.seed,
    note: `${getPainter(spec.painter).name}, ${getPainter(spec.painter).role}. Hand-written specimen script, ${checked.script.strokes.length} strokes.`,
    script: checked.script,
  };
});
