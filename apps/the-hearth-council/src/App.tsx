import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { DEFAULT_SELECTION, KEEPER_ID, REGULAR_ORDER, VOICES } from './data/voices';
import { EXAMPLE_QUESTIONS, MAX_QUESTION_CHARS } from './data/examples';
import { SPECIMEN } from './data/specimen';
import type { CouncilAnswer, KeeperNote, Phase, RegularVoiceId, Voice, VoiceId } from './engine/types';
import {
  beginSignIn,
  clearAuth,
  getAuth,
  loadDraft,
  saveDraft,
  type AuthSession,
  type SignInOutcome,
} from './engine/oauth';
import { PollinationsError, speak, SPEECH_MODEL, TEXT_MODEL } from './engine/api';
import {
  conveneCouncil,
  councilSeats,
  formatUsd,
  keeperSpeech,
  normalizeSelection,
  sanitizeQuestion,
  selectionIssue,
  toggleSeat,
  ttsVoiceFor,
} from './engine/council';
import { clearHistory, loadHistory, makeHistoryEntry, saveCouncil, type SavedCouncil } from './engine/history';
import { RoundTable } from './components/RoundTable';
import { VoiceCard } from './components/VoiceCard';
import { KeeperCard } from './components/KeeperCard';
import { Emblem } from './components/Emblem';

interface Notice {
  kind: 'error' | 'info' | 'signin';
  text: string;
}

interface AppProps {
  signInOutcome: SignInOutcome | null;
  signInPending: boolean;
}

interface CouncilMeta {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  model: string;
  specimen: boolean;
}

interface AudioClip {
  id: VoiceId;
  text: string;
}

const SIGNIN_AUDIO_NOTE =
  'Sign in with Pollinations to hear the table read aloud. Spoken answers use openai/tts-1 on your own Pollen.';

const SIGNIN_ASK_NOTE =
  'Sign in with Pollinations Pay to put your question to the living table. You can read the hand-written specimen council without signing in.';

function initialNotice(signInPending: boolean, outcome: SignInOutcome | null): Notice | null {
  if (signInPending && outcome?.auth) {
    const name = outcome.auth.user?.name ?? outcome.auth.user?.username;
    return {
      kind: 'info',
      text: name
        ? `Welcome back to the table, ${name}. Your councils now use your own Pollinations balance.`
        : 'Signed in. Your councils now use your own Pollinations balance.',
    };
  }
  if (outcome?.error) return { kind: 'error', text: outcome.error };
  return null;
}

function formatTokens(value: number): string {
  return value.toLocaleString('en-US');
}

function shortDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

