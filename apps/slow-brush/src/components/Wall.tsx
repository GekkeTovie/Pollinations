import { useEffect, useRef } from 'react';
import { drawPainting } from '../engine/render';
import { buildSequence, getPainter } from '../engine/script';
import type { WallEntry } from '../engine/gallery';

interface ThumbProps {
  entry: WallEntry;
  onOpen: (entry: WallEntry) => void;
}

function WallThumbCanvas({ entry }: { entry: WallEntry }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const sequence = buildSequence(entry.script, entry.seed);
    drawPainting(ctx, 180, entry.script, sequence, sequence.totalMs, false);
  }, [entry]);
  return <canvas ref={ref} width={180} height={180} className="wall-thumb-canvas" aria-hidden="true" />;
}

function WallThumb({ entry, onOpen }: ThumbProps) {
  const painter = getPainter(entry.painter);
  return (
    <button
      type="button"
      className="wall-item"
      onClick={() => onOpen(entry)}
      title={`Open “${entry.title}” by ${painter.name} on the easel`}
      data-testid="wall-item"
    >
      <span className="wall-thumb">
        <WallThumbCanvas entry={entry} />
      </span>
      <span className="wall-item-title">{entry.title}</span>
      <span className="wall-item-meta">{painter.name}</span>
    </button>
  );
}

interface WallProps {
  entries: WallEntry[];
  onOpen: (entry: WallEntry) => void;
}

/** The studio wall: the player's last six live paintings, re-rendered from their scripts. */
export default function Wall({ entries, onOpen }: WallProps) {
  return (
    <section className="card wall-card" aria-labelledby="wall-heading" data-testid="wall">
      <div className="card-head">
        <h2 id="wall-heading">Your studio wall</h2>
        <span className="tag">{entries.length} / 6</span>
      </div>
      {entries.length === 0 ? (
        <p className="small muted">
          Finished live paintings hang here. Each one is kept as its drawing script, so the studio can paint it again
          for you later.
        </p>
      ) : (
        <div className="wall-grid">
          {entries.map((entry) => (
            <WallThumb key={entry.id} entry={entry} onOpen={onOpen} />
          ))}
        </div>
      )}
    </section>
  );
}
