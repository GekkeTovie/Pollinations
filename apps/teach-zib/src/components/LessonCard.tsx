import { getKind, stampFor, type Attempt, type LessonKind } from '../engine/lesson';

interface LessonCardProps {
  topic: string;
  kind: LessonKind;
  attempts: Attempt[];
  copied: 'idle' | 'copied' | 'error';
  onCopy: () => void;
  onReset: () => void;
}

/** The postcard you get at the end: Zib's final try, what it will remember and your tip. */
export default function LessonCard({ topic, kind, attempts, copied, onCopy, onReset }: LessonCardProps) {
  const final = attempts[attempts.length - 1];
  const tip = attempts[0]?.correction ?? null;
  if (!final) return null;
  const stamp = stampFor(attempts);
  return (
    <article className="lesson-card" data-testid="lesson-card">
      <div className="card-top">
        <div>
          <p className="eyebrow">Lesson card &middot; Mussel Bay</p>
          <span className="kind-chip static">{getKind(kind).label}</span>
        </div>
        <span className="postmark" aria-hidden="true">
          Mussel Bay
          <br />
          one afternoon
        </span>
      </div>
      <h2 className="card-title" data-testid="card-topic">
        {topic}
      </h2>
      <p className="card-stamp" data-testid="card-stamp">
        {stamp}
      </p>

      <div className="card-block">
        <span className="card-label">Zib&rsquo;s final try</span>
        <p className="card-attempt" data-testid="card-attempt">
          {final.text}
        </p>
      </div>
      <div className="card-block remember">
        <span className="card-label">Zib will remember</span>
        <p className="card-remember" data-testid="card-remember">
          {final.remember}
        </p>
      </div>
      {tip ? (
        <div className="card-block">
          <span className="card-label">Your tip that helped</span>
          <p className="card-tip" data-testid="card-tip">
            {tip}
          </p>
        </div>
      ) : null}

      <div className="card-actions">
        <button type="button" className="btn primary" onClick={onCopy} data-testid="copy-card">
          Copy lesson card
        </button>
        <button type="button" className="btn ghost" onClick={onReset} data-testid="new-lesson">
          Teach Zib something else
        </button>
        {copied === 'copied' ? (
          <span className="copy-feedback" data-testid="copy-feedback" role="status">
            Copied to your clipboard.
          </span>
        ) : null}
        {copied === 'error' ? (
          <span className="copy-feedback error" data-testid="copy-feedback" role="status">
            Copying was blocked. Select the card text and copy it yourself.
          </span>
        ) : null}
      </div>
      <p className="card-privacy">
        Zib learned this from you, not from a textbook. No names, no recordings: this lesson exists only in this tab.
      </p>
    </article>
  );
}
