import type { KeeperNote } from '../engine/types';
import { Emblem } from './Emblem';

interface KeeperCardProps {
  keeper: KeeperNote | null;
  active: boolean;
  stalled: boolean;
  speaking: boolean;
  onSpeak: () => void;
}

export function KeeperCard({ keeper, active, stalled, speaking, onSpeak }: KeeperCardProps) {
  const state = keeper ? 'done' : active ? 'active' : 'pending';

  return (
    <article className={`keeper-card state-${state}`} aria-labelledby="keeper-title" aria-busy={state === 'active'}>
      <header className="keeper-head">
        <span className="keeper-seal" aria-hidden="true">
          <Emblem name="flame" className="keeper-icon" />
        </span>
        <div>
          <p className="keeper-kicker">The chair</p>
          <h3 id="keeper-title">The Keeper draws the table together</h3>
        </div>
        {state === 'done' && (
          <button type="button" className="listen-btn keeper-listen" aria-pressed={speaking} onClick={onSpeak}>
            <svg viewBox="0 0 20 20" aria-hidden="true" className="listen-icon">
              {speaking ? (
                <path d="M6 6h8v8H6z" fill="currentColor" />
              ) : (
                <>
                  <path d="M4 8h3l4-3v10l-4-3H4z" fill="currentColor" />
                  <path d="M14 7c1.4 1.7 1.4 4.3 0 6M16 5c2.4 2.7 2.4 7.3 0 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </>
              )}
            </svg>
            {speaking ? 'Silence' : 'Hear the Keeper'}
          </button>
        )}
      </header>

      {state === 'done' && keeper && (
        <>
          <div className="keeper-blocks">
            <section>
              <h4>The common thread</h4>
              <p>{keeper.commonThread}</p>
            </section>
            <section>
              <h4>Where the table splits</h4>
              <p>{keeper.whereItSplits}</p>
            </section>
            <section>
              <h4>One thing to try this week</h4>
              <p>{keeper.oneThingToTry}</p>
            </section>
          </div>
          {keeper.closingLine && <p className="keeper-closing">{keeper.closingLine}</p>}
        </>
      )}

      {state === 'active' && (
        <div className="card-waiting keeper-waiting" role="status">
          <span className="waiting-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>The Keeper is listening to the whole table…</span>
        </div>
      )}

      {state === 'pending' && (
        <div className="card-skeleton keeper-skeleton" aria-hidden="true">
          <span className="skel" />
          <span className="skel" />
          <p className="card-listen-note">{stalled ? 'The Keeper did not finish this one.' : 'The Keeper speaks after everyone else.'}</p>
        </div>
      )}
    </article>
  );
}
