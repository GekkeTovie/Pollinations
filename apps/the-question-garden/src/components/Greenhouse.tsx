import { useState, type KeyboardEvent } from 'react';
import {
  ahaCount,
  canHarvest,
  questionsAsked,
  trialTurnsLeft,
  type AskAction,
  type GardenSession,
} from '../engine/session';
import { AhaIcon, FlowerEmblem } from './Emblems';
import GardenPanel from './GardenPanel';

export interface Notice {
  kind: 'error' | 'info';
  text: string;
  needsSignIn?: boolean;
}

export interface UsageInfo {
  promptTokens: number;
  completionTokens: number;
  model: string;
}

interface GreenhouseProps {
  session: GardenSession;
  signedIn: boolean;
  busy: AskAction | 'harvest' | null;
  notice: Notice | null;
  usage: UsageInfo | null;
  slip: string;
  onSlipChange: (value: string) => void;
  onSend: () => void;
  onStuck: () => void;
  onNudge: () => void;
  onHarvest: () => void;
  onToggleAha: (cardId: string) => void;
  onPlant: (takeaway: string) => void;
  onSignIn: () => void;
  onNewSeed: () => void;
}

const ACTION_LABEL: Record<AskAction, string | null> = {
  start: null,
  answer: null,
  stuck: 'A smaller question',
  nudge: 'A nudge, in question form',
};

