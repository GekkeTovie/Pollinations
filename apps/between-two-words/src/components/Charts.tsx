import { ANCHOR_LEFT, ANCHOR_RIGHT, BURIED_CENTRE, CHART_HEIGHT, CHART_WIDTH, RIDGE_CREST, bridgePinPosition, buriedPinPosition, ridgePath } from '../engine/chart';
import type { BridgeGuess, BuriedGuess } from '../engine/game';

export function CompassRose({ size = 44, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="Compass rose"
      aria-hidden={className.includes('decorative') ? true : undefined}
    >
      <circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="32" cy="32" r="19" fill="none" stroke="currentColor" strokeWidth="0.8" strokeDasharray="1.5 3" />
      <path d="M32 5 L36 28 L59 32 L36 36 L32 59 L28 36 L5 32 L28 28 Z" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M32 10 L35 29 L32 32 L29 29 Z" fill="var(--rust)" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M32 54 L29 35 L32 32 L35 35 Z" fill="currentColor" fillOpacity="0.65" stroke="currentColor" strokeWidth="0.8" strokeLinejoin="round" />
      <circle cx="32" cy="32" r="2.4" fill="var(--paper)" stroke="currentColor" strokeWidth="1" />
      <text x="32" y="15.5" textAnchor="middle" fontSize="6.5" fontFamily="Fraunces, Georgia, serif" fill="currentColor">N</text>
    </svg>
  );
}

function Contours({ seed = 0 }: { seed?: number }) {
  const lines = [];
  for (let i = 0; i < 7; i += 1) {
    const y = 36 + i * 34 + ((seed + i) % 3) * 4;
    const sway = 14 + ((i + seed) % 4) * 6;
    lines.push(
      <path
        key={i}
        d={`M -10 ${y} C 70 ${y - sway} 140 ${y + sway} 210 ${y} S 350 ${y - sway} 420 ${y + 4}`}
        fill="none"
        stroke="var(--chart-line)"
        strokeWidth={i % 3 === 0 ? 1.1 : 0.7}
        strokeDasharray={i % 3 === 0 ? undefined : '3 5'}
        opacity={0.55}
      />,
    );
  }
  return <g aria-hidden="true">{lines}</g>;
}

