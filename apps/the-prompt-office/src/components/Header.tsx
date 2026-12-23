import type { AuthSession } from '../engine/oauth';

export function Header({
  auth,
  onSignIn,
  onSignOut,
}: {
  auth: AuthSession | null;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  const name = auth?.user?.name ?? auth?.user?.username;
  return (
    <header className="masthead">
      <div className="top-strip">
        <span>Ministry of Good Output</span>
        <span className="top-strip__dot" aria-hidden="true" />
        <span>Third Floor · Room 3B</span>
        <span className="top-strip__dot" aria-hidden="true" />
        <span>Week 14 · 1974</span>
      </div>
      <div className="bar">
        <div className="bar__brand">
          <span className="bar__seal" aria-hidden="true">
            MGO
          </span>
          <div>
            <p className="bar__eyebrow">Personnel desk · Form 3B/12</p>
            <p className="bar__title">The Prompt Office</p>
          </div>
        </div>
        <div className="bar__auth">
          {auth ? (
            <>
              <span className="payroll">
                On the payroll: <strong>{name ? name : 'Junior Clerk'}</strong>
              </span>
              <button type="button" className="btn btn--ghost btn--sm" onClick={onSignOut}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <span className="payroll payroll--out">Not on the payroll</span>
              <button type="button" className="btn btn--ink btn--sm" onClick={onSignIn}>
                Sign in with Pollinations
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
