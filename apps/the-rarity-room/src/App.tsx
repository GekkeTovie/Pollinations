import { useCallback, useEffect, useMemo, useState } from 'react';
import { PollinationsError, chatJson } from './engine/api';
import { dateKeyUtc, deck, formatDateKey, pickSitting, shortDateKey } from './engine/deck';
import {
  MAX_TOTAL,
  QUESTIONS_PER_SITTING,
  buildMarkMessages,
  buildPanelMessages,
  judgePanel,
  parseMark,
  parsePanel,
  screenAnswer,
} from './engine/game';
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
import { shareGrid } from './engine/share';
import {
  browserStore,
  clearSitting,
  loadArchive,
  loadPanel,
  loadSitting,
  saveArchiveEntry,
  savePanel,
  saveSitting,
} from './engine/storage';
import type { AnswerRecord, ArchiveEntry, SittingState } from './engine/types';
import { SPECIMEN, SPECIMEN_DATE_KEY, SPECIMEN_DATE_LABEL, buildSpecimenRecords } from './data/specimen';
import { ArchiveList } from './components/Archive';
import { FinalCard } from './components/FinalCard';
import { CardCorners, Emblem, SealMark, Sash } from './components/Ornament';
import { Sitting } from './components/Sitting';

type View = 'room' | 'sitting' | 'specimen' | 'final' | 'specimenFinal';

function freshSitting(dateKey: string, sittingId: string): SittingState {
  return { dateKey, sittingId, step: 0, records: [], startedAt: Date.now() };
}

const CAST = [
  {
    kind: 'host' as const,
    name: 'Madame Odile',
    role: 'Host and keeper of the sash',
    blurb:
      'Sixty-one, widowed twice, never explains a joke. She sets the five questions at midnight, marks each card with a red pen and rings the little brass bell when an answer is rare enough.',
  },
  {
    kind: 'butterfly' as const,
    name: 'The Butterfly Collector',
    role: 'Member since 1889',
    blurb:
      'Pins every answer she has never heard before in a glass case. Ordinary answers make her yawn; a pressed violet in a pocket makes her sit up straight.',
  },
  {
    kind: 'clock' as const,
    name: 'The Clockmaker',
    role: 'Timekeeper of the room',
    blurb:
      'Times every answer on a pocket watch he rebuilt from a lighthouse clock. He awards no points, but he will tell you exactly how long your hesitation lasted.',
  },
  {
    kind: 'pirate' as const,
    name: 'The Retired Pirate',
    role: 'Member, self-appointed',
    blurb:
      'Has seen everything, been everywhere and disagrees with most of it. He once answered "the sea" to every question for a month and claims it was a rare night.',
  },
];

