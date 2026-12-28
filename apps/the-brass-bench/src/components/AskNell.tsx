import type { FormEvent } from 'react';
import { TEXT_MODEL } from '../engine/api';
import { MAX_QUESTION_CHARS, NELL_GREETING, TRIAL_LIMIT, trialLabel, type QaTurn } from '../engine/nell';

interface AskNellProps {
  partName: string;
  turns: QaTurn[];
  question: string;
  onQuestionChange: (value: string) => void;
  onAsk: () => void;
  busy: boolean;
  error: string | null;
  refusal: string | null;
  trialUsed: number;
  signedIn: boolean;
  onSignIn: () => void;
  lastUsage: { model: string; prompt: number; completion: number } | null;
}

export default function AskNell({
  partName,
  turns,
  question,
  onQuestionChange,
  onAsk,
  busy,
  error,
  refusal,
  trialUsed,
  signedIn,
  onSignIn,
  lastUsage,
}: AskNellProps) {
  const trialLeft = Math.max(0, TRIAL_LIMIT - trialUsed);
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) onAsk();
  };
  return (
    <section className="ask-nell" data-testid="ask-nell" aria-label="Ask Nell about this part">
      <header className="ask-head">
        <div>
          <h3>Ask Nell</h3>
          <p className="ask-sub">Nell answers from the bench card above, and nothing else.</p>
        </div>
        <span className="model-chip" title="Free Quest-credit text model">
          {TEXT_MODEL}
        </span>
      </header>

      <div className="ask-thread" data-testid="ask-thread">
        {turns.length === 0 && !refusal ? (
          <p className="ask-greeting" data-testid="ask-greeting">
            {NELL_GREETING}
          </p>
        ) : null}
        {turns.map((turn, index) => (
          <div className="ask-turn" data-testid="ask-turn" key={`${index}-${turn.question.slice(0, 24)}`}>
            <p className="ask-q">
              <span className="ask-who">You</span>
              {turn.question}
            </p>
            <p className="ask-a" data-testid="ask-answer">
              <span className="ask-who nell">Nell</span>
              {turn.answer}
            </p>
          </div>
        ))}
        {refusal ? (
          <p className="ask-refusal" data-testid="ask-refusal" role="status">
            {refusal}
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="ask-error" data-testid="ask-error" role="alert">
          {error}
        </p>
      ) : null}

      <form className="ask-form" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="ask-input">
          Your question about {partName}
        </label>
        <textarea
          id="ask-input"
          data-testid="ask-input"
          rows={2}
          maxLength={MAX_QUESTION_CHARS}
          value={question}
          onChange={(event) => onQuestionChange(event.target.value)}
          placeholder={`Ask Nell what the ${partName.toLowerCase()} is for\u2026`}
          disabled={busy}
        />
        <div className="ask-actions">
          <button type="submit" className="btn primary small" data-testid="ask-button" disabled={busy}>
            {busy ? 'Nell is thinking\u2026' : 'Ask Nell'}
          </button>
          <span className="ask-mode" data-testid="ask-mode">
            {signedIn
              ? 'Signed in: each question is one short text call paid from your own Pollen balance.'
              : trialLeft > 0
                ? trialLabel(trialUsed)
                : 'Trial used up: sign in to keep asking.'}
          </span>
        </div>
      </form>

      {!signedIn && trialLeft === 0 ? (
        <button type="button" className="link-btn" onClick={onSignIn} data-testid="ask-sign-in">
          Sign in with Pollinations Pay to keep asking Nell
        </button>
      ) : null}
      {!signedIn && trialLeft > 0 ? (
        <p className="ask-hint">
          Trial mode: {TRIAL_LIMIT} free questions, no sign-in. After that, sign in and pay from your own Pollen balance.
        </p>
      ) : null}
      {lastUsage && lastUsage.prompt + lastUsage.completion > 0 ? (
        <p className="ask-usage" data-testid="ask-usage">
          Last answer: {lastUsage.prompt} prompt + {lastUsage.completion} reply tokens on {lastUsage.model}.
        </p>
      ) : null}
    </section>
  );
}
