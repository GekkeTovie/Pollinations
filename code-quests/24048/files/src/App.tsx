import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Archive } from './components/Archive';
import { CastSection } from './components/CastSection';
import { Footer } from './components/Footer';
import { Newspaper } from './components/Newspaper';
import { PolderScene } from './components/PolderScene';
import { RuleDesk, type RefusalView } from './components/RuleDesk';
import { StreetTalk } from './components/StreetTalk';
import { TownMap } from './components/TownMap';
import { SPECIMEN_EDITION } from './data/sikkel';
import {
  clearStoredState,
  inviteText,
  readShareToken,
  saveStoredState,
  shareUrlFor,
  type InitialTown,
} from './engine/history';
import { DEFAULT_ENGINE, isEngineId, type EngineId } from './engine/models';
import {
  beginSignIn,
  clearAuth,
  clearDraft,
  getAuth,
  loadDraft,
  saveDraft,
  type AuthSession,
  type SignInOutcome,
} from './engine/oauth';
import { PollinationsError } from './engine/pollinations';
import { runTurn, validateRuleInput } from './engine/simulate';
import { emptyState, type RuleAction, type TownState } from './engine/types';

interface AppProps {
  initialTown: InitialTown;
  signInOutcome: Promise<SignInOutcome | null>;
  signInPending: boolean;
}

const ENGINE_KEY = 'sikkel-engine-v1';

function loadEngine(): EngineId {
  try {
    const stored = window.localStorage.getItem(ENGINE_KEY);
    if (stored && isEngineId(stored)) return stored;
  } catch {
    // Fall back to the default engine when storage is unavailable.
  }
  return DEFAULT_ENGINE;
}

