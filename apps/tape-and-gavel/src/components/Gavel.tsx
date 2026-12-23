export function GavelMark({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" role="img" aria-label="Tape and Gavel mark">
      <rect x="2" y="2" width="60" height="60" rx="8" fill="none" stroke="currentColor" strokeWidth="3" />
      <g fill="currentColor">
        <rect x="13" y="22" width="38" height="11" rx="5.5" transform="rotate(-38 32 27.5)" />
        <rect x="42" y="10" width="7" height="30" rx="2" transform="rotate(-38 45.5 25)" />
        <rect x="30" y="36" width="6" height="20" rx="2" transform="rotate(52 33 46)" />
      </g>
      <rect x="14" y="51" width="30" height="5" rx="2.5" fill="var(--red, #c8342a)" />
    </svg>
  );
}
