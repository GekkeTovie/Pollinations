import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BRUSH_SIZES,
  CHALK_COLOURS,
  DOODLE_BOARD,
  canvasHasContent,
  exportCanvasPng,
  paintSegment,
  type BrushSize,
  type DoodleTool,
  type StrokePoint,
} from '../engine/doodle';

export interface DoodlePadApi {
  getPng: () => string | null;
  hasContent: () => boolean;
  clear: () => void;
}

interface Props {
  disabled?: boolean;
  onApi: (api: DoodlePadApi | null) => void;
}

const BOARD_SIZE = 720;
const MAX_UNDO = 8;

function toBoardPoint(canvas: HTMLCanvasElement, event: React.PointerEvent<HTMLCanvasElement>): StrokePoint {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: Math.max(0, Math.min(canvas.width, (event.clientX - rect.left) * scaleX)),
    y: Math.max(0, Math.min(canvas.height, (event.clientY - rect.top) * scaleY)),
  };
}

/** Chalk-and-slate drawing pad. The board is fixed at 720x720 and scaled by CSS. */
export function DoodlePad({ disabled = false, onApi }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<StrokePoint | null>(null);
  const undoRef = useRef<ImageData[]>([]);
  const [tool, setTool] = useState<DoodleTool>('chalk');
  const [size, setSize] = useState<BrushSize>(9);
  const [strokes, setStrokes] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const toolRef = useRef<DoodleTool>('chalk');
  const sizeRef = useRef<BrushSize>(9);
  toolRef.current = tool;
  sizeRef.current = size;

  const paintBoard = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !ctx) return;
    ctx.save();
    ctx.fillStyle = DOODLE_BOARD;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = BOARD_SIZE;
    canvas.height = BOARD_SIZE;
    paintBoard();
    undoRef.current = [];
    setCanUndo(false);
    setStrokes(0);
    const api: DoodlePadApi = {
      getPng: () => {
        if (!canvasHasContent(canvas)) return null;
        return exportCanvasPng(canvas);
      },
      hasContent: () => canvasHasContent(canvas),
      clear: () => {
        paintBoard();
        undoRef.current = [];
        setCanUndo(false);
        setStrokes(0);
      },
    };
    onApi(api);
    return () => onApi(null);
  }, [onApi, paintBoard]);

  const snapshot = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { willReadFrequently: true });
    if (!canvas || !ctx) return;
    try {
      undoRef.current.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
      setCanUndo(true);
    } catch {
      // The drawing still works if the browser refuses a snapshot.
    }
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    event.preventDefault();
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a nice-to-have.
    }
    snapshot();
    const point = toBoardPoint(canvas, event);
    drawingRef.current = true;
    lastPointRef.current = point;
    paintSegment(ctx, point, point, toolRef.current, sizeRef.current);
    setStrokes((n) => n + 1);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const next = toBoardPoint(canvas, event);
    const last = lastPointRef.current ?? next;
    paintSegment(ctx, last, next, toolRef.current, sizeRef.current);
    lastPointRef.current = next;
  };

  const endStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    try {
      canvasRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Already released.
    }
  };

  const undo = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const previous = undoRef.current.pop();
    if (!canvas || !ctx || !previous) return;
    ctx.putImageData(previous, 0, 0);
    setCanUndo(undoRef.current.length > 0);
    setStrokes((n) => Math.max(0, n - 1));
  };

  const clear = () => {
    if (disabled) return;
    paintBoard();
    undoRef.current = [];
    setCanUndo(false);
    setStrokes(0);
  };

  return (
    <div className="doodle-pad">
      <div className="pad-frame">
        <canvas
          ref={canvasRef}
          className="pad-canvas"
          aria-label="Doodle slate. Draw with mouse, pen or finger."
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          onPointerLeave={endStroke}
        />
        <span className="pad-chalk-tray" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div className="pad-tools" role="toolbar" aria-label="Doodle tools">
        <div className="tool-group" role="group" aria-label="Chalk colour">
          {CHALK_COLOURS.map((colour) => (
            <button
              key={colour.id}
              type="button"
              className={`tool-swatch${tool === colour.id ? ' is-active' : ''}`}
              style={{ ['--swatch' as string]: colour.hex }}
              aria-pressed={tool === colour.id}
              aria-label={colour.label}
              title={colour.label}
              disabled={disabled}
              onClick={() => setTool(colour.id)}
            >
              <span aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="tool-group" role="group" aria-label="Chalk thickness">
          {BRUSH_SIZES.map((value, index) => (
            <button
              key={value}
              type="button"
              className={`tool-size${size === value ? ' is-active' : ''}`}
              aria-pressed={size === value}
              aria-label={['Thin chalk', 'Medium chalk', 'Broad chalk'][index]}
              title={['Thin chalk', 'Medium chalk', 'Broad chalk'][index]}
              disabled={disabled}
              onClick={() => setSize(value)}
            >
              <span style={{ width: value + 2, height: value + 2 }} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="tool-group" role="group" aria-label="Board actions">
          <button
            type="button"
            className={`tool-text${tool === 'eraser' ? ' is-active' : ''}`}
            aria-pressed={tool === 'eraser'}
            disabled={disabled}
            onClick={() => setTool(tool === 'eraser' ? 'chalk' : 'eraser')}
          >
            Eraser
          </button>
          <button type="button" className="tool-text" disabled={disabled || !canUndo} onClick={undo}>
            Undo
          </button>
          <button type="button" className="tool-text" disabled={disabled || strokes === 0} onClick={clear}>
            Wipe slate
          </button>
        </div>
      </div>
    </div>
  );
}
