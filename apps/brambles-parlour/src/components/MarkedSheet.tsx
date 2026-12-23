import { GUESTS, type Trial } from '../engine/trials';
import type { Verdict } from '../engine/prompts';
import { GuestEmblem } from './Marks';

interface Props {
  trial: Trial;
  verdict: Verdict;
  entryText: string;
  doodleDataUrl?: string;
  guestScores: Record<string, number>;
  playerName: string;
  callNote?: string;
}

export function formatScore(score: number): string {
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

function stampClass(score: number): string {
  if (score >= 8) return 'stamp stamp-approves';
  if (score >= 5) return 'stamp stamp-mustard';
  return 'stamp stamp-supper';
}

/** A marked paper card with Bramble's red pen all over it. */
export function MarkedSheet({ trial, verdict, entryText, doodleDataUrl, guestScores, playerName, callNote }: Props) {
  const isDogFavourite = verdict.score >= 9;
  return (
    <article className="marked-sheet" aria-live="polite">
      <header className="marked-head">
        <div>
          <p className="marked-kicker">Marked paper · {trial.mode === 'line' ? 'One Line' : 'Doodle'}</p>
          <h3>{trial.title}</h3>
        </div>
        <div className="score-ring" aria-label={`${formatScore(verdict.score)} out of 10`}>
          <span className="score-value">{formatScore(verdict.score)}</span>
          <span className="score-out">/10</span>
          <svg className="score-swash" viewBox="0 0 120 70" aria-hidden="true">
            <path d="M8 44 C22 12 86 6 108 28 C122 42 88 60 50 60 C26 60 14 54 16 46" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
          </svg>
        </div>
      </header>

      <div className="marked-body">
        {trial.mode === 'doodle' && doodleDataUrl ? (
          <figure className="marked-doodle">
            <img src={doodleDataUrl} alt={`Doodle by ${playerName || 'the player'}`} />
          </figure>
        ) : null}
        <blockquote className="marked-entry">
          {trial.mode === 'doodle' ? (
            entryText.trim() ? (
              <>
                <span className="entry-label">Caption</span>
                {entryText.trim()}
              </>
            ) : (
              <span className="entry-label">No caption. The drawing speaks.</span>
            )
          ) : (
            entryText.trim()
          )}
        </blockquote>
      </div>

      <div className={stampClass(verdict.score)} aria-label={`Verdict stamp: ${verdict.verdict}`}>
        <span>{verdict.verdict}</span>
      </div>

      <div className="marked-notes">
        <p className="marked-why">
          <span className="pen-mark" aria-hidden="true">
            Bramble
          </span>
          {verdict.why}
        </p>
        <p className="marked-tip">
          <strong>Next time:</strong> {verdict.oneTip}
        </p>
        {isDogFavourite ? <p className="marked-dog">Even the Dog looked up from his bowl.</p> : null}
      </div>

      <footer className="marked-guests">
        <p className="guests-label">The guests this round</p>
        <ul>
          {GUESTS.map((guest) => (
            <li key={guest.id}>
              <GuestEmblem id={guest.id} size={24} />
              <span className="guest-short">{guest.name.replace('The ', '')}</span>
              <strong>{guestScores[guest.id] ?? 0}</strong>
            </li>
          ))}
        </ul>
      </footer>

      {callNote ? <p className="call-note">{callNote}</p> : null}
    </article>
  );
}
