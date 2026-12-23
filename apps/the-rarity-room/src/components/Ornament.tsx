import type { RarityTier } from '../engine/types';

/** The room's mark: a wax seal with a candle flame inside a gold ring. */
export function SealMark({ size = 44 }: { size?: number }) {
  return (
    <svg className="seal-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="30" fill="#2a1026" />
      <circle cx="32" cy="32" r="28" fill="none" stroke="#d9a441" strokeWidth="1.6" />
      <circle cx="32" cy="32" r="23.5" fill="none" stroke="#d9a441" strokeWidth="0.8" strokeDasharray="2 3" />
      <path d="M32 15c7 8.4 11.2 13.4 11.2 19.8a11.2 11.2 0 0 1-22.4 0C20.8 28.4 25 23.4 32 15Z" fill="#8e2435" />
      <path d="M32 27c3.2 3.8 5 6 5 9a5 5 0 0 1-10 0c0-3 1.8-5.2 5-9Z" fill="#f0c36a" />
      <path d="M23.5 50.5h17" stroke="#d9a441" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

const TIER_CLASS: Record<RarityTier, string> = {
  rarest: 'badge-rarest',
  rare: 'badge-rare',
  uncommon: 'badge-uncommon',
  ordinary: 'badge-ordinary',
  invalid: 'badge-invalid',
};

/** A small ribbon badge for a rarity tier. */
export function TierBadge({ tier, label }: { tier: RarityTier; label: string }) {
  return (
    <span className={`tier-badge ${TIER_CLASS[tier]}`}>
      <span className="tier-badge-square" aria-hidden="true">
        {tier === 'rarest' ? '◆' : tier === 'rare' ? '◇' : tier === 'uncommon' ? '○' : tier === 'ordinary' ? '□' : '×'}
      </span>
      {label}
    </span>
  );
}

/** The midnight sash, drawn as a ribbon rosette. */
export function Sash({ size = 46 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" className="sash-svg">
      <path d="M22 36 12 58l12-6 6 10 4-22Z" fill="#8e2435" />
      <path d="M42 36 52 58l-12-6-6 10-4-22Z" fill="#8e2435" />
      <circle cx="32" cy="26" r="17" fill="#b23a4a" stroke="#f0c36a" strokeWidth="2" />
      <circle cx="32" cy="26" r="11" fill="none" stroke="#f0c36a" strokeWidth="1.2" strokeDasharray="2.5 2.5" />
      <text x="32" y="30.5" textAnchor="middle" fontSize="12" fontFamily="Georgia, serif" fill="#f6ecd9">
        R
      </text>
    </svg>
  );
}

export type EmblemKind = 'host' | 'butterfly' | 'clock' | 'pirate';

/** Small line emblems for the cast cards. */
export function Emblem({ kind }: { kind: EmblemKind }) {
  return (
    <svg className="emblem" width="54" height="54" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="30" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.55" />
      {kind === 'host' ? (
        <>
          <path d="M32 14c7 8.2 11 13.2 11 19.6a11 11 0 0 1-22 0C21 27.2 25 22.2 32 14Z" fill="currentColor" opacity="0.85" />
          <path d="M32 26c3 3.6 4.7 5.7 4.7 8.4a4.7 4.7 0 0 1-9.4 0c0-2.7 1.7-4.8 4.7-8.4Z" fill="#1c0a1a" opacity="0.55" />
          <path d="M22 49h20" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      ) : null}
      {kind === 'butterfly' ? (
        <>
          <path d="M32 32c-6-11-17-13-19-7-2 5 5 9 11 9-7 1-11 5-8 9 3 4 12 0 16-8Z" fill="currentColor" opacity="0.8" />
          <path d="M32 32c6-11 17-13 19-7 2 5-5 9-11 9 7 1 11 5 8 9-3 4-12 0-16-8Z" fill="currentColor" opacity="0.8" />
          <line x1="32" y1="24" x2="32" y2="44" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      ) : null}
      {kind === 'clock' ? (
        <>
          <circle cx="32" cy="34" r="15" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <line x1="32" y1="34" x2="32" y2="25" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="32" y1="34" x2="39" y2="37" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M25 17h14M32 17v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : null}
      {kind === 'pirate' ? (
        <>
          <path d="M32 15c-9 0-15 6.4-15 14.4 0 5 2.6 8.6 6.4 10.6h17.2c3.8-2 6.4-5.6 6.4-10.6C47 21.4 41 15 32 15Z" fill="currentColor" opacity="0.8" />
          <circle cx="26" cy="30" r="3.2" fill="#1c0a1a" opacity="0.7" />
          <circle cx="38" cy="30" r="3.2" fill="#1c0a1a" opacity="0.7" />
          <path d="M22 45h20l2 5H20Z" fill="currentColor" opacity="0.6" />
          <path d="M23 31l7 3M41 31l-7 3" stroke="#1c0a1a" strokeWidth="1.2" opacity="0.6" />
        </>
      ) : null}
    </svg>
  );
}

/** Corner flourishes for ivory cards. */
export function CardCorners() {
  return (
    <>
      <span className="corner corner-tl" aria-hidden="true" />
      <span className="corner corner-tr" aria-hidden="true" />
      <span className="corner corner-bl" aria-hidden="true" />
      <span className="corner corner-br" aria-hidden="true" />
    </>
  );
}
