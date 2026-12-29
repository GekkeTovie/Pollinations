import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AskNell from './components/AskNell';
import FactCard from './components/FactCard';
import { Cutaway, PinStack, WholeLock } from './components/BenchDiagram';
import { PollinationsError } from './engine/api';
import {
  askNell,
  isPickingQuestion,
  MAX_QUESTION_CHARS,
  nellErrorMessage,
  PICKING_REFUSAL,
  TRIAL_LIMIT,
  type QaTurn,
} from './engine/nell';
import {
  beginSignIn,
  clearAuth,
  loadDraft,
  saveDraft,
  type AuthSession,
  type SignInOutcome,
} from './engine/oauth';
import { nextTurnState, turnStatus, type TurnAction, type TurnState } from './engine/lock';
import { loadTrialUsed, saveTrialUsed } from './engine/trial';
import {
  getPart,
  getSource,
  HISTORY_NOTE,
  isPartInStage,
  partsInStage,
  PART_BY_ID,
  PARTS,
  SOURCES,
  STAGES,
  type PartId,
  type StageId,
} from './data/lockParts';

type GateReason = 'general' | 'trial' | 'unauthorized';

interface AppProps {
  initialAuth: AuthSession | null;
  signInOutcome: SignInOutcome | null;
  signInPending: boolean;
}

function displayName(auth: AuthSession): string {
  return auth.user?.name ?? auth.user?.username ?? 'a Pollinations member';
}

function loadBenchDraft(): { partId: PartId; text: string } | null {
  const raw = loadDraft();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed.text === 'string' && typeof parsed.partId === 'string' && parsed.partId in PART_BY_ID) {
      return { partId: parsed.partId as PartId, text: parsed.text };
    }
  } catch {
    // An older plain-text draft cannot be tied to a part; start clean.
  }
  return null;
}

const GATE_COPY: Record<GateReason, { title: string; lead: string }> = {
  general: {
    title: 'Sign in to ask Nell',
    lead: 'The Brass Bench uses Pollinations Pay. You sign in with your Pollinations account, approve a small budget for this tab, and every question to Nell is billed to your own Pollen balance. The bench never sees your key: it stays in this tab and goes only to Pollinations.',
  },
  trial: {
    title: 'Nell\u2019s two free questions are used up',
    lead: 'The trial questions on this visit are done. Sign in with Pollinations Pay to keep asking Nell from your own Pollen balance. The rest of the bench stays open without signing in: you can still open every part and turn the key.',
  },
  unauthorized: {
    title: 'Sign in to keep asking Nell',
    lead: 'The free trial line is closed right now, or your session has ended. Sign in with Pollinations Pay to ask Nell from your own Pollen balance. Every other part of the bench stays open.',
  },
};

