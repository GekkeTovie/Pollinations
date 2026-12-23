import { useEffect, useState } from 'react';
import Greenhouse, { type Notice, type UsageInfo } from './components/Greenhouse';
import Header from './components/Header';
import Landing from './components/Landing';
import { PollinationsError, TEXT_MODEL } from './engine/api';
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
import {
  askQuill,
  defaultCompleter,
  friendlyError,
  harvestQuestions,
} from './engine/quill';
import type { SeedTopic } from './engine/seeds';
import {
  addLearnerCard,
  addQuillCard,
  canHarvest,
  clearSession,
  loadPressings,
  loadSession,
  markAha,
  plantTakeaway,
  recordTrialUse,
  savePressing,
  saveSession,
  setHarvest,
  startSession,
  topicFromCustom,
  topicFromHomework,
  topicFromSeed,
  trialTurnsLeft,
  type AskAction,
  type GardenSession,
  type Pressing,
} from './engine/session';

interface AppProps {
  initialAuth: AuthSession | null;
  signInOutcome: SignInOutcome | null;
}

export default function App({ initialAuth, signInOutcome }: AppProps) {
  const [auth, setAuth] = useState<AuthSession | null>(initialAuth ?? getAuth());
  const [garden, setGarden] = useState<GardenSession | null>(() => loadSession());
  const [pressings, setPressings] = useState<Pressing[]>(() => loadPressings());
  const [slip, setSlip] = useState(() => loadDraft() ?? '');
  const [busy, setBusy] = useState<AskAction | 'harvest' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(() =>
    signInOutcome?.error ? { kind: 'error', text: signInOutcome.error } : null,
  );
  const [usage, setUsage] = useState<UsageInfo | null>(null);

  const token = auth?.token ?? null;
  const signedIn = Boolean(auth);

  useEffect(() => {
    if (slip) saveDraft(slip);
    else clearDraft();
  }, [slip]);

  function commit(next: GardenSession) {
    setGarden(next);
    saveSession(next);
  }

  async function handleSignIn() {
    setNotice(null);
    try {
      await beginSignIn();
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Could not start sign-in. Try again.',
      });
    }
  }

  function handleSignOut() {
    clearAuth();
    setAuth(null);
    setNotice({ kind: 'info', text: 'Signed out. Your garden is still here in this browser.' });
  }

  function canSpendTurn(current: GardenSession): boolean {
    if (signedIn) return true;
    if (trialTurnsLeft(current, false) > 0) return true;
    setNotice({
      kind: 'error',
      text: 'You have used both free trial turns. Sign in with Pollinations to keep growing; your garden is saved right here.',
      needsSignIn: true,
    });
    return false;
  }

  function handleApiError(error: unknown) {
    if (error instanceof PollinationsError && (error.code === 'unauthorized' || error.code === 'needs_key')) {
      if (auth) {
        clearAuth();
        setAuth(null);
      }
    }
    const friendly = friendlyError(error);
    setNotice({ kind: 'error', text: friendly.message, needsSignIn: friendly.needsSignIn });
  }

  async function runQuill(base: GardenSession, action: AskAction) {
    if (!canSpendTurn(base)) return;
    setBusy(action);
    setNotice(null);
    try {
      const asked = await askQuill({
        session: base,
        action,
        complete: defaultCompleter(token),
      });
      let next = addQuillCard(base, asked.question, action, asked.source);
      if (!signedIn) next = recordTrialUse(next);
      commit(next);
      if (asked.source === 'fallback') {
        setNotice({
          kind: 'info',
          text: 'Quill sent a safe question this time, so the lesson can keep moving.',
        });
      }
    } catch (error) {
      handleApiError(error);
    } finally {
      setBusy(null);
    }
  }

  function handleSend() {
    if (!garden || busy) return;
    const text = slip.trim();
    if (!text) return;
    const next = addLearnerCard(garden, text);
    commit(next);
    setSlip('');
    void runQuill(next, 'answer');
  }

  function handleStuck() {
    if (!garden || busy) return;
    void runQuill(garden, 'stuck');
  }

  function handleNudge() {
    if (!garden || busy) return;
    void runQuill(garden, 'nudge');
  }

  async function handleHarvest() {
    if (!garden || busy) return;
    if (!canHarvest(garden)) return;
    if (!canSpendTurn(garden)) return;
    const base = garden;
    setBusy('harvest');
    setNotice(null);
    try {
      const result = await harvestQuestions({ session: base, token });
      let next = setHarvest(base, result.questions, result.source);
      if (!signedIn && result.source === 'model') next = recordTrialUse(next);
      commit(next);
      setUsage({ ...result.usage, model: TEXT_MODEL });
      if (result.source === 'fallback') {
        setNotice({
          kind: 'info',
          text: 'Quill sent the safe harvest questions this time. Your takeaway still counts.',
        });
      }
    } catch (error) {
      handleApiError(error);
    } finally {
      setBusy(null);
    }
  }

  function handleToggleAha(cardId: string) {
    if (!garden) return;
    commit(markAha(garden, cardId));
  }

  function handlePlant(takeaway: string) {
    if (!garden) return;
    const { session: next, pressing } = plantTakeaway(garden, takeaway);
    if (!pressing) return;
    savePressing(pressing);
    setPressings(loadPressings());
    commit(next);
  }

  function handleNewSeed() {
    clearSession();
    clearDraft();
    setGarden(null);
    setSlip('');
    setNotice(null);
    setUsage(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function sowTopic(kind: 'seed' | 'custom' | 'homework', seed?: SeedTopic, title = '', text = '') {
    let started: GardenSession | null = null;
    if (kind === 'seed' && seed) {
      started = startSession(topicFromSeed(seed));
    } else if (kind === 'custom') {
      const topic = topicFromCustom(title);
      if (topic) started = startSession(topic);
    } else {
      const topic = topicFromHomework(title, text);
      if (topic) started = startSession(topic);
    }
    if (!started) return;
    commit(started);
    setNotice(null);
    setUsage(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="app" id="top">
      <div className="dusk-glow" aria-hidden="true" />
      <div className="leaf-overlay" aria-hidden="true" />
      <Header auth={auth} onSignIn={handleSignIn} onSignOut={handleSignOut} />

      <main className="site-main">
        {garden ? (
          <Greenhouse
            session={garden}
            signedIn={signedIn}
            busy={busy}
            notice={notice}
            usage={usage}
            slip={slip}
            onSlipChange={setSlip}
            onSend={handleSend}
            onStuck={handleStuck}
            onNudge={handleNudge}
            onHarvest={handleHarvest}
            onToggleAha={handleToggleAha}
            onPlant={handlePlant}
            onSignIn={handleSignIn}
            onNewSeed={handleNewSeed}
          />
        ) : (
          <>
            {notice ? (
              <div className={`notice notice-${notice.kind} notice-top`} role={notice.kind === 'error' ? 'alert' : 'status'}>
                <p>{notice.text}</p>
                {notice.needsSignIn ? (
                  <button type="button" className="btn btn-secondary btn-small" onClick={handleSignIn}>
                    Sign in with Pollinations
                  </button>
                ) : null}
              </div>
            ) : null}
            <Landing
              pressings={pressings}
              onSowSeed={(seed) => sowTopic('seed', seed)}
              onSowCustom={(title) => sowTopic('custom', undefined, title)}
              onSowHomework={(title, text) => sowTopic('homework', undefined, title, text)}
            />
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <p className="footer-title">The Question Garden</p>
            <p className="footer-line">
              A tutor that only asks. Built for{' '}
              <a href="https://github.com/pollinations/pollinations/issues/23941" target="_blank" rel="noreferrer">
                Pollinations quest #23941
              </a>
              .
            </p>
            <p className="footer-line">
              Source on{' '}
              <a href="https://github.com/GekkeTovie/the-question-garden" target="_blank" rel="noreferrer">
                GitHub
              </a>{' '}
              &middot; MIT licence &middot; made by GekkeTovie.
            </p>
          </div>
          <div className="footer-col">
            <p className="footer-heading">How it runs</p>
            <p className="footer-line">
              Static browser app; Pollinations is the only backend. Text: <code>openai/gpt-5.4-nano</code>,
              a Quest-credit model, via <code>gen.pollinations.ai/v1/chat/completions</code>. Sign-in:
              Pollinations Pay (OAuth code + PKCE, scope <code>profile usage</code>). The token stays in
              this tab&rsquo;s session storage and goes only to Pollinations.
            </p>
          </div>
          <div className="footer-col">
            <p className="footer-heading">Open for the community</p>
            <p className="footer-line">
              Quill&rsquo;s full persona prompt and a ladder of seed questions are free to reuse:{' '}
              <a
                href="https://github.com/GekkeTovie/the-question-garden/blob/main/community/quill-persona.md"
                target="_blank"
                rel="noreferrer"
              >
                quill-persona.md
              </a>{' '}
              &middot;{' '}
              <a
                href="https://github.com/GekkeTovie/the-question-garden/blob/main/community/question-ladder.md"
                target="_blank"
                rel="noreferrer"
              >
                question-ladder.md
              </a>
              .
            </p>
            <p className="footer-line footer-fine">
              Prices checked 23 December 2026: $0.15 per million prompt tokens, $0.9375 per million
              completion tokens. One reply costs a fraction of a cent (about $0.0001 to $0.0003).
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
