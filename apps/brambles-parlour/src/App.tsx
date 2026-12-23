import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PollinationsError } from './engine/api';
import { beginSignIn, clearAuth, getAuth, loadDraft, saveDraft, clearDraft, type AuthSession, type SignInOutcome } from './engine/oauth';
import {
  GUESTS,
  ROUNDS_PER_SITTING,
  buildScoreboard,
  dailySitting,
  freeSitting,
  sittingGuestScores,
  sittingShareText,
  utcDayKey,
  type Trial,
} from './engine/trials';
import { CAPTION_MAX, LINE_MAX, costUsd, judgeTrial, localRefusal, type Verdict } from './engine/prompts';
import {
  appendLog,
  loadDailyProgress,
  loadLog,
  parseDraft,
  saveDailyProgress,
  type LogEntry,
} from './engine/storage';
import { DoodlePad, type DoodlePadApi } from './components/DoodlePad';
import { MarkedSheet, formatScore } from './components/MarkedSheet';
import { GuestEmblem, HouseCrest, SpecimenDoodle } from './components/Marks';
import { SPECIMEN_SITTING } from './data/specimen';

interface Props {
  signInOutcome: SignInOutcome | null;
  signInPending: boolean;
}

interface Sitting {
  kind: 'daily' | 'free';
  seed: string;
  trials: Trial[];
  guests: Record<string, number[]>;
}

type Phase = 'input' | 'marking' | 'marked' | 'refused' | 'error' | 'gate';

const EMPTY_SCORES: Array<number | null> = [null, null, null, null, null];
const EMPTY_VERDICTS: Array<Verdict | null> = [null, null, null, null, null];

function makeDaily(dayKey: string): Sitting {
  const seed = `bramble:${dayKey}`;
  const trials = dailySitting(dayKey);
  return { kind: 'daily', seed, trials, guests: sittingGuestScores(seed, trials) };
}

function makeFree(): Sitting {
  const raw = `f${Date.now().toString(36)}${Math.floor(Math.random() * 9999)}`;
  const seed = `freeplay:${raw}`;
  const trials = freeSitting(raw);
  return { kind: 'free', seed, trials, guests: sittingGuestScores(seed, trials) };
}

