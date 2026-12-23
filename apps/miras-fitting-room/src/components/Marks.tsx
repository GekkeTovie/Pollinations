import type { ReactNode } from 'react';

export function ButtonMark({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle cx="16" cy="16" r="14" fill="#d6492f" stroke="#7a1f12" strokeWidth="2" />
      <circle cx="12" cy="12" r="2" fill="#f4ecdc" />
      <circle cx="20" cy="12" r="2" fill="#f4ecdc" />
      <circle cx="12" cy="20" r="2" fill="#f4ecdc" />
      <circle cx="20" cy="20" r="2" fill="#f4ecdc" />
    </svg>
  );
}

export function ScissorsMark({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 24" aria-hidden="true" focusable="false">
      <path d="M4 12h44" stroke="currentColor" strokeWidth="1.5" strokeDasharray="5 4" fill="none" strokeLinecap="round" />
      <circle cx="51" cy="7" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="51" cy="17" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M48.6 9.4 56 16M48.6 14.6 56 8M4 12h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function HangerMark({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 40" aria-hidden="true" focusable="false">
      <path
        d="M24 10c0-4 6-4 6-8M24 10 5 26c-2 1.6-1 4 1.6 4h34.8c2.6 0 3.6-2.4 1.6-4L24 10Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CatSeal({ count }: { count: number }) {
  return (
    <span className="cat-seal" title={`Buttons the shop cat has watched ${count} fitting${count === 1 ? '' : 's'}`}>
      <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <circle cx="32" cy="32" r="30" fill="#f2c14e" stroke="#2a211b" strokeWidth="2.5" />
        <path d="M18 24 16 11l11 8zM46 24l2-13-11 8z" fill="#2a211b" />
        <circle cx="32" cy="34" r="15" fill="#2a211b" />
        <circle cx="26" cy="31" r="2.4" fill="#f2c14e" />
        <circle cx="38" cy="31" r="2.4" fill="#f2c14e" />
        <path d="M29 38c1.6 2 4.4 2 6 0" stroke="#f2c14e" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M14 33h8M42 33h8" stroke="#2a211b" strokeWidth="1.6" strokeLinecap="round" />
        <text x="32" y="58" textAnchor="middle" fontSize="9" fontWeight="700" fill="#2a211b" fontFamily="sans-serif">
          {count}
        </text>
      </svg>
      <span className="cat-seal-text">
        <strong>Buttons</strong> has counted {count} fitting{count === 1 ? '' : 's'}
      </span>
    </span>
  );
}

export function PIN({ children }: { children: ReactNode }) {
  return <span className="pin">{children}</span>;
}
