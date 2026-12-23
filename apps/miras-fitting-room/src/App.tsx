import { useCallback, useMemo, useRef, useState } from 'react';
import { PollinationsError, chatJson, editImage } from './engine/api';
import {
  FITS,
  GARMENTS,
  MAX_NOTES_LENGTH,
  buildCounterNote,
  buildTryOnPrompt,
  buildVerdictMessages,
  fallbackVerdict,
  screenNotes,
  validateVerdict,
  type MiraVerdict,
} from './engine/prompts';
import { makeThumbnail, preparePhoto, readFileAsDataUrl } from './engine/images';
import {
  addToHistory,
  clearHistory,
  loadHistory,
  saveHistory,
  type FittingRecord,
} from './engine/history';
import { beginSignIn, clearAuth, getAuth, type AuthSession, type SignInOutcome } from './engine/oauth';
import CompareSlider from './components/CompareSlider';
import HistoryRail from './components/HistoryRail';
import Sections, { QUEST, REPO } from './components/Sections';
import UploadCard, { type PickedImage } from './components/UploadCard';
import VerdictCard from './components/VerdictCard';
import { ButtonMark, CatSeal, HangerMark, ScissorsMark } from './components/Marks';

interface Props {
  signInOutcome: SignInOutcome | null;
  signInPending: boolean;
}

interface FittingResult {
  imageUrl: string | null;
  beforeUrl: string;
  verdict: MiraVerdict;
  trial: boolean;
  recordId: string | null;
  fromRail: boolean;
}

type Busy = 'idle' | 'edit' | 'verdict';

const CHECKLIST = [
  ['Shoulders', 'Does the seam sit on your shoulder bone, not below it?'],
  ['Waist', 'Can you pinch a thumb\u2019s width, or does it pull?'],
  ['Hem', 'Where does it land, and does that suit your shoes?'],
  ['Sleeves', 'Wrist bone, or half a hand past it?'],
  ['Drape', 'Does the fabric fall clean, or cling and bunch?'],
] as const;

function garmentLabel(id: string): string {
  return GARMENTS.find((g) => g.id === id)?.label ?? GARMENTS[0].label;
}

function fitLabel(id: string): string {
  return FITS.find((f) => f.id === id)?.label ?? 'True';
}

