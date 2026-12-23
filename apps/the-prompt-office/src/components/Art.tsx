import type { StampTone } from '../engine/office';

/** Painted portrait of Director ORACLE-9: a 1972 mainframe in a necktie, promoted in 1974. */
export function OraclePortrait() {
  return (
    <svg
      className="portrait"
      viewBox="0 0 320 360"
      role="img"
      aria-label="Painted portrait of Director ORACLE-9, a mainframe computer wearing a necktie, in an oval frame"
    >
      <defs>
        <radialGradient id="po-room" cx="50%" cy="38%" r="72%">
          <stop offset="0%" stopColor="#e7c05c" />
          <stop offset="62%" stopColor="#c9962a" />
          <stop offset="100%" stopColor="#8a5f1c" />
        </radialGradient>
        <pattern id="po-brush" width="9" height="9" patternUnits="userSpaceOnUse">
          <path d="M0 9 L9 0" stroke="#7a5216" strokeWidth="0.8" opacity="0.18" />
        </pattern>
        <linearGradient id="po-cabinet" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4c4936" />
          <stop offset="100%" stopColor="#2f2c20" />
        </linearGradient>
      </defs>

      {/* Oval frame and painted backdrop */}
      <ellipse cx="160" cy="176" rx="140" ry="160" fill="#5b3d16" />
      <ellipse cx="160" cy="176" rx="132" ry="152" fill="#c9962a" />
      <ellipse cx="160" cy="176" rx="132" ry="152" fill="url(#po-room)" />
      <ellipse cx="160" cy="176" rx="132" ry="152" fill="url(#po-brush)" />
      <ellipse cx="160" cy="176" rx="132" ry="152" fill="none" stroke="#2b2418" strokeWidth="4" />

      {/* Shoulders in avocado green */}
      <path d="M62 300c8-42 44-58 98-58s90 16 98 58z" fill="#5e6b3a" stroke="#2b2418" strokeWidth="4" />
      <path d="M132 246l28 26 28-26" fill="#f2e8cf" stroke="#2b2418" strokeWidth="3" />

      {/* Mainframe cabinet */}
      <rect x="92" y="60" width="136" height="186" rx="10" fill="url(#po-cabinet)" stroke="#2b2418" strokeWidth="4" />

      {/* Reel-to-reel panel */}
      <rect x="103" y="72" width="114" height="54" rx="6" fill="#f2e8cf" stroke="#2b2418" strokeWidth="3" />
      <circle cx="132" cy="99" r="17" fill="#2b2418" />
      <circle cx="132" cy="99" r="5" fill="#f2e8cf" />
      <circle cx="188" cy="99" r="17" fill="#2b2418" />
      <circle cx="188" cy="99" r="5" fill="#f2e8cf" />
      <path d="M132 116c14 10 42 10 56 0" fill="none" stroke="#2b2418" strokeWidth="3" />
      <path d="M132 82a17 17 0 0 1 12-5M188 82a17 17 0 0 1 12-5" fill="none" stroke="#c9a23a" strokeWidth="2" />

      {/* Lights */}
      <g stroke="#2b2418" strokeWidth="2">
        <circle cx="112" cy="146" r="5" fill="#c4552a" />
        <circle cx="130" cy="146" r="5" fill="#e7c05c" />
        <circle cx="148" cy="146" r="5" fill="#8ea256" />
        <circle cx="166" cy="146" r="5" fill="#f2e8cf" />
        <circle cx="184" cy="146" r="5" fill="#c4552a" />
        <circle cx="202" cy="146" r="5" fill="#8ea256" />
        <circle cx="112" cy="164" r="5" fill="#e7c05c" />
        <circle cx="130" cy="164" r="5" fill="#f2e8cf" />
        <circle cx="148" cy="164" r="5" fill="#c4552a" />
        <circle cx="166" cy="164" r="5" fill="#8ea256" />
        <circle cx="184" cy="164" r="5" fill="#e7c05c" />
        <circle cx="202" cy="164" r="5" fill="#f2e8cf" />
      </g>

      {/* Speaker grille */}
      <g stroke="#c9a23a" strokeWidth="3" strokeLinecap="round" opacity="0.8">
        <path d="M112 184h96" />
        <path d="M112 194h96" />
        <path d="M112 204h96" />
      </g>

      {/* Necktie: management material */}
      <path d="M152 232l8-10 8 10-5 12h-6z" fill="#c4552a" stroke="#2b2418" strokeWidth="3" />
      <path d="M155 244h10l6 50-11 14-11-14z" fill="#c4552a" stroke="#2b2418" strokeWidth="3" />
      <path d="M157 256h6M158 272h4" stroke="#f2e8cf" strokeWidth="2" />

      {/* Brass plaque */}
      <rect x="72" y="322" width="176" height="28" rx="4" fill="#d9a62e" stroke="#2b2418" strokeWidth="3" />
      <text x="160" y="341" textAnchor="middle" fontFamily="'Courier Prime', 'Courier New', monospace" fontWeight="700" fontSize="12.5" letterSpacing="1.5" fill="#2b2418">
        PROMOTED 1974
      </text>
    </svg>
  );
}

export function Stamp({
  label,
  tone = 'ink',
  small = false,
  animated = false,
}: {
  label: string;
  tone?: StampTone;
  small?: boolean;
  animated?: boolean;
}) {
  const classes = ['stamp', `stamp--${tone}`];
  if (small) classes.push('stamp--sm');
  if (animated) classes.push('stamp--in');
  return <span className={classes.join(' ')}>{label}</span>;
}

/** A row of punch-card holes used as a decorative divider. */
export function PunchRule() {
  return (
    <div className="punch-rule" aria-hidden="true">
      {Array.from({ length: 18 }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}
