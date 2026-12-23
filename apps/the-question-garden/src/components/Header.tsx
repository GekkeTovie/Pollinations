import type { AuthSession } from '../engine/oauth';
import { BrandMark } from './Emblems';

interface HeaderProps {
  auth: AuthSession | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

export default function Header({ auth, onSignIn, onSignOut }: HeaderProps) {
  const name = auth?.user?.name || auth?.user?.username || 'Gardener';
  const initial = name.trim().charAt(0).toUpperCase() || 'G';
  return (
    <header className="site-header">
      <a className="brand" href="#top" aria-label="The Question Garden, back to top">
        <BrandMark size={42} />
        <span className="brand-text">
          <span className="brand-name">The Question Garden</span>
          <span className="brand-sub">Quill&rsquo;s greenhouse &middot; one question at a time</span>
        </span>
      </a>
      <div className="header-account">
        {auth ? (
          <>
            <span className="user-chip" title="Signed in with Pollinations Pay">
              <span className="user-dot" aria-hidden="true">
                {auth.user?.picture ? <img src={auth.user.picture} alt="" /> : initial}
              </span>
              <span className="user-name">{name}</span>
            </span>
            <button type="button" className="btn btn-ghost btn-small" onClick={onSignOut}>
              Sign out
            </button>
          </>
        ) : (
          <>
            <span className="trial-badge" title="Two free turns without signing in">
              Trial &middot; 2 free turns
            </span>
            <button type="button" className="btn btn-ghost btn-small" onClick={onSignIn}>
              Sign in with Pollinations
            </button>
          </>
        )}
      </div>
    </header>
  );
}
