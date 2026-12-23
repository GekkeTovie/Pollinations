import type { MiraVerdict } from '../engine/prompts';

interface Props {
  verdict: MiraVerdict;
  garmentLabel: string;
  fitLabel: string;
  trial?: boolean;
  onSignIn?: () => void;
}

export default function VerdictCard({ verdict, garmentLabel, fitLabel, trial = false, onSignIn }: Props) {
  return (
    <article className="verdict-card" data-testid="verdict-card" aria-live="polite">
      <div className="verdict-stamp" aria-hidden="true">
        {trial ? 'Trial note' : 'Mira\u2019s verdict'}
      </div>
      <p className="verdict-kicker">
        {garmentLabel} · {fitLabel} fit
      </p>
      <h3 className="verdict-headline">{verdict.headline}</h3>
      <p className="verdict-text">{verdict.verdict}</p>
      {trial ? (
        <div className="verdict-meter verdict-meter-trial">
          <span className="verdict-meter-label">Fit score</span>
          <span className="verdict-trial-note">Mira gives a score once she sees the try-on picture.</span>
        </div>
      ) : (
        <div className="verdict-meter" aria-label={`Mira's fit score: ${verdict.fitScore} out of 10`}>
          <span className="verdict-meter-label">Fit score</span>
          <span className="verdict-pins" aria-hidden="true">
            {Array.from({ length: 10 }, (_, i) => (
              <span key={i} className={`pin-dot${i < verdict.fitScore ? ' is-on' : ''}`} />
            ))}
          </span>
          <span className="verdict-score">
            {verdict.fitScore}
            <small>/10</small>
          </span>
        </div>
      )}
      <div className="verdict-tip">
        <span className="tip-tag">Mira&rsquo;s tip</span>
        <p>{verdict.tip}</p>
      </div>
      {trial && onSignIn ? (
        <div className="trial-foot">
          <p>This is a counter note from Mira&rsquo;s shop notebook: no AI call and no picture. Your photos were not sent anywhere.</p>
          <button type="button" className="btn btn-small" onClick={onSignIn}>
            Sign in to see the try-on
          </button>
        </div>
      ) : null}
    </article>
  );
}