export default function App({ signInOutcome, signInPending }: AppProps) {
  const [auth, setAuth] = useState<AuthSession | null>(() => getAuth());
  const [question, setQuestion] = useState<string>(() => loadDraft() ?? '');
  const [selected, setSelected] = useState<RegularVoiceId[]>(DEFAULT_SELECTION);
  const [phase, setPhase] = useState<Phase>('idle');
  const [shownQuestion, setShownQuestion] = useState('');
  const [answers, setAnswers] = useState<Partial<Record<RegularVoiceId, CouncilAnswer>>>({});
  const [keeper, setKeeper] = useState<KeeperNote | null>(null);
  const [keeperActive, setKeeperActive] = useState(false);
  const [activeVoice, setActiveVoice] = useState<VoiceId | null>(null);
  const [meta, setMeta] = useState<CouncilMeta | null>(null);
  const [history, setHistory] = useState<SavedCouncil[]>(() => loadHistory());
  const [notice, setNotice] = useState<Notice | null>(() => initialNotice(signInPending, signInOutcome));
  const [speakingId, setSpeakingId] = useState<VoiceId | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const askRef = useRef<HTMLTextAreaElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const playGenRef = useRef(0);

  const seats = useMemo(() => councilSeats(selected), [selected]);
  const regularSeats = seats.filter((voice) => voice.id !== KEEPER_ID);
  const locked = phase === 'running';
  const displayName = auth?.user?.name ?? auth?.user?.username ?? 'your seat';
  const isSpecimen = Boolean(meta?.specimen);

  useEffect(() => {
    saveDraft(question);
  }, [question]);

  const stopAudio = useCallback(() => {
    playGenRef.current += 1;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setSpeakingId(null);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      playGenRef.current += 1;
      if (audioRef.current) {
        audioRef.current.onended = null;
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, []);

  const explainSpeechError = (error: unknown) => {
    if (error instanceof PollinationsError) {
      if (error.code === 'unauthorized') {
        clearAuth();
        setAuth(null);
        setNotice({ kind: 'signin', text: 'Your Pollinations session ended before the table could speak. Sign in again to hear the answers.' });
        return;
      }
      if (error.code === 'needs_key') {
        setNotice({ kind: 'signin', text: error.message });
        return;
      }
      setNotice({ kind: 'error', text: error.message });
      return;
    }
    setNotice({ kind: 'error', text: 'The table could not find its voice just now. Try again.' });
  };

  const playClip = async (clip: AudioClip, gen: number, token: string, onDone?: () => void) => {
    try {
      const blob = await speak(token, clip.text, { voice: ttsVoiceFor(clip.id) });
      if (gen !== playGenRef.current) return;
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        if (audioRef.current !== audio) return;
        audioRef.current = null;
        URL.revokeObjectURL(url);
        audioUrlRef.current = null;
        setSpeakingId(null);
        onDone?.();
      };
      audio.onerror = () => {
        if (audioRef.current !== audio) return;
        audioRef.current = null;
        URL.revokeObjectURL(url);
        audioUrlRef.current = null;
        setSpeakingId(null);
        setNotice({ kind: 'error', text: 'Your browser could not play the recording. Try again.' });
      };
      await audio.play();
    } catch (error) {
      if (gen !== playGenRef.current) return;
      stopAudio();
      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        setNotice({ kind: 'info', text: 'Your browser blocked playback. Press Hear again to start it.' });
        return;
      }
      explainSpeechError(error);
    }
  };

  const hearOne = (voice: Voice, text: string) => {
    if (speakingId === voice.id) {
      stopAudio();
      return;
    }
    if (!auth) {
      setNotice({ kind: 'signin', text: SIGNIN_AUDIO_NOTE });
      return;
    }
    stopAudio();
    const gen = playGenRef.current;
    setSpeakingId(voice.id);
    void playClip({ id: voice.id, text }, gen, auth.token);
  };

  const hearAll = () => {
    if (speakingId) {
      stopAudio();
      return;
    }
    if (!auth) {
      setNotice({ kind: 'signin', text: SIGNIN_AUDIO_NOTE });
      return;
    }
    const clips: AudioClip[] = [];
    for (const voice of regularSeats) {
      const answer = answers[voice.id as RegularVoiceId];
      if (answer) clips.push({ id: voice.id, text: answer.text });
    }
    if (keeper) clips.push({ id: KEEPER_ID, text: keeperSpeech(keeper) });
    if (clips.length === 0) return;
    stopAudio();
    const gen = playGenRef.current;
    const token = auth.token;
    const run = (index: number) => {
      if (gen !== playGenRef.current || index >= clips.length) return;
      setSpeakingId(clips[index].id);
      void playClip(clips[index], gen, token, () => run(index + 1));
    };
    run(0);
  };

  const runCouncil = async (rawQuestion: string) => {
    if (phase === 'running') return;
    if (!auth) {
      setNotice({ kind: 'signin', text: SIGNIN_ASK_NOTE });
      return;
    }
    const check = sanitizeQuestion(rawQuestion);
    if (!check.ok) {
      setNotice({ kind: 'error', text: check.reason });
      askRef.current?.focus();
      return;
    }
    const issue = selectionIssue(selected);
    if (issue) {
      setNotice({ kind: 'error', text: issue });
      return;
    }

    stopAudio();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const chosen = normalizeSelection(selected);
    const token = auth.token;

    setNotice(null);
    setAnswers({});
    setKeeper(null);
    setKeeperActive(false);
    setMeta(null);
    setPhase('running');
    setShownQuestion(check.question);
    setActiveVoice(chosen[0]);
    saveDraft(check.question);
    window.setTimeout(() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);

    try {
      const result = await conveneCouncil({
        question: check.question,
        selected: chosen,
        token,
        signal: controller.signal,
        onAnswer: (answer) => {
          setAnswers((prev) => ({ ...prev, [answer.voiceId]: answer }));
          const index = chosen.indexOf(answer.voiceId);
          setActiveVoice(chosen[index + 1] ?? KEEPER_ID);
        },
        onKeeperStart: () => {
          setKeeperActive(true);
          setActiveVoice(KEEPER_ID);
        },
      });
      if (controller.signal.aborted) return;
      setKeeper(result.keeper);
      setKeeperActive(false);
      setActiveVoice(null);
      setMeta({
        calls: result.calls,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        costUsd: result.costUsd,
        model: result.model,
        specimen: false,
      });
      setPhase('done');
      const entry = makeHistoryEntry(result);
      setHistory(saveCouncil(entry));
    } catch (error) {
      if (controller.signal.aborted) return;
      setKeeperActive(false);
      setActiveVoice(null);
      if (error instanceof PollinationsError) {
        if (error.code === 'aborted') {
          setPhase('idle');
          return;
        }
        if (error.code === 'unauthorized') {
          clearAuth();
          setAuth(null);
          setPhase('stalled');
          setNotice({
            kind: 'signin',
            text: 'Your Pollinations session ended. Sign in again and the table will take the question once more.',
          });
          return;
        }
        if (error.code === 'needs_key') {
          setPhase('stalled');
          setNotice({ kind: 'signin', text: error.message });
          return;
        }
        setPhase('stalled');
        setNotice({ kind: 'error', text: error.message });
        return;
      }
      setPhase('stalled');
      setNotice({ kind: 'error', text: 'Something went wrong before the table could answer. Try once more.' });
    }
  };

  const handleSignIn = () => {
    saveDraft(question);
    setNotice(null);
    void beginSignIn().catch((error: unknown) => {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Sign-in could not start. Try again.',
      });
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!auth) {
      const check = sanitizeQuestion(question);
      if (!check.ok) {
        setNotice({ kind: 'error', text: check.reason });
        askRef.current?.focus();
        return;
      }
      handleSignIn();
      return;
    }
    void runCouncil(question);
  };

  const handleSignOut = () => {
    stopAudio();
    clearAuth();
    setAuth(null);
    setNotice({ kind: 'info', text: 'Signed out. The table keeps your last answers on this page.' });
  };

  const handleToggle = (id: RegularVoiceId) => {
    if (locked) return;
    setSelected((prev) => toggleSeat(prev, id));
    setNotice((prev) => (prev?.kind === 'error' ? null : prev));
  };

  const askAnother = () => {
    stopAudio();
    abortRef.current?.abort();
    setPhase('idle');
    setAnswers({});
    setKeeper(null);
    setKeeperActive(false);
    setActiveVoice(null);
    setMeta(null);
    setNotice(null);
    setQuestion('');
    window.setTimeout(() => {
      askRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      askRef.current?.focus();
    }, 60);
  };

  const loadSaved = (saved: SavedCouncil) => {
    stopAudio();
    abortRef.current?.abort();
    const restored: Partial<Record<RegularVoiceId, CouncilAnswer>> = {};
    for (const answer of saved.answers) {
      restored[answer.voiceId] = {
        voiceId: answer.voiceId,
        text: answer.text,
        words: answer.words,
        model: saved.model,
        promptTokens: 0,
        completionTokens: 0,
      };
    }
    setSelected(normalizeSelection(saved.answers.map((answer) => answer.voiceId)));
    setQuestion(saved.question);
    setShownQuestion(saved.question);
    setAnswers(restored);
    setKeeper(saved.keeper);
    setKeeperActive(false);
    setActiveVoice(null);
    setMeta({
      calls: saved.calls,
      promptTokens: saved.promptTokens,
      completionTokens: saved.completionTokens,
      costUsd: saved.costUsd,
      model: saved.model,
      specimen: false,
    });
    setPhase('done');
    setNotice(null);
    window.setTimeout(() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const loadSpecimen = () => {
    if (phase === 'running') return;
    stopAudio();
    abortRef.current?.abort();
    const restored: Partial<Record<RegularVoiceId, CouncilAnswer>> = {};
    for (const answer of SPECIMEN.answers) restored[answer.voiceId] = { ...answer };
    setSelected(normalizeSelection(SPECIMEN.regulars));
    setQuestion(SPECIMEN.question);
    setShownQuestion(SPECIMEN.question);
    setAnswers(restored);
    setKeeper(SPECIMEN.keeper);
    setKeeperActive(false);
    setActiveVoice(null);
    setMeta({ calls: 0, promptTokens: 0, completionTokens: 0, costUsd: 0, model: 'hand-written specimen', specimen: true });
    setPhase('done');
    setNotice(null);
    window.setTimeout(() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const clearShelf = () => {
    clearHistory();
    setHistory([]);
  };

  const renderNotice = () =>
    notice ? (
      <div className={`notice notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
        <p>{notice.text}</p>
        <div className="notice-actions">
          {notice.kind === 'signin' && (
            <button type="button" className="btn btn-small btn-primary" onClick={handleSignIn}>
              Sign in with Pollinations
            </button>
          )}
          {phase === 'stalled' && notice.kind === 'error' && auth && (
            <button type="button" className="btn btn-small btn-ghost" onClick={() => void runCouncil(shownQuestion)}>
              Try again
            </button>
          )}
          {notice.kind !== 'signin' && (
            <button type="button" className="notice-dismiss" aria-label="Dismiss message" onClick={() => setNotice(null)}>
              ×
            </button>
          )}
        </div>
      </div>
    ) : null;

  const totalSelected = seats.length;

  return (
    <>
      <a className="skip-link" href="#ask">
        Skip to the question
      </a>

      <header className="topbar">
        <a className="brand" href="#top" aria-label="The Hearth Council, back to the top">
          <span className="brand-mark" aria-hidden="true">
            <Emblem name="flame" />
          </span>
          <span className="brand-text">
            <strong>The Hearth Council</strong>
            <em>The Lamp &amp; Anchor · end of the mole</em>
          </span>
        </a>
        <div className="topbar-actions">
          <a className="top-link" href="#cast">
            The cast
          </a>
          {auth ? (
            <div className="auth-chip is-in">
              <span className="auth-dot" aria-hidden="true" />
              <span className="auth-name" title={displayName}>
                {displayName}
              </span>
              <button type="button" className="link-btn" onClick={handleSignOut}>
                Sign out
              </button>
            </div>
          ) : (
            <button type="button" className="auth-chip is-out" onClick={handleSignIn}>
              Sign in
            </button>
          )}
        </div>
      </header>

      <main id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="kicker">A round table by the fire · six regulars · one question</p>
            <h1 id="hero-title">
              Ask the table.
              <br />
              <em>Six lives answer.</em>
            </h1>
            <p className="hero-lead">
              Bring one real question. Ilse, Brother Ansel, Nia, Old Tobias and Rook each answer from the life they have
              lived, one after another around the table. Then the Keeper draws the threads together: what the table
              agrees on, where it splits, and one thing worth trying this week.
            </p>
            <div className="hero-actions">
              <a className="btn btn-primary" href="#ask">
                Take a seat
              </a>
              <button type="button" className="btn btn-ghost" onClick={loadSpecimen}>
                Read a specimen council
              </button>
            </div>
            <p className="hero-footnote">
              Sign in with Pollinations Pay · your own balance · answers take about half a minute · a hand-written
              specimen is free to read first
            </p>
          </div>

          <div className="hero-table">
            <RoundTable selected={selected} activeVoice={activeVoice} phase={phase} locked={locked} onToggle={handleToggle} />
            <p className="table-caption">Tap a seat to change who answers. The Keeper always takes the chair.</p>
          </div>
        </section>

        <section id="ask" className="ask-section" aria-labelledby="ask-title">
          <div className="ask-card">
            <div className="section-head">
              <p className="kicker">Your turn</p>
              <h2 id="ask-title">What is on your mind tonight?</h2>
              <p className="section-lead">
                A decision, a friendship, a worry you keep turning over. Write it plainly, the way you would say it
                across a table.
              </p>
            </div>

            {phase === 'idle' && renderNotice()}

            <form className="ask-form" onSubmit={handleSubmit} noValidate>
              <div className="field">
                <div className="field-top">
                  <label htmlFor="question">Your question for the table</label>
                  <span className="char-count" aria-hidden="true">
                    {question.length}/{MAX_QUESTION_CHARS}
                  </span>
                </div>
                <textarea
                  id="question"
                  ref={askRef}
                  name="question"
                  rows={3}
                  maxLength={MAX_QUESTION_CHARS}
                  placeholder="For example: Should I move back home to save money, or stay in the city where my friends are?"
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  aria-describedby="question-hint"
                />
                <p id="question-hint" className="field-hint">
                  Keep it under {MAX_QUESTION_CHARS} characters so everyone gets a fair turn. No names, no private details
                  you would not want repeated.
                </p>
              </div>

              <div className="chips" role="group" aria-label="Example questions">
                <span className="chips-label">Need a spark?</span>
                {EXAMPLE_QUESTIONS.map((example) => (
                  <button
                    key={example.label}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setQuestion(example.question);
                      askRef.current?.focus();
                    }}
                  >
                    {example.label}
                  </button>
                ))}
              </div>

              <fieldset className="picker">
                <legend>
                  Who sits at the table?{' '}
                  <span className="picker-hint">Choose 3 to 5 regulars. The Keeper always takes the chair.</span>
                </legend>
                <div className="picker-grid">
                  {REGULAR_ORDER.map((id) => {
                    const voice = VOICES[id];
                    const on = selected.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`pick ${on ? 'is-on' : ''}`}
                        aria-pressed={on}
                        disabled={locked}
                        onClick={() => handleToggle(id)}
                        style={{ ['--accent' as string]: voice.accent }}
                      >
                        <span className="pick-orb" aria-hidden="true">
                          <Emblem name={voice.emblem} />
                        </span>
                        <span className="pick-text">
                          <strong>{voice.name}</strong>
                          <em>{voice.seat}</em>
                        </span>
                        <span className="pick-tick" aria-hidden="true">
                          {on ? (
                            <svg viewBox="0 0 12 12" className="tick-check">
                              <path d="M2.4 6.4l2.3 2.3 4.9-5.1" />
                            </svg>
                          ) : (
                            '+'
                          )}
                        </span>
                      </button>
                    );
                  })}
                  <div className="pick is-keeper" style={{ ['--accent' as string]: VOICES.keeper.accent }}>
                    <span className="pick-orb" aria-hidden="true">
                      <Emblem name={VOICES.keeper.emblem} />
                    </span>
                    <span className="pick-text">
                      <strong>The Keeper</strong>
                      <em>Always in the chair · sums up last</em>
                    </span>
                    <span className="pick-tick" aria-hidden="true">
                      <Emblem name="flame" className="tick-flame" />
                    </span>
                  </div>
                </div>
              </fieldset>

              <div className="submit-row">
                <div className="submit-actions">
                  <button type="submit" className="btn btn-primary btn-big" disabled={locked}>
                    {phase === 'running' ? 'The table is thinking…' : auth ? 'Put the question to the table' : 'Sign in to ask the table'}
                  </button>
                  <button type="button" className="btn btn-ghost btn-big" onClick={loadSpecimen} disabled={locked}>
                    Read a specimen council
                  </button>
                </div>
                <p className="submit-note">
                  {auth ? (
                    <>
                      Signed in as <strong>{displayName}</strong>. Each council makes {totalSelected} model calls and is paid
                      from your own Pollen; the cost is shown afterwards.
                    </>
                  ) : (
                    <>
                      <strong>Sign in with Pollinations Pay</strong> to put your question to the living table. Each council
                      makes {totalSelected} calls on your own Pollen. The hand-written specimen is free to read.
                    </>
                  )}
                </p>
              </div>
            </form>

            {history.length > 0 && (
              <div className="shelf" aria-label="Earlier councils">
                <div className="shelf-head">
                  <h3>Earlier at the table</h3>
                  <button type="button" className="link-btn" onClick={clearShelf}>
                    Clear shelf
                  </button>
                </div>
                <ul className="shelf-list">
                  {history.map((item) => (
                    <li key={item.id}>
                      <button type="button" className="shelf-item" onClick={() => loadSaved(item)}>
                        <span className="shelf-q">{item.question}</span>
                        <span className="shelf-meta">
                          {shortDate(item.createdAt)} · {item.answers.length + 1} voices
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <aside className="ask-aside" aria-label="How the evening runs">
            <div className="aside-card">
              <p className="kicker">How the evening runs</p>
              <ol className="steps">
                <li>
                  <span className="step-no">1</span>
                  <div>
                    <strong>You ask once.</strong>
                    <p>One clear question goes on the table, in your own words.</p>
                  </div>
                </li>
                <li>
                  <span className="step-no">2</span>
                  <div>
                    <strong>Each regular answers in turn.</strong>
                    <p>Two to four spoken sentences, at most ninety words. No lists, no lectures.</p>
                  </div>
                </li>
                <li>
                  <span className="step-no">3</span>
                  <div>
                    <strong>The Keeper sums up.</strong>
                    <p>The common thread, where the table splits, and one thing to try this week.</p>
                  </div>
                </li>
              </ol>
              <div className="aside-note">
                <span className="aside-icon" aria-hidden="true">
                  <Emblem name="lamp" />
                </span>
                <p>
                  Text answers use <code>{TEXT_MODEL}</code> on Quest credit. Spoken answers are optional and use{' '}
                  <code>{SPEECH_MODEL}</code>, also from your own balance.
                </p>
              </div>
            </div>
          </aside>
        </section>

        {phase !== 'idle' && (
          <section id="council" ref={stageRef} className="council" aria-labelledby="council-title">
            <div className="council-head">
              <div className="council-title-wrap">
                <p className="kicker">{isSpecimen ? 'A specimen council' : 'At the table tonight'}</p>
                <h2 id="council-title">“{shownQuestion}”</h2>
                <div className="council-chips">
                  {isSpecimen ? (
                    <span className="mode-chip is-specimen">Specimen council · hand-written example</span>
                  ) : (
                    <span className="mode-chip is-paid">Signed in as {displayName}</span>
                  )}
                  <span className="mode-chip is-quiet">{totalSelected} voices around the table</span>
                </div>
              </div>
              <div className="council-tools">
                <ol className="seat-dots" aria-hidden="true">
                  {seats.map((voice) => {
                    const voiceIsKeeper = voice.id === KEEPER_ID;
                    const answer = voiceIsKeeper ? keeper : answers[voice.id as RegularVoiceId];
                    const active = activeVoice === voice.id && (phase === 'running' || phase === 'stalled');
                    return (
                      <li
                        key={voice.id}
                        className={`${answer ? 'is-done' : ''} ${active ? 'is-active' : ''} ${voiceIsKeeper ? 'is-keeper' : ''}`}
                        style={{ ['--dot-accent' as string]: voice.accent }}
                        title={voice.name}
                      />
                    );
                  })}
                </ol>
                {phase === 'done' && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={hearAll}>
                    {speakingId ? 'Silence the table' : 'Hear the table'}
                  </button>
                )}
              </div>
            </div>

            <p className="sr-only" role="status" aria-live="polite">
              {phase === 'running'
                ? activeVoice
                  ? activeVoice === KEEPER_ID
                    ? 'The Keeper is summing up.'
                    : `${VOICES[activeVoice].name} is speaking.`
                  : 'The council is convening.'
                : phase === 'done'
                  ? isSpecimen
                    ? 'Specimen council loaded.'
                    : 'The council has answered.'
                  : phase === 'stalled'
                    ? 'The council stopped before finishing.'
                    : ''}
            </p>

            {renderNotice()}

            {isSpecimen && phase === 'done' && (
              <div className="specimen-note">
                <strong>Specimen council.</strong> Written in advance by the author on 23 December 2026 to show how a
                council reads. No model was called for these answers. Sign in to put your own question to the living
                table.
              </div>
            )}

            <div className="council-grid">
              {regularSeats.map((voice, index) => {
                const answer = answers[voice.id as RegularVoiceId];
                const active = phase === 'running' && activeVoice === voice.id;
                return (
                  <VoiceCard
                    key={voice.id}
                    voice={voice}
                    index={index}
                    answer={answer}
                    active={active}
                    speaking={speakingId === voice.id}
                    onSpeak={hearOne}
                  />
                );
              })}
            </div>

            <KeeperCard
              keeper={keeper}
              active={keeperActive}
              stalled={phase === 'stalled'}
              speaking={speakingId === KEEPER_ID}
              onSpeak={() => {
                if (keeper) hearOne(VOICES.keeper, keeperSpeech(keeper));
              }}
            />

            {phase === 'done' && meta && (
              <div className="council-foot">
                <p className="council-cost">
                  {meta.specimen
                    ? 'Hand-written specimen · 0 model calls · no charge. Sign in to put your own question to the living table.'
                    : `${meta.calls} calls · ${formatTokens(meta.promptTokens)} prompt + ${formatTokens(meta.completionTokens)} completion tokens · ${formatUsd(meta.costUsd)} at list prices (${TEXT_MODEL}, checked 23 Dec 2026) · paid from your own Pollen.`}
                </p>
                <button type="button" className="btn btn-ghost btn-small" onClick={askAnother}>
                  Ask another question
                </button>
              </div>
            )}
          </section>
        )}

        <section id="cast" className="cast" aria-labelledby="cast-title">
          <div className="section-head">
            <p className="kicker">The six</p>
            <h2 id="cast-title">Regulars at the round table</h2>
            <p className="section-lead">
              They have argued about everything from tide tables to funerals for thirty years. Each one answers from a
              different life, and none of them is you.
            </p>
          </div>
          <div className="cast-grid">
            {[...REGULAR_ORDER, KEEPER_ID].map((id) => {
              const voice = VOICES[id];
              const voiceIsKeeper = id === KEEPER_ID;
              return (
                <article
                  key={id}
                  className={`cast-card ${voiceIsKeeper ? 'is-keeper' : ''}`}
                  style={{ ['--accent' as string]: voice.accent }}
                >
                  <div className="cast-top">
                    <span className="cast-orb" aria-hidden="true">
                      <Emblem name={voice.emblem} />
                    </span>
                    <div>
                      <h3>{voice.name}</h3>
                      <p className="cast-role">{voice.role}</p>
                    </div>
                  </div>
                  <p className="cast-seat">{voice.seat}</p>
                  <p className="cast-blurb">{voice.blurb}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section id="rules" className="rules" aria-labelledby="rules-title">
          <div className="section-head">
            <p className="kicker">House rules</p>
            <h2 id="rules-title">What the table promises</h2>
          </div>
          <div className="rules-grid">
            <article className="rule-card">
              <span className="rule-no">i</span>
              <h3>Six opinions, not a verdict</h3>
              <p>
                The Hearth Council is a parlour of six lived opinions. It is not medical, legal or financial advice. If
                something is urgent or unsafe, speak to a real professional or someone you trust.
              </p>
            </article>
            <article className="rule-card">
              <span className="rule-no">ii</span>
              <h3>Your question stays yours</h3>
              <p>
                There is no database and no account of ours. Your question goes straight from this browser to
                Pollinations. Saved councils stay in this browser only.
              </p>
            </article>
            <article className="rule-card">
              <span className="rule-no">iii</span>
              <h3>You pay your own way</h3>
              <p>
                Sign in with Pollinations Pay to use your own balance and set a spending limit. Every live council is
                billed to you, and the exact cost is shown after the council. The hand-written specimen is free.
              </p>
            </article>
          </div>
          <p className="rules-foot">
            No hidden retries: one council is {totalSelected} calls, one per voice. The Keeper gets one extra try only if
            the summing-up comes back in the wrong shape.
          </p>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <span className="brand-mark" aria-hidden="true">
              <Emblem name="flame" />
            </span>
            <p>
              <strong>The Hearth Council</strong>
              <span>Built by GekkeTovie for Pollinations quest #23940 · MIT licence</span>
            </p>
          </div>
          <div className="footer-links">
            <a href="https://github.com/GekkeTovie/the-hearth-council" target="_blank" rel="noreferrer">
              Source on GitHub
            </a>
            <a href="https://github.com/pollinations/pollinations/issues/23940" target="_blank" rel="noreferrer">
              Quest #23940
            </a>
            <a href="https://pollinations.ai" target="_blank" rel="noreferrer">
              pollinations.ai
            </a>
          </div>
          <p className="footer-note">
            Pollinations is the only backend. Hosting is static; the browser talks straight to gen.pollinations.ai and
            enter.pollinations.ai.
          </p>
        </div>
      </footer>
    </>
  );
}
