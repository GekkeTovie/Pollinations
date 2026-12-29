import { useCallback, useEffect, useRef, useState } from 'react';
import LessonCard from './components/LessonCard';
import SampleModal from './components/SampleModal';
import StageRibbon from './components/StageRibbon';
import Zib, { type ZibMood } from './components/Zib';
import { PollinationsError, TEXT_MODEL } from './engine/api';
import {
  askZib,
  canSpendTrial,
  canTry,
  getKind,
  isPendingQuestion,
  KINDS,
  lessonErrorMessage,
  MAX_ANSWER,
  MAX_ATTEMPTS,
  MAX_CORRECTION,
  MAX_NOTES,
  MAX_QUESTIONS,
  MAX_REPLIES,
  MAX_TOPIC,
  MIN_NOTES,
  repliesUsed,
  trialLabel,
  tryZib,
  validateSetup,
  verdictLabel,
  type Attempt,
  type LessonKind,
  type Phase,
  type Verdict,
  type ZibExchange,
} from './engine/lesson';
import {
  beginSignIn,
  clearAuth,
  type AuthSession,
  type SignInOutcome,
} from './engine/oauth';
import { clearLessonSnapshot, loadLessonSnapshot, saveLessonSnapshot } from './engine/storage';
import { IDEAS, type Idea } from './data/ideas';

type Busy = 'teach' | 'try' | null;
type GateReason = 'general' | 'trial' | 'unauthorized';

interface AppProps {
  initialAuth: AuthSession | null;
  signInOutcome: SignInOutcome | null;
  signInPending: boolean;
}

function displayName(auth: AuthSession): string {
  return auth.user?.name ?? auth.user?.username ?? 'a Pollinations member';
}

const GATE_COPY: Record<GateReason, { title: string; lead: string }> = {
  general: {
    title: 'Sign in to keep teaching Zib',
    lead: 'Teach Zib uses Pollinations Pay. You sign in with your Pollinations account, approve a small budget for this tab, and each reply from Zib is billed to your own Pollen balance. Zib never sees your key: it stays in this tab and goes only to Pollinations. Your two free trial replies come first.',
  },
  trial: {
    title: 'Zib\u2019s two free trial replies are used up',
    lead: 'Sign in with Pollinations Pay to carry on with this lesson: it is still here, and every reply is paid from your own Pollen balance. A whole lesson never needs more than four short replies.',
  },
  unauthorized: {
    title: 'Sign in to carry on with Zib',
    lead: 'The free trial line is closed right now, or your session has ended. Sign in with Pollinations Pay to keep teaching Zib from your own Pollen balance. Your lesson is still here.',
  },
};

const MOOD_LINES: Record<ZibMood, string> = {
  curious: 'Zib is all ears. What is this earth thing?',
  thinking: 'Zib is thinking very hard, with all four hands.',
  eager: 'Zib thinks it is ready to have a go!',
  hopeful: 'Zib is waiting to hear how it did.',
  proud: 'Zib is rather pleased with itself.',
};

function ThinkingLine({ label }: { label: string }) {
  return (
    <p className="thinking-line" data-testid="zib-thinking" role="status" aria-live="polite">
      <span className="thinking-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {label}
    </p>
  );
}