export function BridgeChart({
  left,
  right,
  guesses,
  labels = true,
}: {
  left: string;
  right: string;
  guesses: BridgeGuess[];
  labels?: boolean;
}) {
  const best = guesses.reduce<BridgeGuess | null>((top, guess) => (!top || guess.score > top.score ? guess : top), null);
  const bestPin = best ? bridgePinPosition(best) : null;
  const others = guesses.filter((guess) => guess !== best);
  return (
    <svg
      className="map-svg"
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      role="img"
      aria-label={`Map chart: anchor words ${left} and ${right}${best ? `, best guess ${best.word} with ${best.score} out of 100` : ', no guesses yet'}.`}
    >
      <defs>
        <linearGradient id="ridge-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--moss)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--paper)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width={CHART_WIDTH} height={CHART_HEIGHT} fill="var(--chart-bg)" />
      <Contours seed={2} />
      <path d={`${ridgePath()} L 382 270 L 18 270 Z`} fill="url(#ridge-fill)" />
      <path d={ridgePath()} fill="none" stroke="var(--ink-soft)" strokeWidth="1.6" strokeLinecap="round" />
      <path d={ridgePath()} fill="none" stroke="var(--ink-soft)" strokeWidth="4" strokeOpacity="0.08" strokeLinecap="round" />

      {/* dotted summits from both anchors to the midpoint crest */}
      <g aria-hidden="true" stroke="var(--rust)" strokeWidth="1.3" strokeDasharray="2 5" strokeLinecap="round" opacity="0.8">
        <line x1={ANCHOR_LEFT.x} y1={ANCHOR_LEFT.y - 8} x2={RIDGE_CREST.x} y2={RIDGE_CREST.y + 16} />
        <line x1={ANCHOR_RIGHT.x} y1={ANCHOR_RIGHT.y - 8} x2={RIDGE_CREST.x} y2={RIDGE_CREST.y + 16} />
      </g>

      {/* the midpoint */}
      <g>
        <line x1={RIDGE_CREST.x} y1={RIDGE_CREST.y - 20} x2={RIDGE_CREST.x} y2={RIDGE_CREST.y + 12} stroke="var(--ink)" strokeWidth="1.4" />
        <path d={`M ${RIDGE_CREST.x} ${RIDGE_CREST.y - 28} l 20 6 l -20 6 z`} fill="var(--rust)" stroke="var(--ink)" strokeWidth="1" strokeLinejoin="round" />
        <circle cx={RIDGE_CREST.x} cy={RIDGE_CREST.y - 14} r="2.2" fill="var(--ink)" />
        {labels && (
          <text x={RIDGE_CREST.x + 25} y={RIDGE_CREST.y - 21} className="chart-small-label" fill="var(--ink)">
            midpoint
          </text>
        )}
      </g>

      {/* best guess pin with dotted line to the midpoint */}
      {best && bestPin && (
        <g aria-hidden="true">
          <line x1={bestPin.x} y1={bestPin.y} x2={RIDGE_CREST.x} y2={RIDGE_CREST.y + 8} stroke="var(--ink)" strokeWidth="1.1" strokeDasharray="1.5 4" />
        </g>
      )}
      {others.map((guess) => {
        const pin = bridgePinPosition(guess);
        return (
          <g key={`other-${guess.word}`}>
            <circle cx={pin.x} cy={pin.y} r="4.6" fill="var(--paper)" stroke="var(--sepia)" strokeWidth="1.6" />
            {labels && (
              <text x={pin.x + 8} y={pin.y + 3} className="chart-pin-label" fill="var(--sepia)">
                {guess.word} · {guess.score}
              </text>
            )}
          </g>
        );
      })}
      {best && bestPin && (
        <g>
          <circle cx={bestPin.x} cy={bestPin.y} r="8.5" fill="var(--rust)" fillOpacity="0.2" />
          <circle cx={bestPin.x} cy={bestPin.y} r="5.5" fill="var(--rust)" stroke="var(--ink)" strokeWidth="1.4" />
          {labels && (
            <text x={bestPin.x + 10} y={bestPin.y - 6} className="chart-pin-label chart-pin-label-best" fill="var(--ink)">
              {best.word} · {best.score}
            </text>
          )}
        </g>
      )}

      {/* anchor pins */}
      <g>
        <circle cx={ANCHOR_LEFT.x} cy={ANCHOR_LEFT.y} r="6" fill="var(--sea)" stroke="var(--ink)" strokeWidth="1.5" />
        <circle cx={ANCHOR_LEFT.x} cy={ANCHOR_LEFT.y} r="2" fill="var(--paper)" />
        <text x={ANCHOR_LEFT.x} y={ANCHOR_LEFT.y + 24} textAnchor="middle" className="chart-anchor-label" fill="var(--ink)">
          {left}
        </text>
        <circle cx={ANCHOR_RIGHT.x} cy={ANCHOR_RIGHT.y} r="6" fill="var(--sea)" stroke="var(--ink)" strokeWidth="1.5" />
        <circle cx={ANCHOR_RIGHT.x} cy={ANCHOR_RIGHT.y} r="2" fill="var(--paper)" />
        <text x={ANCHOR_RIGHT.x} y={ANCHOR_RIGHT.y + 24} textAnchor="middle" className="chart-anchor-label" fill="var(--ink)">
          {right}
        </text>
      </g>

      <g aria-hidden="true" stroke="var(--sepia)" strokeWidth="1" opacity="0.6" fill="none">
        <path d="M 16 16 h 22 M 16 16 v 22" />
        <path d="M 384 16 h -22 M 384 16 v 22" />
        <path d="M 16 284 h 22 M 16 284 v -22" />
        <path d="M 384 284 h -22 M 384 284 v -22" />
      </g>
      {labels && (
        <text x="30" y="23" className="chart-credit" fill="var(--sepia)">
          chart of meanings · sheet {best ? 'in progress' : 'fresh'}
        </text>
      )}
    </svg>
  );
}

