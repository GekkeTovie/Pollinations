import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Easel from './components/Easel';
import StrokePanel from './components/StrokePanel';
import Wall from './components/Wall';
import { PollinationsError, type ChatUsage } from './engine/api';
import { addToWall, loadWall, makeWallId, saveWall, type WallEntry } from './engine/gallery';
import { beginSignIn, clearAuth, getAuth, loadDraft, saveDraft, type AuthSession, type SignInOutcome } from './engine/oauth';
import { paintErrorMessage, requestPainting } from './engine/paint';
import { buildSequence, describeCurrent, getPainter, PALETTE, PAINTERS, type DrawingScript, type PainterId } from './engine/script';
import { PROMPT_CARDS } from './data/promptCards';
import { SPECIMENS, type Specimen } from './data/specimens';

interface Sitting {
  runId: string;
  title: string;
  painter: PainterId;
  prompt: string;
  seed: number;
  script: DrawingScript;
  source: 'specimen' | 'live' | 'wall';
  dropped?: number;
  clamped?: number;
  truncated?: number;
  usage?: ChatUsage;
  model?: string;
}

const SPEEDS = [0.5, 1, 2, 4] as const;
type Speed = (typeof SPEEDS)[number];

function randomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000) + 1;
}

function specimenSitting(specimen: Specimen): Sitting {
  return {
    runId: `specimen-${specimen.id}`,
    title: specimen.title,
    painter: specimen.painter,
    prompt: specimen.prompt,
    seed: specimen.seed,
    script: specimen.script,
    source: 'specimen',
  };
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'painting'
  );
}

function formatMs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

interface AppProps {
  signInOutcome: SignInOutcome | null;
  signInPending: boolean;
}

