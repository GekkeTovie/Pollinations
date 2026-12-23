import { ASSIGNMENTS, NOTICE_BOARD, type Assignment } from '../data/assignments';
import type { AuthSession } from '../engine/oauth';
import { canAskForClarification, stampFor, type Entry, type OfficeState } from '../engine/office';
import type { Notice } from '../engine/notice';
import { Stamp } from './Art';
import { Timesheet } from './Timesheet';
import { WeeklyPanel } from './WeeklyPanel';

interface Props {
  state: OfficeState;
  task: Assignment;
  entry: Entry;
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onAskMemo: () => void;
  onAskWeekly: () => void;
  busy: 'review' | 'weekly' | null;
  notice: Notice | null;
  auth: AuthSession | null;
  onSignIn: () => void;
  usageLine: string | null;
}

function NoticeBanner({ notice, showSignIn, onSignIn }: { notice: Notice; showSignIn: boolean; onSignIn: () => void }) {
  return (
    <div className={`notice notice--${notice.tone}`} role="status" aria-live="polite">
      <p>{notice.text}</p>
      {showSignIn && (
        <button type="button" className="btn btn--ink btn--sm" onClick={onSignIn}>
          Sign in with Pollinations
        </button>
      )}
    </div>
  );
}

function MemoCard({
  task,
  index,
  entry,
  clarified,
  canMemo,
  onAskMemo,
}: {
  task: Assignment;
  index: number;
  entry: Entry;
  clarified: boolean;
  canMemo: boolean;
  onAskMemo: () => void;
}) {
  const open = entry.status === 'pending' || entry.status === 'revise';
  return (
    <article className="memo" aria-labelledby="memo-title">
      <header className="memo__head">
        <div>
          <p className="memo__kicker">Ministry of Good Output · Internal memo</p>
          <p className="memo__ref">Ref {task.ref}</p>
        </div>
        <span className="memo__day">
          {task.day}
          <small>Day {index + 1} of {ASSIGNMENTS.length}</small>
        </span>
      </header>
      <dl className="memo__meta">
        <div>
          <dt>To</dt>
          <dd>Junior Prompt Clerk, Room 3B</dd>
        </div>
        <div>
          <dt>From</dt>
          <dd>Director ORACLE-9, Management</dd>
        </div>
        <div className="memo__meta-wide">
          <dt>Re</dt>
          <dd>
            <h2 id="memo-title" className="memo__title">
              {task.title}
            </h2>
          </dd>
        </div>
      </dl>
      <p className="memo__brief">{task.brief}</p>
      <div className="memo__rules">
        <h3 className="memo__subhead">Hard rules</h3>
        <ol className="rules">
          {task.rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ol>
      </div>
      <div className="kpi">
        <span className="kpi__label">KPI</span>
        <p>{task.kpi}</p>
      </div>
      <p className="memo__hint">ORACLE-9&rsquo;s margin note: &ldquo;{task.hint}&rdquo;</p>
      {clarified && (
        <div className="memo__reply">
          <span className="memo__reply-label">Memo reply</span>
          <p>{task.clarification}</p>
        </div>
      )}
      <div className="memo__foot">
        {canMemo ? (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onAskMemo}>
            Send a memo to ORACLE-9
          </button>
        ) : (
          <p className="memo__memo-note">
            {clarified
              ? 'Memo sent. The Director does not repeat himself.'
              : entry.status === 'revise'
                ? 'No further questions. Revise and resubmit.'
                : open
                  ? 'The Director does not take questions on this one.'
                  : 'This memo is filed.'}
          </p>
        )}
        {entry.revisions > 0 && (
          <p className="memo__attempt">
            {entry.status === 'revise'
              ? 'Returned once · one revision left'
              : entry.status === 'accepted'
                ? `Filed after ${entry.revisions} submission${entry.revisions === 1 ? '' : 's'}`
                : entry.status === 'closed'
                  ? 'Returned twice · filed as returned'
                  : ''}
          </p>
        )}
      </div>
    </article>
  );
}

function VerdictCard({ task, entry }: { task: Assignment; entry: Entry }) {
  if (!entry.review || entry.score === null) return null;
  const stamp = stampFor(entry);
  return (
    <article className={`verdict verdict--${entry.status}`} aria-label={`Director ORACLE-9's review of ${task.day}`}>
      <header className="verdict__head">
        <div>
          <p className="verdict__kicker">From the desk of Director ORACLE-9</p>
          <h3 className="verdict__title">
            {task.day}&rsquo;s memo · {task.title}
          </h3>
        </div>
        <span className="verdict__score" aria-label={`Score ${entry.score} out of 10`}>
          <strong>{entry.score}</strong>
          <span>/10</span>
        </span>
      </header>
      <div className="verdict__stamps">
        <Stamp label={stamp.label} tone={stamp.tone} animated />
        {entry.remark && <span className="verdict__remark">&ldquo;{entry.remark}&rdquo;</span>}
      </div>
      <p className="verdict__review">{entry.review}</p>
      {entry.status === 'accepted' && entry.hint && <p className="verdict__hint">Tomorrow&rsquo;s teaser: {entry.hint}</p>}
      {entry.status === 'revise' && (
        <p className="verdict__next">
          One revision left on this memo. Fix what the Director marked, then resubmit today. If it is returned again,
          it is filed as returned for half points.
        </p>
      )}
      {entry.status === 'closed' && (
        <p className="verdict__next">
          Returned a second time and filed as returned for half points. The Director has moved on to the next day.
        </p>
      )}
    </article>
  );
}

