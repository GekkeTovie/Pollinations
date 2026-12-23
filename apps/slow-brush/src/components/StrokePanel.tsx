import { STROKE_KINDS, strokeCounts, type DrawingScript, type StrokeKind } from '../engine/script';

const KIND_LABELS: Record<StrokeKind, string> = {
  line: 'Line',
  curve: 'Curve',
  polygon: 'Polygon',
  ellipse: 'Ellipse',
  hatch: 'Hatch',
  wash: 'Wash',
  dot: 'Dot',
  seal: 'Seal',
};

const KIND_BLURB: Record<StrokeKind, string> = {
  line: 'straight brush lines',
  curve: 'smooth hand-drawn curves',
  polygon: 'filled or outlined shapes',
  ellipse: 'round shapes',
  hatch: 'parallel shading lines',
  wash: 'soft translucent colour',
  dot: 'dabs, lamps and dew',
  seal: 'the painter’s stamp',
};

interface StrokePanelProps {
  script: DrawingScript;
  dropped?: number;
  clamped?: number;
  truncated?: number;
}

/** "How the model drew this": stroke counts by kind, straight from the checked script. */
export default function StrokePanel({ script, dropped = 0, clamped = 0, truncated = 0 }: StrokePanelProps) {
  const counts = strokeCounts(script);
  const total = script.strokes.length;
  const max = Math.max(1, ...STROKE_KINDS.map((k) => counts[k]));
  const rows = STROKE_KINDS.filter((k) => counts[k] > 0);
  return (
    <section className="card stroke-card" aria-labelledby="stroke-heading" data-testid="stroke-panel">
      <div className="card-head">
        <h2 id="stroke-heading">How the model drew this</h2>
        <span className="tag">{total} strokes</span>
      </div>
      <p className="small muted">
        The text model wrote a drawing script, not a picture. Each command below became one visible brushstroke.
      </p>
      <ul className="stroke-list">
        {rows.map((kind) => (
          <li key={kind} className="stroke-row" title={KIND_BLURB[kind]}>
            <span className="stroke-label">{KIND_LABELS[kind]}</span>
            <span className="stroke-bar-wrap" aria-hidden="true">
              <span className="stroke-bar" style={{ width: `${Math.round((counts[kind] / max) * 100)}%` }} />
            </span>
            <span className="stroke-count">{counts[kind]}</span>
          </li>
        ))}
      </ul>
      {(dropped > 0 || clamped > 0 || truncated > 0) && (
        <p className="small muted tidy-note">
          Studio tidy-up: {dropped > 0 ? `${dropped} unusable stroke${dropped === 1 ? '' : 's'} dropped` : ''}
          {dropped > 0 && (clamped > 0 || truncated > 0) ? ', ' : ''}
          {clamped > 0 ? `${clamped} value${clamped === 1 ? '' : 's'} pulled back inside the sheet` : ''}
          {clamped > 0 && truncated > 0 ? ', ' : ''}
          {truncated > 0 ? `${truncated} over the 160-stroke cap removed` : ''}.
        </p>
      )}
    </section>
  );
}
