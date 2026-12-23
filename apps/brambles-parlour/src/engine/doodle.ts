export const DOODLE_BOARD = '#203a33';
export const DOODLE_BOARD_RGB = { r: 32, g: 58, b: 51 } as const;

export type DoodleTool = 'chalk' | 'amber' | 'red' | 'eraser';

export interface ChalkColour {
  id: Exclude<DoodleTool, 'eraser'>;
  label: string;
  hex: string;
}

export const CHALK_COLOURS: ChalkColour[] = [
  { id: 'chalk', label: 'White chalk', hex: '#f6eedc' },
  { id: 'amber', label: 'Gaslight amber', hex: '#e9b24c' },
  { id: 'red', label: 'Sealing red', hex: '#d0472f' },
];

export const BRUSH_SIZES = [4, 9, 18] as const;
export type BrushSize = (typeof BRUSH_SIZES)[number];

export function toolColour(tool: DoodleTool): string {
  if (tool === 'eraser') return DOODLE_BOARD;
  return CHALK_COLOURS.find((c) => c.id === tool)?.hex ?? '#f6eedc';
}

export function clampBrushSize(value: number): BrushSize {
  let best: BrushSize = BRUSH_SIZES[0];
  let bestGap = Math.abs(value - best);
  for (const size of BRUSH_SIZES) {
    const gap = Math.abs(value - size);
    if (gap < bestGap) {
      best = size;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * True when at least `minPixels` pixels on the board differ from the slate background.
 * Used to refuse a blank slate before any model call. Accepts RGBA pixel data.
 */
export function hasDoodleContent(pixels: ArrayLike<number>, width: number, height: number, minPixels = 12): boolean {
  const total = Math.min(pixels.length / 4, width * height);
  if (total <= 0) return false;
  let changed = 0;
  for (let i = 0; i < total; i += 1) {
    const offset = i * 4;
    const r = pixels[offset] ?? 0;
    const g = pixels[offset + 1] ?? 0;
    const b = pixels[offset + 2] ?? 0;
    const a = pixels[offset + 3] ?? 255;
    if (a < 16) continue;
    const diff = Math.abs(r - DOODLE_BOARD_RGB.r) + Math.abs(g - DOODLE_BOARD_RGB.g) + Math.abs(b - DOODLE_BOARD_RGB.b);
    if (diff > 36) {
      changed += 1;
      if (changed >= minPixels) return true;
    }
  }
  return false;
}

/** A doodle sent to the model must be a PNG data URL of a sensible size. */
export function isPngDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('data:image/png;base64,') && value.length > 120 && value.length < 3_000_000;
}

export const EXPORT_MAX_SIDE = 768;

/**
 * Copy the drawing onto a smaller offscreen canvas and return a PNG data URL.
 * Keeps the payload small enough for a vision request while staying sharp.
 */
export function exportCanvasPng(canvas: HTMLCanvasElement, maxSide = EXPORT_MAX_SIDE): string {
  const width = canvas.width;
  const height = canvas.height;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(width * scale));
  out.height = Math.max(1, Math.round(height * scale));
  const ctx = out.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

/** True when the canvas holds a drawing (reads a small pixel sample so it is cheap to call on submit). */
export function canvasHasContent(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return hasDoodleContent(data, canvas.width, canvas.height);
}

export interface StrokePoint {
  x: number;
  y: number;
}

/** Paint one straight segment with round caps. Shared by the live pad; the eraser paints the slate colour. */
export function paintSegment(
  ctx: CanvasRenderingContext2D,
  from: StrokePoint,
  to: StrokePoint,
  tool: DoodleTool,
  size: number,
): void {
  ctx.save();
  ctx.strokeStyle = toolColour(tool);
  ctx.fillStyle = toolColour(tool);
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (tool === 'eraser') ctx.globalAlpha = 1;
  else ctx.globalAlpha = 0.94;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  if (from.x === to.x && from.y === to.y) {
    ctx.beginPath();
    ctx.arc(to.x, to.y, Math.max(0.5, size / 2), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
