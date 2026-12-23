import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BridgeChart, BuriedChart, CompassRose } from './components/Charts';
import { GameBoard } from './components/GameBoard';
import { FinalMap } from './components/FinalMap';
import {
  CARTOGRAPHER,
  DECK_URL,
  DIFFICULTY_LABEL,
  ERROR_HELP,
  QUEST_URL,
  REPO_URL,
  RULES,
  SCORING_URL,
  TEMPERATURE_COPY,
  WORKED_EXAMPLE,
} from './data/content';
import { PollinationsError } from './engine/api';
import { dayWords, mapNumber, pickDay, utcDateKey } from './engine/deck';
import {
  advance,
  applyBridgeGuess,
  applyBuriedGuess,
  checkBridgeInput,
  checkBuriedInput,
  cosine,
  createDayProgress,
  measureBridge,
  totalScore,
} from './engine/game';
import type { BridgeGuess, DayProgress } from './engine/game';
import { beginSignIn, clearAuth, getAuth } from './engine/oauth';
import type { AuthSession, SignInOutcome } from './engine/oauth';
import { EMPTY_STATS, recordResult } from './engine/stats';
import type { Stats } from './engine/stats';
import { loadDay, loadStats, saveDay, saveStats } from './engine/storage';
import { embedWords, readVectorCache, writeVectorCache } from './engine/vectors';
import type { VectorCache } from './engine/vectors';

interface Props {
  initialAuth: AuthSession | null;
  signInOutcome: SignInOutcome | null;
}

function messageFor(error: unknown): string {
  if (error instanceof PollinationsError) return ERROR_HELP[error.code] ?? error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong on the way to Pollinations. Try again.';
}

// Fixed, hand-made sample pins for the worked example chart. These are not live scores.
const EXAMPLE_BRIDGE_GUESSES: BridgeGuess[] = [
  {
    word: WORKED_EXAMPLE.bridge.weakGuess.word,
    score: WORKED_EXAMPLE.bridge.weakGuess.score,
    cosLeft: 0.93,
    cosRight: 0.28,
    cosMid: 0.855,
    balance: 0.463,
    bridge: 0.396,
    passed: false,
    label: WORKED_EXAMPLE.bridge.weakGuess.label,
  },
  {
    word: WORKED_EXAMPLE.bridge.goodGuess.word,
    score: WORKED_EXAMPLE.bridge.goodGuess.score,
    cosLeft: 0.58,
    cosRight: 0.62,
    cosMid: 0.58,
    balance: 0.967,
    bridge: 0.561,
    passed: true,
    label: WORKED_EXAMPLE.bridge.goodGuess.label,
  },
];

