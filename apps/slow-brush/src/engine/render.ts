import { getPainter, makeRng, PALETTE, progressAt, type DrawingScript, type PainterSpec, type Sequence, type Stroke, type TimedStroke, type Point } from './script';

export function toPx(value: number, size: number): number {
  return (value / 100) * size;
}

function colour(color: string): string {
  return PALETTE[color] ?? '#1d1a17';
}

/** Sample a smooth Catmull-Rom curve through the points into a dense polyline (unit coordinates 0..100). */
export function sampleCurve(points: Point[], perSpan = 12): Point[] {
  if (points.length < 2) return points.slice();
  if (points.length === 2) return [points[0], points[1]];
  const padded: Point[] = [points[0], ...points, points[points.length - 1]];
  const out: Point[] = [];
  for (let i = 0; i < padded.length - 3; i += 1) {
    const p0 = padded[i];
    const p1 = padded[i + 1];
    const p2 = padded[i + 2];
    const p3 = padded[i + 3];
    for (let s = 0; s < perSpan; s += 1) {
      const t = s / perSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Truncate a polyline to the first `progress` (0..1) of its length. */
export function partialPolyline(points: Point[], progress: number): Point[] {
  if (points.length <= 1) return points.slice();
  const p = Math.min(1, Math.max(0, progress));
  if (p <= 0) return [points[0]];
  if (p >= 1) return points.slice();
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    const len = Math.hypot(dx, dy);
    lengths.push(len);
    total += len;
  }
  if (total === 0) return [points[0]];
  let remaining = total * p;
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const len = lengths[i - 1];
    if (remaining >= len) {
      out.push(points[i]);
      remaining -= len;
    } else {
      const t = len === 0 ? 0 : remaining / len;
      out.push([points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t]);
      break;
    }
  }
  return out;
}

/** Parallel hatch lines clipped later to the rectangle. Returned in unit coordinates. */
export function hatchLines(x: number, y: number, w: number, h: number, angle: number, gap: number): Array<[Point, Point]> {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rad = (angle * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;
  const radius = Math.hypot(w, h) / 2;
  const step = Math.max(0.5, gap);
  const lines: Array<[Point, Point]> = [];
  let d = -radius;
  let guard = 0;
  while (d <= radius && guard < 400) {
    const px = cx + nx * d;
    const py = cy + ny * d;
    lines.push([
      [px - ux * radius, py - uy * radius],
      [px + ux * radius, py + uy * radius],
    ]);
    d += step;
    guard += 1;
  }
  return lines;
}

export function strokeCentre(stroke: Stroke): Point {
  switch (stroke.kind) {
    case 'line':
      return [stroke.x1, stroke.y1];
    case 'curve':
      return stroke.points[0];
    case 'polygon':
      return stroke.points[0];
    case 'ellipse':
      return [stroke.cx - stroke.rx, stroke.cy];
    case 'hatch':
      return [stroke.x, stroke.y];
    case 'wash':
      return [stroke.x, stroke.y];
    case 'dot':
      return [stroke.x, stroke.y];
    case 'seal':
      return [stroke.x - stroke.size, stroke.y - stroke.size];
  }
}

/** Where the brush tip is for a stroke at `progress` (0..1). Used for the visible brush. */
export function brushTip(stroke: Stroke, progress: number): Point {
  const p = Math.min(1, Math.max(0, progress));
  switch (stroke.kind) {
    case 'line':
      return [stroke.x1 + (stroke.x2 - stroke.x1) * p, stroke.y1 + (stroke.y2 - stroke.y1) * p];
    case 'curve': {
      const pts = partialPolyline(sampleCurve(stroke.points), p);
      return pts[pts.length - 1] ?? stroke.points[0];
    }
    case 'polygon': {
      const ring = [...stroke.points, stroke.points[0]];
      const pts = partialPolyline(ring, p);
      return pts[pts.length - 1] ?? stroke.points[0];
    }
    case 'ellipse': {
      const a = -Math.PI / 2 + p * Math.PI * 2;
      return [stroke.cx + Math.cos(a) * stroke.rx, stroke.cy + Math.sin(a) * stroke.ry];
    }
    case 'hatch':
      return [stroke.x + stroke.w * p, stroke.y + stroke.h / 2];
    case 'wash': {
      // The wash brush sweeps left to right across the middle.
      return [stroke.x + stroke.w * p, stroke.y + stroke.h / 2];
    }
    case 'dot':
      return [stroke.x, stroke.y];
    case 'seal': {
      const a = p * Math.PI * 2;
      return [stroke.x + Math.cos(a) * stroke.size, stroke.y + Math.sin(a) * stroke.size];
    }
  }
}

function drawWash(ctx: CanvasRenderingContext2D, size: number, stroke: Extract<Stroke, { kind: 'wash' }>, progress: number): void {
  const x = toPx(stroke.x, size);
  const y = toPx(stroke.y, size);
  const w = toPx(stroke.w, size);
  const h = toPx(stroke.h, size);
  const p = Math.min(1, Math.max(0.02, progress));
  ctx.save();
  ctx.globalAlpha = stroke.opacity * p;
  ctx.fillStyle = colour(stroke.color);
  const blur = Math.max(2, size * 0.012);
  if (typeof ctx.filter === 'string') ctx.filter = `blur(${blur}px)`;
  ctx.beginPath();
  const r = Math.min(w, h) * 0.18;
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.restore();
}

function drawStroke(ctx: CanvasRenderingContext2D, size: number, stroke: Stroke, progress: number, wobble: number): void {
  const p = Math.min(1, Math.max(0, progress));
  if (p <= 0) return;
  const fill = colour(stroke.color);

  switch (stroke.kind) {
    case 'line': {
      const x1 = toPx(stroke.x1, size);
      const y1 = toPx(stroke.y1, size);
      const x2 = toPx(stroke.x1 + (stroke.x2 - stroke.x1) * p, size);
      const y2 = toPx(stroke.y1 + (stroke.y2 - stroke.y1) * p, size);
      ctx.save();
      ctx.strokeStyle = fill;
      ctx.lineWidth = (stroke.width / 100) * size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
      return;
    }
    case 'curve': {
      const sampled = sampleCurve(stroke.points);
      const pts = partialPolyline(sampled, p);
      if (pts.length < 2) return;
      ctx.save();
      ctx.strokeStyle = fill;
      ctx.lineWidth = (stroke.width / 100) * size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(toPx(pts[0][0], size), toPx(pts[0][1], size));
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(toPx(pts[i][0], size), toPx(pts[i][1], size));
      ctx.stroke();
      ctx.restore();
      return;
    }
    case 'polygon': {
      ctx.save();
      ctx.globalAlpha = Math.max(0.08, p);
      ctx.beginPath();
      stroke.points.forEach((pt, i) => {
        const x = toPx(pt[0], size);
        const y = toPx(pt[1], size);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      if (stroke.fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      } else {
        ctx.strokeStyle = fill;
        ctx.lineWidth = (stroke.width / 100) * size;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    case 'ellipse': {
      ctx.save();
      ctx.globalAlpha = Math.max(0.08, p);
      ctx.beginPath();
      ctx.ellipse(toPx(stroke.cx, size), toPx(stroke.cy, size), Math.max(1, toPx(stroke.rx, size)), Math.max(1, toPx(stroke.ry, size)), 0, 0, Math.PI * 2);
      if (stroke.fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      } else {
        ctx.strokeStyle = fill;
        ctx.lineWidth = (stroke.width / 100) * size;
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    case 'hatch': {
      const lines = hatchLines(stroke.x, stroke.y, stroke.w, stroke.h, stroke.angle, stroke.gap);
      const shown = Math.max(1, Math.ceil(lines.length * p));
      ctx.save();
      ctx.beginPath();
      ctx.rect(toPx(stroke.x, size), toPx(stroke.y, size), toPx(stroke.w, size), toPx(stroke.h, size));
      ctx.clip();
      ctx.strokeStyle = fill;
      ctx.lineWidth = (stroke.width / 100) * size;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.85;
      for (let i = 0; i < shown && i < lines.length; i += 1) {
        const [a, b] = lines[i];
        ctx.beginPath();
        ctx.moveTo(toPx(a[0], size), toPx(a[1], size));
        ctx.lineTo(toPx(b[0], size), toPx(b[1], size));
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    case 'wash':
      drawWash(ctx, size, stroke, p);
      return;
    case 'dot': {
      const x = toPx(stroke.x, size);
      const y = toPx(stroke.y, size);
      const r = Math.max(0.6, toPx(stroke.r, size) * (0.55 + 0.45 * p));
      ctx.save();
      ctx.globalAlpha = Math.max(0.1, p);
      const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
      g.addColorStop(0, fill);
      g.addColorStop(0.72, fill);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }
    case 'seal': {
      const cx = toPx(stroke.x, size);
      const cy = toPx(stroke.y, size);
      const half = toPx(stroke.size, size) / 2;
      ctx.save();
      ctx.globalAlpha = Math.max(0.1, p);
      ctx.translate(cx, cy);
      ctx.rotate((-0.08 + wobble * 0.05) * Math.PI);
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(-half, -half, half * 2, half * 2, half * 0.24);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,250,240,0.55)';
      ctx.lineWidth = Math.max(1, half * 0.09);
      ctx.beginPath();
      ctx.roundRect(-half * 0.82, -half * 0.82, half * 1.64, half * 1.64, half * 0.16);
      ctx.stroke();
      ctx.fillStyle = '#f6efe0';
      ctx.font = `700 ${Math.round(half * 0.86)}px Georgia, 'Times New Roman', serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stroke.label, 0, half * 0.06);
      ctx.restore();
      return;
    }
  }
}

function grainTile(seed: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 180;
  tile.height = 180;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  const image = tctx.createImageData(180, 180);
  const rng = makeRng(seed + 991);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = rng();
    const dark = v < 0.5;
    image.data[i] = dark ? 40 : 255;
    image.data[i + 1] = dark ? 34 : 250;
    image.data[i + 2] = dark ? 28 : 238;
    image.data[i + 3] = Math.round(Math.abs(v - 0.5) * 2 * 26);
  }
  tctx.putImageData(image, 0, 0);
  return tile;
}

/** Paper, paper grain and a soft corner vignette for one painter. */
export function drawPaper(ctx: CanvasRenderingContext2D, size: number, painter: PainterSpec, seed: number): void {
  ctx.save();
  ctx.fillStyle = painter.paper;
  ctx.fillRect(0, 0, size, size);
  // Warm lamp light from the upper left.
  const glow = ctx.createRadialGradient(size * 0.28, size * 0.2, size * 0.05, size * 0.45, size * 0.45, size * 0.85);
  glow.addColorStop(0, 'rgba(255,241,208,0.42)');
  glow.addColorStop(0.55, 'rgba(255,236,196,0.08)');
  glow.addColorStop(1, 'rgba(60,40,20,0.16)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  const tile = grainTile(seed);
  if (tile) {
    const pattern = ctx.createPattern(tile, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, size, size);
    }
  }
  ctx.restore();
}

function drawVignette(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.save();
  const v = ctx.createRadialGradient(size / 2, size / 2, size * 0.42, size / 2, size / 2, size * 0.74);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(20,12,6,0.22)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();
}

function drawBrushTip(ctx: CanvasRenderingContext2D, size: number, step: TimedStroke, progress: number): void {
  const [tx, ty] = brushTip(step.stroke, progress);
  const x = toPx(tx, size);
  const y = toPx(ty, size);
  const radius = size * 0.011;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius * 1.85, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 214, 140, 0.34)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = colour(step.stroke.color);
  ctx.fill();
  ctx.lineWidth = Math.max(1, size * 0.0022);
  ctx.strokeStyle = 'rgba(255, 236, 200, 0.9)';
  ctx.stroke();
  ctx.restore();
}

/** Paint the whole script up to `ms`. When `showBrush` is true, the brush tip is visible during a stroke. */
export function drawPainting(
  ctx: CanvasRenderingContext2D,
  size: number,
  script: DrawingScript,
  sequence: Sequence,
  ms: number,
  showBrush = true,
): void {
  const painter = getPainter(script.painter);
  ctx.clearRect(0, 0, size, size);
  drawPaper(ctx, size, painter, sequence.seed);
  const { done, current, progress } = progressAt(sequence, ms);
  // Faint pencil sketch marks under the painting (part of the studio's charm).
  ctx.save();
  ctx.strokeStyle = 'rgba(70, 54, 36, 0.08)';
  ctx.lineWidth = Math.max(1, size * 0.0016);
  ctx.strokeRect(size * 0.045, size * 0.045, size * 0.91, size * 0.91);
  ctx.restore();
  for (let i = 0; i < done; i += 1) {
    const step = sequence.steps[i];
    drawStroke(ctx, size, step.stroke, 1, step.wobble);
  }
  if (current >= 0) {
    const step = sequence.steps[current];
    drawStroke(ctx, size, step.stroke, progress, step.wobble);
    if (showBrush) drawBrushTip(ctx, size, step, progress);
  }
  drawVignette(ctx, size);
}
