import {
  bloomsFor,
  dewdropsFor,
  flowerColour,
  leavesFor,
  stemHeightFor,
  stemPoint,
  VIEW_H,
  VIEW_W,
} from '../engine/garden';
import {
  ahaCount,
  canHarvest,
  HARVEST_MIN_QUESTIONS,
  questionsAsked,
  quillCards,
  stageFor,
  type GardenSession,
} from '../engine/session';

interface GardenPanelProps {
  session: GardenSession;
  busy: boolean;
  onHarvest: () => void;
}

export default function GardenPanel({ session, busy, onHarvest }: GardenPanelProps) {
  const count = questionsAsked(session);
  const stage = stageFor(count);
  const leaves = leavesFor(count);
  const ahaQuestions = quillCards(session)
    .map((card, index) => (card.aha ? index + 1 : 0))
    .filter((n) => n > 0);
  const blooms = bloomsFor(ahaQuestions, count);
  const drops = dewdropsFor(count);
  const height = stemHeightFor(count);
  const planted = Boolean(session.harvest?.plantedAt);
  const harvestReady = canHarvest(session);
  const ahas = ahaCount(session);

  const stemPoints: string[] = [];
  const steps = 28;
  for (let i = 0; i <= steps; i += 1) {
    const p = stemPoint((height * i) / steps);
    stemPoints.push(`${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
  }
  const stemPath = stemPoints.join(' ');
  const top = stemPoint(height);

  return (
    <aside className="garden-panel" aria-label="Your garden">
      <div className="garden-head">
        <p className="eyebrow">The garden</p>
        <h2 className="garden-stage">{planted ? 'Harvested' : stage.name}</h2>
        <p className="garden-blurb">
          {planted ? 'Your takeaway is pressed in the book. The plant stays in bloom.' : stage.blurb}
        </p>
      </div>

      <div className="garden-body">
        <div className="garden-art">
          <svg
            className="garden-svg"
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            role="img"
            aria-label={`A potted plant with ${leaves.length} leaf${leaves.length === 1 ? '' : 'ves'} and ${blooms.length} bloom${blooms.length === 1 ? '' : 's'}${planted ? ', harvested' : ''}.`}
          >
            <defs>
              <radialGradient id="gardenHalo" cx="50%" cy="30%" r="65%">
                <stop offset="0%" stopColor="#f4ecd9" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#f4ecd9" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="potGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#c4653f" />
                <stop offset="100%" stopColor="#8f4227" />
              </linearGradient>
            </defs>
            <circle cx="150" cy="150" r="138" fill="url(#gardenHalo)" />
            {/* moon */}
            <circle cx="222" cy="56" r="18" fill="#f4ecd9" opacity="0.14" />
            <circle cx="228" cy="51" r="16" fill="#163027" opacity="0.9" />
            {/* fireflies */}
            <g className="fireflies" fill="#e7c873">
              <circle className="firefly f1" cx="64" cy="110" r="2" />
              <circle className="firefly f2" cx="236" cy="140" r="1.7" />
              <circle className="firefly f3" cx="86" cy="210" r="1.5" />
              <circle className="firefly f4" cx="226" cy="236" r="2" />
            </g>
            {/* stem */}
            {count > 0 ? (
              <path d={stemPath} fill="none" stroke="#6d8f60" strokeWidth="4.5" strokeLinecap="round" />
            ) : null}
            {/* leaves */}
            {leaves.map((leaf) => (
              <g key={leaf.index} transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.angle}) scale(${leaf.scale})`}>
                <path d="M0 0c14-12 34-12 46-2-12 12-32 12-46 2z" fill={leaf.index % 2 === 0 ? '#8fae7a' : '#7d9a6b'} />
                <path d="M2 0c14-4 28-4 42-2" stroke="#4d6b47" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                <path d="M16 -4l6 -7M26 -5l6 -6M36 -4l5 -4" stroke="#5d7a52" strokeWidth="1.1" fill="none" strokeLinecap="round" />
              </g>
            ))}
            {/* dewdrops */}
            {drops.map((drop, index) => (
              <circle key={index} cx={drop.x} cy={drop.y} r={drop.r} fill="#a8c7d8" opacity="0.85" />
            ))}
            {/* blooms */}
            {blooms.map((bloom) => (
              <g key={bloom.index} transform={`translate(${bloom.x} ${bloom.y})`} className="bloom">
                {Array.from({ length: 6 }).map((_, i) => (
                  <ellipse
                    key={i}
                    cx="0"
                    cy={-bloom.size * 0.62}
                    rx={bloom.size * 0.34}
                    ry={bloom.size * 0.58}
                    fill={flowerColour(bloom.index)}
                    opacity="0.95"
                    transform={`rotate(${i * 60})`}
                  />
                ))}
                <circle r={bloom.size * 0.32} fill="#8a5a2b" />
                <circle r={bloom.size * 0.16} fill="#e7c873" />
              </g>
            ))}
            {/* harvest bloom */}
            {planted && count > 0 ? (
              <g transform={`translate(${top.x} ${top.y - 10})`} className="harvest-bloom">
                {Array.from({ length: 8 }).map((_, i) => (
                  <ellipse key={i} cx="0" cy="-19" rx="8.5" ry="15" fill={i % 2 === 0 ? '#e0a458' : '#d97b5a'} transform={`rotate(${i * 45})`} />
                ))}
                <circle r="9" fill="#8a5a2b" />
                <circle r="4.5" fill="#f4ecd9" />
              </g>
            ) : null}
            {/* pot */}
            <ellipse cx="150" cy="336" rx="52" ry="7" fill="#1a130d" opacity="0.35" />
            <path d="M112 372l8-40h60l8 40z" fill="url(#potGrad)" />
            <rect x="108" y="326" width="84" height="13" rx="5" fill="#c4653f" />
            <rect x="108" y="326" width="84" height="5" rx="2.5" fill="#d97b5a" opacity="0.7" />
            <ellipse cx="150" cy="331" rx="35" ry="4" fill="#3b2a1d" />
            <path d="M126 348h48M122 358h56" stroke="#8f4227" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
            {/* tag */}
            <g transform="translate(176 340) rotate(8)">
              <rect x="0" y="0" width="40" height="18" rx="3" fill="#f4ecd9" />
              <circle cx="6" cy="9" r="2" fill="#8a5a2b" />
              <path d="M12 7h22M12 11h16" stroke="#8a5a2b" strokeWidth="1.4" strokeLinecap="round" />
            </g>
          </svg>
        </div>

        <div className="garden-stats">
          <div className="stat">
            <span className="stat-num" data-testid="questions-count">
              {count}
            </span>
            <span className="stat-label">
              question{count === 1 ? '' : 's'} asked
            </span>
          </div>
          <div className="stat">
            <span className="stat-num" data-testid="aha-count">
              {ahas}
            </span>
            <span className="stat-label">
              aha{ahas === 1 ? '' : 's'} marked
            </span>
          </div>
          <p className="garden-tip">
            One leaf grows for every question Quill asks. Mark an <strong>aha</strong> on a question that
            unlocked something, and a bloom opens.
          </p>
        </div>
      </div>

      <div className="garden-actions">
        <button
          type="button"
          className="btn btn-harvest"
          onClick={onHarvest}
          disabled={!harvestReady || busy}
        >
          {session.harvest ? (planted ? 'Harvest kept' : 'Harvest ready') : 'Harvest'}
        </button>
        <p className="harvest-note" role="status">
          {session.harvest
            ? planted
              ? 'Your takeaway is in the pressing book.'
              : 'Write your takeaway in your own words below.'
            : harvestReady
              ? 'Harvest is open. Gather what you worked out.'
              : `Harvest opens after ${HARVEST_MIN_QUESTIONS} questions (${count} so far).`}
        </p>
      </div>
    </aside>
  );
}