export default function App({ initialAuth, signInOutcome }: Props) {
  const [dateKey] = useState(() => utcDateKey(new Date()));
  const day = useMemo(() => pickDay(dateKey), [dateKey]);
  const [auth, setAuth] = useState<AuthSession | null>(initialAuth ?? getAuth());
  const [progress, setProgress] = useState<DayProgress | null>(() => {
    const session = initialAuth ?? getAuth();
    if (!session) return null;
    return loadDay(dateKey) ?? createDayProgress(pickDay(dateKey), dateKey);
  });
  const [stats, setStats] = useState<Stats>(() => loadStats() ?? EMPTY_STATS);
  const [vectorsReady, setVectorsReady] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [signInError, setSignInError] = useState<string | null>(signInOutcome?.error ?? null);
  const [signInBusy, setSignInBusy] = useState(false);
  const cacheRef = useRef<VectorCache>(readVectorCache());
  const preparingRef = useRef(false);

  // Persist today's sheet whenever it changes.
  useEffect(() => {
    if (progress) saveDay(progress);
  }, [progress]);

  // Reset the "vectors ready" flag when the player changes.
  useEffect(() => {
    setVectorsReady(false);
    setError(null);
    setNotice(null);
    if (!auth) {
      setProgress(null);
      return;
    }
    setProgress((current) => {
      if (current) return current;
      return loadDay(dateKey) ?? createDayProgress(pickDay(dateKey), dateKey);
    });
  }, [auth, dateKey]);

  const prepareVectors = useCallback(
    async (token: string) => {
      if (preparingRef.current) return;
      preparingRef.current = true;
      setPreparing(true);
      setError(null);
      try {
        const words = dayWords(day);
        const result = await embedWords({ token, words, cache: cacheRef.current });
        cacheRef.current = result.cache;
        writeVectorCache(result.cache);
        setVectorsReady(true);
      } catch (err) {
        setError(messageFor(err));
        setVectorsReady(false);
      } finally {
        preparingRef.current = false;
        setPreparing(false);
      }
    },
    [day],
  );

  // Unroll the map: fetch the day's words once (cached afterwards).
  useEffect(() => {
    if (!auth || !progress) return;
    if (progress.phase === 'done' || vectorsReady) return;
    void prepareVectors(auth.token);
  }, [auth, progress, vectorsReady, prepareVectors]);

  // Record a finished map once.
  useEffect(() => {
    if (!progress || progress.phase !== 'done' || progress.statsRecorded) return;
    const nextStats = recordResult(stats, dateKey, totalScore(progress));
    setStats(nextStats);
    saveStats(nextStats);
    setProgress({ ...progress, statsRecorded: true });
  }, [progress, stats, dateKey]);

  async function handleSignIn() {
    setSignInBusy(true);
    setSignInError(null);
    try {
      await beginSignIn();
    } catch (err) {
      setSignInError(messageFor(err));
      setSignInBusy(false);
    }
  }

  function handleSignOut() {
    clearAuth();
    setAuth(null);
    setProgress(null);
    setVectorsReady(false);
    setError(null);
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  async function handleBridgeGuess(raw: string): Promise<boolean> {
    if (!auth || !progress || busy) return false;
    const check = checkBridgeInput(progress, raw);
    if (check.kind === 'invalid') {
      setNotice(check.reason);
      return false;
    }
    if (check.kind === 'duplicate' || check.kind === 'anchor') {
      setNotice(check.reason);
      return true;
    }
    const state = progress.bridges[progress.currentBridge];
    if (!state) return false;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const result = await embedWords({ token: auth.token, words: [state.anchors[0], state.anchors[1], check.word], cache: cacheRef.current });
      cacheRef.current = result.cache;
      writeVectorCache(result.cache);
      const left = result.vectors.get(state.anchors[0]);
      const right = result.vectors.get(state.anchors[1]);
      const guess = result.vectors.get(check.word);
      if (!left || !right || !guess) throw new PollinationsError('bad_output', 'The embedding service returned an unexpected shape.');
      const measurement = measureBridge(guess, left, right);
      setVectorsReady(true);
      setProgress((current) => (current ? applyBridgeGuess(current, check.word, measurement) : current));
      return true;
    } catch (err) {
      setError(messageFor(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleBuriedGuess(raw: string): Promise<boolean> {
    if (!auth || !progress || busy) return false;
    const secret = day.buried.word;
    const check = checkBuriedInput(progress, raw);
    if (check.kind === 'invalid') {
      setNotice(check.reason);
      return false;
    }
    if (check.kind === 'duplicate' || check.kind === 'anchor') {
      setNotice(check.reason);
      return true;
    }
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const result = await embedWords({ token: auth.token, words: [check.word, secret], cache: cacheRef.current });
      cacheRef.current = result.cache;
      writeVectorCache(result.cache);
      const guessed = result.vectors.get(check.word);
      const hidden = result.vectors.get(secret);
      if (!guessed || !hidden) throw new PollinationsError('bad_output', 'The embedding service returned an unexpected shape.');
      const similarity = cosine(guessed, hidden);
      setVectorsReady(true);
      setProgress((current) => (current ? applyBuriedGuess(current, check.word, similarity, secret) : current));
      return true;
    } catch (err) {
      setError(messageFor(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function handleAdvance() {
    if (!progress) return;
    setNotice(null);
    setError(null);
    setProgress(advance(progress));
  }

  function scrollToBoardOrDoor() {
    const target = auth && progress ? 'board' : 'enter';
    document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const dayNumber = mapNumber(dateKey);
  const playerName = auth?.user?.name ?? auth?.user?.username ?? 'Traveller';
  const firstBridge = day.bridges[0];

  return (
    <div className="app">
      <header className="masthead">
        <div className="masthead-inner">
          <a className="brand" href="#top" aria-label="Between Two Words, back to top">
            <CompassRose size={34} className="brand-rose decorative" />
            <span className="brand-text">
              <span className="brand-name">Between Two Words</span>
              <span className="brand-sub">The Cartographer&rsquo;s daily map</span>
            </span>
          </a>
          <div className="session">
            {auth ? (
              <>
                <span className="session-who">
                  <span className="session-dot" aria-hidden="true" />
                  {playerName}
                </span>
                <button type="button" className="btn btn-ghost btn-small" onClick={handleSignOut}>
                  Sign out
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-ghost btn-small" onClick={handleSignIn} disabled={signInBusy} aria-label="Sign in with Pollinations">
                {signInBusy ? 'Opening…' : 'Sign in'}
              </button>
            )}
          </div>
        </div>
      </header>

      {signInOutcome?.error && (
        <div className="banner banner-error banner-top" role="alert">
          <p>{signInOutcome.error}</p>
        </div>
      )}

      <main id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">
              The Cartographer&rsquo;s daily map · Day {dayNumber} · <time dateTime={dateKey}>{dateKey}</time>
            </p>
            <h1 id="hero-title">
              Find the word that sits <em>between</em> two words.
            </h1>
            <p className="hero-lead">
              Every morning the Cartographer pins two anchor words on the chart and buries one word under the hill. Three bridges, one buried
              word, measured with real word embeddings. Same map for everyone on this UTC date.
            </p>
            <ul className="hero-facts" aria-label="Today's map at a glance">
              <li>
                <strong>3</strong> bridges
              </li>
              <li>
                <strong>1</strong> buried word
              </li>
              <li>
                <strong>5 + 7</strong> guesses
              </li>
              <li>
                <strong>72</strong> pass mark
              </li>
            </ul>
            <div className="hero-actions">
              <button type="button" className="btn btn-primary btn-large" onClick={scrollToBoardOrDoor}>
                {auth && progress ? (progress.phase === 'done' ? 'See today’s final map' : 'Open today’s map') : 'Read the map room rules'}
              </button>
              <a className="text-link" href="#rules">
                How the map is scored
              </a>
            </div>
            <p className="hero-signin-note">
              {auth
                ? 'Signed in with Pollinations Pay. Guesses spend from your own balance.'
                : 'Playing needs a quick sign-in with Pollinations Pay. The rules and a worked example are free below.'}
            </p>
          </div>

          <figure className="hero-figure sheet">
            <div className="hero-figure-top">
              <span className="sheet-tag">Today&rsquo;s first bridge · {DIFFICULTY_LABEL[firstBridge.difficulty]}</span>
              <CompassRose size={40} className="hero-figure-rose decorative" />
            </div>
            <BridgeChart left={firstBridge.left} right={firstBridge.right} guesses={progress?.bridges[0]?.guesses ?? []} />
            <figcaption>
              Anchors <strong>{firstBridge.left}</strong> and <strong>{firstBridge.right}</strong> are pinned. The dotted lines climb to the ridge
              where the midpoint of their meanings lies.{' '}
              {auth && progress ? 'Your best pin appears as soon as you place one.' : 'Sign in to place your first pin.'}
            </figcaption>
          </figure>
        </section>

        {auth && progress && progress.phase !== 'done' && (
          <GameBoard
            day={day}
            dateKey={dateKey}
            progress={progress}
            ready={vectorsReady}
            busy={busy || preparing}
            error={error}
            notice={notice}
            onBridgeGuess={handleBridgeGuess}
            onBuriedGuess={handleBuriedGuess}
            onAdvance={handleAdvance}
            onRetry={() => {
              if (auth) void prepareVectors(auth.token);
            }}
          />
        )}

        {auth && progress && progress.phase === 'done' && <FinalMap progress={progress} stats={stats} />}

        {!auth && (
          <section className="enter sheet" id="enter" aria-labelledby="enter-title">
            <div className="enter-copy">
              <p className="eyebrow">The map room door</p>
              <h2 id="enter-title">Sign in to read today&rsquo;s map</h2>
              <p>
                The chart is measured with Pollinations embeddings, which need your own Pollinations key. Sign in with Pollinations Pay and the
                seven words of today&rsquo;s map are embedded once, then cached in this browser. You set the budget on the consent screen.
              </p>
              <ul className="tick-list">
                <li>Three bridges, five tries each, pass mark 72.</li>
                <li>One buried word, seven digs, warmer or colder with every guess.</li>
                <li>
                  Your token lives in this tab&rsquo;s <code>sessionStorage</code> and is sent only to <code>gen.pollinations.ai</code>.
                </li>
              </ul>
              <button type="button" className="btn btn-primary btn-large" onClick={handleSignIn} disabled={signInBusy}>
                {signInBusy ? 'Opening the consent screen…' : 'Sign in with Pollinations'}
              </button>
              {signInError && (
                <p className="notice notice-error" role="alert">
                  {signInError}
                </p>
              )}
              <p className="fine-print">
                No App Key is set, so the consent screen shows this site&rsquo;s hostname. Billing goes straight to your own Pollinations balance;
                this site never sees a key.
              </p>
            </div>
            <aside className="enter-aside" aria-label="Today's sealed sheet">
              <h3>Today&rsquo;s sheet</h3>
              <ol className="sheet-list">
                {day.bridges.map((bridge, index) => (
                  <li key={bridge.id}>
                    <span className="sheet-list-num">Bridge {index + 1}</span>
                    <span className="sheet-list-words">
                      {bridge.left} &harr; {bridge.right}
                    </span>
                    <span className="tag">{DIFFICULTY_LABEL[bridge.difficulty]}</span>
                  </li>
                ))}
                <li className="sheet-list-sealed">
                  <span className="sheet-list-num">Buried word</span>
                  <span className="sheet-list-words">sealed envelope</span>
                  <span className="tag">{DIFFICULTY_LABEL[day.buried.difficulty]}</span>
                </li>
              </ol>
              <p className="fine-print">No answers are hidden in this page beyond the sealed word, which is only revealed when the round settles.</p>
            </aside>
          </section>
        )}

        <section className="lesson" id="rules" aria-labelledby="rules-title">
          <div className="section-head">
            <p className="eyebrow">How to read the map</p>
            <h2 id="rules-title">Three legs, one honest measure</h2>
            <p className="section-lead">
              No trivia, no dictionary tricks. The chart knows where words live because Pollinations turns each word into a vector and compares
              directions.
            </p>
          </div>

          <div className="rules-grid">
            {RULES.map((rule) => (
              <article key={rule.title} className="rule-card sheet">
                <p className="rule-stamp">{rule.stamp}</p>
                <h3>{rule.title}</h3>
                <p>{rule.body}</p>
              </article>
            ))}
          </div>

          <div className="example sheet" aria-labelledby="example-title">
            <div className="example-head">
              <div>
                <p className="eyebrow">Worked example</p>
                <h3 id="example-title">One bridge, drawn by hand</h3>
              </div>
              <p className="example-note">{WORKED_EXAMPLE.note}</p>
            </div>
            <div className="example-grid">
              <figure className="example-chart">
                <BridgeChart
                  left={WORKED_EXAMPLE.bridge.left}
                  right={WORKED_EXAMPLE.bridge.right}
                  guesses={EXAMPLE_BRIDGE_GUESSES}
                />
                <figcaption>
                  <strong>{WORKED_EXAMPLE.bridge.goodGuess.word}</strong> sits in the middle of the meaning of both anchors and scores{' '}
                  {WORKED_EXAMPLE.bridge.goodGuess.score}. <strong>{WORKED_EXAMPLE.bridge.weakGuess.word}</strong> hugs one anchor, so the balance
                  keeps it low at {WORKED_EXAMPLE.bridge.weakGuess.score}.
                </figcaption>
              </figure>
              <div className="example-copy">
                <h4>Bridge score</h4>
                <p>
                  Each anchor gets a direction on the chart. The midpoint is the unit vector halfway between those two directions. Your word is
                  scored on its cosine to that midpoint, multiplied by a balance factor so a word that only matches one anchor cannot pass.
                </p>
                <pre className="formula" aria-label="Bridge formula">
{`cosMid  = cosine(guess, normalize(anchorA + anchorB))
balance = 2·min(cA, cB) / (cA + cB)
bridge  = max(0, cosMid · balance)
score   = round(100 · (bridge − 0.35) / (0.62 − 0.35))`}
                </pre>
                <p className="fine-print">
                  The curve is calibrated so a clear bridging word scores 72 or more. The full formula and calibration notes live in{' '}
                  <a href={SCORING_URL}>community/scoring.md</a>.
                </p>
                <h4>Buried word</h4>
                <p>
                  The sealed word sits at the centre of the rings. A guess scores its cosine to that word: {TEMPERATURE_COPY.blazing.word.toLowerCase()}{' '}
                  at 0.82 and up, {TEMPERATURE_COPY.hot.word.toLowerCase()} at 0.72, {TEMPERATURE_COPY.warm.word.toLowerCase()} at 0.62,{' '}
                  {TEMPERATURE_COPY.cool.word.toLowerCase()} at 0.52, {TEMPERATURE_COPY.cold.word.toLowerCase()} at 0.42, and{' '}
                  {TEMPERATURE_COPY.glacial.word.toLowerCase()} below that. For example, guessing <em>{WORKED_EXAMPLE.buried.guesses[0].word}</em>{' '}
                  for a sealed <em>{WORKED_EXAMPLE.buried.word}</em> would read {TEMPERATURE_COPY.hot.word.toLowerCase()}: {WORKED_EXAMPLE.buried.guesses[0].note}
                </p>
                <div className="buried-example-chart">
                  <BuriedChart
                    guesses={[
                      { word: WORKED_EXAMPLE.buried.guesses[0].word, similarity: 0.74, temperature: 'hot', rank: 1, closest: true, solved: false },
                      { word: WORKED_EXAMPLE.buried.guesses[1].word, similarity: 0.46, temperature: 'cold', rank: 2, closest: false, solved: false },
                    ]}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="cartographer sheet" aria-labelledby="cartographer-title">
          <div className="cartographer-rose" aria-hidden="true">
            <CompassRose size={120} className="decorative" />
          </div>
          <div>
            <p className="eyebrow">A note from the map room</p>
            <h2 id="cartographer-title">{CARTOGRAPHER.name}</h2>
            <p className="cartographer-role">{CARTOGRAPHER.role}</p>
            {CARTOGRAPHER.lines.map((line) => (
              <p key={line.slice(0, 24)}>{line}</p>
            ))}
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <div>
            <p className="footer-brand">Between Two Words</p>
            <p>
              A daily map game played with embeddings for Pollinations quest{' '}
              <a href={QUEST_URL}>#23936</a>. Built by <a href="https://github.com/GekkeTovie">GekkeTovie</a>. MIT licence.
            </p>
          </div>
          <div>
            <p className="footer-title">Open for the community</p>
            <p>
              Add your own maps to <a href={DECK_URL}>community/puzzle-deck.json</a>, or read and improve the <a href={SCORING_URL}>scoring rules</a>.
              The deck is plain JSON and licensed CC BY 4.0.
            </p>
          </div>
          <div>
            <p className="footer-title">Built on Pollinations</p>
            <p>
              Embeddings from <code>gen.pollinations.ai/v1/embeddings</code> with <code>openai/text-embedding-3-small</code>. Sign-in and payment
              through Pollinations Pay. <a href={REPO_URL}>Source on GitHub</a>.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