export default function App({ signInOutcome, signInPending }: AppProps) {
  const [auth, setAuth] = useState<AuthSession | null>(() => getAuth());
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(() => {
    if (signInOutcome?.auth) {
      const who = signInOutcome.auth.user?.name ?? signInOutcome.auth.user?.username ?? 'a Pollinations member';
      return { kind: 'ok', text: `Signed in as ${who}. The easel is open; you pay from your own Pollen balance.` };
    }
    if (signInOutcome?.error) return { kind: 'error', text: signInOutcome.error };
    if (signInPending) return { kind: 'error', text: 'Sign-in did not finish. Try again; your work is still here.' };
    return null;
  });

  const [prompt, setPrompt] = useState<string>(() => loadDraft() ?? '');
  const [painterId, setPainterId] = useState<PainterId>('vera');
  const [sitting, setSitting] = useState<Sitting | null>(null);
  const [wall, setWall] = useState<WallEntry[]>(() => loadWall());
  const [progressMs, setProgressMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gateOpen, setGateOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef(0);
  const savedRunsRef = useRef<Set<string>>(new Set());
  const bootedRef = useRef(false);

  const sequence = useMemo(() => (sitting ? buildSequence(sitting.script, sitting.seed) : null), [sitting]);

  useEffect(() => {
    saveDraft(prompt);
  }, [prompt]);

  const openSitting = useCallback((next: Sitting, opts: { play: boolean; startAtEnd?: boolean }) => {
    setSitting(next);
    const seq = buildSequence(next.script, next.seed);
    const startMs = opts.startAtEnd ? seq.totalMs : 0;
    progressRef.current = startMs;
    setProgressMs(startMs);
    setPlaying(opts.play);
    setError(null);
    setGateOpen(false);
    setCopied(null);
  }, []);

  // The studio starts with its first specimen already painting itself, so the page is alive at once.
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    const first = SPECIMENS[0];
    if (first) {
      setPainterId(first.painter);
      openSitting(specimenSitting(first), { play: true });
    }
  }, [openSitting]);

  const recordWall = useCallback((finished: Sitting) => {
    if (finished.source !== 'live') return;
    const now = Date.now();
    const entry: WallEntry = {
      id: makeWallId(now, finished.seed),
      title: finished.title,
      painter: finished.painter,
      prompt: finished.prompt,
      seed: finished.seed,
      createdAt: now,
      script: finished.script,
    };
    setWall((prev) => {
      const next = addToWall(prev, entry);
      saveWall(next);
      return next;
    });
  }, []);

  // Playback loop: advances the timeline by wall-clock time times the chosen speed.
  useEffect(() => {
    if (!playing || !sitting || !sequence) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(120, Math.max(0, now - last));
      last = now;
      const next = Math.min(sequence.totalMs, progressRef.current + dt * speed);
      progressRef.current = next;
      setProgressMs(next);
      if (next >= sequence.totalMs) {
        setPlaying(false);
        if (!savedRunsRef.current.has(sitting.runId)) {
          savedRunsRef.current.add(sitting.runId);
          recordWall(sitting);
        }
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, sitting, sequence, speed, recordWall]);

  // Escape closes the sign-in gate.
  useEffect(() => {
    if (!gateOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setGateOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gateOpen]);

  const startSignIn = useCallback(async () => {
    setNotice(null);
    try {
      await beginSignIn();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not start sign-in. Try again.' });
    }
  }, []);

  const signOut = useCallback(() => {
    clearAuth();
    setAuth(null);
    setNotice({ kind: 'ok', text: 'Signed out. The specimen paintings stay free to watch.' });
  }, []);

  const runPaint = useCallback(
    async (who: PainterId, subject: string) => {
      const text = subject.trim();
      if (!text) {
        setError('Give the painter a subject first, or pick a prompt card.');
        return;
      }
      if (!auth) {
        setGateOpen(true);
        return;
      }
      setBusy(true);
      setError(null);
      setCopied(null);
      const seed = randomSeed();
      try {
        const result = await requestPainting(auth.token, who, text, seed);
        const runId = `live-${Date.now()}-${seed}`;
        openSitting(
          {
            runId,
            title: result.script.title,
            painter: who,
            prompt: text,
            seed,
            script: result.script,
            source: 'live',
            dropped: result.check.dropped,
            clamped: result.check.clamped,
            truncated: result.check.truncated,
            usage: result.usage,
            model: result.model,
          },
          { play: true },
        );
      } catch (err) {
        if (err instanceof PollinationsError && err.code === 'unauthorized') {
          clearAuth();
          setAuth(null);
        }
        setError(paintErrorMessage(err));
        if (err instanceof PollinationsError && (err.code === 'needs_key' || err.code === 'unauthorized')) {
          setGateOpen(true);
        }
      } finally {
        setBusy(false);
      }
    },
    [auth, openSitting],
  );

  const handlePaint = () => {
    void runPaint(painterId, prompt);
  };

  const handleRepaint = () => {
    if (!sitting) return;
    const subject = prompt.trim() || sitting.prompt;
    void runPaint(sitting.painter, subject);
  };

  const watchSpecimen = (specimen: Specimen) => {
    setPainterId(specimen.painter);
    setPrompt(specimen.prompt);
    openSitting(specimenSitting(specimen), { play: true });
  };

  const togglePlay = () => {
    if (!sitting || !sequence) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (progressRef.current >= sequence.totalMs) {
      progressRef.current = 0;
      setProgressMs(0);
    }
    setPlaying(true);
  };

  const seek = (value: number) => {
    if (!sequence) return;
    const clamped = Math.min(sequence.totalMs, Math.max(0, value));
    progressRef.current = clamped;
    setProgressMs(clamped);
    if (clamped >= sequence.totalMs) {
      setPlaying(false);
      if (sitting && !savedRunsRef.current.has(sitting.runId)) {
        savedRunsRef.current.add(sitting.runId);
        recordWall(sitting);
      }
    }
  };

  const openFromWall = (entry: WallEntry) => {
    setPainterId(entry.painter);
    openSitting(
      {
        runId: `wall-${entry.id}`,
        title: entry.title,
        painter: entry.painter,
        prompt: entry.prompt,
        seed: entry.seed,
        script: entry.script,
        source: 'wall',
      },
      { play: false, startAtEnd: true },
    );
  };

  const savePng = () => {
    const canvas = canvasRef.current;
    if (!canvas || !sitting) return;
    try {
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `slow-brush-${slugify(sitting.title)}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      flash('Saved PNG');
    } catch {
      setError('Could not save the picture in this browser.');
    }
  };

  const flash = (text: string) => {
    setCopied(text);
    window.setTimeout(() => {
      setCopied((prev) => (prev === text ? null : prev));
    }, 2400);
  };

  const share = async () => {
    if (!sitting || !sequence) return;
    const painter = getPainter(sitting.painter);
    const text = `${painter.name} painted “${sitting.title}” at Slow Brush in ${sitting.script.strokes.length} strokes. Watch the easel: https://slow-brush.vercel.app`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        flash('Copied share text');
        return;
      }
      throw new Error('no clipboard');
    } catch {
      setError(`Clipboard is blocked here. Copy this: ${text}`);
    }
  };

  const currentPainter = sitting ? getPainter(sitting.painter) : null;
  const status = !sitting || !sequence ? 'idle' : progressMs >= sequence.totalMs ? 'done' : playing ? 'painting' : 'paused';
  const statusText = !sitting || !sequence
    ? 'The easel is empty.'
    : status === 'done'
      ? `Finished. ${sitting.script.strokes.length} strokes in all.`
      : status === 'paused'
        ? `Paused. ${describeCurrent(sequence, progressMs)}`
        : describeCurrent(sequence, progressMs);
  const who = auth?.user?.name ?? auth?.user?.username;

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Slow Brush, back to the top">
          <svg viewBox="0 0 32 32" className="brand-mark" aria-hidden="true">
            <circle cx="16" cy="11" r="8" fill="rgba(240,194,116,0.25)" />
            <path d="M8 26c5-9 9-13 17-19" fill="none" stroke="#f0c274" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="9" cy="25" r="4" fill="#d9573a" />
          </svg>
          <span className="brand-text">
            <span className="brand-name">Slow Brush</span>
            <span className="brand-sub">attic studio · paints one stroke at a time</span>
          </span>
        </a>
        <div className="auth-area">
          {auth ? (
            <>
              <span className="auth-chip" data-testid="auth-chip">
                <span className="dot-online" aria-hidden="true" />
                {who ?? 'Signed in'}
              </span>
              <button type="button" className="btn ghost small-btn" onClick={signOut} data-testid="sign-out">
                Sign out
              </button>
            </>
          ) : (
            <button type="button" className="btn outline small-btn" onClick={() => void startSignIn()} data-testid="sign-in-button">
              Sign in with Pollinations
            </button>
          )}
        </div>
      </header>

      <main id="top">
        <section className="intro">
          <p className="eyebrow">A late-night studio · Quest #23937</p>
          <h1>
            One brushstroke <em>at a time.</em>
          </h1>
          <p className="lede">
            Three resident painters share an attic easel. No picture appears in a flash: the model writes a drawing
            script, and you watch every wash, line and dab land on the canvas by hand.
          </p>
          {notice && (
            <p className={`notice ${notice.kind}`} role="status" data-testid="notice">
              {notice.text}
            </p>
          )}
        </section>

        <div className="studio-grid">
          <section className="easel-column" aria-label="The easel">
            <Easel script={sitting?.script ?? null} sequence={sequence} progressMs={progressMs} canvasRef={canvasRef} />

            <div className="status-row">
              <div className="status-text" data-testid="status" data-status={status} aria-live="polite">
                <span className={`status-pip ${status}`} aria-hidden="true" />
                {statusText}
              </div>
              <div className="status-side">
                {sitting && currentPainter && (
                  <>
                    <span className="pill" data-testid="painting-title">
                      “{sitting.title}”
                    </span>
                    <span className="pill soft">{currentPainter.name}</span>
                    <span className={`pill source ${sitting.source}`} data-testid="source-badge">
                      {sitting.source === 'specimen' ? 'Specimen · no network' : sitting.source === 'live' ? 'Live sitting' : 'From your wall'}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="transport" role="group" aria-label="Painting controls">
              <button
                type="button"
                className="btn primary play-btn"
                onClick={togglePlay}
                disabled={!sitting || busy}
                data-testid="play-pause"
              >
                {playing ? 'Pause' : status === 'done' ? 'Paint again' : 'Play'}
              </button>
              <label className="timeline-wrap">
                <span className="sr-only">Timeline</span>
                <input
                  type="range"
                  className="timeline"
                  min={0}
                  max={sequence?.totalMs ?? 1}
                  step={10}
                  value={Math.min(progressMs, sequence?.totalMs ?? 1)}
                  onChange={(event) => seek(Number(event.target.value))}
                  disabled={!sequence}
                  data-testid="timeline"
                />
                <span className="timeline-times">
                  {formatMs(progressMs)} / {formatMs(sequence?.totalMs ?? 0)}
                </span>
              </label>
              <div className="speed-group" role="group" aria-label="Painting speed">
                {SPEEDS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={`speed-btn ${speed === value ? 'on' : ''}`}
                    onClick={() => setSpeed(value)}
                    aria-pressed={speed === value}
                    data-testid={`speed-${value}x`}
                  >
                    {value}×
                  </button>
                ))}
              </div>
            </div>

            <div className="action-row">
              <button type="button" className="btn ghost" onClick={handleRepaint} disabled={busy || !sitting} data-testid="repaint-button">
                {busy ? 'Thinking…' : 'Repaint · new seed'}
              </button>
              <button type="button" className="btn ghost" onClick={savePng} disabled={!sitting || status === 'idle'} data-testid="save-png">
                Save PNG
              </button>
              <button type="button" className="btn ghost" onClick={() => void share()} disabled={!sitting} data-testid="share-button">
                Share
              </button>
              {copied && (
                <span className="copied-note" role="status" data-testid="copied-note">
                  {copied}
                </span>
              )}
            </div>
          </section>

          <aside className="side-column">
            <section className="card sitting-card" aria-labelledby="sitting-heading">
              <div className="card-head">
                <h2 id="sitting-heading">Tonight’s sitting</h2>
                <span className="tag">{auth ? 'Live' : 'Sign in to paint'}</span>
              </div>
              <label className="field-label" htmlFor="prompt-input">
                What should they paint?
              </label>
              <textarea
                id="prompt-input"
                className="prompt-input"
                rows={2}
                maxLength={240}
                placeholder="a lighthouse in fog"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                data-testid="prompt-input"
              />
              <div className="card-chips" role="group" aria-label="Prompt cards">
                {PROMPT_CARDS.slice(0, 8).map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className={`chip ${prompt === card.text ? 'on' : ''}`}
                    onClick={() => setPrompt(card.text)}
                    title={`${card.text} (${card.mood})`}
                    data-testid={`prompt-card-${card.id}`}
                  >
                    {card.text}
                  </button>
                ))}
              </div>

              <span className="field-label">Pick a painter</span>
              <div className="painter-list" role="group" aria-label="Choose a painter">
                {PAINTERS.map((painter) => (
                  <button
                    key={painter.id}
                    type="button"
                    className={`painter-card ${painterId === painter.id ? 'on' : ''}`}
                    onClick={() => setPainterId(painter.id)}
                    aria-pressed={painterId === painter.id}
                    data-testid={`painter-${painter.id}`}
                  >
                    <span className="painter-swatches" aria-hidden="true">
                      {painter.colors.slice(0, 4).map((colour) => (
                        <span key={colour} className="swatch" style={{ background: PALETTE[colour] ?? '#000' }} />
                      ))}
                    </span>
                    <span className="painter-text">
                      <strong>{painter.name}</strong>
                      <span className="painter-role">{painter.role}</span>
                      <span className="painter-blurb">{painter.blurb}</span>
                    </span>
                  </button>
                ))}
              </div>

              {error && (
                <p className="error-note" role="alert" data-testid="paint-error">
                  {error}
                </p>
              )}

              <button type="button" className="btn primary paint-btn" onClick={handlePaint} disabled={busy} data-testid="paint-button">
                {busy ? 'The painter is thinking…' : auth ? 'Paint' : 'Paint · sign in first'}
              </button>
              <p className="small muted cost-note">
                One sitting = one text call to <code>openai/gpt-5.4-nano</code> on your own Pollinations balance (a
                fraction of a cent on Quest credit). No image model is called; the canvas you see is drawn by hand from
                the script.
              </p>
            </section>

            {sitting && (
              <StrokePanel
                script={sitting.script}
                dropped={sitting.dropped}
                clamped={sitting.clamped}
                truncated={sitting.truncated}
              />
            )}

            <Wall entries={wall} onOpen={openFromWall} />
          </aside>
        </div>

        <section className="specimens" aria-labelledby="specimens-heading">
          <div className="section-head">
            <h2 id="specimens-heading">Studio specimens — free, no sign-in</h2>
            <p className="small muted">
              Hand-written drawing scripts from the three painters. They make zero network calls and let you watch
              how the studio paints before you let a model take the easel.
            </p>
          </div>
          <div className="specimen-grid">
            {SPECIMENS.map((specimen) => {
              const painter = getPainter(specimen.painter);
              const active = sitting?.source === 'specimen' && sitting.runId === `specimen-${specimen.id}`;
              return (
                <button
                  key={specimen.id}
                  type="button"
                  className={`specimen-card ${active ? 'on' : ''}`}
                  onClick={() => watchSpecimen(specimen)}
                  data-testid={`specimen-${specimen.id}`}
                >
                  <span className="specimen-head">
                    <span className="specimen-swatches" aria-hidden="true">
                      {painter.colors.slice(0, 5).map((colour) => (
                        <span key={colour} className="swatch" style={{ background: PALETTE[colour] ?? '#000' }} />
                      ))}
                    </span>
                    <span className="tag">{painter.name}</span>
                  </span>
                  <strong className="specimen-title">{specimen.title}</strong>
                  <span className="small muted">{specimen.note}</span>
                  <span className="specimen-play">{active ? 'On the easel now' : 'Watch it paint'}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="how" aria-labelledby="how-heading">
          <h2 id="how-heading">How a sitting works</h2>
          <ol className="how-steps">
            <li>
              <strong>The model writes a script.</strong>
              <span>
                One chat call returns JSON brush commands — washes, lines, curves, polygons, ellipses, hatching, dots
                and a seal — each with coordinates on a 0–100 sheet.
              </span>
            </li>
            <li>
              <strong>The studio checks it.</strong>
              <span>
                Every stroke must use the painter’s own colours and stay inside the sheet. Unknown commands are
                dropped, out-of-range values are pulled back, and the script is capped at 160 strokes.
              </span>
            </li>
            <li>
              <strong>The easel paints it by hand.</strong>
              <span>
                A canvas renderer plays the strokes one at a time with eased timing, a visible brush tip, paper grain
                and a lamp glow. Pause, scrub, speed it up, save the PNG.
              </span>
            </li>
          </ol>
          <div className="community-band">
            <div>
              <h3>Open for the community</h3>
              <p className="small">
                The drawing-script schema, the three painter prompts and the prompt-card deck are in the repo under{' '}
                <code>community/</code>. Add a painter, write a specimen, or bring the script format to your own canvas.
              </p>
            </div>
            <div className="community-files">
              <code>community/drawing-script.md</code>
              <code>community/prompt-cards.json</code>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <p>
          Slow Brush · built on <a href="https://pollinations.ai" rel="noreferrer">Pollinations</a> for quest{' '}
          <a href="https://github.com/pollinations/pollinations/issues/23937" rel="noreferrer">
            #23937
          </a>{' '}
          · by GekkeTovie · MIT
        </p>
        <p className="small muted">
          No servers, no database, no analytics. Your token stays in this tab; finished paintings stay in this
          browser.
        </p>
      </footer>

      {gateOpen && (
        <div className="gate-backdrop" role="presentation" onClick={() => setGateOpen(false)}>
          <div
            className="gate-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="gate-title"
            data-testid="signin-gate"
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className="gate-close" onClick={() => setGateOpen(false)} aria-label="Close sign-in dialog">
              ×
            </button>
            <p className="eyebrow">The easel is signed</p>
            <h2 id="gate-title">Sign in to let a painter work live</h2>
            <p>
              Slow Brush uses Pollinations Pay. You sign in with your Pollinations account, approve a small budget for
              this tab, and the model call is billed to your own Pollen balance. The studio never sees your key; it
              stays in this tab and goes only to Pollinations.
            </p>
            <ul className="gate-list">
              <li>Scope: your profile and usage, text models only.</li>
              <li>Default budget: $3 for 7 days, set on the Pollinations consent screen.</li>
              <li>One sitting is one short text call; no image model is billed.</li>
            </ul>
            <div className="gate-actions">
              <button type="button" className="btn primary" onClick={() => void startSignIn()} data-testid="gate-sign-in">
                Sign in with Pollinations
              </button>
              <button type="button" className="btn ghost" onClick={() => setGateOpen(false)} data-testid="gate-close">
                Watch a specimen instead
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
