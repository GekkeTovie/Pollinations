import { MAX_ANSWER_CHARS, tierSquare } from '../engine/game';
import type { AnswerRecord } from '../engine/types';
import { CardCorners } from './Ornament';
import { VerdictCard } from './VerdictCard';

interface SittingProps {
  specimen: boolean;
  kicker: string;
  title: string;
  theme: string;
  questions: Array<{ id: string; prompt: string }>;
  step: number;
  revealed: AnswerRecord | null;
  /** One entry per question: the scored record when that card is done, else null. */
  ribbon: Array<AnswerRecord | null>;
  busy: null | 'marking' | 'panel';
  error: string | null;
  needsSignIn: boolean;
  localError: string | null;
  answer: string;
  onAnswerChange: (value: string) => void;
  onSubmit: () => void;
  onNext: () => void;
  nextLabel: string;
  onExit: () => void;
  onSignIn: () => void;
  specimenAnswer?: string;
  onReveal: () => void;
}

/** The sitting table: progress ribbon, one ivory card at a time, verdict and panel. */
export function Sitting({
  specimen,
  kicker,
  title,
  theme,
  questions,
  step,
  revealed,
  ribbon,
  busy,
  error,
  needsSignIn,
  localError,
  answer,
  onAnswerChange,
  onSubmit,
  onNext,
  nextLabel,
  onExit,
  onSignIn,
  specimenAnswer,
  onReveal,
}: SittingProps) {
  const question = questions[step];
  const total = questions.length;
  const trimmed = answer.trim();
  const formDisabled = busy !== null;

  return (
    <section className="sitting-section" aria-label={specimen ? 'Specimen sitting' : "Tonight's sitting"}>
      <div className="sitting-top">
        <button type="button" className="btn btn-ghost" onClick={onExit}>
          ← Leave the table
        </button>
        <div className="sitting-heading">
          <p className="eyebrow">{kicker}</p>
          <h2 className="sitting-title">{title}</h2>
          <p className="sitting-theme">{theme}</p>
        </div>
      </div>

      {specimen ? (
        <p className="specimen-banner" role="note">
          <strong>Specimen sitting.</strong> Written in advance by the author. It makes no model calls, costs nothing and is
          never saved to your archive.
        </p>
      ) : null}

      <ol className="ribbon" aria-label={`Question ${step + 1} of ${total}`}>
        {questions.map((item, index) => {
          const record = ribbon[index];
          const state = record ? 'done' : index === step ? 'current' : 'upcoming';
          return (
            <li key={item.id} className={`ribbon-step ribbon-${state}`} aria-current={index === step ? 'step' : undefined}>
              <span className="ribbon-seal" aria-hidden="true">
                {record ? tierSquare(record.tier) : index + 1}
              </span>
              <span className="ribbon-label">
                {record ? `+${record.points} pts` : index === step ? 'Now' : `Card ${index + 1}`}
              </span>
            </li>
          );
        })}
        <li className="ribbon-progress" aria-hidden="true">
          <span className="ribbon-progress-fill" style={{ width: `${((revealed ? step + 1 : step) / total) * 100}%` }} />
        </li>
      </ol>

      <article className="card ivory-card question-card">
        <CardCorners />
        <p className="card-kicker">
          Card {step + 1} of {total} · Madame Odile asks
        </p>
        <h3 className="question-prompt">{question.prompt}</h3>
        <p className="question-note">
          One answer per night. Spelling is forgiven. Ordinary answers still score; rare ones score more.
        </p>

        {!revealed && !specimen ? (
          <form
            className="answer-form"
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit();
            }}
          >
            <label className="field-label" htmlFor="answer-input">
              Your answer
            </label>
            <textarea
              id="answer-input"
              className="answer-input"
              name="answer"
              rows={2}
              maxLength={MAX_ANSWER_CHARS}
              placeholder="Say it plainly, in a few words…"
              value={answer}
              onChange={(event) => onAnswerChange(event.target.value)}
              disabled={formDisabled}
              aria-invalid={localError ? true : undefined}
              aria-describedby={localError ? 'answer-error' : 'answer-count'}
              autoComplete="off"
              spellCheck
            />
            <div className="answer-meta">
              <span id="answer-count" className="char-count">
                {trimmed.length}/{MAX_ANSWER_CHARS}
              </span>
              <span className="answer-rule">Free text · no multiple choice</span>
            </div>

            {localError ? (
              <p className="form-error" id="answer-error" role="alert">
                {localError}
              </p>
            ) : null}

            {error ? (
              <div className="form-error form-error-api" role="alert">
                <p>{error}</p>
                {needsSignIn ? (
                  <button type="button" className="btn btn-gold" onClick={onSignIn}>
                    Sign in with Pollinations
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={formDisabled}>
                {busy === 'marking'
                  ? 'Madame Odile is reading…'
                  : busy === 'panel'
                    ? 'The panel of 24 is voting…'
                    : error
                      ? 'Try this card again'
                      : 'Hand it to Madame Odile'}
              </button>
              {busy ? (
                <span className="busy-note" role="status" aria-live="polite">
                  <span className="busy-dot" aria-hidden="true" />
                  {busy === 'marking' ? 'Marking your answer against the notes…' : 'Asking 24 ordinary people the same question…'}
                </span>
              ) : null}
            </div>
            <p className="form-footnote">
              Two tiny model calls per card: one to mark, one crowd panel of 24 (cached for the rest of tonight). Billed to
              your own Pollinations balance.
            </p>
          </form>
        ) : null}

        {!revealed && specimen && specimenAnswer ? (
          <div className="specimen-answer">
            <p className="eyebrow">A specimen guest answered</p>
            <p className="specimen-quote">&ldquo;{specimenAnswer}&rdquo;</p>
            <button type="button" className="btn btn-primary" onClick={onReveal}>
              See how the panel voted
            </button>
          </div>
        ) : null}

        {revealed ? <VerdictCard record={revealed} specimen={specimen} nextLabel={nextLabel} onNext={onNext} /> : null}
      </article>
    </section>
  );
}
