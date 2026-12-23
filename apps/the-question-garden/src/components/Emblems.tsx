import type { SeedTopic } from '../engine/seeds';

/** Small pressed-flower emblems used on seed packets and cards. Purely decorative. */
export function FlowerEmblem({ kind, size = 34 }: { kind: SeedTopic['flower']; size?: number }) {
  const common = { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 40 40', width: size, height: size, 'aria-hidden': true as const, focusable: 'false' as const };
  switch (kind) {
    case 'poppy':
      return (
        <svg {...common}>
          <path d="M20 38V22" stroke="#5d7a52" strokeWidth="2" strokeLinecap="round" />
          <path d="M20 30c-5-2-8-5-9-9 4 0 8 3 9 9z" fill="#7d9a6b" />
          <circle cx="20" cy="16" r="7" fill="#c4653f" />
          <circle cx="14" cy="19" r="6" fill="#d97b5a" />
          <circle cx="26" cy="19" r="6" fill="#d97b5a" />
          <circle cx="20" cy="16" r="2.6" fill="#2b2018" />
        </svg>
      );
    case 'clover':
      return (
        <svg {...common}>
          <path d="M20 38V24" stroke="#5d7a52" strokeWidth="2" strokeLinecap="round" />
          <circle cx="20" cy="15" r="6" fill="#7d9a6b" />
          <circle cx="13.5" cy="21" r="6" fill="#8fae7a" />
          <circle cx="26.5" cy="21" r="6" fill="#8fae7a" />
          <circle cx="20" cy="20" r="2" fill="#f4ecd9" />
        </svg>
      );
    case 'cornflower':
      return (
        <svg {...common}>
          <path d="M20 38V20" stroke="#5d7a52" strokeWidth="2" strokeLinecap="round" />
          {Array.from({ length: 8 }).map((_, i) => (
            <ellipse key={i} cx="20" cy="10" rx="2.6" ry="6" fill="#7c96c9" transform={`rotate(${i * 45} 20 16)`} />
          ))}
          <circle cx="20" cy="16" r="3.2" fill="#3e4f7a" />
        </svg>
      );
    case 'fern':
      return (
        <svg {...common}>
          <path d="M20 38V9" stroke="#5d7a52" strokeWidth="2" strokeLinecap="round" />
          {[12, 17, 22, 27, 32].map((y, i) => (
            <g key={y}>
              <path d={`M20 ${y}c-5-1-8-3-10-6 4 0 7 1 10 6z`} fill={i % 2 ? '#8fae7a' : '#6d8f60'} />
              <path d={`M20 ${y}c5-1 8-3 10-6-4 0-7 1-10 6z`} fill={i % 2 ? '#7d9a6b' : '#9ab884'} />
            </g>
          ))}
          <circle cx="20" cy="8" r="2.4" fill="#e0a458" />
        </svg>
      );
    case 'daisy':
      return (
        <svg {...common}>
          <path d="M20 38V21" stroke="#5d7a52" strokeWidth="2" strokeLinecap="round" />
          {Array.from({ length: 10 }).map((_, i) => (
            <ellipse key={i} cx="20" cy="10.5" rx="2.4" ry="5.4" fill="#fbf6e8" stroke="#d8c9a8" strokeWidth="0.8" transform={`rotate(${i * 36} 20 17)`} />
          ))}
          <circle cx="20" cy="17" r="3.6" fill="#e0a458" />
        </svg>
      );
    case 'rose':
    default:
      return (
        <svg {...common}>
          <path d="M20 38V23" stroke="#5d7a52" strokeWidth="2" strokeLinecap="round" />
          <path d="M20 31c-5-1-8-4-9-8 4 0 8 3 9 8z" fill="#7d9a6b" />
          <circle cx="20" cy="16" r="8" fill="#c98b9b" />
          <path d="M20 10c4 2 4 8 0 11-4-2-5-7-2-9 2 1 2 4 0 6" fill="none" stroke="#8f4f62" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
  }
}

export function BrandMark({ size = 40 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill="#1c3a2d" />
      <rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="#3c624e" strokeWidth="1.5" />
      <path d="M32 55V27" stroke="#f4ecd9" strokeWidth="3" strokeLinecap="round" />
      <path d="M32 37c-10 0-16-6-16-16 10 0 16 6 16 16z" fill="#8fae7a" />
      <path d="M32 47c8 0 14-5 14-14-8 0-14 5-14 14z" fill="#c4653f" />
      <circle cx="32" cy="21" r="8" fill="#e0a458" />
      <circle cx="32" cy="21" r="3.2" fill="#1c3a2d" />
    </svg>
  );
}

export function QuillPortrait() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 340 360"
      className="quill-portrait-svg"
      role="img"
      aria-label="Quill, an old gardener in a wide straw hat and round glasses, holding a watering can in the greenhouse at dusk."
    >
      <defs>
        <radialGradient id="qGlow" cx="50%" cy="38%" r="62%">
          <stop offset="0%" stopColor="#3f6a51" />
          <stop offset="70%" stopColor="#1f4033" />
          <stop offset="100%" stopColor="#142b22" />
        </radialGradient>
        <linearGradient id="qHat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e5b46b" />
          <stop offset="100%" stopColor="#c58f4a" />
        </linearGradient>
        <linearGradient id="qCan" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#9db3b8" />
          <stop offset="100%" stopColor="#6f8a92" />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="328" height="348" rx="20" fill="url(#qGlow)" />
      {/* greenhouse arches */}
      <g stroke="#f4ecd9" strokeOpacity="0.16" fill="none" strokeWidth="2">
        <path d="M30 330V170c0-70 62-120 140-120s140 50 140 120v160" />
        <path d="M96 330V180c0-42 30-78 74-78s74 36 74 78v150" />
        <path d="M170 16v314" />
        <path d="M58 230h224M40 280h260" />
      </g>
      {/* hanging lantern */}
      <g className="portrait-lantern">
        <line x1="276" y1="18" x2="276" y2="52" stroke="#d8c9a8" strokeWidth="2" />
        <path d="M262 52h28l6 22h-40z" fill="#e0a458" />
        <circle cx="276" cy="64" r="18" fill="#e0a458" opacity="0.22" />
        <rect x="258" y="74" width="36" height="6" rx="2" fill="#8a5a2b" />
      </g>
      {/* leaves behind */}
      <g fill="#2f5d45">
        <path d="M34 330c-6-42 4-82 36-108-4 40-12 74-36 108z" />
        <path d="M306 330c8-38 2-74-26-102 2 38 8 70 26 102z" />
      </g>
      <g fill="#3f7357">
        <path d="M52 330c-10-30-4-58 18-80 0 30-4 56-18 80z" />
        <path d="M292 330c10-28 6-54-12-76-4 28-2 52 12 76z" />
      </g>
      {/* body */}
      <path d="M104 330c2-62 26-96 66-96s64 34 66 96z" fill="#315744" />
      <path d="M126 330c2-46 18-74 44-78 26 4 42 32 44 78z" fill="#c4653f" />
      <path d="M148 262c8 10 36 10 44 0l-6 68h-32z" fill="#a14e2d" opacity="0.55" />
      {/* neck + head */}
      <rect x="156" y="222" width="28" height="26" rx="12" fill="#e3b48f" />
      <ellipse cx="170" cy="192" rx="40" ry="44" fill="#f0c9a4" />
      {/* beard */}
      <path d="M132 200c4 30 22 50 38 50s34-20 38-50c-8 16-20 24-38 24s-30-8-38-24z" fill="#f6efe0" />
      {/* eyes + glasses */}
      <g stroke="#3a2c22" strokeWidth="3" fill="#fbf6e8" fillOpacity="0.35">
        <circle cx="154" cy="188" r="13" />
        <circle cx="186" cy="188" r="13" />
        <path d="M167 188h6" fill="none" />
        <path d="M141 186l-12-4M199 186l12-4" fill="none" />
      </g>
      <circle cx="156" cy="190" r="3.6" fill="#2b2018" />
      <circle cx="184" cy="190" r="3.6" fill="#2b2018" />
      <path d="M152 167c6-5 14-5 20 0M174 167c5-5 13-5 18 0" stroke="#f6efe0" strokeWidth="4" strokeLinecap="round" fill="none" />
      <path d="M162 213c5 4 13 4 18 0" stroke="#7a4a35" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      {/* hat */}
      <ellipse cx="170" cy="152" rx="86" ry="20" fill="url(#qHat)" />
      <path d="M120 152c2-38 20-58 50-58s48 20 50 58c-28 10-72 10-100 0z" fill="url(#qHat)" />
      <path d="M122 144c30 10 66 10 96 0l-2 12c-28 10-64 10-92 0z" fill="#2f5d45" />
      <path d="M150 104c8 8 32 8 40 0" stroke="#b9833f" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      {/* arms + watering can */}
      <path d="M108 282c-10 14-8 34 8 42l28 6 4-18-24-10c-4-8-4-14-2-22z" fill="#315744" />
      <path d="M232 282c10 14 8 34-8 42l-24 6-4-18 20-10c4-8 4-14 2-22z" fill="#315744" />
      <circle cx="140" cy="322" r="11" fill="#f0c9a4" />
      <circle cx="196" cy="322" r="11" fill="#f0c9a4" />
      <g transform="translate(176 296) rotate(-8)">
        <rect x="0" y="8" width="58" height="36" rx="8" fill="url(#qCan)" />
        <path d="M58 18l30-10 4 10-30 10z" fill="url(#qCan)" />
        <ellipse cx="92" cy="10" rx="7" ry="9" fill="#b9cbd0" />
        <path d="M4 12c0-12 22-14 26-2" stroke="url(#qCan)" strokeWidth="6" fill="none" strokeLinecap="round" />
      </g>
      {/* drops */}
      <g fill="#a8c7d8">
        <path className="drop drop-1" d="M282 306c3 5 3 8 0 10-3-2-3-5 0-10z" />
        <path className="drop drop-2" d="M294 318c3 5 3 8 0 10-3-2-3-5 0-10z" />
        <path className="drop drop-3" d="M276 328c3 5 3 8 0 10-3-2-3-5 0-10z" />
      </g>
      {/* foreground pots */}
      <g>
        <path d="M26 360l6-28h40l6 28z" fill="#a14e2d" />
        <rect x="28" y="328" width="48" height="8" rx="3" fill="#c4653f" />
        <path d="M52 328c-2-20 2-34 14-44-2 18-4 32-14 44z" fill="#8fae7a" />
        <path d="M52 328c4-16 0-30-10-40 0 16 2 28 10 40z" fill="#6d8f60" />
        <circle cx="66" cy="282" r="6" fill="#e0a458" />
        <circle cx="66" cy="282" r="2.4" fill="#8a5a2b" />
      </g>
    </svg>
  );
}

/** Small flower used for the "aha" control. SVG so it never depends on a font glyph. */
export function AhaIcon({ size = 15 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      {Array.from({ length: 5 }).map((_, i) => (
        <ellipse key={i} cx="10" cy="5.4" rx="2.5" ry="3.9" fill="currentColor" transform={`rotate(${i * 72} 10 10)`} />
      ))}
      <circle cx="10" cy="10" r="2.4" fill="#fbf6e8" />
    </svg>
  );
}