function saveEngine(engineId: EngineId): void {
  try {
    window.localStorage.setItem(ENGINE_KEY, engineId);
  } catch {
    // The choice still applies for this visit.
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function scrollToId(id: string): void {
  window.setTimeout(() => {
    document.getElementById(id)?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  }, 80);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Some browsers reject clipboard access on first use; try the fallback below.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

function actionFor(state: TownState, repealMode: boolean): RuleAction {
  if (repealMode && state.activeRule) return 'repeal';
  return state.activeRule ? 'amend' : 'enact';
}

function BrandMark() {
  return (
    <svg className="brand__mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect className="brand__mark-bg" width="32" height="32" rx="7" />
      <path className="brand__mark-sickle" d="M23 9c-7-4-15 1-15 8 0 5 4 8 9 7-4-3-5-8 0-11 2-2 4-2 6-2z" />
      <path className="brand__mark-water" d="M11 21c3 4 9 4 12 0" />
      <circle className="brand__mark-sun" cx="24" cy="22" r="2" />
    </svg>
  );
}

function BlankFrontPage({ onShowSpecimen }: { onShowSpecimen: () => void }) {
  return (
    <article className="paper paper--blank" aria-label="No edition yet">
      <header className="paper__masthead">
        <span className="paper__ear">Sikkel aan de Vaart</span>
        <h2 className="paper__name">The Polder Post</h2>
        <span className="paper__ear paper__ear--right">Day 0 · one guilder coin</span>
      </header>
      <div className="paper__dateline">
        <span>Before the first edition</span>
        <span>No standing rule</span>
        <span>Weather: sunny</span>
      </div>
      <div className="blank">
        <svg className="blank__drawing" viewBox="0 0 360 150" aria-hidden="true">
          <circle cx="286" cy="40" r="22" className="blank__sun" />
          <path d="M286 6v-6M286 80v6M252 40h-7M327 40h7M262 16l-5-5M310 64l5 5M310 16l5-5M262 64l-5 5" className="blank__sun-rays" />
          <path d="M12 92c34-7 58-18 82-31 20 18 46 31 78 36" className="blank__land" />
          <path d="M0 104c42 8 74 8 112 1 42-8 84-8 130 2 38 8 80 7 118-4" className="blank__water" />
          <path d="M28 120c26 5 52 5 82 0M188 125c42 6 86 5 126-3" className="blank__ripple" />
          <path d="M90 61l8-20 8 20M95 54h6M98 41v20" className="blank__mill" />
          <path d="M98 42l-13-13M98 42l13-13M98 42l-13 13M98 42l13 13" className="blank__sails" />
        </svg>
        <h3 className="blank__headline">No edition yet. The town is sunny and suspiciously calm.</h3>
        <p className="blank__copy">
          Write the first rule in the rule desk. Sikkel will answer with a front page tomorrow morning.
        </p>
        <button type="button" className="text-button blank__specimen" onClick={onShowSpecimen}>
          Read a specimen front page
        </button>
      </div>
      <footer className="paper__colophon">
        <span>Printed in Sikkel by Derek Sickle.</span>
        <span>The Polder Post · Day 0</span>
      </footer>
    </article>
  );
}

function PressProgress({ progress }: { progress: 'residents' | 'paper' | null }) {
  const onPaper = progress === 'paper';
  return (
    <div className="press" role="status" aria-live="polite">
      <div className="press__machine" aria-hidden="true">
        <span className="press__sheet" />
        <span className="press__roller" />
        <span className="press__roller press__roller--lower" />
      </div>
      <h3>{onPaper ? 'The night desk is setting the type' : 'Sikkel is reading your rule'}</h3>
      <p>
        {onPaper
          ? 'The ordinance is typed. The neighbours have had their say. Now the front page comes off the press.'
          : 'The town hall is typing up your rule and eight neighbours are working out what to do about it.'}
      </p>
      <ol className="press__steps">
        <li className={onPaper ? 'is-done' : 'is-active'}>{onPaper ? 'Done' : 'Now'} · The town takes a position</li>
        <li className={onPaper ? 'is-active' : ''}>{onPaper ? 'Now' : 'Next'} · The front page is printed</li>
      </ol>
    </div>
  );
}

export default function App({ initialTown, signInOutcome, signInPending }: AppProps) {
  const [state, setState] = useState<TownState>(initialTown.state);
  const [input, setInput] = useState(initialTown.state.activeRule?.raw ?? '');
  const [repealMode, setRepealMode] = useState(false);
  const [viewingDay, setViewingDay] = useState<number | null>(null);
  const [showSpecimen, setShowSpecimen] = useState(false);
  const [castOpen, setCastOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectionTick, setSelectionTick] = useState(0);
  const [auth, setAuth] = useState<AuthSession | null>(() => getAuth());
  const [authBusy, setAuthBusy] = useState(signInPending);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<'residents' | 'paper' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<RefusalView | null>(null);
  const [notice, setNotice] = useState<string | null>(initialTown.notice);
  const [pendingShare, setPendingShare] = useState<TownState | null>(initialTown.pendingShare);
  const savedBeforeShare = useRef<TownState | null>(initialTown.saved);
  const [toast, setToast] = useState<string | null>(null);
  const [engineId, setEngineId] = useState<EngineId>(() => loadEngine());

  const latest = state.editions[state.editions.length - 1] ?? null;
  const reducedMotion = useReducedMotion() ?? false;
  const latestId = latest?.id ?? null;
  const celebratedEdition = useRef<string | null>(latestId);

  // A small paper-coloured burst when a fresh edition arrives, never on first load or with reduced motion.
  useEffect(() => {
    if (!latestId || latestId === celebratedEdition.current) return;
    celebratedEdition.current = latestId;
    if (reducedMotion) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      import('canvas-confetti')
        .then(({ default: confetti }) => {
          if (cancelled) return;
          const colors = ['#2e797b', '#e8b84a', '#b93a24', '#8aa27a', '#fbf6ea'];
          const shared = {
            particleCount: 64,
            spread: 66,
            startVelocity: 32,
            ticks: 190,
            gravity: 0.9,
            scalar: 0.9,
            zIndex: 70,
            colors,
          };
          confetti({ ...shared, origin: { x: 0.18, y: 0.38 }, angle: 58 });
          window.setTimeout(() => {
            if (!cancelled) confetti({ ...shared, particleCount: 52, origin: { x: 0.82, y: 0.32 }, angle: 122 });
          }, 140);
        })
        .catch(() => {
          // Confetti is only a small delight; the edition is already on screen.
        });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [latestId, reducedMotion]);

  const displayedEdition = useMemo(() => {
    if (viewingDay === null) return latest;
    return state.editions.find((edition) => edition.day === viewingDay) ?? latest;
  }, [latest, state.editions, viewingDay]);
  const isArchiveView = Boolean(displayedEdition && latest && displayedEdition.day !== latest.day);
  const isSpecimenView = !latest && showSpecimen;
  const mapPulse = latest?.pulse ?? null;
  const signedIn = auth !== null;

  // Finish Pollinations Pay sign-in once, then restore any rule the player left at the door.
  useEffect(() => {
    let active = true;
    signInOutcome
      .then((outcome) => {
        if (!active) return;
        setAuthBusy(false);
        if (!outcome) return;
        if (outcome.auth) {
          setAuth(outcome.auth);
          const draft = loadDraft();
          if (draft !== null && draft.trim().length > 0) {
            setInput(draft);
            clearDraft();
            setNotice('Signed in. Your rule is still in the box, ready when you are.');
          } else {
            const who = outcome.auth.user?.username ?? outcome.auth.user?.name;
            setNotice(who ? `Signed in as ${who}. Sikkel is ready for your first rule.` : 'Signed in. Sikkel is ready for your first rule.');
          }
        } else if (outcome.error) {
          setNotice(outcome.error);
        }
      })
      .catch(() => {
        if (active) {
          setAuthBusy(false);
          setNotice('Sign-in did not finish. Your town is still here; try again when you are ready.');
        }
      });
    return () => {
      active = false;
    };
  }, [signInOutcome]);

  // Keep the ledger in localStorage and mirror it into the URL hash.
  // A shared town waits for the visitor's choice: nothing is saved while it is pending.
  useEffect(() => {
    if (typeof window === 'undefined' || pendingShare) return;
    const search = new URLSearchParams(window.location.search);
    if (search.has('code') || search.has('error')) return;
    if (state.day === 0 && state.editions.length === 0) {
      saveStoredState(state);
      if (readShareToken(window.location.hash)) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      }
      return;
    }
    saveStoredState(state);
    const url = shareUrlFor(state, window.location.origin, window.location.pathname);
    window.history.replaceState(null, '', url);
  }, [state, pendingShare]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 9_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4_500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!castOpen || !selectedId) return;
    const timer = window.setTimeout(() => {
      const card = document.getElementById(`resident-${selectedId}`);
      card?.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'center',
      });
      card?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [castOpen, selectedId, selectionTick]);

  async function handleSignIn() {
    if (authBusy || busy) return;
    saveDraft(input);
    setAuthBusy(true);
    setError(null);
    try {
      await beginSignIn();
    } catch (signInError) {
      setAuthBusy(false);
      setNotice(signInError instanceof Error ? signInError.message : 'Could not open Pollinations sign-in.');
    }
  }

  function handleSignOut() {
    clearAuth();
    setAuth(null);
    setError(null);
    setNotice('Signed out. Your town stayed put.');
  }

  function handleOpenShared() {
    if (!pendingShare) return;
    const shared = pendingShare;
    saveStoredState(shared);
    savedBeforeShare.current = shared;
    setState(shared);
    setInput(shared.activeRule?.raw ?? '');
    setRepealMode(false);
    setViewingDay(null);
    setShowSpecimen(false);
    setError(null);
    setRefusal(null);
    setPendingShare(null);
    setNotice('Saved this shared town in this browser. From here on it is yours to write rules for.');
  }

  function handleKeepOwnTown() {
    const own = savedBeforeShare.current;
    setPendingShare(null);
    setState(own ?? emptyState());
    setInput(own?.activeRule?.raw ?? '');
    setRepealMode(false);
    setViewingDay(null);
    setShowSpecimen(false);
    setError(null);
    setRefusal(null);
    setNotice(
      own
        ? 'Kept the town saved in this browser. Nothing from the shared link was saved.'
        : 'Started a fresh town in this browser. Nothing from the shared link was saved.',
    );
  }

  function handleInput(value: string) {
    setInput(value);
    if (error) setError(null);
  }

  function handleEngineChange(next: EngineId) {
    setEngineId(next);
    saveEngine(next);
    if (error) setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || authBusy) return;

    const action = actionFor(state, repealMode);
    if (action !== 'repeal') {
      if (action === 'amend' && state.activeRule && input.replace(/\s+/g, ' ').trim() === state.activeRule.raw) {
        setError('That is already the standing rule. Change a word first, or repeal it.');
        return;
      }
      const inputError = validateRuleInput(input, action);
      if (inputError) {
        setError(inputError);
        return;
      }
    }

    if (!auth) {
      await handleSignIn();
      return;
    }

    const playerText = action === 'repeal' ? (state.activeRule?.raw ?? '') : input;
    setBusy(true);
    setProgress('residents');
    setError(null);
    setRefusal(null);

    try {
      const result = await runTurn({
        state,
        action,
        playerText,
        token: auth.token,
        engineId,
        onProgress: setProgress,
      });

      if (result.kind === 'edition') {
        setState(result.state);
        saveStoredState(result.state);
        setInput(result.state.activeRule?.raw ?? '');
        setRepealMode(false);
        setViewingDay(null);
        setShowSpecimen(false);
        clearDraft();
        setNotice(null);
        scrollToId('front-page');
      } else {
        setRefusal({ refusal: result.refusal, alternative: result.alternative });
      }
    } catch (turnError) {
      if (turnError instanceof PollinationsError) {
        if (turnError.code === 'unauthorized') {
          clearAuth();
          setAuth(null);
        }
        setError(turnError.message);
      } else {
        setError('The press stopped before the edition could be printed. Your rule is still here to try again.');
      }
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  function handleUseAlternative() {
    if (!refusal) return;
    setInput(refusal.alternative);
    setRefusal(null);
    setError(null);
    window.setTimeout(() => {
      const field = document.getElementById('rule-input') as HTMLTextAreaElement | null;
      field?.focus();
    }, 30);
  }

  function handleSelectResident(id: string) {
    setSelectedId(id);
    setCastOpen(true);
    setSelectionTick((tick) => tick + 1);
  }

  function handleToggleCast() {
    setCastOpen((open) => !open);
  }

  function handleStartRepeal() {
    setRepealMode(true);
    setError(null);
    setRefusal(null);
  }

  function handleCancelRepeal() {
    setRepealMode(false);
    setError(null);
    setRefusal(null);
  }

  function handleViewDay(day: number) {
    setShowSpecimen(false);
    setViewingDay(day === state.day ? null : day);
    scrollToId('front-page');
  }

  function handleBackToToday() {
    setViewingDay(null);
    scrollToId('front-page');
  }

  async function handleCopyLink() {
    const url = shareUrlFor(state, window.location.origin, window.location.pathname);
    const copied = await copyText(url);
    setToast(
      copied
        ? 'Town link copied. It carries the ledger, up to the last 20 editions.'
        : 'Could not copy automatically. Copy the address bar instead; it holds the same ledger.',
    );
  }

  async function handleShare() {
    const url = shareUrlFor(state, window.location.origin, window.location.pathname);
    const text = inviteText(state, url);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Sikkel aan de Vaart', text });
        return;
      } catch (shareError) {
        if (shareError instanceof DOMException && shareError.name === 'AbortError') return;
      }
    }
    const copied = await copyText(text);
    setToast(
      copied
        ? 'Invite note and town link copied. Paste it to a friend.'
        : 'Could not copy automatically. Copy the address bar and send that instead.',
    );
  }

  function handleNewTown() {
    const confirmed = window.confirm(
      'Start a fresh town? This clears the ledger in this browser. Any share link you already sent keeps its own copy.',
    );
    if (!confirmed) return;
    const fresh = emptyState();
    clearStoredState();
    clearDraft();
    setState(fresh);
    setInput('');
    setRepealMode(false);
    setViewingDay(null);
    setShowSpecimen(false);
    setRefusal(null);
    setError(null);
    setSelectedId(null);
    setNotice(null);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    setToast('A fresh, sunny Sikkel is ready.');
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  function handleShowSpecimen() {
    setShowSpecimen(true);
  }

  function handleHideSpecimen() {
    setShowSpecimen(false);
  }

  return (
    <div className="site" id="top">
      <a className="skip-link" href="#rule-input">
        Skip to the rule desk
      </a>

      <header className="site-head">
        <div className="site-head__inner">
          <a className="brand" href="#top" aria-label="Sikkel aan de Vaart, back to top">
            <BrandMark />
            <span>Sikkel aan de Vaart</span>
          </a>
          <nav className="site-nav" aria-label="On this page">
            <a href="#welcome">Welcome</a>
            <a href="#front-page">Front page</a>
            <a href="#about">Fine print</a>
          </nav>
          <div className="account">
            {auth ? (
              <>
                <span className="account__who">
                  Signed in as <strong>{auth.user?.username ?? auth.user?.name ?? 'a neighbour'}</strong>
                </span>
                <button type="button" className="text-button" onClick={handleSignOut}>
                  Sign out
                </button>
              </>
            ) : (
              <button
                type="button"
                className="button button--quiet button--small"
                onClick={handleSignIn}
                disabled={authBusy || busy}
              >
                {authBusy ? 'Signing in...' : 'Sign in'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-heading">
          <div className="hero__clouds" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>

          <motion.div
            className="hero__desk"
            initial={reducedMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 0.9, 0.24, 1] }}
          >
            <div className="hero__copy">
              <h1 id="hero-heading" className="hero__title">
                One rule. Eight neighbours. No quiet week.
              </h1>
              <p className="hero__sub">
                Write one rule for a tiny polder town below sea level. Eight neighbours take it entirely too seriously.
              </p>
            </div>

            {pendingShare ? (
              <section className="desk share-choice" aria-labelledby="share-choice-heading">
                <div className="desk__head">
                  <h2 id="share-choice-heading">A friend shared their town with you</h2>
                  <p className="desk__intro">
                    You opened a shared copy of Sikkel. Nothing has been saved in this browser yet. Choose
                    which town you want to open.
                  </p>
                </div>
                <div className="share">
                  <button type="button" className="button" onClick={handleOpenShared}>
                    Open the shared town
                  </button>
                  <button type="button" className="button button--quiet" onClick={handleKeepOwnTown}>
                    {savedBeforeShare.current ? 'Keep my saved town' : 'Start a fresh town of my own'}
                  </button>
                </div>
                <p className="desk__intro">
                  {savedBeforeShare.current
                    ? 'Your saved town stays untouched unless you open the shared one.'
                    : 'No town is saved in this browser yet. Opening the shared town saves it here.'}
                </p>
              </section>
            ) : (
            <RuleDesk
              state={state}
              input={input}
              signedIn={signedIn}
              authBusy={authBusy}
              busy={busy}
              progress={progress}
              repealMode={repealMode}
              error={error}
              refusal={refusal}
              notice={notice}
              engineId={engineId}
              onInput={handleInput}
              onSubmit={handleSubmit}
              onSignIn={handleSignIn}
              onStartRepeal={handleStartRepeal}
              onCancelRepeal={handleCancelRepeal}
              onUseAlternative={handleUseAlternative}
              onDismissRefusal={() => setRefusal(null)}
              onEngineChange={handleEngineChange}
            />
            )}
          </motion.div>

          <motion.div
            className="hero__stage"
            initial={reducedMotion ? false : { opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.12, ease: [0.22, 0.9, 0.24, 1] }}
          >
            <PolderScene day={state.day} stamp={latest?.paper.stamp ?? null} pulse={mapPulse} />
            <TownMap day={state.day} pulse={mapPulse} selectedId={selectedId} onSelect={handleSelectResident} />
          </motion.div>
        </section>

        <CastSection open={castOpen} selectedId={selectedId} onToggle={handleToggleCast} />

        <section className="paper-section" id="front-page" aria-labelledby="front-page-heading">
          <div className="section-heading paper-section__head">
            <div>
              <h2 id="front-page-heading">
                {displayedEdition
                  ? isArchiveView
                    ? `Day ${displayedEdition.day} front page`
                    : 'The front page'
                  : 'The front page'}
              </h2>
              <p>
                {displayedEdition
                  ? 'One headline, three short pieces, and whatever the town decided to do about your rule.'
                  : 'Tomorrow’s paper arrives here as soon as Sikkel has finished arguing about your rule.'}
              </p>
            </div>
            <div className="share" aria-label="Share this town">
              <button type="button" className="button button--quiet button--small" onClick={handleShare}>
                Share the town
              </button>
              <button type="button" className="text-button" onClick={handleCopyLink}>
                Copy town link
              </button>
            </div>
          </div>

          {isArchiveView && displayedEdition && (
            <div className="viewing-note" role="status">
              <span>
                You are reading the archive from day {displayedEdition.day}. The town has moved on since.
              </span>
              <button type="button" className="text-button" onClick={handleBackToToday}>
                Back to today
              </button>
            </div>
          )}

          {isSpecimenView && (
            <div className="viewing-note viewing-note--specimen" role="status">
              <span>Specimen edition, written in advance to show the form. It is not part of your town.</span>
              <button type="button" className="text-button" onClick={handleHideSpecimen}>
                Back to the empty page
              </button>
            </div>
          )}

          {busy ? (
            <PressProgress progress={progress} />
          ) : displayedEdition ? (
            <Newspaper key={displayedEdition.id} edition={displayedEdition} />
          ) : isSpecimenView ? (
            <Newspaper key="specimen" edition={SPECIMEN_EDITION} isSpecimen />
          ) : (
            <BlankFrontPage onShowSpecimen={handleShowSpecimen} />
          )}

          {!busy && displayedEdition && (
            <StreetTalk day={displayedEdition.day} reactions={displayedEdition.reactions} />
          )}
          {!busy && !displayedEdition && isSpecimenView && (
            <StreetTalk day={SPECIMEN_EDITION.day} reactions={SPECIMEN_EDITION.reactions} />
          )}
        </section>

        <Archive
          editions={state.editions}
          viewingDay={displayedEdition?.day ?? null}
          onView={handleViewDay}
        />
      </main>

      <Footer state={state} engineId={engineId} onNewTown={handleNewTown} />

      <div className={`toast${toast ? ' is-visible' : ''}`} role="status" aria-live="polite">
        {toast}
      </div>
    </div>
  );
}