export default function App({ initialAuth, signInOutcome, signInPending }: AppProps) {
  const [bootDraft] = useState(() => loadBenchDraft());
  const initialPart: PartId = bootDraft?.partId ?? 'shackle';
  const initialStage: StageId = getPart(initialPart).stages[0];

  const [stageId, setStageId] = useState<StageId>(() => (isPartInStage(initialPart, initialStage) ? initialStage : 'whole'));
  const [selectedId, setSelectedId] = useState<PartId>(initialPart);
  const [explored, setExplored] = useState<PartId[]>([initialPart]);
  const [turn, setTurn] = useState<TurnState>('ready');
  const [auth, setAuth] = useState<AuthSession | null>(() => initialAuth);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(() => {
    if (signInOutcome?.auth) {
      return {
        kind: 'ok',
        text: `Signed in as ${displayName(signInOutcome.auth)}. Ask Nell anything about the part on the bench; each question is paid from your own Pollen balance.`,
      };
    }
    if (signInOutcome?.error) return { kind: 'error', text: signInOutcome.error };
    if (signInPending) return { kind: 'error', text: 'Sign-in did not finish. Try again; your bench is still here.' };
    return null;
  });
  const [gate, setGate] = useState<GateReason | null>(null);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  const [chats, setChats] = useState<Partial<Record<PartId, QaTurn[]>>>({});
  const [question, setQuestion] = useState<string>(() => bootDraft?.text ?? '');
  const [askBusy, setAskBusy] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [trialUsed, setTrialUsed] = useState(() => loadTrialUsed());
  const [lastUsage, setLastUsage] = useState<{ model: string; prompt: number; completion: number } | null>(null);
  const askRunRef = useRef(0);
  const gateCardRef = useRef<HTMLDivElement | null>(null);

  const stage = STAGES.find((item) => item.id === stageId) ?? STAGES[0];
  const part = getPart(selectedId);
  const visibleParts = useMemo(() => partsInStage(stageId), [stageId]);
  const metCount = explored.length;
  const turns = chats[selectedId] ?? [];
  const signedIn = auth !== null;
  const currentIndex = stage.index;

  const persistDraft = useCallback((partId: PartId, text: string) => {
    saveDraft(JSON.stringify({ partId, text }));
  }, []);

  const remember = useCallback((id: PartId) => {
    setExplored((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const selectPart = useCallback(
    (id: PartId) => {
      if (!isPartInStage(id, stageId)) {
        setStageId(getPart(id).stages[0]);
        setTurn('ready');
      }
      setSelectedId(id);
      remember(id);
      setAskError(null);
      setRefusal(null);
      setQuestion((prev) => {
        if (prev && id !== selectedId) {
          persistDraft(id, '');
          return '';
        }
        return prev;
      });
    },
    [persistDraft, remember, selectedId, stageId],
  );

  const goToStage = useCallback(
    (nextId: StageId) => {
      setStageId(nextId);
      setTurn('ready');
      setAskError(null);
      setRefusal(null);
      if (!isPartInStage(selectedId, nextId)) {
        const focus = STAGES.find((item) => item.id === nextId)?.focusPart ?? 'shackle';
        setSelectedId(focus);
        remember(focus);
        setQuestion('');
        persistDraft(focus, '');
      }
    },
    [persistDraft, remember, selectedId],
  );

  const goNext = useCallback(() => {
    const next = STAGES[currentIndex + 1];
    if (next) goToStage(next.id);
  }, [currentIndex, goToStage]);

  const goBack = useCallback(() => {
    const prev = STAGES[currentIndex - 1];
    if (prev) goToStage(prev.id);
  }, [currentIndex, goToStage]);

  const act = useCallback((action: TurnAction) => {
    setTurn((prev) => nextTurnState(prev, action));
  }, []);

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
    gateCardRef.current?.querySelector<HTMLElement>('.gate-close')?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.({ preventScroll: true });
    };
  }, [gate, closeGate]);

  const startSignIn = useCallback(async () => {
    setGateBusy(true);
    setGateError(null);
    persistDraft(selectedId, question);
    try {
      await beginSignIn();
    } catch (error) {
      setGateBusy(false);
      setGateError(error instanceof Error ? error.message : 'Sign-in could not start. Try again.');
    }
  }, [persistDraft, question, selectedId]);

  const signOut = useCallback(() => {
    clearAuth();
    setAuth(null);
    setNotice({ kind: 'ok', text: 'Signed out. The bench is still open; trial questions stay as they were.' });
  }, []);

  const onQuestionChange = useCallback(
    (value: string) => {
      const capped = value.slice(0, MAX_QUESTION_CHARS);
      setQuestion(capped);
      persistDraft(selectedId, capped);
      if (askError) setAskError(null);
      if (refusal) setRefusal(null);
    },
    [askError, persistDraft, refusal, selectedId],
  );

  const onAsk = useCallback(async () => {
    const currentPart = getPart(selectedId);
    const q = question.trim();
    if (!q) {
      setAskError('Type a question for Nell first.');
      return;
    }
    if (isPickingQuestion(q)) {
      setRefusal(PICKING_REFUSAL);
      setAskError(null);
      return;
    }
    if (!auth && trialUsed >= TRIAL_LIMIT) {
      openGate('trial');
      return;
    }
    askRunRef.current += 1;
    const runId = askRunRef.current;
    setAskBusy(true);
    setAskError(null);
    setRefusal(null);
    try {
      const history = chats[selectedId] ?? [];
      const res = await askNell({
        token: auth?.token ?? null,
        part: currentPart,
        question: q,
        history,
      });
      if (runId !== askRunRef.current) return;
      setChats((prev) => ({
        ...prev,
        [selectedId]: [...(prev[selectedId] ?? []), { question: q, answer: res.text }],
      }));
      if (!auth) {
        const next = Math.min(TRIAL_LIMIT, trialUsed + 1);
        saveTrialUsed(next);
        setTrialUsed(next);
      }
      setQuestion('');
      persistDraft(selectedId, '');
      setLastUsage({ model: res.model, prompt: res.usage.promptTokens, completion: res.usage.completionTokens });
    } catch (error) {
      if (runId !== askRunRef.current) return;
      if (error instanceof PollinationsError && error.code === 'unauthorized') {
        if (auth) {
          clearAuth();
          setAuth(null);
        }
        setAskError(nellErrorMessage(error));
        openGate('unauthorized');
      } else {
        setAskError(nellErrorMessage(error));
      }
    } finally {
      if (runId === askRunRef.current) setAskBusy(false);
    }
  }, [auth, chats, openGate, persistDraft, question, selectedId, trialUsed]);

  useEffect(() => () => {
    askRunRef.current += 1;
  }, []);

  const gateCopy = gate ? GATE_COPY[gate] : null;

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="The Brass Bench, back to the top">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 40 40" width="34" height="34">
              <rect x="2" y="2" width="36" height="36" rx="10" fill="#1c2733" stroke="#e0ad52" strokeWidth="1.6" />
              <path d="M13 19v-5a7 7 0 0 1 14 0v5" fill="none" stroke="#b6c4d2" strokeWidth="3.2" strokeLinecap="round" />
              <rect x="9" y="18" width="22" height="16" rx="4.5" fill="#e0ad52" />
              <circle cx="20" cy="25" r="2.6" fill="#141c25" />
              <path d="M18.9 26h2.2l.7 5h-3.6z" fill="#141c25" />
            </svg>
          </span>
          <span className="brand-text">
            <strong>The Brass Bench</strong>
            <span>Nell Tumbler&rsquo;s lock bench</span>
          </span>
        </a>
        <div className="topbar-right">
          <a
            className="quest-link"
            href="https://github.com/pollinations/pollinations/issues/24040"
            target="_blank"
            rel="noreferrer"
          >
            Quest #24040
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
            <p className="eyebrow">A locksmith&rsquo;s workbench &middot; take it apart</p>
            <h1>
              Take a padlock apart, <em>pin by pin.</em>
            </h1>
            <p className="lead">
              Nell Tumbler has a five-pin brass padlock on her bench. Open the body, meet all twelve parts and find out
              what each one is for. Then line up the pins and turn the key yourself.
            </p>
            <ul className="hero-chips">
              <li>5-pin brass padlock</li>
              <li>12 real parts</li>
              <li>Checked facts, no AI pictures</li>
              <li>Free Quest-credit text model</li>
            </ul>
          </div>
          <aside className="hero-card">
            <h2>How the bench works</h2>
            <ol>
              <li>
                <strong>Look.</strong> Tap any part on the drawing or pick it from the list.
              </li>
              <li>
                <strong>Learn.</strong> Read what it does, what breaks without it, and one true detail.
              </li>
              <li>
                <strong>Ask Nell.</strong> She may only use the card of the part you picked. Two trial questions are
                free.
              </li>
              <li>
                <strong>Turn the key.</strong> See why the right key opens the lock and a wrong key will not.
              </li>
            </ol>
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

        <section className="workbench" aria-label="The workbench">
          <div className="stage-panel">
            <nav className="stage-tabs" aria-label="Bench steps">
              {STAGES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`stage-tab${item.id === stageId ? ' on' : ''}${item.index < currentIndex ? ' done' : ''}`}
                  onClick={() => goToStage(item.id)}
                  data-testid={`stage-${item.id}`}
                  aria-current={item.id === stageId ? 'step' : undefined}
                >
                  <span className="stage-num">{item.index + 1}</span>
                  <span className="stage-tab-label">{item.tab}</span>
                </button>
              ))}
            </nav>

            <div className="diagram" data-testid="diagram-wrap">
              {stageId === 'whole' ? <WholeLock selectedId={selectedId} onSelect={selectPart} /> : null}
              {stageId === 'open' ? <Cutaway mode="open" turn="ready" selectedId={selectedId} onSelect={selectPart} /> : null}
              {stageId === 'stack' ? <PinStack selectedId={selectedId} onSelect={selectPart} /> : null}
              {stageId === 'turn' ? <Cutaway mode="turn" turn={turn} selectedId={selectedId} onSelect={selectPart} /> : null}
            </div>

            <div className="stage-info">
              <div className="stage-info-copy">
                <h2 data-testid="stage-title">{stage.title}</h2>
                <p>{stage.lead}</p>
                {stageId === 'turn' ? (
                  <p className="turn-status" data-testid="turn-status" data-state={turn} role="status" aria-live="polite">
                    {turnStatus(turn)}
                  </p>
                ) : null}
              </div>
              <div className="stage-controls">
                {stageId === 'turn' ? (
                  <div className="turn-buttons">
                    {turn === 'ready' ? (
                      <>
                        <button type="button" className="btn primary" onClick={() => act('turn')} data-testid="turn-key">
                          Turn the key
                        </button>
                        <button type="button" className="btn ghost" onClick={() => act('wrong-key')} data-testid="turn-wrong">
                          Try a wrong key
                        </button>
                      </>
                    ) : null}
                    {turn === 'open' ? (
                      <button type="button" className="btn ghost" onClick={() => act('lock')} data-testid="turn-lock">
                        Lock it again
                      </button>
                    ) : null}
                    {turn === 'wrong' ? (
                      <>
                        <button type="button" className="btn primary" onClick={() => act('try-turn')} data-testid="turn-anyway">
                          Turn it anyway
                        </button>
                        <button type="button" className="btn ghost" onClick={() => act('right-key')} data-testid="turn-right">
                          Put the right key back
                        </button>
                      </>
                    ) : null}
                    {turn === 'blocked' ? (
                      <button type="button" className="btn primary" onClick={() => act('right-key')} data-testid="turn-right">
                        Put the right key back
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <div className="step-buttons">
                  {currentIndex > 0 ? (
                    <button type="button" className="btn ghost" onClick={goBack} data-testid="bench-back">
                      &larr; Back
                    </button>
                  ) : null}
                  {stage.nextLabel ? (
                    <button type="button" className="btn primary" onClick={goNext} data-testid="bench-next">
                      {stage.nextLabel} &rarr;
                    </button>
                  ) : (
                    <button type="button" className="btn ghost" onClick={() => goToStage('whole')} data-testid="bench-reset">
                      Put it back together
                    </button>
                  )}
                </div>
              </div>
            </div>
            <p className="stage-caption">{stage.caption}</p>

            <div className="parts-strip">
              <div className="parts-strip-head">
                <h3>Parts in view</h3>
                <span className="small muted">Tap a part on the drawing or pick one here.</span>
              </div>
              <div className="part-chips">
                {visibleParts.map((item) => {
                  const met = explored.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`part-chip${item.id === selectedId ? ' on' : ''}${met ? ' met' : ''}`}
                      onClick={() => selectPart(item.id)}
                      data-testid={`part-list-${item.id}`}
                      aria-pressed={item.id === selectedId}
                    >
                      <span className="chip-no">{String(item.no).padStart(2, '0')}</span>
                      <span>{item.name.replace(/^The /, '')}</span>
                      {met ? (
                        <span className="chip-tick" aria-hidden="true">
                          &#10003;
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              <div className="met-bar" aria-hidden="true">
                <span style={{ width: `${(metCount / PARTS.length) * 100}%` }} />
              </div>
            </div>
          </div>

          <aside className="side-panel" aria-label="Part card and questions">
            <FactCard part={part} met={explored.includes(part.id)} metCount={metCount} total={PARTS.length} />
            <AskNell
              partName={part.name}
              turns={turns}
              question={question}
              onQuestionChange={onQuestionChange}
              onAsk={() => void onAsk()}
              busy={askBusy}
              error={askError}
              refusal={refusal}
              trialUsed={trialUsed}
              signedIn={signedIn}
              onSignIn={() => openGate(trialUsed >= TRIAL_LIMIT ? 'trial' : 'general')}
              lastUsage={lastUsage}
            />
          </aside>
        </section>

        <section className="bench-notes" aria-label="About the facts">
          <article className="note-card">
            <h2>Why you can trust the bench</h2>
            <p>
              Every part on this bench is explained from written lock references, not from a picture. AI image models
              often draw parts that do not exist, so this bench uses hand-drawn schematic diagrams, labelled as
              schematics, and Nell may only repeat the card of the part you picked. If the card cannot answer your
              question, she says so.
            </p>
            <ul className="source-list">
              {SOURCES.map((source) => (
                <li key={source.id}>
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title}
                  </a>
                </li>
              ))}
            </ul>
          </article>
          <article className="note-card">
            <h2>A short true history</h2>
            <p>{HISTORY_NOTE}</p>
            <p className="small muted">
              Source:{' '}
              <a href={getSource('lemelson').url} target="_blank" rel="noreferrer">
                {getSource('lemelson').title}
              </a>
            </p>
          </article>
          <article className="note-card">
            <h2>Nell Tumbler</h2>
            <p>
              Locksmith, thirty years at this bench. She explains locks the way she would to an apprentice: plainly, one
              part at a time. She will not tell you how to pick a lock, and she will not make up an answer the card
              cannot back.
            </p>
          </article>
        </section>
      </main>

      <footer className="footer">
        <p>
          The Brass Bench &middot; built on <a href="https://pollinations.ai" target="_blank" rel="noreferrer">Pollinations</a>{' '}
          for quest{' '}
          <a href="https://github.com/pollinations/pollinations/issues/24040" target="_blank" rel="noreferrer">
            #24040
          </a>{' '}
          &middot; by{' '}
          <a href="https://tovie.it.com" target="_blank" rel="noreferrer">
            GekkeTovie
          </a>{' '}
          &middot; MIT
        </p>
        <p className="small muted">
          No servers, no database, no analytics, no AI-generated pictures. Your token stays in this tab; the bench keeps
          nothing else.
        </p>
      </footer>

      {gate && gateCopy ? (
        <div className="gate-backdrop" role="presentation" onClick={closeGate}>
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
            <button type="button" className="gate-close" onClick={closeGate} aria-label="Close sign-in dialog">
              &times;
            </button>
            <p className="eyebrow">Pollinations Pay</p>
            <h2 id="gate-title">{gateCopy.title}</h2>
            <p>{gateCopy.lead}</p>
            <ul className="gate-list">
              <li>Scope: your profile and usage, text models only.</li>
              <li>Default budget: $3 for 7 days, set on the Pollinations consent screen.</li>
              <li>Each question is one short text call on the free Quest-credit model, paid from your own balance.</li>
            </ul>
            {gateError ? (
              <p className="ask-error" role="alert">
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
                {gateBusy ? 'Opening Pollinations\u2026' : 'Sign in with Pollinations'}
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
