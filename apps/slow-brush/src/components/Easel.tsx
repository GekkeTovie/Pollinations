import { useEffect, type RefObject } from 'react';
import { drawPainting } from '../engine/render';
import type { DrawingScript, Sequence } from '../engine/script';

export const CANVAS_SIZE = 1024;

interface EaselProps {
  script: DrawingScript | null;
  sequence: Sequence | null;
  progressMs: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
}

/** The canvas on the easel. It repaints whenever the timeline or the script changes. */
export default function Easel({ script, sequence, progressMs, canvasRef }: EaselProps) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!script || !sequence) {
      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      ctx.fillStyle = '#1b1512';
      ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      return;
    }
    drawPainting(ctx, CANVAS_SIZE, script, sequence, progressMs, true);
  }, [script, sequence, progressMs, canvasRef]);

  return (
    <div className="easel-stage">
      <span className="lamp" aria-hidden="true" />
      <div className="easel-frame">
        <canvas
          ref={canvasRef}
          className="easel-canvas"
          width={CANVAS_SIZE}
          height={CANVAS_SIZE}
          data-testid="easel-canvas"
          aria-label={script ? `Canvas painting “${script.title}”` : 'Empty canvas on the easel'}
        />
      </div>
    </div>
  );
}
