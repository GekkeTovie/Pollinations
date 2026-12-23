import type { ReactNode } from 'react';
import type { EmblemName } from '../engine/types';

const PATHS: Record<EmblemName, ReactNode> = {
  ferry: (
    <>
      <path d="M19 7v17" />
      <path d="M19 8l10 12H19" />
      <path d="M5 24h30l-4 7H9z" />
      <path d="M4 36c3-2.2 5.2-2.2 8 0s5 2.2 8 0 5.2-2.2 8 0 5 2.2 8 0" />
    </>
  ),
  lamp: (
    <>
      <circle cx="20" cy="6.5" r="2.4" />
      <path d="M20 9v3" />
      <path d="M11 17l4-5h10l4 5z" />
      <rect x="13" y="17" width="14" height="16" rx="2.5" />
      <path d="M20 21c2.2 2.6 3.3 4 3.3 5.6a3.3 3.3 0 0 1-6.6 0c0-1.6 1.1-3 3.3-5.6z" />
      <path d="M15 36h10" />
    </>
  ),
  pin: (
    <>
      <path d="M20 4.5c3.6 0 5.2 3.6 5.2 7.2 0 3-2 4.7-2 8.2 0 3.2 3.1 5.1 3.1 9.3 0 4-2.9 6.3-6.3 6.3s-6.3-2.3-6.3-6.3c0-4.2 3.1-6.1 3.1-9.3 0-3.5-2-5.2-2-8.2 0-3.6 1.6-7.2 5.2-7.2z" />
      <path d="M14.6 25.5h10.8" />
      <path d="M15 29h10" />
    </>
  ),
  anchor: (
    <>
      <circle cx="20" cy="8.5" r="3.2" />
      <path d="M20 11.7V36" />
      <path d="M11.5 18h17" />
      <path d="M8 26c1 6.4 5.4 9.5 12 9.5s11-3.1 12-9.5" />
      <path d="M8 26l-2.2 4.2M8 26l4.6-.6M32 26l2.2 4.2M32 26l-4.6-.6" />
    </>
  ),
  letter: (
    <>
      <rect x="5" y="10.5" width="30" height="20" rx="3" />
      <path d="M6.5 13.5L20 24l13.5-10.5" />
      <path d="M7 29l8.5-8M33 29l-8.5-8" />
    </>
  ),
  flame: (
    <>
      <path d="M20 4.5c6.4 7.4 10 11.6 10 17.6a10 10 0 0 1-20 0c0-6 3.6-10.2 10-17.6z" />
      <path d="M20 21c3 3.6 4.7 5.5 4.7 7.9a4.7 4.7 0 0 1-9.4 0c0-2.4 1.7-4.3 4.7-7.9z" />
    </>
  ),
};

export function Emblem({ name, className }: { name: EmblemName; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 40 40"
      role="presentation"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  );
}