export default function App({ signInOutcome }: { signInOutcome: SignInOutcome | null }) {
  const store = useMemo(() => browserStore(), []);
  const [dateKey] = useState(() => dateKeyUtc(new Date()));
  const picked = useMemo(() => pickSitting(deck, dateKey), [dateKey]);
  const sittingDef = picked.sitting;

  const [initialDraft] = useState<SittingState | null>(() => {
    const draft = loadSitting(store, dateKey);
    return draft && draft.sittingId === sittingDef.id ? draft : null;
  });

  const [auth, setAuth] = useState<AuthSession | null>(() => getAuth());
  const [notice, setNotice] = useState<string | null>(signInOutcome?.error ?? null);
  const [welcome, setWelcome] = useState<boolean>(Boolean(signInOutcome?.auth));
  const [view, setView] = useState<View>(() => (initialDraft && initialDraft.records.length > 0 ? 'sitting' : 'room'));
  const [sitting, setSitting] = useState<SittingState>(() => {
    if (!initialDraft) return freshSitting(dateKey, sittingDef.id);
    const records = initialDraft.records.slice(0, QUESTIONS_PER_SITTING);
    return {
      ...initialDraft,
      records,
      step: records.length >= QUESTIONS_PER_SITTING ? QUESTIONS_PER_SITTING - 1 : records.length,
    };
  });

  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState<null | 'marking' | 'panel'>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const [archive, setArchive] = useState<ArchiveEntry[]>(() => loadArchive(store));
  const [finalRecords, setFinalRecords] = useState<AnswerRecord[] | null>(null);
  const [copied, setCopied] = useState(false);

  const [specimenRecords] = useState<AnswerRecord[]>(() => buildSpecimenRecords());
  const [specimenStep, setSpecimenStep] = useState(0);
  const [specimenRevealed, setSpecimenRevealed] = useState(false);

  // Restore an unsent answer for the current card after a reload or a sign-in round trip.
  useEffect(() => {
    if (initialDraft && initialDraft.records.length > 0 && initialDraft.records.length < QUESTIONS_PER_SITTING) {
      const saved = loadDraft();
      if (saved) setAnswer(saved);
    }
    // Only on first mount; later changes are driven by the player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [view, sitting.step, specimenStep]);

  const handleSignIn = useCallback(() => {
    setNotice(null);
    beginSignIn().catch((caught: unknown) => {
      setNotice(caught instanceof Error ? caught.message : 'Could not start sign-in. Try again.');
    });
  }, []);

  const handleSignOut = () => {
    clearAuth();
    setAuth(null);
    setWelcome(false);
    setNotice('Signed out. Your finished cards stay saved in this browser.');
  };

  const startSitting = () => {
    setNotice(null);
    const session = getAuth();
    if (!session) {
      saveDraft(answer);
      handleSignIn();
      return;
    }
    setAuth(session);
    setWelcome(false);
    setError(null);
    setLocalError(null);
    setNeedsSignIn(false);
    setView('sitting');
  };

  const beginAgain = () => {
    clearSitting(store, dateKey);
    setSitting(freshSitting(dateKey, sittingDef.id));
    setAnswer('');
    clearDraft();
    setError(null);
    setLocalError(null);
    setNeedsSignIn(false);
    setView('room');
  };

  const handleSubmit = async () => {
    if (busy || sitting.records.length > sitting.step) return;
    const trimmed = answer.trim();
    const refusal = screenAnswer(trimmed);
    if (refusal) {
      setLocalError(refusal);
      return;
    }
    setLocalError(null);
    setError(null);
    setNeedsSignIn(false);

    const session = getAuth();
    if (!session) {
      clearAuth();
      setAuth(null);
      saveDraft(answer);
      setNeedsSignIn(true);
      setError('Sign in with Pollinations to hand in your card. Use the button below; your answer is kept for this tab.');
      return;
    }
    setAuth(session);

    const question = sittingDef.questions[sitting.step];
    setBusy('marking');
    let markerAttempts = 0;
    try {
      const markRes = await chatJson({
        token: session.token,
        messages: buildMarkMessages(question.prompt, question.markingNotes, trimmed),
        maxTokens: 320,
        temperature: 0.2,
        validate: parseMark,
        timeoutMs: 60_000,
        onAttempt: () => {
          markerAttempts += 1;
        },
      });
      const mark = markRes.data;

      let panel = loadPanel(store, dateKey, question.id);
      const panelCached = panel !== null;
      let panelPrompt = 0;
      let panelCompletion = 0;
      if (mark.validity !== false && !panel) {
        setBusy('panel');
        const panelRes = await chatJson({
          token: session.token,
          messages: buildPanelMessages(question.prompt),
          maxTokens: 900,
          temperature: 0.8,
          validate: parsePanel,
          timeoutMs: 60_000,
        });
        panel = panelRes.data;
        savePanel(store, dateKey, question.id, panel);
        panelPrompt = panelRes.usage.promptTokens;
        panelCompletion = panelRes.usage.completionTokens;
      }

      const panelAnswers: string[] = panel ?? [];
      const judged = judgePanel(trimmed, panelAnswers, mark.validity);
      const record: AnswerRecord = {
        questionId: question.id,
        prompt: question.prompt,
        answer: trimmed,
        validity: mark.validity,
        reason: mark.reason,
        remark: mark.remark,
        panel: panelAnswers,
        dots: judged.dots,
        share: judged.share,
        points: judged.points,
        tier: judged.tier,
        usage: {
          markerAttempts,
          validityPrompt: markRes.usage.promptTokens,
          validityCompletion: markRes.usage.completionTokens,
          panelPrompt,
          panelCompletion,
          panelCached,
        },
      };
      const next: SittingState = { ...sitting, records: [...sitting.records, record] };
      setSitting(next);
      saveSitting(store, next);
      setAnswer('');
      clearDraft();
    } catch (caught) {
      if (caught instanceof PollinationsError) {
        if (caught.code === 'unauthorized') {
          clearAuth();
          setAuth(null);
          saveDraft(answer);
          setNeedsSignIn(true);
          setError('Your Pollinations session has ended. Sign in again to hand in this card; your earlier cards are saved.');
        } else if (caught.code === 'bad_output') {
          setError('Madame Odile could not read the reply from the model. Your answer is still here; try this card again.');
        } else {
          setError(caught.message || 'Something went wrong. Your answer is still here; try this card again.');
        }
      } else {
        setError('Something went wrong. Your answer is still here; try this card again.');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleNext = () => {
    if (sitting.step >= QUESTIONS_PER_SITTING - 1) {
      const records = sitting.records;
      if (records.length < QUESTIONS_PER_SITTING) return;
      const grid = shareGrid(dateKey, records, false);
      const entry: ArchiveEntry = {
        dateKey,
        sittingId: sittingDef.id,
        title: sittingDef.title,
        total: records.reduce((sum, record) => sum + record.points, 0),
        maxTotal: MAX_TOTAL,
        tiers: records.map((record) => record.tier),
        grid,
        completedAt: Date.now(),
      };
      setArchive(saveArchiveEntry(store, entry));
      clearSitting(store, dateKey);
      clearDraft();
      setFinalRecords(records);
      setSitting(freshSitting(dateKey, sittingDef.id));
      setAnswer('');
      setError(null);
      setLocalError(null);
      setNeedsSignIn(false);
      setCopied(false);
      setView('final');
      return;
    }
    const next: SittingState = { ...sitting, step: sitting.step + 1 };
    setSitting(next);
    saveSitting(store, next);
    setAnswer('');
    setError(null);
    setLocalError(null);
    setNeedsSignIn(false);
  };

  const startSpecimen = () => {
    setSpecimenStep(0);
    setSpecimenRevealed(false);
    setCopied(false);
    setView('specimen');
  };

  const specimenNext = () => {
    if (specimenStep >= SPECIMEN.length - 1) {
      setSpecimenRevealed(false);
      setSpecimenStep(0);
      setCopied(false);
      setView('specimenFinal');
      return;
    }
    setSpecimenStep(specimenStep + 1);
    setSpecimenRevealed(false);
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setNotice('Could not copy automatically. Select the share card text and copy it by hand.');
    }
  };

  const revealed: AnswerRecord | null = sitting.records.length > sitting.step ? sitting.records[sitting.step] ?? null : null;
  const draftCount = sitting.records.length;
  const signedIn = Boolean(auth);

  const liveRibbon = sittingDef.questions.map((_question, index) => {
    if (index < sitting.step) return sitting.records[index] ?? null;
    if (index === sitting.step && revealed) return revealed;
    return null;
  });
  const specimenRibbon = SPECIMEN.map((_item, index) => (index < specimenStep || (index === specimenStep && specimenRevealed) ? specimenRecords[index] : null));

  const liveGrid = finalRecords ? shareGrid(dateKey, finalRecords, false) : '';
  const specimenGrid = shareGrid(SPECIMEN_DATE_KEY, specimenRecords, true);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to the room
      </a>
      <header className="site-header">
        <button type="button" className="brand" onClick={() => setView('room')} aria-label="The Rarity Room, back to the room">
          <SealMark size={42} />
          <span className="brand-text">
            <span className="brand-name">The Rarity Room</span>
            <span className="brand-sub">Midnight trivia · est. 1887</span>
          </span>
        </button>
        <div className="header-right">
          <span className="header-date" title="Every player gets the same sitting on the same UTC day">
            {shortDateKey(dateKey)} · Sitting No. {picked.number}
          </span>
          {auth ? (
            <span className="who">
              <span className="who-name">{auth.user?.name ?? auth.user?.username ?? 'Guest of the room'}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={handleSignOut}>
                Sign out
              </button>
            </span>
          ) : (
            <button type="button" className="btn btn-gold btn-small" onClick={handleSignIn}>
              Sign in with Pollinations
            </button>
          )}
        </div>
      </header>

      <main id="main" className="site-main">
        {notice ? (
          <div className="banner banner-notice" role="alert">
            <p>{notice}</p>
            <button type="button" className="banner-close" onClick={() => setNotice(null)} aria-label="Dismiss notice">
              ×
            </button>
          </div>
        ) : null}
        {welcome && auth ? (
          <div className="banner banner-welcome" role="status">
            <p>
              Welcome to the room, {auth.user?.name ?? auth.user?.username ?? 'guest'}. Tonight&rsquo;s sitting is ready when you are.
            </p>
            <button type="button" className="banner-close" onClick={() => setWelcome(false)} aria-label="Dismiss welcome">
              ×
            </button>
          </div>
        ) : null}

        {view === 'room' ? (
          <>
            <section className="hero" aria-labelledby="hero-title">
              <div className="hero-copy">
                <p className="hero-kicker">A nightly parlour of the improbable · Pollinations quest #23934</p>
                <h1 id="hero-title" className="hero-title">
                  Five open questions.
                  <em>The rarest right answer takes the sash.</em>
                </h1>
                <p className="hero-lede">
                  Every midnight, Madame Odile sets the same five questions for everyone in the room. Answer in plain
                  words. A crowd of 24 ordinary people answers too, in secret. The fewer of them who thought of your
                  answer, the more it is worth.
                </p>
                <div className="hero-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-large"
                    onClick={draftCount > 0 && signedIn ? () => setView('sitting') : startSitting}
                  >
                    {draftCount > 0 && draftCount < QUESTIONS_PER_SITTING
                      ? `Continue tonight's sitting · ${draftCount} of ${QUESTIONS_PER_SITTING} done`
                      : draftCount >= QUESTIONS_PER_SITTING
                        ? "Finish tonight's sitting"
                        : signedIn
                          ? "Take a seat at tonight's table"
                          : 'Take a seat — sign in with Pollinations'}
                  </button>
                  <button type="button" className="btn btn-outline-ivory" onClick={startSpecimen}>
                    See the specimen sitting
                  </button>
                </div>
                {draftCount > 0 ? (
                  <p className="hero-draft">
                    Your night is saved in this browser.{' '}
                    <button type="button" className="link-button" onClick={beginAgain}>
                      Begin again
                    </button>
                  </p>
                ) : (
                  <p className="hero-fine">
                    Free to look around and try the specimen. A live night is paid from your own Pollinations balance; the
                    default model runs on Quest credit.
                  </p>
                )}
                <ul className="hero-facts">
                  <li>
                    <strong>5</strong> open questions
                  </li>
                  <li>
                    <strong>500</strong> points on the table
                  </li>
                  <li>
                    <strong>24</strong> ordinary panellists
                  </li>
                </ul>
              </div>

              <aside className="card ivory-card tonights-card" aria-labelledby="tonights-title">
                <CardCorners />
                <p className="eyebrow">Tonight&rsquo;s sitting · No. {picked.number} of {deck.sittings.length}</p>
                <h2 id="tonights-title" className="tonights-title">
                  {sittingDef.title}
                </h2>
                <p className="tonights-theme">{sittingDef.theme}</p>
                <div className="sealed-row" aria-hidden="true">
                  {sittingDef.questions.map((question, index) => {
                    const record = liveRibbon[index];
                    return (
                      <span key={question.id} className={`sealed-seal ${record ? 'sealed-done' : draftCount > 0 || index === 0 ? 'sealed-next' : ''}`}>
                        {record ? `+${record.points}` : index + 1}
                      </span>
                    );
                  })}
                </div>
                <p className="tonights-note">
                  Same five questions for everyone on {formatDateKey(dateKey)} (UTC). The deck has {deck.sittings.length}{' '}
                  nights and turns over at midnight UTC.
                </p>
                <div className="tonights-signin">
                  {signedIn ? (
                    <p className="tonights-status">
                      <span className="status-dot status-on" aria-hidden="true" /> Signed in as{' '}
                      {auth?.user?.name ?? auth?.user?.username ?? 'guest'}.
                    </p>
                  ) : (
                    <p className="tonights-status">
                      <span className="status-dot status-off" aria-hidden="true" /> Not signed in yet. Sign in to play
                      tonight; the specimen below needs no account.
                    </p>
                  )}
                </div>
                <div className="tonights-price">
                  <p>
                    <strong>What a night costs:</strong> two small text calls per card with <code>openai/gpt-5.4-nano</code>,
                    about $0.0005 for a whole night at list prices (checked 23 December 2026). Billed to you, not to us.
                  </p>
                </div>
              </aside>
            </section>

            <section className="how-section" aria-labelledby="how-title">
              <div className="section-head">
                <p className="eyebrow">How a midnight works</p>
                <h2 id="how-title">Three candles, then the sash</h2>
              </div>
              <ol className="how-grid">
                <li className="how-step">
                  <span className="how-number" aria-hidden="true">
                    1
                  </span>
                  <h3>Answer in plain words</h3>
                  <p>
                    Five open questions, one card at a time. No multiple choice and no list to pick from. Madame Odile marks
                    each card against her notes: correct, half right or not valid.
                  </p>
                </li>
                <li className="how-step">
                  <span className="how-number" aria-hidden="true">
                    2
                  </span>
                  <h3>The panel of 24 votes</h3>
                  <p>
                    For every valid answer, a crowd panel of 24 ordinary people answers the same question. You see all 24
                    dots: gold where they said the same as you, half gold for a partial match, hollow for a different idea.
                  </p>
                </li>
                <li className="how-step">
                  <span className="how-number" aria-hidden="true">
                    3
                  </span>
                  <h3>The rarer, the richer</h3>
                  <p>
                    Points are <code>100 × (1 − share of the panel that matched)</code>, with 10 for any valid answer. The
                    rarest right answer takes the sash. Five cards, 500 points, one share card to copy.
                  </p>
                </li>
              </ol>
            </section>

            <section className="specimen-band" aria-labelledby="specimen-title">
              <div className="specimen-band-copy">
                <p className="eyebrow">No account? No problem</p>
                <h2 id="specimen-title">Read the specimen sitting first</h2>
                <p>
                  A complete five-card night, written in advance by the author. It shows the marking, the 24 dots, the
                  rarer-is-richer scoring and the ledger at the end. It makes no model calls, costs nothing and is never
                  saved.
                </p>
              </div>
              <div className="specimen-band-art" aria-hidden="true">
                <Sash size={92} />
                <span className="specimen-band-score">292 / 500</span>
              </div>
              <button type="button" className="btn btn-gold btn-large" onClick={startSpecimen}>
                Open the specimen sitting
              </button>
            </section>

            <section className="cast-section" aria-labelledby="cast-title">
              <div className="section-head">
                <p className="eyebrow">The society</p>
                <h2 id="cast-title">Who keeps the Rarity Room</h2>
              </div>
              <div className="cast-grid">
                {CAST.map((member) => (
                  <article key={member.name} className="cast-card">
                    <Emblem kind={member.kind} />
                    <div>
                      <h3>{member.name}</h3>
                      <p className="cast-role">{member.role}</p>
                      <p className="cast-blurb">{member.blurb}</p>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {archive.length > 0 ? (
              <section className="archive-section" aria-labelledby="earlier-title">
                <div className="section-head">
                  <p className="eyebrow">Kept in this browser only</p>
                  <h2 id="earlier-title">Earlier nights</h2>
                </div>
                <div className="card ivory-card archive-card">
                  <CardCorners />
                  <ArchiveList entries={archive} limit={6} />
                  <p className="archive-note">Your last {archive.length >= 30 ? 30 : archive.length} nights are remembered on this device.</p>
                </div>
              </section>
            ) : null}

            <section className="community-band" aria-labelledby="community-title">
              <div>
                <p className="eyebrow">Open for the community</p>
                <h2 id="community-title">Take the deck to your own table</h2>
                <p>
                  The whole question deck and the marking guide live in the repository under an open licence. Copy the
                  deck, add your own midnight, translate it, or run your own parlour. Pull requests are welcome.
                </p>
              </div>
              <ul className="community-links">
                <li>
                  <a href="https://github.com/GekkeTovie/the-rarity-room/blob/main/community/question-deck.json" target="_blank" rel="noreferrer">
                    community/question-deck.json
                  </a>
                  <span>30 nights, 150 open questions with marking notes (CC BY 4.0)</span>
                </li>
                <li>
                  <a href="https://github.com/GekkeTovie/the-rarity-room/blob/main/community/marking-guide.md" target="_blank" rel="noreferrer">
                    community/marking-guide.md
                  </a>
                  <span>The prompts, the matching rules and the scoring formula</span>
                </li>
                <li>
                  <a href="https://github.com/GekkeTovie/the-rarity-room" target="_blank" rel="noreferrer">
                    github.com/GekkeTovie/the-rarity-room
                  </a>
                  <span>Source code, MIT licence</span>
                </li>
              </ul>
            </section>
          </>
        ) : null}

        {view === 'sitting' ? (
          <Sitting
            specimen={false}
            kicker={`Tonight's sitting · No. ${picked.number}`}
            title={sittingDef.title}
            theme={sittingDef.theme}
            questions={sittingDef.questions}
            step={sitting.step}
            revealed={revealed}
            ribbon={liveRibbon}
            busy={busy}
            error={error}
            needsSignIn={needsSignIn}
            localError={localError}
            answer={answer}
            onAnswerChange={(value) => {
              setAnswer(value);
              if (localError) setLocalError(null);
            }}
            onSubmit={() => {
              void handleSubmit();
            }}
            onNext={handleNext}
            nextLabel={sitting.step >= QUESTIONS_PER_SITTING - 1 ? 'Finish the night' : 'Next card'}
            onExit={() => setView('room')}
            onSignIn={handleSignIn}
            onReveal={() => undefined}
          />
        ) : null}

        {view === 'specimen' ? (
          <Sitting
            specimen
            kicker="Specimen sitting · written in advance"
            title="The Specimen Sitting"
            theme={SPECIMEN_DATE_LABEL}
            questions={SPECIMEN.map((item) => ({ id: item.questionId, prompt: item.prompt }))}
            step={specimenStep}
            revealed={specimenRevealed ? specimenRecords[specimenStep] : null}
            ribbon={specimenRibbon}
            busy={null}
            error={null}
            needsSignIn={false}
            localError={null}
            answer=""
            onAnswerChange={() => undefined}
            onSubmit={() => undefined}
            onNext={specimenNext}
            nextLabel={specimenStep >= SPECIMEN.length - 1 ? 'Finish the specimen' : 'Next card'}
            onExit={() => setView('room')}
            onSignIn={handleSignIn}
            specimenAnswer={SPECIMEN[specimenStep].answer}
            onReveal={() => setSpecimenRevealed(true)}
          />
        ) : null}

        {view === 'final' && finalRecords ? (
          <FinalCard
            records={finalRecords}
            dateLabel={formatDateKey(dateKey)}
            title={`${sittingDef.title} · No. ${picked.number}`}
            specimen={false}
            grid={liveGrid}
            copied={copied}
            onCopy={() => {
              void handleCopy(liveGrid);
            }}
            onBack={() => setView('room')}
            onSpecimen={startSpecimen}
            archive={archive}
          />
        ) : null}

        {view === 'specimenFinal' ? (
          <FinalCard
            records={specimenRecords}
            dateLabel={SPECIMEN_DATE_LABEL}
            title="The Specimen Sitting"
            specimen
            grid={specimenGrid}
            copied={copied}
            onCopy={() => {
              void handleCopy(specimenGrid);
            }}
            onBack={() => setView('room')}
            archive={[]}
          />
        ) : null}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <SealMark size={34} />
            <div>
              <p className="footer-name">The Rarity Room</p>
              <p className="footer-line">Five open questions a night. The rarest right answer takes the sash.</p>
            </div>
          </div>
          <p className="footer-links">
            <a href="https://github.com/GekkeTovie/the-rarity-room" target="_blank" rel="noreferrer">
              Source
            </a>
            <span aria-hidden="true">·</span>
            <a href="https://github.com/pollinations/pollinations/issues/23934" target="_blank" rel="noreferrer">
              Quest #23934
            </a>
            <span aria-hidden="true">·</span>
            <a href="https://pollinations.ai" target="_blank" rel="noreferrer">
              Built on Pollinations
            </a>
            <span aria-hidden="true">·</span>
            <span>MIT · GekkeTovie</span>
          </p>
          <p className="footer-note">
            Pollinations is the only backend: sign-in and payment through Pollinations Pay, answers and the crowd panel
            through <code>openai/gpt-5.4-nano</code>. No server, no database, no tracking. Your token lives in this tab
            only.
          </p>
        </div>
      </footer>
    </div>
  );
}
