/** Inline SVG marks: the house crest and one emblem per guest. No external images. */

export function HouseCrest({ size = 46 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Bramble's Parlour crest">
      <circle cx="32" cy="32" r="30" fill="#f3e7cf" stroke="#2a2018" strokeWidth="2.5" />
      <circle cx="32" cy="32" r="25" fill="none" stroke="#b4382c" strokeWidth="1.2" strokeDasharray="2 3" />
      {/* mortarboard */}
      <path d="M14 24 L32 16 L50 24 L32 32 Z" fill="#2a2018" />
      <path d="M42 28 V36" stroke="#2a2018" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="42" cy="38" r="2.6" fill="#e0a33e" stroke="#2a2018" strokeWidth="1" />
      {/* face with moustache */}
      <rect x="21" y="31" width="22" height="19" rx="9" fill="#e8c9a0" stroke="#2a2018" strokeWidth="2.2" />
      <circle cx="27" cy="38" r="1.6" fill="#2a2018" />
      <circle cx="37" cy="38" r="1.6" fill="#2a2018" />
      <path d="M26 43 C28 41.5 30 41.5 32 43 C34 41.5 36 41.5 38 43" fill="none" stroke="#2a2018" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M28 47 C30 48.5 34 48.5 36 47" fill="none" stroke="#2a2018" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function GuestEmblem({ id, size = 38 }: { id: string; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 48 48',
    role: 'img' as const,
  };
  switch (id) {
    case 'widow':
      return (
        <svg {...common} aria-label="The Widow Pemberton emblem">
          <circle cx="24" cy="24" r="22" fill="#e7d9bf" stroke="#2a2018" strokeWidth="2" />
          <path d="M12 34 C12 16 36 16 36 34" fill="none" stroke="#2a2018" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="24" cy="25" r="6.5" fill="#f6ecd8" stroke="#2a2018" strokeWidth="2" />
          <circle cx="21.5" cy="24.5" r="1.2" fill="#2a2018" />
          <circle cx="26.5" cy="24.5" r="1.2" fill="#2a2018" />
          <path d="M22 28.5 C23.5 29.5 24.5 29.5 26 28.5" fill="none" stroke="#b4382c" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="31" cy="14" r="2.6" fill="#b4382c" />
        </svg>
      );
    case 'colonel':
      return (
        <svg {...common} aria-label="The Colonel emblem">
          <circle cx="24" cy="24" r="22" fill="#dfe3cf" stroke="#2a2018" strokeWidth="2" />
          <path d="M13 21 C16 13 32 13 35 21 L33 24 C30 20 18 20 15 24 Z" fill="#2f4a3b" stroke="#2a2018" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="24" cy="29" r="7" fill="#e8c9a0" stroke="#2a2018" strokeWidth="2" />
          <path d="M17.5 33 C20 31.5 22 31.5 24 33 C26 31.5 28 31.5 30.5 33" fill="none" stroke="#2a2018" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M21 26.5 L21 27.5 M27 26.5 L27 27.5" stroke="#2a2018" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="24" cy="39" r="2.4" fill="#e0a33e" stroke="#2a2018" strokeWidth="1.2" />
        </svg>
      );
    case 'twins':
      return (
        <svg {...common} aria-label="The Twins emblem">
          <circle cx="24" cy="24" r="22" fill="#ead9c8" stroke="#2a2018" strokeWidth="2" />
          <circle cx="17" cy="25" r="7" fill="#f6ecd8" stroke="#2a2018" strokeWidth="2" />
          <circle cx="31" cy="25" r="7" fill="#f6ecd8" stroke="#2a2018" strokeWidth="2" />
          <circle cx="15" cy="24.5" r="1.2" fill="#2a2018" />
          <circle cx="19" cy="24.5" r="1.2" fill="#2a2018" />
          <circle cx="29" cy="24.5" r="1.2" fill="#2a2018" />
          <circle cx="33" cy="24.5" r="1.2" fill="#2a2018" />
          <path d="M15.5 29 C16.5 30 17.5 30 18.5 29 M29.5 29 C30.5 30 31.5 30 32.5 29" fill="none" stroke="#b4382c" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M20 15 C22 12.5 26 12.5 28 15" fill="none" stroke="#2a2018" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'poet':
      return (
        <svg {...common} aria-label="The Poet emblem">
          <circle cx="24" cy="24" r="22" fill="#e3d7ea" stroke="#2a2018" strokeWidth="2" />
          <path d="M14 34 C22 30 30 22 36 12 C30 14 20 20 14 34 Z" fill="#f6ecd8" stroke="#2a2018" strokeWidth="2" strokeLinejoin="round" />
          <path d="M14 34 L20 28" stroke="#2a2018" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M28 24 C30 26 33 28 35 30" fill="none" stroke="#b4382c" strokeWidth="2" strokeLinecap="round" />
          <circle cx="14" cy="34" r="2.4" fill="#2a2018" />
        </svg>
      );
    case 'dog':
      return (
        <svg {...common} aria-label="The Dog emblem">
          <circle cx="24" cy="24" r="22" fill="#f0e2c6" stroke="#2a2018" strokeWidth="2" />
          <path d="M13 22 C11 16 15 14 18 17 L20 20 Z M35 22 C37 16 33 14 30 17 L28 20 Z" fill="#8a6a45" stroke="#2a2018" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M15 25 C15 17 33 17 33 25 C33 33 28 37 24 37 C20 37 15 33 15 25 Z" fill="#e8c9a0" stroke="#2a2018" strokeWidth="2" />
          <circle cx="20.5" cy="25" r="1.5" fill="#2a2018" />
          <circle cx="27.5" cy="25" r="1.5" fill="#2a2018" />
          <ellipse cx="24" cy="29" rx="2.4" ry="2" fill="#2a2018" />
          <path d="M24 31 C24 34 22 35 20.5 34 M24 31 C24 34 26 35 27.5 34" fill="none" stroke="#2a2018" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M24 34.5 L24 37" stroke="#b4382c" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg {...common} aria-label="Player emblem">
          <circle cx="24" cy="24" r="22" fill="#f3e7cf" stroke="#2a2018" strokeWidth="2" />
          <circle cx="24" cy="19" r="6.5" fill="#e8c9a0" stroke="#2a2018" strokeWidth="2" />
          <path d="M12 38 C13 30 19 28 24 28 C29 28 35 30 36 38" fill="#2f4a3b" stroke="#2a2018" strokeWidth="2" strokeLinejoin="round" />
          <path d="M24 31 L24 36 M21.5 33.5 L26.5 33.5" stroke="#e0a33e" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
  }
}

/** Small chalk sketch for the specimen doodle. */
export function SpecimenDoodle({ kind }: { kind: 'lighthouse' | 'cat' }) {
  if (kind === 'lighthouse') {
    return (
      <svg viewBox="0 0 300 300" className="specimen-sketch" role="img" aria-label="Chalk sketch: a weary lighthouse leaning slightly, with tired eyes and a shrug">
        <rect width="300" height="300" fill="#203a33" />
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M126 250 L142 92 L176 96 L196 252 Z" fill="#f6eedc18" stroke="#f6eedc" strokeWidth="6" />
          <path d="M132 196 L190 201 M128 232 L194 236" stroke="#e9b24c" strokeWidth="6" />
          <path d="M146 92 L148 70 L176 72 L176 96" stroke="#f6eedc" strokeWidth="6" fill="#f6eedc14" />
          <path d="M150 78 L176 80" stroke="#d0472f" strokeWidth="7" />
          <path d="M138 72 L110 56 M186 72 L216 58" stroke="#e9b24c" strokeWidth="5" />
          <path d="M138 72 L112 82 M186 72 L212 84" stroke="#e9b24c" strokeWidth="4" opacity="0.7" />
          <circle cx="152" cy="130" r="6" fill="#203a33" stroke="#f6eedc" strokeWidth="4" />
          <circle cx="172" cy="131" r="6" fill="#203a33" stroke="#f6eedc" strokeWidth="4" />
          <path d="M146 122 L158 124 M170 124 L180 122" stroke="#f6eedc" strokeWidth="4" />
          <path d="M154 152 C160 145 166 150 163 156" stroke="#f6eedc" strokeWidth="4" />
          <path d="M122 214 C116 206 120 196 128 194" stroke="#f6eedc" strokeWidth="5" />
          <path d="M204 206 C214 202 222 210 216 220" stroke="#f6eedc" strokeWidth="5" />
          <path d="M206 178 C214 172 224 180 218 190" stroke="#d0472f" strokeWidth="4" />
          <path d="M84 262 C120 254 190 266 228 256" stroke="#f6eedc" strokeWidth="5" opacity="0.8" />
          <path d="M60 270 C100 280 210 282 244 268" stroke="#e9b24c" strokeWidth="4" opacity="0.6" />
        </g>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 300 300" className="specimen-sketch" role="img" aria-label="Chalk sketch: a cat in trousers, caught in the act">
      <rect width="300" height="300" fill="#203a33" />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M100 96 L112 58 L140 84 L162 84 L190 58 L202 98 C210 130 196 152 152 152 C108 152 92 130 100 96 Z" fill="#f6eedc18" stroke="#f6eedc" strokeWidth="6" />
        <circle cx="128" cy="108" r="9" fill="#e9b24c" stroke="#f6eedc" strokeWidth="4" />
        <circle cx="132" cy="108" r="3" fill="#203a33" />
        <circle cx="176" cy="108" r="9" fill="#e9b24c" stroke="#f6eedc" strokeWidth="4" />
        <circle cx="172" cy="108" r="3" fill="#203a33" />
        <path d="M145 128 L160 128 L152 136 Z" fill="#d0472f" stroke="#d0472f" strokeWidth="3" />
        <path d="M152 150 C152 176 146 196 148 214 L130 250 M152 214 L176 250" stroke="#f6eedc" strokeWidth="6" />
        <path d="M116 190 L188 190 L194 214 L184 236 L122 236 L112 214 Z" fill="#e9b24c40" stroke="#e9b24c" strokeWidth="6" />
        <path d="M152 190 L152 236" stroke="#e9b24c" strokeWidth="4" />
        <path d="M104 190 C78 210 70 230 60 252 M200 190 C228 204 238 226 250 244" stroke="#f6eedc" strokeWidth="6" />
        <path d="M30 46 L64 40 M30 60 L60 58" stroke="#d0472f" strokeWidth="5" />
        <path d="M208 34 L218 52 M224 30 L232 48" stroke="#d0472f" strokeWidth="5" />
      </g>
    </svg>
  );
}
