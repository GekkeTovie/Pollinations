import { useEffect, useState } from 'react';
import { ASSIGNMENTS, assignmentAt } from './data/assignments';
import { chatJson, PollinationsError, TEXT_MODEL, type ChatUsage } from './engine/api';
import { beginSignIn, clearAuth, getAuth, type AuthSession, type SignInOutcome } from './engine/oauth';
import {
  canAskForClarification,
  clockIn,
  finishWeeklyReview,
  markClarified,
  recordReview,
  type OfficeState,
} from './engine/office';
import type { Notice } from './engine/notice';
import {
  buildReviewMessages,
  buildWeeklyReviewMessages,
  pointsFor,
  validateReview,
  validateWeeklyReview,
  type Review,
  type WeeklyEntryInput,
  type WeeklyReview,
} from './engine/review';
import { screenSubmission } from './engine/screen';
import { loadDraft, loadState, saveDraftFor, saveState } from './engine/storage';
import { Header } from './components/Header';
import { Landing } from './components/Landing';
import { OfficeDesk } from './components/OfficeDesk';

// openai/gpt-5.4-nano list price, checked on 2026-12-23 at https://gen.pollinations.ai/models (USD per million tokens).
const PROMPT_PER_M = 0.15;
const COMPLETION_PER_M = 0.9375;

interface Meter {
  calls: number;
  prompt: number;
  completion: number;
  model: string;
}

function initialBanner(outcome: SignInOutcome | null, pending: boolean): Notice | null {
  if (outcome?.auth) {
    const name = outcome.auth.user?.name ?? outcome.auth.user?.username;
    return { tone: 'ok', text: `Welcome to the payroll${name ? `, ${name}` : ''}. Your desk is as you left it.` };
  }
  if (outcome?.error) return { tone: 'error', text: outcome.error };
  if (pending && !outcome) return { tone: 'info', text: 'Sign-in returned without a reply. Try again.' };
  return null;
}