export default function App({ initialAuth, signInOutcome, signInPending }: AppProps) {
  const [boot] = useState(() => loadLessonSnapshot());

  const [phase, setPhase] = useState<Phase>(() => boot?.phase ?? 'setup');
  const [topic, setTopic] = useState(() => boot?.topic ?? '');
  const [kind, setKind] = useState<LessonKind>(() => boot?.kind ?? 'skill');
  const [notes, setNotes] = useState(() => boot?.notes ?? '');
  const [exchanges, setExchanges] = useState<ZibExchange[]>(() => boot?.exchanges ?? []);
  const [attempts, setAttempts] = useState<Attempt[]>(() => boot?.attempts ?? []);
  const [correctionDraft, setCorrectionDraft] = useState(() => boot?.correctionDraft ?? '');
  const [trialUsed, setTrialUsed] = useState(() => boot?.trialUsed ?? 0);
  const [answerDraft, setAnswerDraft] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'error'>('idle');
  const [lastModel, setLastModel] = useState<string | null>(null);

  const [auth, setAuth] = useState<AuthSession | null>(() => initialAuth);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(() => {
    if (signInOutcome?.auth) {
      return {
        kind: 'ok',
        text: `Signed in as ${displayName(signInOutcome.auth)}. Zib is ready; each reply is paid from your own Pollen balance.`,
      };
    }
    if (signInOutcome?.error) return { kind: 'error', text: signInOutcome.error };
    if (signInPending) return { kind: 'error', text: 'Sign-in did not finish. Try again; your lesson is still here.' };
    return null;
  });
  const [gate, setGate] = useState<GateReason | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [sampleOpen, setSampleOpen] = useState(false);

  const runRef = useRef(0);
  const gateCardRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef<Busy>(null);
  busyRef.current = busy;

  useEffect(() => {
    saveLessonSnapshot({ phase, topic, kind, notes, exchanges, attempts, correctionDraft, trialUsed });
  }, [phase, topic, kind, notes, exchanges, attempts, correctionDraft, trialUsed]);

  useEffect(() => () => {
    runRef.current += 1;
  }, []);

  const pending = isPendingQuestion(exchanges);
  const lastAttempt = attempts[attempts.length - 1] ?? null;
  const verdict: Verdict | null = attempts.length === 1 && lastAttempt ? lastAttempt.verdict : null;
  const replyCount = repliesUsed(phase, exchanges, attempts);
  const signedIn = auth !== null;

  const mood: ZibMood = busy
    ? 'thinking'
    : phase === 'setup'
      ? 'curious'
      : phase === 'teach'
        ? pending
          ? 'curious'
          : canTry(exchanges)
            ? 'eager'
            : 'curious'
        : phase === 'try'
          ? attempts.length >= 2
            ? 'proud'
            : 'hopeful'
          : 'proud';

  const openGate = useCallback((reason: GateReason) => {
    setGateError(null);
    setGate(reason);
  }, []);

  const closeGate = useCallback(() => {
    setGate(null);
    setGateError(null);
  }, []);

  // The sign-in gate behaves like a dialog: Escape closes it and focus moves in and back out.
  useEffect(() => {
    if (!gate) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGate();
    };
    window.addEventListener('keydown', onKey);
    gateCardRef.current?.querySelector<HTMLElement>('.modal-close')?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.({ preventScroll: true });
    };
  }, [gate, closeGate]);

  /** Opens the trial gate when a signed-out visitor has no free replies left. */
  const gateBlocks = useCallback((): boolean => {
    if (!auth && !canSpendTrial(trialUsed)) {
      openGate('trial');
      return true;
    }
    return false;
  }, [auth, openGate, trialUsed]);

  const handleFailure = useCallback(
    (err: unknown) => {
      if (err instanceof PollinationsError && err.code === 'unauthorized') {
        if (auth) {
          clearAuth();
          setAuth(null);
        }
        setError(lessonErrorMessage(err));
        openGate('unauthorized');
        return;
      }
      setError(lessonErrorMessage(err));
    },
    [auth, openGate],
  );

  const runTeach = useCallback(
    async (questionNumber: number, base: ZibExchange[]) => {
      if (busyRef.current) return;
      if (gateBlocks()) return;
      runRef.current += 1;
      const runId = runRef.current;
      setBusy('teach');
      busyRef.current = 'teach';
      setError(null);
      try {
        const res = await askZib({
          token: auth?.token ?? null,
          topic: topic.trim(),
          kind,
          notes: notes.trim(),
          exchanges: base,
          questionNumber,
        });
        if (runId !== runRef.current) return;
        setExchanges([...base, { reaction: res.reaction, question: res.question, answer: null }]);
        if (!auth) setTrialUsed((count) => count + 1);
        setLastModel(res.model);
      } catch (err) {
        if (runId !== runRef.current) return;
        handleFailure(err);
      } finally {
        if (runId === runRef.current) {
          setBusy(null);
          busyRef.current = null;
        }
      }
    },
    [auth, gateBlocks, handleFailure, kind, notes, topic],
  );

  const submitSetup = useCallback(async () => {
    const problem = validateSetup(topic, notes);
    if (problem) {
      setSetupError(problem);
      return;
    }
    setSetupError(null);
    if (gateBlocks()) return;
    setPhase('teach');
    setExchanges([]);
    setAttempts([]);
    setCorrectionDraft('');
    setCopied('idle');
    setError(null);
    await runTeach(1, []);
  }, [gateBlocks, notes, runTeach, topic]);

  const sendAnswer = useCallback(async () => {
    if (busyRef.current) return;
    const lastIndex = exchanges.length - 1;
    const last = exchanges[lastIndex];
    if (!last || last.question === null || last.answer !== null) return;
    const text = answerDraft.trim();
    if (!text) {
      setError('Write a short answer for Zib first, or skip the question.');
      return;
    }
    const updated = exchanges.map((exchange, index) => (index === lastIndex ? { ...exchange, answer: text } : exchange));
    setExchanges(updated);
    setAnswerDraft('');
    setError(null);
    if (updated.length < MAX_QUESTIONS) {
      await runTeach(updated.length + 1, updated);
    }
  }, [answerDraft, exchanges, runTeach]);

  const skipQuestion = useCallback(() => {
    if (busyRef.current) return;
    const lastIndex = exchanges.length - 1;
    const last = exchanges[lastIndex];
    if (!last || last.question === null || last.answer !== null) return;
    setExchanges(exchanges.map((exchange, index) => (index === lastIndex ? { ...exchange, answer: '' } : exchange)));
    setAnswerDraft('');
    setError(null);
  }, [exchanges]);

  const tryNow = useCallback(async () => {
    if (busyRef.current) return;
    if (gateBlocks()) return;
    runRef.current += 1;
    const runId = runRef.current;
    setBusy('try');
    busyRef.current = 'try';
    setError(null);
    setCopied('idle');
    try {
      const res = await tryZib({
        token: auth?.token ?? null,
        topic: topic.trim(),
        kind,
        notes: notes.trim(),
        exchanges,
        attemptNumber: 1,
      });
      if (runId !== runRef.current) return;
      setAttempts([{ text: res.attempt, remember: res.remember, correction: null, verdict: null }]);
      setPhase('try');
      if (!auth) setTrialUsed((count) => count + 1);
      setLastModel(res.model);
    } catch (err) {
      if (runId !== runRef.current) return;
      handleFailure(err);
    } finally {
      if (runId === runRef.current) {
        setBusy(null);
        busyRef.current = null;
      }
    }
  }, [auth, exchanges, gateBlocks, handleFailure, kind, notes, topic]);

  const markVerdict = useCallback(
    (choice: Verdict) => {
      if (attempts.length !== 1 || attempts[0].verdict !== null || busyRef.current) return;
      const marked: Attempt = { ...attempts[0], verdict: choice };
      setAttempts([marked]);
      setError(null);
      if (choice === 'nailed') {
        setCopied('idle');
        setPhase('card');
      }
    },
    [attempts],
  );

  const tryAgain = useCallback(async () => {
    if (busyRef.current) return;
    const first = attempts[0];
    if (!first || attempts.length !== 1 || first.verdict === null || first.verdict === 'nailed') return;
    if (gateBlocks()) return;
    runRef.current += 1;
    const runId = runRef.current;
    const tip = correctionDraft.trim();
    setBusy('try');
    busyRef.current = 'try';
    setError(null);
    try {
      const res = await tryZib({
        token: auth?.token ?? null,
        topic: topic.trim(),
        kind,
        notes: notes.trim(),
        exchanges,
        attemptNumber: 2,
        previous: { attempt: first.text, verdict: first.verdict, correction: tip },
      });
      if (runId !== runRef.current) return;
      setAttempts([
        { ...first, correction: tip || null },
        { text: res.attempt, remember: res.remember, correction: null, verdict: null },
      ]);
      if (!auth) setTrialUsed((count) => count + 1);
      setLastModel(res.model);
    } catch (err) {
      if (runId !== runRef.current) return;
      handleFailure(err);
    } finally {
      if (runId === runRef.current) {
        setBusy(null);
        busyRef.current = null;
      }
    }
  }, [attempts, auth, correctionDraft, exchanges, gateBlocks, handleFailure, kind, notes, topic]);

  const openCard = useCallback(() => {
    if (attempts.length >= 2) {
      setCopied('idle');
      setPhase('card');
    }
  }, [attempts]);

  const newLesson = useCallback(() => {
    runRef.current += 1;
    clearLessonSnapshot();
    setPhase('setup');
    setTopic('');
    setKind('skill');
    setNotes('');
    setExchanges([]);
    setAttempts([]);
    setCorrectionDraft('');
    setAnswerDraft('');
    setError(null);
    setSetupError(null);
    setCopied('idle');
    setLastModel(null);
    setBusy(null);
    busyRef.current = null;
  }, []);

  const applyIdea = useCallback((idea: Idea) => {
    setTopic(idea.topic);
    setKind(idea.kind);
    setSetupError(null);
  }, []);

  const copyCard = useCallback(async () => {
    const final = attempts[attempts.length - 1];
    if (!final) return;
    const tip = attempts[0]?.correction ?? null;
    const lines = [
      `Teach Zib \u2014 ${topic.trim()}`,
      `Zib's try: ${final.text}`,
      `Zib will remember: ${final.remember}`,
    ];
    if (tip) lines.push(`Tip that helped: ${tip}`);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied('copied');
    } catch {
      setCopied('error');
    }
  }, [attempts, topic]);

  const startSignIn = useCallback(async () => {
    setGateBusy(true);
    setGateError(null);
    try {
      await beginSignIn();
    } catch (err) {
      setGateBusy(false);
      setGateError(err instanceof Error ? err.message : 'Sign-in could not start. Try again.');
    }
  }, []);

  const signOut = useCallback(() => {
    clearAuth();
    setAuth(null);
    setNotice({ kind: 'ok', text: 'Signed out. Your lesson is still here in this tab.' });
  }, []);

  const gateCopy = gate ? GATE_COPY[gate] : null;

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Teach Zib, back to the top">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 40 40" width="34" height="34">
              <rect x="2" y="2" width="36" height="36" rx="10" fill="#12303b" />
              <path d="M14 15l-3-6M26 15l3-6" stroke="#6fc2b4" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx="11" cy="9" r="3" fill="#f07c5e" />
              <circle cx="29" cy="9" r="3" fill="#f6c65b" />
              <ellipse cx="20" cy="25" rx="12" ry="11" fill="#3f9d94" />
              <circle cx="20" cy="23" r="6.5" fill="#fbf6e8" />
              <circle cx="21.5" cy="24" r="3" fill="#12303b" />
              <path d="M16 31q4 3 8 0" fill="none" stroke="#12303b" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
          <span className="brand-text">
            <strong>Teach Zib</strong>
            <span>Mussel Bay &middot; one afternoon only</span>
          </span>
        </a>
        <div className="topbar-right">
          <a
            className="quest-link"
            href="https://github.com/pollinations/pollinations/issues/24039"
            target="_blank"
            rel="noreferrer"
          >
            Quest #24039
          </a>
          {auth ? (
            <div className="auth-box">
              <span className="auth-chip" data-testid="auth-chip">
                {displayName(auth)}
              </span>
              <button type="button" className="link-btn" onClick={signOut} data-testid="sign-out">
                Sign out
              </button>
            </div>
          ) : (
            <button type="button" className="btn ghost small" onClick={() => openGate('general')} data-testid="auth-button">
              Sign in
            </button>
          )}
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-copy">
            <p className="eyebrow">A curious visitor from Fennel-9 &middot; one afternoon only</p>
            <h1>
              Teach Zib one thing <em>before the tide turns.</em>
            </h1>
            <p className="lead">
              Zib has just landed at Mussel Bay and knows nothing about earth. Teach it something you know &mdash; a
              knot, a card game, a word from your dialect &mdash; then watch it try, give one tip, and see it try again.
            </p>
            <div className="hero-actions">
              <a className="btn primary big" href="#lesson-desk" data-testid="hero-start">
                Start a lesson
              </a>
              <button type="button" className="btn ghost" onClick={() => setSampleOpen(true)} data-testid="open-sample">
                Peek at a sample lesson
              </button>
            </div>
            <ul className="hero-chips">
              <li>At most 4 short replies</li>
              <li>Free Quest-credit text model</li>
              <li>No names or personal details</li>
              <li>Nothing recorded</li>
            </ul>
          </div>
          <aside className="hero-postcard" aria-label="Zib on the promenade at Mussel Bay">
            <div className="postcard-sky" aria-hidden="true">
              <span className="sun" />
              <svg viewBox="0 0 420 60" preserveAspectRatio="none">
                <path d="M0 30 Q 52 8 105 30 T 210 30 T 315 30 T 420 30 V 60 H 0 Z" fill="#6fc2b4" opacity="0.75" />
                <path d="M0 42 Q 52 22 105 42 T 210 42 T 315 42 T 420 42 V 60 H 0 Z" fill="#2a7a78" opacity="0.8" />
              </svg>
            </div>
            <span className="postcard-stamp" aria-hidden="true">
              Mussel Bay
              <br />
              1 afternoon
            </span>
            <div className="postcard-zib">
              <Zib mood={mood} className="zib-hero" />
            </div>
            <p className="postcard-bubble">&ldquo;Hello! I have one afternoon on earth. What will you teach me?&rdquo;</p>
          </aside>
        </section>

        {notice ? (
          <div className={`notice ${notice.kind}`} data-testid="notice" role="status">
            <span>{notice.text}</span>
            <button type="button" className="notice-close" onClick={() => setNotice(null)} aria-label="Dismiss message">
              &times;
            </button>
          </div>
        ) : null}

        <section className="desk" id="lesson-desk" aria-label="Lesson desk">
          <div className="station-wrap">
            <StageRibbon phase={phase} exchanges={exchanges} />

            {phase === 'setup' ? (
              <section className="station" data-testid="setup-station" aria-labelledby="setup-title">
                <header className="station-head">
                  <p className="eyebrow">Lesson desk</p>
                  <h2 id="setup-title">What will you teach Zib?</h2>
                  <p className="station-sub">
                    One thing you know well. Zib starts from zero and takes your words literally, so say what it is
                    first, then the steps or rules.
                  </p>
                </header>

                <fieldset className="kind-set">
                  <legend>What kind of thing is it?</legend>
                  <div className="kind-grid">
                    {KINDS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className="kind-option"
                        aria-pressed={kind === option.id}
                        data-testid={`kind-${option.id}`}
                        onClick={() => {
                          setKind(option.id);
                          setSetupError(null);
                        }}
                      >
                        <strong>{option.label}</strong>
                        <span>{option.blurb}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>

                <div className="idea-row">
                  <span className="idea-label">Need a starter? Pick one and make it yours:</span>
                  <div className="idea-cards">
                    {IDEAS.map((idea) => (
                      <button
                        key={idea.id}
                        type="button"
                        className="idea-card"
                        data-testid={`idea-${idea.id}`}
                        onClick={() => applyIdea(idea)}
                      >
                        <span className="idea-tag">{idea.tag}</span>
                        <span className="idea-topic">{idea.topic}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="field">
                  <span className="field-label">The lesson in one line</span>
                  <input
                    type="text"
                    data-testid="topic-input"
                    maxLength={MAX_TOPIC}
                    value={topic}
                    onChange={(event) => {
                      setTopic(event.target.value);
                      if (setupError) setSetupError(null);
                    }}
                    placeholder={getKind(kind).placeholder}
                  />
                </label>

                <label className="field">
                  <span className="field-label">Explain it in your own words</span>
                  <textarea
                    data-testid="notes-input"
                    rows={5}
                    maxLength={MAX_NOTES}
                    value={notes}
                    onChange={(event) => {
                      setNotes(event.target.value);
                      if (setupError) setSetupError(null);
                    }}
                    placeholder="Start with what it is, then the steps, rules or the bits that matter. Short and clear beats long."
                  />
                  <span className="field-help">
                    {notes.trim().length} / {MAX_NOTES} characters &middot; at least {MIN_NOTES}
                  </span>
                </label>

                <p className="privacy-line">
                  Children may play too: please use your own words and leave out real names, ages, schools or other
                  personal details. Zib is told never to ask for them, and this desk has no fields for them.
                </p>

                {setupError ? (
                  <p className="station-error" data-testid="setup-error" role="alert">
                    {setupError}
                  </p>
                ) : null}

                <div className="station-actions">
                  <button
                    type="button"
                    className="btn primary big"
                    data-testid="start-lesson"
                    onClick={() => void submitSetup()}
                    disabled={busy !== null}
                  >
                    Hand it to Zib &rarr;
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setSampleOpen(true)}
                    data-testid="open-sample-bottom"
                  >
                    Peek at a sample lesson
                  </button>
                  <span className="mode-note" data-testid="trial-chip">
                    {signedIn
                      ? 'Signed in: replies are paid from your own Pollen balance.'
                      : `${trialLabel(trialUsed)}. No sign-in needed to try.`}
                  </span>
                </div>
              </section>
            ) : null}

            {phase === 'teach' ? (
              <section className="station" data-testid="teach-station" aria-labelledby="teach-title">
                <header className="station-head">
                  <p className="eyebrow">Step 1 &amp; 2 &middot; You teach, Zib asks</p>
                  <h2 id="teach-title">
                    You are teaching: <em data-testid="lesson-topic">{topic.trim()}</em>
                  </h2>
                  <div className="lesson-meta">
                    <span className="kind-chip static">{getKind(kind).label}</span>
                    <span className="reply-meter">
                      {replyCount} of {MAX_REPLIES} replies used
                    </span>
                  </div>
                </header>

                <details className="your-notes">
                  <summary>Your explanation</summary>
                  <p data-testid="your-notes">{notes.trim()}</p>
                </details>

                {exchanges.length === 0 && busy === 'teach' ? <ThinkingLine label="Zib is reading your explanation&hellip;" /> : null}
                {exchanges.length === 0 && busy !== 'teach' ? (
                  <div className="teach-retry">
                    <p className="station-sub">Zib has not read this lesson yet.</p>
                    <button type="button" className="btn primary" data-testid="retry-start" onClick={() => void runTeach(1, [])}>
                      Hand it to Zib &rarr;
                    </button>
                  </div>
                ) : null}

                <div className="exchange-list">
                  {exchanges.map((exchange, index) => (
                    <div className="exchange" key={index} data-testid={`exchange-${index}`}>
                      <div className="bubble zib-bubble" data-testid={`zib-reaction-${index}`}>
                        <span className="bubble-who">Zib</span>
                        <p>{exchange.reaction}</p>
                      </div>
                      {exchange.question ? (
                        exchange.answer === null ? (
                          <div className="question-card" data-testid={`zib-question-${index}`}>
                            <span className="question-tag">Zib asks</span>
                            <p className="question-text">{exchange.question}</p>
                            <label className="field">
                              <span className="field-label">Your answer</span>
                              <textarea
                                data-testid="answer-input"
                                rows={2}
                                maxLength={MAX_ANSWER}
                                value={answerDraft}
                                onChange={(event) => {
                                  setAnswerDraft(event.target.value);
                                  if (error) setError(null);
                                }}
                                placeholder="Answer Zib in your own words&hellip;"
                                disabled={busy !== null}
                              />
                            </label>
                            <div className="question-actions">
                              <button
                                type="button"
                                className="btn primary"
                                data-testid="answer-send"
                                disabled={busy !== null}
                                onClick={() => void sendAnswer()}
                              >
                                Send answer
                              </button>
                              <button
                                type="button"
                                className="btn ghost"
                                data-testid="answer-skip"
                                disabled={busy !== null}
                                onClick={skipQuestion}
                              >
                                Skip &mdash; let Zib try now
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="question-card answered" data-testid={`zib-question-${index}`}>
                            <span className="question-tag">Zib asked</span>
                            <p className="question-text">{exchange.question}</p>
                            <p className="answer-line">
                              <span className="bubble-who you">You</span>
                              {exchange.answer ? exchange.answer : 'Skipped \u2014 Zib will try with what it has.'}
                            </p>
                          </div>
                        )
                      ) : (
                        <div className="bubble zib-bubble ready" data-testid={`zib-ready-${index}`}>
                          <p>&ldquo;That is enough for me to have a go!&rdquo;</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {busy === 'teach' && exchanges.length > 0 ? <ThinkingLine label="Zib is thinking about your answer&hellip;" /> : null}

                {canTry(exchanges) && busy === null ? (
                  <div className="try-cta">
                    <p className="station-sub">Zib will now have a go, using only what you told it.</p>
                    <button type="button" className="btn primary big" data-testid="zib-try" onClick={() => void tryNow()}>
                      Watch Zib try &rarr;
                    </button>
                  </div>
                ) : null}

                {error ? (
                  <p className="station-error" data-testid="lesson-error" role="alert">
                    {error}
                  </p>
                ) : null}

                {!signedIn && !canSpendTrial(trialUsed) ? (
                  <p className="privacy-line">
                    Trial used up.{' '}
                    <button type="button" className="link-btn" data-testid="teach-sign-in" onClick={() => openGate('trial')}>
                      Sign in with Pollinations Pay
                    </button>{' '}
                    to keep going with this lesson.
                  </p>
                ) : null}
              </section>
            ) : null}

            {phase === 'try' ? (
              <section className="station" data-testid="try-station" aria-labelledby="try-title">
                <header className="station-head">
                  <p className="eyebrow">Step 3 &middot; Zib tries</p>
                  <h2 id="try-title" data-testid="try-title">
                    {attempts.length >= 2 ? 'Zib had another go' : 'Zib\u2019s first try'}
                  </h2>
                  <div className="lesson-meta">
                    <span className="kind-chip static">{topic.trim()}</span>
                    <span className="reply-meter">
                      {replyCount} of {MAX_REPLIES} replies used
                    </span>
                  </div>
                </header>

                {attempts.map((attempt, index) => (
                  <article className="attempt-card" data-testid={`attempt-${index}`} key={index}>
                    <header className="attempt-head">
                      <Zib mood={index === 0 && attempts.length === 1 ? 'hopeful' : 'proud'} className="zib-mini" />
                      <div>
                        <span className="attempt-tag">{index === 0 ? 'Attempt 1 of 2' : 'Attempt 2 of 2'}</span>
                        <h3>{index === 0 ? 'Zib has a go' : 'Zib tries again with your tip'}</h3>
                      </div>
                    </header>
                    <p className="attempt-text" data-testid="zib-attempt">
                      {attempt.text}
                    </p>
                    <p className="remember-line">
                      <span>Rule Zib will remember</span>
                      {attempt.remember}
                    </p>
                  </article>
                ))}

                {busy === 'try' ? (
                  <ThinkingLine label={attempts.length >= 1 ? 'Zib is having another go&hellip;' : 'Zib is having a go&hellip;'} />
                ) : null}

                {attempts.length === 1 && busy === null ? (
                  <div className="marking-box" data-testid="marking-box">
                    <h3>Did Zib get it?</h3>
                    <div className="verdict-row">
                      <button
                        type="button"
                        className={`btn verdict nailed${verdict === 'nailed' ? ' on' : ''}`}
                        data-testid="verdict-nailed"
                        onClick={() => markVerdict('nailed')}
                        aria-pressed={verdict === 'nailed'}
                      >
                        Nailed it
                      </button>
                      <button
                        type="button"
                        className={`btn verdict close${verdict === 'close' ? ' on' : ''}`}
                        data-testid="verdict-close"
                        onClick={() => markVerdict('close')}
                        aria-pressed={verdict === 'close'}
                      >
                        Nearly
                      </button>
                      <button
                        type="button"
                        className={`btn verdict nope${verdict === 'nope' ? ' on' : ''}`}
                        data-testid="verdict-nope"
                        onClick={() => markVerdict('nope')}
                        aria-pressed={verdict === 'nope'}
                      >
                        Not yet
                      </button>
                    </div>
                    {verdict === 'close' || verdict === 'nope' ? (
                      <div className="correction-box" data-testid="correction-box">
                        <label className="field">
                          <span className="field-label">
                            One tip for Zib <em>(optional)</em>
                          </span>
                          <textarea
                            data-testid="correction-input"
                            rows={2}
                            maxLength={MAX_CORRECTION}
                            value={correctionDraft}
                            onChange={(event) => setCorrectionDraft(event.target.value)}
                            placeholder="What did Zib miss or mix up? Say it in one line."
                          />
                        </label>
                        <button
                          type="button"
                          className="btn primary big"
                          data-testid="zib-try-again"
                          onClick={() => void tryAgain()}
                        >
                          Give Zib one more go &rarr;
                        </button>
                        <p className="field-help">
                          You marked this attempt &ldquo;{verdictLabel(verdict ?? 'close')}&rdquo;. Zib gets one more
                          attempt using your tip.
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {attempts.length >= 2 && busy === null ? (
                  <div className="try-cta">
                    <p className="station-sub">Zib used your tip and had another go. That is the end of the lesson.</p>
                    <button type="button" className="btn primary big" data-testid="open-card" onClick={openCard}>
                      Open the lesson card &rarr;
                    </button>
                  </div>
                ) : null}

                {error ? (
                  <p className="station-error" data-testid="lesson-error" role="alert">
                    {error}
                  </p>
                ) : null}

                {!signedIn && !canSpendTrial(trialUsed) && attempts.length < MAX_ATTEMPTS ? (
                  <p className="privacy-line">
                    Trial used up.{' '}
                    <button type="button" className="link-btn" data-testid="try-sign-in" onClick={() => openGate('trial')}>
                      Sign in with Pollinations Pay
                    </button>{' '}
                    to keep going with this lesson.
                  </p>
                ) : null}
              </section>
            ) : null}

            {phase === 'card' ? (
              <section className="station card-station" data-testid="card-station" aria-label="Lesson card">
                <LessonCard
                  topic={topic.trim()}
                  kind={kind}
                  attempts={attempts}
                  copied={copied}
                  onCopy={() => void copyCard()}
                  onReset={newLesson}
                />
              </section>
            ) : null}
          </div>

          <aside className="zib-panel" aria-label="Zib's afternoon">
            <div className="zib-stage">
              <Zib mood={mood} className="zib-hero" />
              <p className="zib-says" data-testid="zib-mood" data-mood={mood}>
                {MOOD_LINES[mood]}
              </p>
            </div>
            <dl className="zib-log">
              <div>
                <dt>Lesson</dt>
                <dd data-testid="log-lesson">{topic.trim() || 'not picked yet'}</dd>
              </div>
              <div>
                <dt>Kind</dt>
                <dd>{getKind(kind).label}</dd>
              </div>
              <div>
                <dt>Questions</dt>
                <dd>
                  {Math.min(exchanges.length, MAX_QUESTIONS)} of {MAX_QUESTIONS}
                </dd>
              </div>
              <div>
                <dt>Attempts</dt>
                <dd>
                  {attempts.length} of {MAX_ATTEMPTS}
                </dd>
              </div>
              <div>
                <dt>Replies used</dt>
                <dd data-testid="log-replies">
                  {replyCount} of {MAX_REPLIES}
                </dd>
              </div>
            </dl>
            <p className="zib-note">
              At most four short text replies per lesson on <code>{TEXT_MODEL}</code>, the free Quest-credit model.{' '}
              {signedIn ? 'Paid from your own Pollen balance.' : 'Your trial gives two free replies.'}
            </p>
            <p className="zib-note privacy">
              No names, no personal details, no recordings. Your lesson lives in this tab only and is gone when you
              close it.
            </p>
            {lastModel ? (
              <p className="zib-usage" data-testid="last-model">
                Last reply came from {lastModel}.
              </p>
            ) : null}
          </aside>
        </section>

        <section className="how" aria-label="How Teach Zib works">
          <article className="how-card">
            <h2>How a lesson runs</h2>
            <ol className="how-steps">
              <li>
                <strong>You teach.</strong> Explain one thing in your own words; pick a starter if you need an idea.
              </li>
              <li>
                <strong>Zib asks.</strong> Up to two short, curious questions about the thing being taught.
              </li>
              <li>
                <strong>Zib tries.</strong> It has a go using only your words. You mark it: nailed it, nearly or not
                yet. If it needs help, give one tip and it tries once more.
              </li>
              <li>
                <strong>Lesson card.</strong> You both get a postcard with Zib&rsquo;s final try and the rule it will
                remember.
              </li>
            </ol>
          </article>
          <article className="how-card">
            <h2>Kind to young players</h2>
            <p>
              Children may play too, so the desk never asks for a real name, age, school or any other personal detail,
              and Zib is told never to ask. Zib&rsquo;s questions pass a guard before you see them. There are no
              photographs, no voice recordings and no account profile in this app.
            </p>
            <p>
              Nothing you type is saved on a server. Your lesson draft stays in this tab (so a sign-in round trip does
              not lose it) and disappears when you close the tab.
            </p>
          </article>
          <article className="how-card">
            <h2>Built on Pollinations</h2>
            <p>
              Pollinations is the only backend. Sign in with Pollinations Pay to pay from your own Pollen balance; the
              default lesson runs entirely on the free Quest-credit text model <code>{TEXT_MODEL}</code>. No image,
              audio or embedding model is ever called, and there are no paid-only features.
            </p>
            <p className="small muted">
              Every lesson is at most four short replies: two curious questions and two attempts.
            </p>
          </article>
        </section>
      </main>

      <footer className="footer">
        <p>
          Teach Zib &middot; built on <a href="https://pollinations.ai" target="_blank" rel="noreferrer">Pollinations</a>{' '}
          for quest{' '}
          <a href="https://github.com/pollinations/pollinations/issues/24039" target="_blank" rel="noreferrer">
            #24039
          </a>{' '}
          &middot; by{' '}
          <a href="https://tovie.it.com" target="_blank" rel="noreferrer">
            GekkeTovie
          </a>{' '}
          &middot; MIT
        </p>
        <p className="small muted">
          No servers, no database, no analytics, no recordings. Your token stays in this tab; your lesson draft is
          cleared when the tab closes.
        </p>
      </footer>

      {sampleOpen ? <SampleModal onClose={() => setSampleOpen(false)} /> : null}

      {gate && gateCopy ? (
        <div className="modal-backdrop" role="presentation" onClick={closeGate}>
          <div
            ref={gateCardRef}
            className="gate-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="gate-title"
            data-testid="signin-gate"
            data-reason={gate}
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className="modal-close" onClick={closeGate} aria-label="Close sign-in dialog">
              &times;
            </button>
            <p className="eyebrow">Pollinations Pay</p>
            <h2 id="gate-title">{gateCopy.title}</h2>
            <p>{gateCopy.lead}</p>
            <ul className="gate-list">
              <li>Scope: your profile and usage, text models only.</li>
              <li>Default budget: $3 for 7 days, set on the Pollinations consent screen.</li>
              <li>At most four short text replies per lesson, on the free Quest-credit model.</li>
            </ul>
            {gateError ? (
              <p className="station-error" role="alert">
                {gateError}
              </p>
            ) : null}
            <div className="gate-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => void startSignIn()}
                data-testid="gate-sign-in"
                disabled={gateBusy}
              >
                {gateBusy ? 'Opening Pollinations&hellip;' : 'Sign in with Pollinations'}
              </button>
              <button type="button" className="btn ghost" onClick={closeGate} data-testid="gate-close">
                Not now
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