function prettyDate(dayKey: string): string {
  const date = new Date(`${dayKey}T12:00:00Z`);
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function morningRoom(dayKey: string): string {
  const rooms = ['The Green Parlour', 'The Morning Room', 'The Library', 'The Conservatory', 'The Snug'];
  let sum = 0;
  for (const ch of dayKey) sum += ch.charCodeAt(0);
  return rooms[sum % rooms.length];
}

export default function App({ signInOutcome, signInPending }: Props) {
  const [dayKey] = useState(() => utcDayKey());
  const [boot] = useState(() => loadDailyProgress(dayKey));
  const [sitting, setSitting] = useState<Sitting>(() => makeDaily(dayKey));
  const [round, setRound] = useState(() => (boot.round >= ROUNDS_PER_SITTING ? ROUNDS_PER_SITTING - 1 : boot.round));
  const [scores, setScores] = useState<Array<number | null>>(boot.playerScores);
  const [verdicts, setVerdicts] = useState<Array<Verdict | null>>(boot.verdicts);
  const [input, setInput] = useState(() => boot.entries[boot.round >= ROUNDS_PER_SITTING ? ROUNDS_PER_SITTING - 1 : boot.round] ?? '');
  const [phase, setPhase] = useState<Phase>(() => {
    const startRound = boot.round >= ROUNDS_PER_SITTING ? ROUNDS_PER_SITTING - 1 : boot.round;
    return boot.verdicts[startRound] ? 'marked' : 'input';
  });
  const [refusal, setRefusal] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastCall, setLastCall] = useState<{ promptTokens: number; completionTokens: number; model: string } | null>(null);
  const [lastDoodle, setLastDoodle] = useState<string | undefined>(undefined);
  const [auth, setAuth] = useState<AuthSession | null>(() => getAuth());
  const [authNotice, setAuthNotice] = useState(() => {
    if (signInOutcome?.error) return signInOutcome.error;
    if (signInOutcome?.auth) return `Signed in as ${signInOutcome.auth.user?.name ?? signInOutcome.auth.user?.username ?? 'a guest'}. Bramble has the red pen ready.`;
    return '';
  });
  const [log, setLog] = useState<LogEntry[]>(() => loadLog());
  const [shareNote, setShareNote] = useState('');
  const padApiRef = useRef<DoodlePadApi | null>(null);
  const sittingRef = useRef<HTMLElement | null>(null);
  const restoredDraft = useRef(false);

  const handlePadApi = useCallback((api: DoodlePadApi | null) => {
    padApiRef.current = api;
  }, []);

  const playerName = auth?.user?.name ?? auth?.user?.username ?? 'The New Guest';
  const trial = sitting.trials[round];
  const roundGuests = useMemo(() => {
    const map: Record<string, number> = {};
    for (const guest of GUESTS) map[guest.id] = sitting.guests[guest.id]?.[round] ?? 0;
    return map;
  }, [sitting, round]);
  const rows = useMemo(
    () => buildScoreboard({ playerName, trials: sitting.trials, guestTotals: sitting.guests, playerScores: scores }),
    [playerName, sitting, scores],
  );
  const me = rows.find((row) => row.isPlayer);
  const allDone = verdicts.every((v) => v !== null) && scores.every((s) => typeof s === 'number');
  const shareText = useMemo(
    () => sittingShareText(sitting.kind === 'daily' ? dayKey : 'Free play', playerName, rows, sitting.trials, scores),
    [sitting, dayKey, playerName, rows, scores],
  );

  // Save today's sitting so a reload (or a sign-in round trip) keeps the board.
  useEffect(() => {
    if (sitting.kind !== 'daily') return;
    saveDailyProgress({
      dayKey,
      round: allDone ? ROUNDS_PER_SITTING : phase === 'marked' ? Math.min(ROUNDS_PER_SITTING, round + 1) : round,
      playerScores: scores,
      verdicts,
      entries: scores.map((_, i) => (i === round ? input : '')),
    });
  }, [sitting.kind, dayKey, round, scores, verdicts, input, phase, allDone]);

  // Bring back the line that was typed before the OAuth round trip.
  useEffect(() => {
    if (restoredDraft.current || !auth) return;
    const draft = parseDraft<{ text: string; round: number; dayKey: string }>(loadDraft());
    if (!draft || typeof draft.text !== 'string') return;
    restoredDraft.current = true;
    if (draft.dayKey === dayKey && draft.round === round && typeof draft.text === 'string' && draft.text.trim()) {
      setInput(draft.text);
    }
    clearDraft();
  }, [auth, dayKey, round]);

  async function handleSignIn() {
    setAuthNotice('');
    try {
      if (input.trim()) saveDraft(JSON.stringify({ text: input, round, dayKey }));
      await beginSignIn();
    } catch (error) {
      setAuthNotice(error instanceof Error ? error.message : 'Sign-in could not start. Try again.');
    }
  }

  function handleSignOut() {
    clearAuth();
    setAuth(null);
    setAuthNotice('Signed out. The specimen sitting is still open below.');
  }

  async function handleSubmit() {
    if (phase === 'marking') return;
    const hasDrawing = trial.mode === 'doodle' ? Boolean(padApiRef.current?.hasContent()) : false;
    const refusalLine = localRefusal({ mode: trial.mode, text: input, hasDrawing });
    if (refusalLine) {
      setRefusal(refusalLine);
      setPhase('refused');
      return;
    }
    if (!auth) {
      saveDraft(JSON.stringify({ text: input, round, dayKey }));
      setPhase('gate');
      return;
    }
    let doodleDataUrl: string | undefined;
    if (trial.mode === 'doodle') {
      doodleDataUrl = padApiRef.current?.getPng() ?? undefined;
      if (!doodleDataUrl) {
        setRefusal('The slate could not be read. Wipe it and draw again.');
        setPhase('refused');
        return;
      }
    }
    setErrorMsg('');
    setPhase('marking');
    try {
      const result = await judgeTrial(auth.token, {
        trial,
        text: input,
        doodleDataUrl,
        playerName: playerName === 'The New Guest' ? '' : playerName,
      });
      const nextScores = scores.map((value, i) => (i === round ? result.verdict.score : value));
      const nextVerdicts = verdicts.map((value, i) => (i === round ? result.verdict : value));
      setScores(nextScores);
      setVerdicts(nextVerdicts);
      setLastCall({ promptTokens: result.usage.promptTokens, completionTokens: result.usage.completionTokens, model: result.model });
      setLastDoodle(doodleDataUrl);
      setPhase('marked');
      if (nextVerdicts.every((v) => v !== null)) {
        const finalRows = buildScoreboard({
          playerName,
          trials: sitting.trials,
          guestTotals: sitting.guests,
          playerScores: nextScores,
        });
        const mine = finalRows.find((row) => row.isPlayer);
        if (mine) {
          const entry: LogEntry = {
            kind: sitting.kind,
            seed: sitting.seed,
            dayKey,
            playerName,
            playerScores: nextScores.map((value) => (typeof value === 'number' ? value : 0)),
            total: mine.total,
            rank: mine.rank,
            finishedAt: new Date().toISOString(),
          };
          setLog(appendLog(entry));
        }
      }
    } catch (error) {
      if (error instanceof PollinationsError) {
        if (error.code === 'unauthorized') {
          clearAuth();
          setAuth(null);
          saveDraft(JSON.stringify({ text: input, round, dayKey }));
          setErrorMsg('Your Pollinations session has ended. Sign in again and Bramble will mark it — your work is kept.');
        } else if (error.code === 'insufficient') {
          setErrorMsg(error.message);
        } else if (error.code === 'rate_limited') {
          setErrorMsg('Bramble has a queue of papers. Wait a moment and hand it in again.');
        } else {
          setErrorMsg(error.message);
        }
      } else {
        setErrorMsg('Something went wrong while marking. Your entry is still here — try again.');
      }
      setPhase('error');
    }
  }

  function scrollToSitting() {
    sittingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function nextTrial() {
    if (round < ROUNDS_PER_SITTING - 1) {
      setRound(round + 1);
      setInput('');
      setLastCall(null);
      setLastDoodle(undefined);
      setErrorMsg('');
      setRefusal('');
      setPhase('input');
      padApiRef.current?.clear();
      scrollToSitting();
    }
  }

  function startFreePlay() {
    setSitting(makeFree());
    setRound(0);
    setScores(EMPTY_SCORES);
    setVerdicts(EMPTY_VERDICTS);
    setInput('');
    setLastCall(null);
    setLastDoodle(undefined);
    setRefusal('');
    setErrorMsg('');
    setShareNote('');
    setPhase('input');
    padApiRef.current?.clear();
    window.setTimeout(scrollToSitting, 30);
  }

  function resumeDaily() {
    const daily = makeDaily(dayKey);
    const saved = loadDailyProgress(dayKey);
    const startRound = saved.round >= ROUNDS_PER_SITTING ? ROUNDS_PER_SITTING - 1 : saved.round;
    const done = saved.verdicts.every((v) => v !== null);
    setSitting(daily);
    setRound(startRound);
    setScores(saved.playerScores);
    setVerdicts(saved.verdicts);
    setInput(saved.entries[startRound] ?? '');
    setLastCall(null);
    setLastDoodle(undefined);
    setRefusal('');
    setErrorMsg('');
    setShareNote('');
    setPhase(done || saved.verdicts[startRound] ? 'marked' : 'input');
    window.setTimeout(scrollToSitting, 30);
  }

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareText);
      setShareNote('Copied to the clipboard.');
    } catch {
      setShareNote('Copy was blocked by the browser. Select the text below and copy it by hand.');
    }
  }

  const isDoodle = trial.mode === 'doodle';
  const markedVerdict = verdicts[round];
  const callNote =
    lastCall && phase === 'marked'
      ? `Marked in one call on ${lastCall.model} · ${lastCall.promptTokens + lastCall.completionTokens} tokens · about $${costUsd(lastCall).toFixed(5)} at list price, paid from your own Pollen.`
      : undefined;
  const cardLabel = sitting.kind === 'daily' ? 'Today’s sitting' : 'Free play';
  const cardSubtitle = sitting.kind === 'daily' ? prettyDate(dayKey) : 'Five fresh trials, a fresh red pen';

  return (
    <div className="parlour">
      <a className="skip-link" href="#sitting">
        Skip to the sitting
      </a>

      <header className="topbar">
        <a className="brand" href="#top" aria-label="Bramble's Parlour home">
          <HouseCrest size={44} />
          <span>
            <strong>Bramble’s Parlour</strong>
            <small>Mrs. Bramble’s boarding house</small>
          </span>
        </a>
        <nav className="topnav" aria-label="Sections">
          <a href="#sitting">The sitting</a>
          <a href="#guests">The guests</a>
          <a href="#specimen">Specimen</a>
          <a href="#community">Community</a>
        </nav>
        <div className="auth-area">
          {auth ? (
            <>
              <span className="auth-chip is-in" title="Signed in with Pollinations">
                <span className="auth-dot" aria-hidden="true" />
                {playerName}
              </span>
              <button type="button" className="chip-btn" onClick={handleSignOut}>
                Sign out
              </button>
            </>
          ) : (
            <button type="button" className="chip-btn chip-signin" onClick={handleSignIn} disabled={signInPending}>
              {signInPending ? 'Signing in…' : 'Sign in with Pollinations'}
            </button>
          )}
        </div>
      </header>

      {authNotice ? (
        <div className={`notice${signInOutcome?.error ? ' notice-warn' : ''}`} role="status">
          <span>{authNotice}</span>
          <button type="button" className="notice-close" aria-label="Dismiss notice" onClick={() => setAuthNotice('')}>
            ×
          </button>
        </div>
      ) : null}

      <main id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="kicker">After supper · {morningRoom(dayKey)} · {prettyDate(dayKey)}</p>
            <h1 id="hero-title">
              Five silly trials.
              <br />
              One <em>red pen</em>. No appeal.
            </h1>
            <p className="lede">
              Headmaster Bramble sets the parlour trials after supper. You get one line — or one slate — per trial. He marks
              it out of ten and tells you exactly why, while five permanent guests try to beat you. The Dog always scores two.
            </p>
            <div className="hero-actions">
              <a className="btn btn-primary" href="#sitting" onClick={scrollToSitting}>
                Take today’s sitting
              </a>
              <a className="btn btn-ghost" href="#specimen">
                See a marked specimen
              </a>
            </div>
            <p className="hero-note">
              {auth
                ? 'You are signed in. Bramble marks live work with Pollinations, paid from your own Pollen.'
                : 'Sign in with Pollinations Pay to have your work marked live. The specimen sitting below is always open.'}
            </p>
          </div>
          <aside className="hero-frame" aria-label="Portrait of Headmaster Bramble">
            <div className="portrait-mat">
              <div className="portrait">
                <HouseCrest size={118} />
                <p className="portrait-name">Headmaster Bramble</p>
                <p className="portrait-role">Host · marker · keeper of the red pen</p>
              </div>
              <div className="brass-plate">
                <span>Sitting of {prettyDate(dayKey)}</span>
                <span>{morningRoom(dayKey)}</span>
              </div>
            </div>
          </aside>
        </section>

        <section className="rules" aria-label="How a sitting works">
          <div className="rule-card">
            <span className="rule-no">I</span>
            <h2>Two kinds of trial</h2>
            <p>
              <strong>One Line:</strong> write the best single line for a ridiculous task. <strong>Doodle:</strong> draw it on
              the slate with chalk. Every daily sitting has three of each kind — well, three lines and two doodles.
            </p>
          </div>
          <div className="rule-card">
            <span className="rule-no">II</span>
            <h2>Bramble marks out of ten</h2>
            <p>
              He reads or looks at your entry and returns a score, a stamped verdict and one piece of advice. He is funny,
              exact and on your side. He never insults you.
            </p>
          </div>
          <div className="rule-card">
            <span className="rule-no">III</span>
            <h2>The guests keep score</h2>
            <p>
              Five regulars sit in judgement too. Highest total after five trials wins the sitting. Ties are settled by
              name, which the Twins find suspicious.
            </p>
          </div>
        </section>

        <section className="sitting-section" id="sitting" ref={sittingRef} aria-labelledby="sitting-title">
          <div className="section-head">
            <div>
              <p className="kicker">{cardLabel}</p>
              <h2 id="sitting-title">{cardSubtitle}</h2>
            </div>
            <div className="sitting-switch" role="group" aria-label="Choose a sitting">
              <button type="button" className={`switch-btn${sitting.kind === 'daily' ? ' is-active' : ''}`} onClick={resumeDaily}>
                Today’s sitting
              </button>
              <button type="button" className={`switch-btn${sitting.kind === 'free' ? ' is-active' : ''}`} onClick={startFreePlay}>
                Free play
              </button>
            </div>
          </div>

          <ol className="round-ribbon" aria-label="The five trials">
            {sitting.trials.map((item, index) => {
              const done = typeof scores[index] === 'number';
              const current = index === round;
              return (
                <li
                  key={item.id}
                  className={`ribbon-step${current ? ' is-current' : ''}${done ? ' is-done' : ''}`}
                  aria-current={current ? 'step' : undefined}
                >
                  <span className="ribbon-no">{done ? formatScore(scores[index] as number) : ['I', 'II', 'III', 'IV', 'V'][index]}</span>
                  <span className="ribbon-kind">{item.mode === 'line' ? 'One Line' : 'Doodle'}</span>
                </li>
              );
            })}
          </ol>

          <div className="sitting-grid">
            <div className="trial-column">
              <article className="trial-card">
                <header className="trial-head">
                  <span className={`mode-pill mode-${trial.mode}`}>{isDoodle ? 'Doodle' : 'One Line'}</span>
                  <span className="trial-count">
                    Trial {round + 1} of {ROUNDS_PER_SITTING}
                  </span>
                </header>
                <h3 id="trial-title">{trial.title}</h3>
                <p className="trial-brief">{trial.brief}</p>

                {phase === 'marked' && markedVerdict ? (
                  <div className="marked-wrap">
                    <MarkedSheet
                      trial={trial}
                      verdict={markedVerdict}
                      entryText={input}
                      doodleDataUrl={lastDoodle}
                      guestScores={roundGuests}
                      playerName={playerName}
                      callNote={callNote}
                    />
                    <div className="trial-actions">
                      {round < ROUNDS_PER_SITTING - 1 ? (
                        <button type="button" className="btn btn-primary" onClick={nextTrial}>
                          Next trial
                        </button>
                      ) : (
                        <a className="btn btn-primary" href="#final">
                          See the final scoreboard
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {isDoodle ? (
                      <div className="entry-area">
                        <DoodlePad disabled={phase === 'marking'} onApi={handlePadApi} />
                        <label className="field-label" htmlFor="doodle-caption">
                          Caption <span>(optional, up to {CAPTION_MAX} characters)</span>
                        </label>
                        <input
                          id="doodle-caption"
                          className="text-input"
                          type="text"
                          value={input}
                          maxLength={CAPTION_MAX + 20}
                          placeholder="One small note under the drawing"
                          disabled={phase === 'marking'}
                          onChange={(event) => {
                            setInput(event.target.value);
                            if (phase === 'refused' || phase === 'error' || phase === 'gate') setPhase('input');
                          }}
                        />
                      </div>
                    ) : (
                      <div className="entry-area">
                        <label className="field-label" htmlFor="line-entry">
                          Your one line <span>(up to {LINE_MAX} characters)</span>
                        </label>
                        <textarea
                          id="line-entry"
                          className="line-input"
                          value={input}
                          rows={3}
                          maxLength={LINE_MAX + 40}
                          placeholder="Write it as if the whole table were listening…"
                          disabled={phase === 'marking'}
                          onChange={(event) => {
                            setInput(event.target.value);
                            if (phase === 'refused' || phase === 'error' || phase === 'gate') setPhase('input');
                          }}
                        />
                        <p className={`char-count${input.trim().length > LINE_MAX ? ' is-over' : ''}`}>
                          {input.trim().length}/{LINE_MAX}
                        </p>
                      </div>
                    )}

                    {phase === 'refused' ? (
                      <div className="gate-card refusal-card" role="alert">
                        <p className="gate-title">Bramble taps his pen.</p>
                        <p>{refusal}</p>
                        <button type="button" className="btn btn-ghost" onClick={() => setPhase('input')}>
                          Try again
                        </button>
                      </div>
                    ) : null}

                    {phase === 'gate' ? (
                      <div className="gate-card signin-gate">
                        <p className="gate-title">The Headmaster needs to know who you are first.</p>
                        <p>
                          Live marking uses Pollinations Pay: you sign in once, approve a small budget, and the call is paid from
                          your own Pollen. Your work is kept while you sign in and comes straight back here.
                        </p>
                        <div className="gate-actions">
                          <button type="button" className="btn btn-primary" onClick={handleSignIn}>
                            Sign in with Pollinations
                          </button>
                          <button type="button" className="btn btn-ghost" onClick={() => setPhase('input')}>
                            Back to the trial
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {phase === 'error' ? (
                      <div className="gate-card error-card" role="alert">
                        <p className="gate-title">The red pen has jammed.</p>
                        <p>{errorMsg}</p>
                        <div className="gate-actions">
                          <button type="button" className="btn btn-primary" onClick={handleSubmit}>
                            Hand it in again
                          </button>
                          {!auth ? (
                            <button type="button" className="btn btn-ghost" onClick={handleSignIn}>
                              Sign in with Pollinations
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}

                    {phase === 'marking' ? (
                      <div className="marking-card" aria-live="polite">
                        <svg className="pen-scribble" viewBox="0 0 180 34" aria-hidden="true">
                          <path d="M4 22 C30 6 52 32 78 16 C98 4 112 28 138 14 C152 7 166 16 176 10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                        </svg>
                        <p>Headmaster Bramble is marking your {isDoodle ? 'doodle' : 'line'}…</p>
                        <small>One model call, one red pen. This takes a few seconds.</small>
                      </div>
                    ) : null}

                    {phase !== 'marking' && phase !== 'gate' ? (
                      <div className="trial-actions">
                        <button type="button" className="btn btn-primary btn-submit" onClick={handleSubmit}>
                          Hand it to Bramble
                        </button>
                        {!auth ? (
                          <button type="button" className="btn btn-ghost btn-signin" onClick={handleSignIn}>
                            Sign in with Pollinations
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {!auth && phase !== 'gate' ? (
                      <p className="fine-print">
                        Live marking is for signed-in visitors and is paid from your own Pollen. You can try the writing and drawing
                        right now; nothing is sent until you hand it in.
                      </p>
                    ) : null}
                  </>
                )}
              </article>

              {allDone ? (
                <article className="final-card" id="final" aria-labelledby="final-title">
                  <p className="kicker">The sitting is closed</p>
                  <h3 id="final-title">
                    {me ? (
                      <>
                        {me.rank === 1 ? 'Top of the table' : `${['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'][me.rank] ?? `${me.rank}th`} place`} · {me.total} out of {ROUNDS_PER_SITTING * 10}
                      </>
                    ) : (
                      'The sitting is closed'
                    )}
                  </h3>
                  <p className="final-lede">
                    {me && me.rank === 1
                      ? 'Bramble folds his spectacles. “Well. I shall have to think of harder trials.” The Dog is unbothered.'
                      : me
                        ? `Bramble writes the total in red ink and taps the page. “${me.total}. The table does not lie, worse luck.”`
                        : 'Bramble writes the totals in red ink.'}
                  </p>
                  <div className="final-actions">
                    <button type="button" className="btn btn-primary" onClick={startFreePlay}>
                      Play a free sitting
                    </button>
                    {sitting.kind === 'free' ? (
                      <button type="button" className="btn btn-ghost" onClick={resumeDaily}>
                        Back to today’s sitting
                      </button>
                    ) : null}
                  </div>
                  <div className="share-box">
                    <p className="guests-label">Your result, ready to share</p>
                    <pre className="share-text">{shareText}</pre>
                    <button type="button" id="share-copy" className="btn btn-ghost" onClick={copyShare}>
                      Copy result
                    </button>
                    {shareNote ? <p className="fine-print">{shareNote}</p> : null}
                  </div>
                </article>
              ) : null}
            </div>

            <aside className="score-column" aria-labelledby="score-title">
              <div className="score-card">
                <div className="score-head">
                  <h3 id="score-title">The table</h3>
                  <span>{cardLabel}</span>
                </div>
                <div className="scoreboard" role="table" aria-label="Scoreboard">
                  <div className="sb-row sb-head" role="row">
                    <span className="sb-name" role="columnheader">
                      Guest
                    </span>
                    {sitting.trials.map((item, index) => (
                      <span key={item.id} className="sb-cell" role="columnheader">
                        {index + 1}
                      </span>
                    ))}
                    <span className="sb-total" role="columnheader">
                      Total
                    </span>
                  </div>
                  {rows.map((row) => (
                    <div key={row.id} className={`sb-row${row.isPlayer ? ' is-player' : ''}`} role="row">
                      <span className="sb-name" role="cell">
                        <GuestEmblem id={row.id} size={26} />
                        <span className="sb-name-text">
                          {row.name}
                          <small>{row.isPlayer ? 'that’s you' : GUESTS.find((g) => g.id === row.id)?.role}</small>
                        </span>
                      </span>
                      {row.scores.map((value, index) => (
                        <span
                          key={index}
                          role="cell"
                          className={`sb-cell${index === round ? ' is-round' : ''}${typeof value === 'number' ? ' has-score' : ''}`}
                        >
                          {typeof value === 'number' ? formatScore(value) : '·'}
                        </span>
                      ))}
                      <span className="sb-total" role="cell">
                        {row.total}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="score-note">
                  Guests score themselves, fairly and by fixed character. The Dog’s card reads “2” in every column because he is a
                  dog of principle.
                </p>
              </div>
              {log.length > 0 ? (
                <div className="log-card">
                  <h3>The visitors’ book</h3>
                  <ul>
                    {log.slice(0, 5).map((entry) => (
                      <li key={`${entry.finishedAt}-${entry.seed}`}>
                        <span>
                          {entry.kind === 'daily' ? entry.dayKey : 'Free play'} · {entry.playerName}
                        </span>
                        <strong>
                          {entry.total}/{entry.playerScores.length * 10} · {entry.rank === 1 ? '1st' : `${entry.rank}th`}
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </aside>
          </div>
        </section>

        <section className="specimen-section" id="specimen" aria-labelledby="specimen-title">
          <div className="section-head">
            <div>
              <p className="kicker">No sign-in needed · no model calls</p>
              <h2 id="specimen-title">A marked specimen sitting</h2>
            </div>
          </div>
          <p className="specimen-intro">
            Two cards from the house album, filled in by <strong>Miss Ada Quill</strong> and marked by hand so you can see what
            Bramble’s red pen looks like. This specimen is written by the house, not generated by a model.
          </p>
          <div className="specimen-grid">
            {SPECIMEN_SITTING.map((item) => (
              <article key={item.id} className="specimen-card marked-sheet">
                <header className="marked-head">
                  <div>
                    <p className="marked-kicker">
                      Specimen · {item.mode === 'line' ? 'One Line' : 'Doodle'} · {item.player}
                    </p>
                    <h3>{item.trialTitle}</h3>
                    <p className="specimen-brief">{item.trialBrief}</p>
                  </div>
                  <div className="score-ring" aria-label={`${formatScore(item.score)} out of 10`}>
                    <span className="score-value">{formatScore(item.score)}</span>
                    <span className="score-out">/10</span>
                    <svg className="score-swash" viewBox="0 0 120 70" aria-hidden="true">
                      <path d="M8 44 C22 12 86 6 108 28 C122 42 88 60 50 60 C26 60 14 54 16 46" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
                    </svg>
                  </div>
                </header>
                <div className="marked-body">
                  {item.mode === 'doodle' && item.doodle ? (
                    <figure className="marked-doodle">
                      <SpecimenDoodle kind={item.doodle} />
                    </figure>
                  ) : null}
                  <blockquote className="marked-entry">
                    {item.entry ?? (
                      <>
                        <span className="entry-label">Caption</span>
                        {item.caption}
                      </>
                    )}
                  </blockquote>
                </div>
                <div className={item.score >= 8 ? 'stamp stamp-approves' : 'stamp stamp-mustard'}>
                  <span>{item.stamp}</span>
                </div>
                <div className="marked-notes">
                  <p className="marked-why">
                    <span className="pen-mark" aria-hidden="true">
                      Bramble
                    </span>
                    {item.why}
                  </p>
                  <p className="marked-tip">
                    <strong>Next time:</strong> {item.oneTip}
                  </p>
                </div>
                <footer className="marked-guests">
                  <p className="guests-label">The guests this round</p>
                  <ul>
                    {item.guests.map((guest) => (
                      <li key={guest.id}>
                        <GuestEmblem id={guest.id} size={24} />
                        <span className="guest-short">{guest.name.replace('The ', '')}</span>
                        <strong>{guest.score}</strong>
                      </li>
                    ))}
                  </ul>
                </footer>
              </article>
            ))}
          </div>
        </section>

        <section className="guests-section" id="guests" aria-labelledby="guests-title">
          <div className="section-head">
            <div>
              <p className="kicker">Permanent residents</p>
              <h2 id="guests-title">Who sits at the table</h2>
            </div>
          </div>
          <div className="guest-grid">
            <article className="guest-card guest-you">
              <GuestEmblem id="player" size={44} />
              <h3>The New Guest</h3>
              <p className="guest-role">That’s you · one line or one slate per trial</p>
              <p>You write or draw for the red pen. No appeals, no homework, no second sitting of the same day.</p>
            </article>
            {GUESTS.map((guest) => (
              <article key={guest.id} className="guest-card">
                <GuestEmblem id={guest.id} size={44} />
                <h3>{guest.name}</h3>
                <p className="guest-role">{guest.role}</p>
                <p>{guest.note}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="community-band" id="community" aria-labelledby="community-title">
          <div>
            <p className="kicker">Open for the community</p>
            <h2 id="community-title">Add a trial to the deck</h2>
            <p>
              Every trial lives in one plain JSON file. Add a silly task, keep the ids tidy, and the daily rotation will start
              using it. The marking guide and Bramble’s full prompt are in the rubric file so you can run your own parlour.
            </p>
            <ul className="community-links">
              <li>
                <a href="https://github.com/GekkeTovie/brambles-parlour/blob/main/community/trials.json">community/trials.json</a>
                <span>40 trials: 24 One Line, 16 Doodle</span>
              </li>
              <li>
                <a href="https://github.com/GekkeTovie/brambles-parlour/blob/main/community/marking-rubric.md">community/marking-rubric.md</a>
                <span>The 1–10 guide and the judge’s system prompt</span>
              </li>
              <li>
                <a href="https://github.com/GekkeTovie/brambles-parlour">github.com/GekkeTovie/brambles-parlour</a>
                <span>Source, tests and issues</span>
              </li>
            </ul>
          </div>
          <div className="community-stamp" aria-hidden="true">
            <span>Marked</span>
            <strong>10</strong>
            <span>out of 10</span>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-brand">
          <HouseCrest size={40} />
          <div>
            <strong>Bramble’s Parlour</strong>
            <p>
              A game for pollinations quest{' '}
              <a href="https://github.com/pollinations/pollinations/issues/23939">#23939: A game the AI judges</a>. Built by{' '}
              <a href="https://github.com/GekkeTovie">GekkeTovie</a>. MIT licence.
            </p>
          </div>
        </div>
        <p className="footer-fine">
          Pollinations is the only backend. Text and vision marking: <code>openai/gpt-5.4-nano</code> ($0.15 per million prompt
          tokens, $0.9375 per million completion tokens, list prices checked 2026-12-23). One call per marked trial, paid from
          your own Pollination balance. No backend of ours, no analytics, no token in localStorage.
        </p>
        <a className="footer-badge" href="https://pollinations.ai/?ref=badge">
          <img
            src="https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg"
            alt="Made with pollinations.ai"
            width={148}
            height={40}
          />
        </a>
      </footer>
    </div>
  );
}