export function OfficeDesk({
  state,
  task,
  entry,
  draft,
  onDraftChange,
  onSubmit,
  onAskMemo,
  onAskWeekly,
  busy,
  notice,
  auth,
  onSignIn,
  usageLine,
}: Props) {
  // The latest graded memo on or before today, so yesterday's verdict stays visible.
  let graded: { task: Assignment; entry: Entry } | null = null;
  if (state.phase === 'desk') {
    for (let i = Math.min(state.currentIndex, ASSIGNMENTS.length - 1); i >= 0; i -= 1) {
      const candidate = state.entries[i];
      if (candidate && candidate.review) {
        graded = { task: ASSIGNMENTS[i], entry: candidate };
        break;
      }
    }
  }

  const dayCount = state.phase === 'desk' ? Math.min(state.currentIndex + 1, ASSIGNMENTS.length) : ASSIGNMENTS.length;
  const dorisNotes = ASSIGNMENTS.slice(0, dayCount)
    .map((item) => item.doris)
    .reverse()
    .slice(0, 2);
  const buildingNotes = NOTICE_BOARD.slice(0, 2);

  return (
    <main id="main" className="desk-wrap">
      <div className="desk-grid">
        <section className="desk-main" aria-label="Your desk">
          {state.phase === 'desk' ? (
            <>
              <MemoCard
                task={task}
                index={Math.min(state.currentIndex, ASSIGNMENTS.length - 1)}
                entry={entry}
                clarified={state.clarified.includes(task.id)}
                canMemo={canAskForClarification(state, task.id)}
                onAskMemo={onAskMemo}
              />

              <form
                className="form-card"
                aria-labelledby="form-title"
                onSubmit={(event) => {
                  event.preventDefault();
                  onSubmit();
                }}
              >
                <div className="form-card__head">
                  <h3 id="form-title">Your submission</h3>
                  <span className="form-card__code">Form 3B/12</span>
                </div>
                <label className="form-card__label" htmlFor="deliverable">
                  {entry.status === 'revise'
                    ? 'Edit your returned memo and resubmit. This is your one revision.'
                    : 'Type your deliverable, clerk. Check every hard rule before you file.'}
                </label>
                <textarea
                  id="deliverable"
                  className="typewriter"
                  value={draft}
                  onChange={(event) => onDraftChange(event.target.value)}
                  rows={7}
                  maxLength={2400}
                  placeholder="Dear Toaster, ..."
                  spellCheck
                  disabled={busy !== null}
                  aria-describedby="form-help"
                />
                <div className="form-card__meta">
                  <span>{draft.trim().length} characters</span>
                  <span>Draft kept in this browser</span>
                </div>
                <p id="form-help" className="form-card__help">
                  {auth
                    ? 'Submitting sends this memo to Director ORACLE-9 on Pollinations and bills your own balance. The default model runs on Quest credit.'
                    : 'Submitting asks you to sign in with Pollinations first. Your draft stays on your desk.'}
                </p>
                {notice && (
                  <NoticeBanner notice={notice} showSignIn={!auth && notice.tone === 'info'} onSignIn={onSignIn} />
                )}
                <div className="form-card__actions">
                  <button type="submit" className="btn btn--primary btn--big" disabled={busy !== null}>
                    {busy === 'review'
                      ? 'Director ORACLE-9 is reading…'
                      : entry.status === 'revise'
                        ? 'Resubmit to Director ORACLE-9'
                        : 'Submit to Director ORACLE-9'}
                  </button>
                  {!auth && (
                    <button type="button" className="btn btn--ink" onClick={onSignIn} disabled={busy !== null}>
                      Sign in with Pollinations
                    </button>
                  )}
                </div>
              </form>

              {graded && <VerdictCard task={graded.task} entry={graded.entry} />}
            </>
          ) : (
            <WeeklyPanel
              state={state}
              busy={busy}
              auth={auth}
              onAskWeekly={onAskWeekly}
              onSignIn={onSignIn}
              notice={notice}
            />
          )}
        </section>

        <aside className="desk-aside" aria-label="Timesheet and notice board">
          <Timesheet state={state} />
          <section className="board" aria-labelledby="board-title">
            <h2 id="board-title" className="board__title">
              Notice board
            </h2>
            <ul className="notes">
              {dorisNotes.map((note) => (
                <li key={note} className="note note--doris">
                  <span className="note__tape" aria-hidden="true" />
                  <p>{note}</p>
                </li>
              ))}
              {buildingNotes.map((note) => (
                <li key={note} className="note">
                  <span className="note__tape" aria-hidden="true" />
                  <p>{note}</p>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
      {usageLine && (
        <p className="usage-line" aria-live="off">
          {usageLine}
        </p>
      )}
    </main>
  );
}