export default function Greenhouse({
  session,
  signedIn,
  busy,
  notice,
  usage,
  slip,
  onSlipChange,
  onSend,
  onStuck,
  onNudge,
  onHarvest,
  onToggleAha,
  onPlant,
  onSignIn,
  onNewSeed,
}: GreenhouseProps) {
  const [takeaway, setTakeaway] = useState('');
  const [plantError, setPlantError] = useState<string | null>(null);
  const count = questionsAsked(session);
  const left = trialTurnsLeft(session, signedIn);
  const waiting = busy !== null;
  const planted = Boolean(session.harvest?.plantedAt);

  let quillNumber = 0;
  let learnerNumber = 0;

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      if (slip.trim() && !waiting) onSend();
    }
  }

  function submitTakeaway() {
    if (takeaway.trim().length < 4) {
      setPlantError('Write your takeaway in a few words first.');
      return;
    }
    setPlantError(null);
    onPlant(takeaway);
  }

  const kindLabel =
    session.topic.kind === 'seed' ? 'Seed packet' : session.topic.kind === 'homework' ? 'Homework tray' : 'Your own seed';

  return (
    <div className="workspace">
      <GardenPanel session={session} busy={waiting} onHarvest={onHarvest} />

      <section className="bench-column" aria-label="The potting bench">
        <div className="bench-head">
          <div>
            <p className="eyebrow">Now growing &middot; {kindLabel}</p>
            <h1 className="topic-title">{session.topic.title}</h1>
            <p className="topic-meta">
              {count} question{count === 1 ? '' : 's'} from Quill &middot; {ahaCount(session)} aha
              {ahaCount(session) === 1 ? '' : 's'} marked
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-small" onClick={onNewSeed} disabled={waiting}>
            Start a new seed
          </button>
        </div>

        {!signedIn ? (
          <p className="trial-note" data-testid="trial-note">
            <strong>Trial mode.</strong>{' '}
            {left > 0
              ? `${left} free turn${left === 1 ? '' : 's'} left without signing in.`
              : 'Your free turns are used. Sign in to keep growing; your garden is saved.'}{' '}
            Sign in with Pollinations Pay to use your own balance.
          </p>
        ) : (
          <p className="trial-note trial-note-signed">
            <strong>Signed in.</strong> Replies are billed to your own Pollinations balance. Default model:{' '}
            <code>openai/gpt-5.4-nano</code> (Quest credit).
            {usage ? (
              <span className="usage-note">
                {' '}
                Last reply: {usage.promptTokens} in / {usage.completionTokens} out tokens.
              </span>
            ) : null}
          </p>
        )}

        <div className="bench" aria-live="polite">
          <div className="bench-grain" aria-hidden="true" />
          {session.cards.map((card) => {
            if (card.role === 'quill') {
              quillNumber += 1;
              const n = quillNumber;
              const label = card.action ? ACTION_LABEL[card.action] : null;
              return (
                <article
                  key={card.id}
                  className={`packet${card.aha ? ' packet-aha' : ''}`}
                  data-testid="quill-card"
                  aria-label={`Quill's question ${n}`}
                >
                  <header className="packet-top">
                    <span className="packet-emblem-small" aria-hidden="true">
                      <FlowerEmblem kind={session.topic.flower ?? 'clover'} size={30} />
                    </span>
                    <span className="packet-label">Quill asks &middot; question {n}</span>
                    {label ? <span className="packet-tag">{label}</span> : null}
                  </header>
                  <p className="packet-question">{card.text}</p>
                  <footer className="packet-foot">
                    <button
                      type="button"
                      className={`aha-toggle${card.aha ? ' is-on' : ''}`}
                      aria-pressed={Boolean(card.aha)}
                      onClick={() => onToggleAha(card.id)}
                    >
                      <span className="aha-icon" aria-hidden="true">
                        <AhaIcon size={15} />
                      </span>
                      {card.aha ? 'Aha marked' : 'Mark as an aha'}
                    </button>
                    {card.source === 'fallback' ? (
                      <span className="packet-source">
                        Quill kept it simple and sent a safe question this time.
                      </span>
                    ) : null}
                  </footer>
                </article>
              );
            }
            learnerNumber += 1;
            return (
              <article key={card.id} className="slip" data-testid="learner-card" aria-label={`Your slip ${learnerNumber}`}>
                <span className="slip-tape" aria-hidden="true" />
                <p className="slip-label">Your slip &middot; reply {learnerNumber}</p>
                <p className="slip-text">{card.text}</p>
              </article>
            );
          })}

          {waiting ? (
            <article className="packet packet-thinking" role="status" data-testid="thinking-card">
              <header className="packet-top">
                <span className="packet-emblem-small" aria-hidden="true">
                  <FlowerEmblem kind={session.topic.flower ?? 'clover'} size={30} />
                </span>
                <span className="packet-label">
                  {busy === 'harvest' ? 'Quill gathers the harvest' : 'Quill is turning over a question'}
                </span>
              </header>
              <p className="packet-question thinking-text">
                {busy === 'stuck'
                  ? 'He is looking for a smaller step'
                  : busy === 'nudge'
                    ? 'He is looking for a useful clue'
                    : busy === 'harvest'
                      ? 'He is laying out what you worked out'
                      : 'He is reading your slip'}
                <span className="thinking-dots" aria-hidden="true">
                  <span>.</span>
                  <span>.</span>
                  <span>.</span>
                </span>
              </p>
            </article>
          ) : null}
        </div>

        {notice ? (
          <div className={`notice notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'} data-testid="notice">
            <p>{notice.text}</p>
            {notice.needsSignIn ? (
              <button type="button" className="btn btn-secondary btn-small" onClick={onSignIn}>
                Sign in with Pollinations
              </button>
            ) : null}
          </div>
        ) : null}

        {session.harvest ? (
          <section className="harvest-panel" aria-labelledby="harvest-title" data-testid="harvest-panel">
            <header className="harvest-head">
              <span className="harvest-seal" aria-hidden="true">
                <FlowerEmblem kind="rose" size={44} />
              </span>
              <div>
                <h2 id="harvest-title" className="harvest-title">
                  {planted ? 'Pressed and kept' : 'Harvest time'}
                </h2>
                <p className="harvest-sub">
                  {planted
                    ? 'This takeaway is in your pressing book. It stays in this browser.'
                    : 'Quill lays out what you worked out, as questions. Then you write the lesson in your own words.'}
                </p>
              </div>
            </header>

            {planted ? (
              <>
                <blockquote className="harvest-takeaway" data-testid="planted-takeaway">
                  &ldquo;{session.harvest.takeaway}&rdquo;
                </blockquote>
                <div className="harvest-actions">
                  <button type="button" className="btn btn-primary" onClick={onNewSeed}>
                    Begin a new seed
                  </button>
                </div>
              </>
            ) : (
              <>
                <ol className="harvest-list">
                  {session.harvest.questions.map((question, index) => (
                    <li key={index}>
                      <span className="harvest-no" aria-hidden="true">
                        {index + 1}
                      </span>
                      <span>{question}</span>
                    </li>
                  ))}
                </ol>
                {session.harvest.source === 'fallback' ? (
                  <p className="harvest-fallback">Quill kept to the safe harvest questions this time.</p>
                ) : null}
                <label className="field-label" htmlFor="takeaway">
                  My takeaway, in my own words
                </label>
                <textarea
                  id="takeaway"
                  className="text-input text-area takeaway-input"
                  rows={3}
                  maxLength={600}
                  value={takeaway}
                  placeholder="Now I understand that..."
                  onChange={(event) => setTakeaway(event.target.value)}
                />
                {plantError ? (
                  <p className="field-error" role="alert">
                    {plantError}
                  </p>
                ) : null}
                <div className="harvest-actions">
                  <button type="button" className="btn btn-primary" onClick={submitTakeaway}>
                    Press it into the book
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={onNewSeed}>
                    New seed instead
                  </button>
                </div>
              </>
            )}
          </section>
        ) : (
          <section className="composer" aria-label="Write your reply">
            <label className="field-label composer-label" htmlFor="slip">
              Write your reply on a slip
            </label>
            <textarea
              id="slip"
              className="text-input slip-input"
              rows={2}
              value={slip}
              maxLength={1200}
              placeholder="Say what you notice, think or guess. Quill only needs your thinking, not a perfect answer."
              onChange={(event) => onSlipChange(event.target.value)}
              onKeyDown={handleKeyDown}
              disabled={waiting}
            />
            <div className="composer-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={onSend}
                disabled={waiting || !slip.trim()}
              >
                Hand it to Quill
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onStuck}
                disabled={waiting}
                title="Ask Quill for a smaller question"
              >
                I&rsquo;m stuck
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onNudge}
                disabled={waiting}
                title="Ask Quill to point at one clue, as a question"
              >
                Give me a nudge
              </button>
              <span className="composer-hint">Ctrl + Enter hands it over</span>
            </div>
            {canHarvest(session) ? (
              <p className="composer-tip">
                Harvest is open in the garden panel. Or keep going; Quill never runs out of questions.
              </p>
            ) : null}
          </section>
        )}
      </section>
    </div>
  );
}