function errorMessage(error: unknown): string {
  if (error instanceof PollinationsError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong in the fitting room. Try again.';
}

export default function App({ signInOutcome, signInPending }: Props) {
  const [auth, setAuth] = useState<AuthSession | null>(() => getAuth());
  const [notice, setNotice] = useState<string | null>(
    signInOutcome?.error ?? (signInPending && getAuth() ? 'Signed in. Mira is ready to pin the hem.' : null),
  );
  const [garmentId, setGarmentId] = useState(GARMENTS[3].id);
  const [fitId, setFitId] = useState('true');
  const [notes, setNotes] = useState('');
  const [product, setProduct] = useState<PickedImage | null>(null);
  const [shopper, setShopper] = useState<PickedImage | null>(null);
  const [busy, setBusy] = useState<Busy>('idle');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FittingResult | null>(null);
  const [history, setHistory] = useState<FittingRecord[]>(() => loadHistory());
  const busyRef = useRef<Busy>('idle');

  const working = busy !== 'idle';
  const token = auth?.token ?? null;
  const signedInName = auth?.user?.name ?? auth?.user?.username ?? 'you';
  const tally = history.length;

  const notesScreen = useMemo(() => screenNotes(notes), [notes]);

  const setWork = useCallback((next: Busy) => {
    busyRef.current = next;
    setBusy(next);
  }, []);

  const handleSignIn = useCallback(async () => {
    setError(null);
    try {
      await beginSignIn();
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  const handleSignOut = useCallback(() => {
    clearAuth();
    setAuth(null);
    setNotice('Signed out. Your saved rail is still in this browser.');
  }, []);

  const pickPhoto = useCallback(
    async (kind: 'product' | 'shopper', file: File): Promise<string | null> => {
      try {
        const raw = await readFileAsDataUrl(file);
        const [prepared, thumb] = await Promise.all([preparePhoto(raw, 1024), makeThumbnail(raw, 260)]);
        const picked: PickedImage = {
          dataUrl: prepared,
          thumb,
          name: file.name.slice(0, 40) || (kind === 'product' ? 'garment photo' : 'your photo'),
        };
        if (kind === 'product') setProduct(picked);
        else setShopper(picked);
        setError(null);
        return null;
      } catch (err) {
        return errorMessage(err);
      }
    },
    [],
  );

  const recordFitting = useCallback(
    async (imageUrl: string, verdict: MiraVerdict) => {
      if (!shopper) return null;
      let afterThumb: string;
      try {
        afterThumb = await makeThumbnail(imageUrl, 260);
      } catch {
        afterThumb = shopper.thumb;
      }
      const record: FittingRecord = {
        id: `fit-${Date.now().toString(36)}`,
        at: new Date().toISOString(),
        garmentId,
        garmentLabel: garmentLabel(garmentId),
        fitId,
        fitLabel: fitLabel(fitId),
        verdict,
        beforeThumb: shopper.thumb,
        afterThumb,
      };
      setHistory((previous) => {
        const next = addToHistory(previous, record);
        saveHistory(next);
        return next;
      });
      return record.id;
    },
    [fitId, garmentId, shopper],
  );

  const handleTrialNote = useCallback(() => {
    if (busyRef.current !== 'idle') return;
    setError(null);
    const screen = screenNotes(notes);
    if (!screen.ok) {
      setError(screen.reason ?? 'That note cannot go to the model.');
      return;
    }
    // Local counter note: no AI call, no photo leaves the browser, no picture.
    setResult({
      imageUrl: null,
      beforeUrl: shopper?.thumb ?? product?.thumb ?? '',
      verdict: buildCounterNote(garmentId, fitId),
      trial: true,
      recordId: null,
      fromRail: false,
    });
  }, [fitId, garmentId, notes, product?.thumb, shopper?.thumb]);

  const handleTryOn = useCallback(async () => {
    if (busyRef.current !== 'idle') return;
    setError(null);
    const screen = screenNotes(notes);
    if (!screen.ok) {
      setError(screen.reason ?? 'That note cannot go to the model.');
      return;
    }
    if (!product || !shopper) {
      setError('Mira needs two photos: one of the garment and one of you. Add whichever is missing.');
      return;
    }
    const activeToken = getAuth()?.token ?? token;
    if (!activeToken) {
      setError('Sign in with Pollinations first. The try-on picture is made from your own balance, not ours.');
      return;
    }
    setWork('edit');
    try {
      const prompt = buildTryOnPrompt({ garmentId, fitId, notes });
      let imageUrl: string;
      try {
        const edited = await editImage(activeToken, { prompt, images: [shopper.dataUrl, product.dataUrl], size: '1024x1024' });
        imageUrl = edited.dataUrl;
      } catch (err) {
        if (err instanceof PollinationsError && err.code === 'unauthorized') {
          clearAuth();
          setAuth(null);
          setError('Your Pollinations session has ended. Sign in again and step back in.');
          return;
        }
        throw err;
      }
      setWork('verdict');
      let verdict: MiraVerdict;
      try {
        const { data } = await chatJson<MiraVerdict>({
          token: activeToken,
          messages: buildVerdictMessages({ garmentId, fitId, notes }),
          maxTokens: 420,
          temperature: 0.6,
          validate: validateVerdict,
        });
        verdict = data;
      } catch (err) {
        if (err instanceof PollinationsError && (err.code === 'bad_output' || err.code === 'rate_limited' || err.code === 'server')) {
          verdict = fallbackVerdict(garmentId, fitId);
        } else {
          throw err;
        }
      }
      const recordId = await recordFitting(imageUrl, verdict);
      setResult({ imageUrl, beforeUrl: shopper.thumb, verdict, trial: false, recordId, fromRail: false });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setWork('idle');
    }
  }, [fitId, garmentId, notes, product, recordFitting, setWork, shopper, token]);

  const handleSelectRecord = useCallback((record: FittingRecord) => {
    setError(null);
    setResult({
      imageUrl: record.trial ? null : record.afterThumb,
      beforeUrl: record.beforeThumb,
      verdict: record.verdict,
      trial: Boolean(record.trial),
      recordId: record.id,
      fromRail: true,
    });
  }, []);

  const handleClearRail = useCallback(() => {
    clearHistory();
    setHistory([]);
    setResult(null);
  }, []);

  const currentGarment = GARMENTS.find((g) => g.id === garmentId) ?? GARMENTS[0];
  const currentFit = FITS.find((f) => f.id === fitId) ?? FITS[1];

  return (
    <div className="site">
      <div className="tape-top" aria-hidden="true" />

      <header className="masthead">
        <div className="wrap masthead-inner">
          <a className="brand" href="#top" aria-label="Mira's Fitting Room, home">
            <ButtonMark className="brand-mark" />
            <span>
              <span className="brand-name">Mira&rsquo;s Fitting Room</span>
              <span className="brand-sub">Haberdashery &amp; honest second opinion</span>
            </span>
          </a>
          <div className="masthead-right">
            <CatSeal count={tally} />
            {auth ? (
              <span className="auth-chip is-in">
                <span className="auth-dot" aria-hidden="true" />
                Signed in as <strong>{signedInName}</strong>
                <button type="button" className="text-btn" onClick={handleSignOut}>
                  Sign out
                </button>
              </span>
            ) : (
              <button type="button" className="btn btn-small" onClick={() => void handleSignIn()}>
                Sign in with Pollinations
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="wrap hero-inner">
            <div className="hero-copy">
              <p className="eyebrow">Try it on before you buy</p>
              <h1>
                Don&rsquo;t guess in <em>their</em> fitting room.
              </h1>
              <p className="hero-lede">
                Bring the garment photo and a photo of yourself. Mira, our fitter, drapes the piece onto your photo, then
                tells you the truth, kindly: how it sits, what to watch, and whether to hand over your money.
              </p>
              <ul className="hero-points">
                <li>Photos stay in this browser until you press the button.</li>
                <li>Sign in and the try-on is paid from your own Pollinations balance.</li>
                <li>No sign-in? Read Mira&rsquo;s short trial note from the shop notebook.</li>
              </ul>
            </div>
            <div className="hero-card" aria-hidden="true">
              <ScissorsMark className="hero-scissors" />
              <p className="chalk">Measure twice.</p>
              <p className="chalk chalk-big">Try once.</p>
              <p className="chalk chalk-small">— Mira, over the curtain</p>
              <HangerMark className="hero-hanger" />
            </div>
          </div>
        </section>

        {notice ? (
          <div className="wrap notice-wrap">
            <p className="notice" role="status">
              {notice}
              <button type="button" className="text-btn" onClick={() => setNotice(null)} aria-label="Dismiss message">
                Dismiss
              </button>
            </p>
          </div>
        ) : null}

        <section className="fit-room wrap" aria-label="The fitting room">
          <div className="counter">
            <div className="panel-head">
              <p className="eyebrow">The counter</p>
              <h2>Two photos, three choices</h2>
            </div>

            <UploadCard
              step="1"
              title="The garment"
              hint="A clear product photo on a plain background works best."
              picked={product}
              onPick={(file) => pickPhoto('product', file)}
              onClear={() => setProduct(null)}
              disabled={working}
              testId="product"
            />
            <UploadCard
              step="2"
              title="You"
              hint="Stand facing the camera, arms a little away from your body. Grown-ups only."
              picked={shopper}
              onPick={(file) => pickPhoto('shopper', file)}
              onClear={() => setShopper(null)}
              disabled={working}
              testId="shopper"
            />

            <div className="choices">
              <div className="step-head">
                <span className="step-num">3</span>
                <div>
                  <h3>How should it fit?</h3>
                  <p className="hint">Pick the cut you are after. Mira works from this when she reads the picture.</p>
                </div>
              </div>

              <label className="field">
                <span className="field-label">Garment type</span>
                <div className="select-wrap">
                  <select
                    value={garmentId}
                    onChange={(event) => setGarmentId(event.target.value)}
                    disabled={working}
                    data-testid="garment-select"
                  >
                    {GARMENTS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="field-help">{currentGarment.note}</span>
              </label>

              <fieldset className="fit-set" disabled={working}>
                <legend className="field-label">Fit</legend>
                <div className="fit-options">
                  {FITS.map((fit) => (
                    <label key={fit.id} className={`fit-option${fitId === fit.id ? ' is-picked' : ''}`}>
                      <input
                        type="radio"
                        name="fit"
                        value={fit.id}
                        checked={fitId === fit.id}
                        onChange={() => setFitId(fit.id)}
                        data-testid={`fit-${fit.id}`}
                      />
                      <span className="fit-title">{fit.label}</span>
                      <span className="fit-blurb">{fit.blurb}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <label className="field">
                <span className="field-label">
                  A note for Mira <small>(optional)</small>
                </span>
                <input
                  type="text"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value.slice(0, MAX_NOTES_LENGTH))}
                  placeholder="Keep my glasses. Sleeves to the wrist."
                  disabled={working}
                  data-testid="notes-input"
                  maxLength={MAX_NOTES_LENGTH}
                />
                <span className="field-help field-count">
                  {notes.length}/{MAX_NOTES_LENGTH} characters
                </span>
              </label>
            </div>

            {!notesScreen.ok ? (
              <p className="field-error" role="alert">
                {notesScreen.reason}
              </p>
            ) : null}

            {error ? (
              <p className="fit-error" role="alert" data-testid="fit-error">
                {error}
              </p>
            ) : null}

            {!token ? (
              <div className="signin-callout">
                <p>
                  <strong>One step before the picture:</strong> the try-on is edited with Pollinations Pay, billed to your
                  own balance. Sign in, then step into the fitting room. Your two photos are still here waiting.
                </p>
                <button type="button" className="btn btn-ghost" onClick={() => void handleSignIn()} disabled={working}>
                  Sign in with Pollinations
                </button>
              </div>
            ) : null}

            <div className="action-row">
              <button
                type="button"
                className="btn btn-big"
                onClick={() => void handleTryOn()}
                disabled={working || !product || !shopper}
                data-testid="try-on-btn"
              >
                {busy === 'edit' ? 'Mira is pinning the hem…' : busy === 'verdict' ? 'Mira is looking in the mirror…' : 'Step into the fitting room'}
              </button>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={handleTrialNote}
                disabled={working}
                data-testid="trial-btn"
              >
                Ask Mira for a free trial note
              </button>
            </div>
            <p className="action-hint">
              A try-on makes one image edit and one short text call. A trial note is written in your browser from the
              shop notebook: no sign-in, no AI call and no picture.
            </p>
          </div>

          <div className="mirror" aria-live="polite">
            <div className="panel-head panel-head-mirror">
              <p className="eyebrow">The mirror</p>
              <h2>{result ? (result.trial ? 'A note before the curtain opens' : 'Over the curtain') : 'The curtain is closed'}</h2>
            </div>

            {busy === 'edit' || busy === 'verdict' ? (
              <div className="mirror-wait" data-testid="mirror-wait">
                <span className="curtain-sway" aria-hidden="true" />
                <p>{busy === 'edit' ? 'Mira is draping the garment on your photo…' : 'Mira is writing her verdict…'}</p>
                <span className="wait-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            ) : result ? (
              <div className="mirror-result" data-testid="mirror-result">
                {result.trial ? (
                  <div className="trial-note-art">
                    <HangerMark className="trial-hanger" />
                    <p>No picture yet. Add both photos and sign in to see the try-on.</p>
                  </div>
                ) : result.fromRail ? (
                  <div className="compare compare-saved">
                    <div className="compare-frame">
                      <img className="compare-img" src={result.imageUrl ?? result.beforeUrl} alt="Saved try-on picture" />
                      <span className="compare-tag compare-tag-after">Saved fitting</span>
                    </div>
                  </div>
                ) : (
                  <CompareSlider beforeSrc={result.beforeUrl} afterSrc={result.imageUrl ?? result.beforeUrl} />
                )}
                <VerdictCard
                  verdict={result.verdict}
                  garmentLabel={currentGarment.label}
                  fitLabel={currentFit.label}
                  trial={result.trial}
                  onSignIn={result.trial && !token ? () => void handleSignIn() : undefined}
                />
                {result.fromRail ? <p className="rail-note">Showing a fitting saved on your rail.</p> : null}
              </div>
            ) : (
              <div className="mirror-idle">
                <div className="mirror-glass" aria-hidden="true">
                  <span className="mirror-shine" />
                  <HangerMark className="mirror-hanger" />
                </div>
                <p className="mirror-lede">
                  While you pick, Mira checks five things. You can check them too, next time you are in a real shop.
                </p>
                <ul className="checklist">
                  {CHECKLIST.map(([title, detail]) => (
                    <li key={title}>
                      <span className="chalk-tick" aria-hidden="true">
                        ✓
                      </span>
                      <span>
                        <strong>{title}.</strong> {detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>

        <div className="wrap">
          <HistoryRail history={history} activeId={result?.recordId ?? null} onSelect={handleSelectRecord} onClear={handleClearRail} />
        </div>

        <Sections />
      </main>

      <footer className="footer">
        <div className="wrap footer-inner">
          <div>
            <p className="footer-brand">Mira&rsquo;s Fitting Room</p>
            <p className="footer-line">
              A browser fitting room and Chrome extension for Pollinations quest{' '}
              <a href={QUEST} target="_blank" rel="noreferrer">
                #23943: Try it on before you buy
              </a>
              . Built by GekkeTovie. MIT licence.
            </p>
          </div>
          <div className="footer-right">
            <a href="https://pollinations.ai/?ref=badge" target="_blank" rel="noreferrer">
              <img src="/pollinations-badge.svg" alt="Made with pollinations.ai" width="168" height="40" />
            </a>
            <a href={REPO} target="_blank" rel="noreferrer" className="footer-link">
              github.com/GekkeTovie/miras-fitting-room
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