export default function App({
  signInOutcome,
  signInPending,
}: {
  signInOutcome: SignInOutcome | null;
  signInPending: boolean;
}) {
  const [state, setState] = useState<OfficeState>(() => loadState());
  const [auth, setAuth] = useState<AuthSession | null>(() => getAuth());
  const [banner, setBanner] = useState<Notice | null>(() => initialBanner(signInOutcome, signInPending));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<'review' | 'weekly' | null>(null);
  const [meter, setMeter] = useState<Meter | null>(null);
  const [draft, setDraft] = useState('');
  const [draftFor, setDraftFor] = useState('');

  const index = Math.min(state.currentIndex, ASSIGNMENTS.length - 1);
  const task = assignmentAt(index);
  const entry = state.entries[index];

  // Keep the timesheet on file across reloads and across the OAuth redirect.
  useEffect(() => {
    saveState(state);
  }, [state]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [state.clockedIn]);

  // Load the saved draft for the open memo (or prefill a returned memo for revision).
  useEffect(() => {
    if (!state.clockedIn) return;
    const key = `${task.id}:${entry.revisions}`;
    if (draftFor === key) return;
    const saved = loadDraft(task.id, entry.revisions);
    const prefill = saved || (entry.status === 'revise' ? entry.deliverable : '');
    setDraft(prefill);
    setDraftFor(key);
  }, [state.clockedIn, task.id, entry.revisions, entry.status, entry.deliverable, draftFor]);

  function addUsage(usage: ChatUsage, model: string): void {
    setMeter((prev) => ({
      calls: (prev?.calls ?? 0) + 1,
      prompt: (prev?.prompt ?? 0) + usage.promptTokens,
      completion: (prev?.completion ?? 0) + usage.completionTokens,
      model,
    }));
  }

  function handleError(error: unknown): void {
    if (error instanceof PollinationsError) {
      if (error.code === 'unauthorized') {
        clearAuth();
        setAuth(null);
        setNotice({ tone: 'info', text: 'Your Pollinations session has ended. Sign in again and resubmit; your draft is kept.' });
        return;
      }
      setNotice({ tone: error.code === 'insufficient' ? 'warn' : 'error', text: error.message });
      return;
    }
    setNotice({ tone: 'error', text: 'Something went wrong on the third floor. Try again.' });
  }

  async function handleSignIn(): Promise<void> {
    try {
      saveState(state);
      if (draft) saveDraftFor(task.id, entry.revisions, draft);
      await beginSignIn();
    } catch (error) {
      setNotice({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Could not start sign-in. Try again.',
      });
    }
  }

  function handleSignOut(): void {
    clearAuth();
    setAuth(null);
    setBanner({ tone: 'info', text: 'Signed out. Your timesheet stays on file in this browser.' });
  }

  function handleClockIn(): void {
    setState((prev) => clockIn(prev));
    setNotice(null);
  }

  function handleDraftChange(value: string): void {
    setDraft(value);
    setDraftFor(`${task.id}:${entry.revisions}`);
    saveDraftFor(task.id, entry.revisions, value);
  }

  function handleAskMemo(): void {
    if (!canAskForClarification(state, task.id)) return;
    setState((prev) => markClarified(prev, task.id));
  }

  async function handleSubmit(): Promise<void> {
    if (busy) return;
    const idx = state.currentIndex;
    const activeTask = assignmentAt(idx);
    const activeEntry = state.entries[idx];
    if (!activeEntry || state.phase !== 'desk') return;

    const text = draft.trim();
    const screened = screenSubmission(text);
    if (!screened.ok) {
      setNotice({ tone: screened.code === 'flagged' ? 'warn' : 'info', text: screened.message });
      return;
    }
    if (!auth) {
      setNotice({
        tone: 'info',
        text: 'Director ORACLE-9 only reviews work from clerks on the payroll. Sign in with Pollinations to submit this memo. Your draft is kept.',
      });
      return;
    }

    setBusy('review');
    setNotice(null);
    try {
      const result = await chatJson<Review>({
        token: auth.token,
        model: TEXT_MODEL,
        messages: buildReviewMessages(activeTask, text, activeEntry.revisions),
        validate: validateReview,
        maxTokens: 800,
        temperature: 0.4,
      });
      const withDeliverable: OfficeState = {
        ...state,
        entries: state.entries.map((item, i) => (i === idx ? { ...item, deliverable: text } : item)),
      };
      const next = recordReview(withDeliverable, result.data);
      setState(next);
      saveDraftFor(activeTask.id, activeEntry.revisions, '');
      setDraftFor('');
      addUsage(result.usage, result.model);

      const r = result.data;
      if (r.accepted) {
        setNotice({
          tone: 'ok',
          text: `Filed. ${r.score}/10 and ${pointsFor(true, r.score, activeEntry.revisions)} Brownie Points.`,
        });
      } else if (activeEntry.revisions === 0) {
        setNotice({
          tone: 'warn',
          text: 'Returned for revision. You have one revision left on this memo. Edit it above and resubmit.',
        });
      } else {
        setNotice({
          tone: 'warn',
          text: 'Returned a second time and filed as returned for half points. The Director has moved on.',
        });
      }
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(null);
    }
  }

  async function handleWeekly(): Promise<void> {
    if (busy || state.phase !== 'week-done') return;
    if (!auth) {
      setNotice({ tone: 'info', text: 'Sign in with Pollinations to request your quarterly review. Your timesheet is on file.' });
      return;
    }
    setBusy('weekly');
    setNotice(null);
    try {
      const inputs: WeeklyEntryInput[] = ASSIGNMENTS.map((item, i) => {
        const e = state.entries[i];
        return {
          day: item.day,
          title: item.title,
          status: e.status === 'accepted' ? 'accepted' : 'closed',
          score: e.score ?? 0,
          deliverable: e.deliverable,
          revisions: e.revisions,
        };
      });
      const result = await chatJson<WeeklyReview>({
        token: auth.token,
        model: TEXT_MODEL,
        messages: buildWeeklyReviewMessages(inputs),
        validate: validateWeeklyReview,
        maxTokens: 900,
        temperature: 0.5,
      });
      setState(finishWeeklyReview(state, result.data));
      addUsage(result.usage, result.model);
      setNotice({ tone: 'ok', text: 'Your quarterly performance review is on file.' });
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(null);
    }
  }

  const usageLine = meter
    ? `${meter.calls} model call${meter.calls === 1 ? '' : 's'} this visit · ${meter.prompt.toLocaleString('en-US')} prompt + ${meter.completion.toLocaleString('en-US')} completion tokens · about $${((meter.prompt * PROMPT_PER_M + meter.completion * COMPLETION_PER_M) / 1_000_000).toFixed(6)} at ${meter.model} list price (checked 2026-12-23).`
    : null;

  return (
    <div className="office-app">
      <a className="skip-link" href="#main">
        Skip to the desk
      </a>
      <Header auth={auth} onSignIn={() => void handleSignIn()} onSignOut={handleSignOut} />
      {banner && (
        <div className={`banner banner--${banner.tone}`} role="status" aria-live="polite">
          <p>{banner.text}</p>
          <button type="button" className="banner__close" aria-label="Dismiss message" onClick={() => setBanner(null)}>
            ×
          </button>
        </div>
      )}
      {state.clockedIn ? (
        <OfficeDesk
          state={state}
          task={task}
          entry={entry}
          draft={draft}
          onDraftChange={handleDraftChange}
          onSubmit={() => void handleSubmit()}
          onAskMemo={handleAskMemo}
          onAskWeekly={() => void handleWeekly()}
          busy={busy}
          notice={notice}
          auth={auth}
          onSignIn={() => void handleSignIn()}
          usageLine={usageLine}
        />
      ) : (
        <Landing auth={auth} onClockIn={handleClockIn} onSignIn={() => void handleSignIn()} />
      )}
      <footer className="site-foot">
        <p>
          <strong>The Prompt Office</strong> · quest{' '}
          <a href="https://github.com/pollinations/pollinations/issues/23938" target="_blank" rel="noreferrer">
            #23938
          </a>{' '}
          · built by{' '}
          <a href="https://github.com/GekkeTovie" target="_blank" rel="noreferrer">
            GekkeTovie
          </a>{' '}
          · MIT
        </p>
        <p>
          Pollinations is the only backend. Hosting is static.{' '}
          <a href="https://github.com/GekkeTovie/the-prompt-office" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </p>
      </footer>
    </div>
  );
}