export function BuriedChart({ guesses, solvedWord }: { guesses: BuriedGuess[]; solvedWord?: string | null }) {
  const ringRadii = [132, 114, 90, 66, 42, 18];
  return (
    <svg
      className="map-svg"
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      role="img"
      aria-label={`Buried word chart with ${guesses.length} digs${solvedWord ? `, solved: ${solvedWord}` : ''}.`}
    >
      <defs>
        <radialGradient id="buried-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--rust)" stopOpacity="0.55" />
          <stop offset="55%" stopColor="var(--gold)" stopOpacity="0.16" />
          <stop offset="100%" stopColor="var(--paper)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="0" y="0" width={CHART_WIDTH} height={CHART_HEIGHT} fill="var(--chart-bg)" />
      <Contours seed={5} />
      <ellipse cx={BURIED_CENTRE.x} cy={BURIED_CENTRE.y} rx="150" ry="118" fill="url(#buried-glow)" />
      <g aria-hidden="true" fill="none" stroke="var(--sepia)" strokeWidth="1" strokeDasharray="2 5">
        {ringRadii.map((r, index) => (
          <ellipse key={r} cx={BURIED_CENTRE.x} cy={BURIED_CENTRE.y} rx={r} ry={r * 0.78} opacity={0.35 + index * 0.06} />
        ))}
      </g>
      <g className="chart-ring-legend" fill="var(--sepia)">
        <text x={BURIED_CENTRE.x + 104} y={BURIED_CENTRE.y - 66} className="chart-credit">blazing</text>
        <text x={BURIED_CENTRE.x + 122} y={BURIED_CENTRE.y + 36} className="chart-credit">warm</text>
        <text x={BURIED_CENTRE.x + 26} y={BURIED_CENTRE.y + 98} className="chart-credit">glacial</text>
      </g>

      {guesses.map((guess) => {
        const pin = buriedPinPosition(guess.word, guess.similarity);
        return (
          <g key={`buried-${guess.word}`}>
            <line x1={BURIED_CENTRE.x} y1={BURIED_CENTRE.y} x2={pin.x} y2={pin.y} stroke="var(--ink-soft)" strokeWidth="0.9" strokeDasharray="1.5 4" opacity="0.65" />
            <circle cx={pin.x} cy={pin.y} r={guess.closest ? 5.4 : 4.2} fill={guess.closest ? 'var(--rust)' : 'var(--paper)'} stroke={guess.closest ? 'var(--ink)' : 'var(--sepia)'} strokeWidth="1.5" />
            <text x={pin.x + 8} y={pin.y - 5} className="chart-pin-label" fill="var(--ink)">
              {guess.word} · {Math.round(guess.similarity * 100)}
            </text>
          </g>
        );
      })}

      <g>
        <ellipse cx={BURIED_CENTRE.x} cy={BURIED_CENTRE.y} rx="13" ry="10" fill="var(--paper)" stroke="var(--ink)" strokeWidth="1.8" />
        <path d={`M ${BURIED_CENTRE.x - 9} ${BURIED_CENTRE.y - 5} L ${BURIED_CENTRE.x} ${BURIED_CENTRE.y + 2} L ${BURIED_CENTRE.x + 9} ${BURIED_CENTRE.y - 5}`} fill="none" stroke="var(--rust)" strokeWidth="1.8" strokeLinejoin="round" />
        {solvedWord ? (
          <text x={BURIED_CENTRE.x} y={BURIED_CENTRE.y + 30} textAnchor="middle" className="chart-anchor-label" fill="var(--ink)">
            {solvedWord}
          </text>
        ) : (
          <text x={BURIED_CENTRE.x} y={BURIED_CENTRE.y + 30} textAnchor="middle" className="chart-credit" fill="var(--sepia)">
            sealed
          </text>
        )}
      </g>

      <g aria-hidden="true" stroke="var(--sepia)" strokeWidth="1" opacity="0.6" fill="none">
        <path d="M 16 16 h 22 M 16 16 v 22" />
        <path d="M 384 16 h -22 M 384 16 v 22" />
        <path d="M 16 284 h 22 M 16 284 v -22" />
        <path d="M 384 284 h -22 M 384 284 v -22" />
      </g>
      <text x="30" y="23" className="chart-credit" fill="var(--sepia)">
        the buried word · ring map
      </text>
    </svg>
  );
}
