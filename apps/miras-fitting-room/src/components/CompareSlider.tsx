import { useState } from 'react';

interface Props {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel?: string;
  afterLabel?: string;
}

/** Curtain-wipe comparison: drag the curtain to show more of the try-on picture. */
export default function CompareSlider({ beforeSrc, afterSrc, beforeLabel = 'Before', afterLabel = 'After' }: Props) {
  const [wipe, setWipe] = useState(52);

  return (
    <div className="compare" data-testid="compare">
      <div className="compare-frame">
        <img className="compare-img" src={beforeSrc} alt={`${beforeLabel}: your photo`} draggable={false} />
        <div className="compare-after" style={{ clipPath: `inset(0 0 0 ${wipe}%)` }}>
          <img className="compare-img" src={afterSrc} alt={`${afterLabel}: the try-on picture`} draggable={false} />
        </div>
        <div className="compare-curtain" style={{ left: `${wipe}%` }} aria-hidden="true">
          <span className="curtain-rod" />
          <span className="curtain-fabric" />
          <span className="curtain-knob">↔</span>
        </div>
        <span className="compare-tag compare-tag-before">{beforeLabel}</span>
        <span className="compare-tag compare-tag-after">{afterLabel}</span>
      </div>
      <label className="compare-range-label">
        <span>Drag the curtain</span>
        <input
          className="compare-range"
          data-testid="wipe-range"
          type="range"
          min={0}
          max={100}
          value={wipe}
          aria-label="Curtain position: drag to compare before and after"
          onChange={(event) => setWipe(Number(event.target.value))}
        />
      </label>
    </div>
  );
}
