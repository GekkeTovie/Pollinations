export type ZibMood = 'curious' | 'thinking' | 'eager' | 'hopeful' | 'proud';

interface ZibProps {
  mood: ZibMood;
  className?: string;
}

const ARM_TEAL = '#3f9d94';
const ARM_DARK = '#12303b';

/** Zib, the visitor from Fennel-9. Hand-drawn SVG, five moods, flat poster colours. */
export default function Zib({ mood, className = '' }: ZibProps) {
  const raised = mood === 'eager' || mood === 'proud';
  const thinking = mood === 'thinking';
  const proud = mood === 'proud';
  const eager = mood === 'eager';

  const pupilDx = thinking ? -4 : mood === 'curious' ? 3 : 0;
  const pupilDy = thinking ? -5 : 0;

  return (
    <svg
      className={`zib zib-${mood}${className ? ` ${className}` : ''}`}
      viewBox="0 0 240 246"
      role="img"
      aria-label={`Zib, looking ${mood}`}
      data-testid="zib"
      data-mood={mood}
    >
      <ellipse cx="120" cy="229" rx="56" ry="9" fill="#12303b" opacity="0.16" />

      {/* antennae */}
      <path d="M101 82 L88 48" stroke={ARM_DARK} strokeWidth="5" strokeLinecap="round" fill="none" />
      <path d="M139 82 L152 48" stroke={ARM_DARK} strokeWidth="5" strokeLinecap="round" fill="none" />
      <circle cx="87" cy="45" r="10" fill="#f07c5e" stroke={ARM_DARK} strokeWidth="3.4" />
      <circle cx="153" cy="45" r="10" fill="#f6c65b" stroke={ARM_DARK} strokeWidth="3.4" />
      <circle cx="84" cy="42" r="3" fill="#ffffff" opacity="0.7" />
      <circle cx="150" cy="42" r="3" fill="#ffffff" opacity="0.7" />

      {/* feet */}
      <rect x="94" y="200" width="22" height="16" rx="7" fill="#2a7a78" stroke={ARM_DARK} strokeWidth="3.4" />
      <rect x="124" y="200" width="22" height="16" rx="7" fill="#2a7a78" stroke={ARM_DARK} strokeWidth="3.4" />

      {/* arms */}
      {raised ? (
        <>
          <path d="M68 136 C 46 130 36 112 40 96" fill="none" stroke={ARM_DARK} strokeWidth="13" strokeLinecap="round" />
          <path d="M68 136 C 46 130 36 112 40 96" fill="none" stroke={ARM_TEAL} strokeWidth="7" strokeLinecap="round" />
          <circle cx="40" cy="92" r="8.5" fill="#f6c65b" stroke={ARM_DARK} strokeWidth="3.2" />
          <path d="M172 136 C 194 130 204 112 200 96" fill="none" stroke={ARM_DARK} strokeWidth="13" strokeLinecap="round" />
          <path d="M172 136 C 194 130 204 112 200 96" fill="none" stroke={ARM_TEAL} strokeWidth="7" strokeLinecap="round" />
          <circle cx="200" cy="92" r="8.5" fill="#f6c65b" stroke={ARM_DARK} strokeWidth="3.2" />
        </>
      ) : thinking ? (
        <>
          <path d="M62 148 C 46 154 44 168 54 174" fill="none" stroke={ARM_DARK} strokeWidth="13" strokeLinecap="round" />
          <path d="M62 148 C 46 154 44 168 54 174" fill="none" stroke={ARM_TEAL} strokeWidth="7" strokeLinecap="round" />
          <circle cx="55" cy="176" r="8.5" fill="#f6c65b" stroke={ARM_DARK} strokeWidth="3.2" />
          <path d="M178 146 C 190 160 174 172 158 170" fill="none" stroke={ARM_DARK} strokeWidth="13" strokeLinecap="round" />
          <path d="M178 146 C 190 160 174 172 158 170" fill="none" stroke={ARM_TEAL} strokeWidth="7" strokeLinecap="round" />
          <circle cx="154" cy="170" r="8.5" fill="#f6c65b" stroke={ARM_DARK} strokeWidth="3.2" />
        </>
      ) : (
        <>
          <path d="M62 148 C 46 154 44 168 54 174" fill="none" stroke={ARM_DARK} strokeWidth="13" strokeLinecap="round" />
          <path d="M62 148 C 46 154 44 168 54 174" fill="none" stroke={ARM_TEAL} strokeWidth="7" strokeLinecap="round" />
          <circle cx="55" cy="176" r="8.5" fill="#f6c65b" stroke={ARM_DARK} strokeWidth="3.2" />
          <path d="M178 148 C 194 154 196 168 186 174" fill="none" stroke={ARM_DARK} strokeWidth="13" strokeLinecap="round" />
          <path d="M178 148 C 194 154 196 168 186 174" fill="none" stroke={ARM_TEAL} strokeWidth="7" strokeLinecap="round" />
          <circle cx="185" cy="176" r="8.5" fill="#f6c65b" stroke={ARM_DARK} strokeWidth="3.2" />
        </>
      )}

      {/* body */}
      <path
        d="M 120 76 C 166 76 184 104 184 140 C 184 184 158 207 120 207 C 82 207 56 184 56 140 C 56 104 74 76 120 76 Z"
        fill="#3f9d94"
        stroke={ARM_DARK}
        strokeWidth="4"
      />
      <path d="M 78 110 C 84 92 100 85 113 85" fill="none" stroke="#ffffff" strokeOpacity="0.34" strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="120" cy="174" rx="40" ry="25" fill="#8fd3c4" opacity="0.55" />
      <circle cx="120" cy="180" r="10" fill="#f6c65b" stroke={ARM_DARK} strokeWidth="2.6" />
      <path d="M120 173.5l1.9 3.9 4.3.6-3.1 3 .7 4.3-3.8-2-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill={ARM_DARK} />

      {/* cheeks */}
      <circle cx="82" cy="147" r="9" fill="#f07c5e" opacity="0.45" />
      <circle cx="158" cy="147" r="9" fill="#f07c5e" opacity="0.45" />

      {/* eye */}
      {proud ? (
        <>
          <circle cx="120" cy="117" r="27" fill="#fbf6e8" stroke={ARM_DARK} strokeWidth="3.6" />
          <path d="M 103 124 Q 120 104 137 124" fill="none" stroke={ARM_DARK} strokeWidth="5.5" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="120" cy="117" r="27" fill="#fbf6e8" stroke={ARM_DARK} strokeWidth="3.6" />
          <circle cx={120 + pupilDx} cy={117 + pupilDy} r="12" fill={ARM_DARK} />
          <circle cx={125 + pupilDx} cy={112 + pupilDy} r="4" fill="#fbf6e8" />
          <circle cx={116 + pupilDx} cy={121 + pupilDy} r="2.2" fill="#fbf6e8" />
          {eager ? <path d="M 102 86 Q 110 80 118 84" fill="none" stroke={ARM_DARK} strokeWidth="3.6" strokeLinecap="round" /> : null}
        </>
      )}

      {/* mouth */}
      {thinking ? (
        <ellipse cx="120" cy="163" rx="6.5" ry="7.5" fill={ARM_DARK} />
      ) : eager || proud ? (
        <>
          <path d={proud ? 'M 98 155 Q 120 188 142 155 Z' : 'M 103 157 Q 120 180 137 157 Z'} fill={ARM_DARK} />
          <ellipse cx="120" cy={proud ? 177 : 173} rx="8" ry="5" fill="#f07c5e" />
        </>
      ) : mood === 'hopeful' ? (
        <path d="M 105 163 Q 112 168 120 163 Q 128 158 135 163" fill="none" stroke={ARM_DARK} strokeWidth="4.2" strokeLinecap="round" />
      ) : (
        <path d="M 104 162 Q 120 175 136 162" fill="none" stroke={ARM_DARK} strokeWidth="4.2" strokeLinecap="round" />
      )}

      {/* mood extras */}
      {proud ? (
        <g fill="#f6c65b" stroke={ARM_DARK} strokeWidth="2.4" strokeLinejoin="round">
          <path d="M 38 58 l 4 9 9 1 -7 6 2 9 -8 -5 -8 5 2 -9 -7 -6 9 -1z" />
          <path d="M 204 70 l 3 7 7 1 -5 4 1 7 -6 -4 -6 4 1 -7 -5 -4 7 -1z" />
          <path d="M 198 26 l 2.4 5 5.4.8-4 3.6.8 5.2-4.6-2.6-4.6 2.6.8-5.2-4-3.6 5.4-.8z" />
        </g>
      ) : null}
      {thinking ? (
        <g fill="#fbf6e8" stroke={ARM_DARK} strokeWidth="2.6">
          <circle cx="190" cy="76" r="4.5" />
          <circle cx="202" cy="60" r="6.5" />
          <circle cx="216" cy="42" r="8.5" />
        </g>
      ) : null}
    </svg>
  );
}
