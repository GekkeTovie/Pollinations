import { useEffect, useMemo, useRef, useState } from 'react';
import { Docket } from './components/Docket';
import { GavelMark } from './components/Gavel';
import { TranscriptPanel } from './components/TranscriptPanel';
import { PollinationsError, transcribe } from './engine/api';
import { beginSignIn, clearAuth, getAuth, loadDraft, saveDraft, type AuthSession, type SignInOutcome } from './engine/oauth';
import { segmentTranscript, transcriptStats } from './engine/transcript';
import {
  extractClaims,
  gatherEvidence,
  ruleOnClaim,
  type CheckedClaim,
  type Claim,
  type Source,
} from './engine/verdicts';
import { SPECIMEN_INTRO, SPECIMEN_META, SPECIMEN_TITLE, SPECIMEN_TRANSCRIPT } from './data/specimen';

type Tab = 'paste' | 'upload' | 'specimen';

type Stage =
  | { kind: 'idle' }
  | { kind: 'extracting' }
  | { kind: 'checking'; current: number; total: number; label: string }
  | { kind: 'done' };

interface Usage {
  calls: number;
  prompt: number;
  completion: number;
  searches: number;
}

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MIN_TRANSCRIPT_CHARS = 40;

interface AppProps {
  signInOutcome: SignInOutcome | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isAudioOrVideo(file: File): boolean {
  if (file.type.startsWith('audio/') || file.type.startsWith('video/')) return true;
  return /\.(mp3|m4a|wav|ogg|flac|webm|mp4|mov|mkv|mpeg|mpga)$/i.test(file.name);
}

export default function App({ signInOutcome }: AppProps) {
  const [auth, setAuth] = useState<AuthSession | null>(() => getAuth());
  const [tab, setTab] = useState<Tab>('specimen');
  const [raw, setRaw] = useState('');
  const [sourceLabel, setSourceLabel] = useState('Nothing on the record yet');
  const [file, setFile] = useState<File | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [checked, setChecked] = useState<CheckedClaim[]>([]);
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(signInOutcome?.error ?? null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const docketRef = useRef<HTMLDivElement | null>(null);

  const segments = useMemo(() => segmentTranscript(raw), [raw]);
  const stats = useMemo(() => transcriptStats(raw, segments), [raw, segments]);
  const busy = stage.kind === 'extracting' || stage.kind === 'checking';
  const mode: 'evidence' | 'desk' = auth ? 'evidence' : 'desk';
  const docketNo = useMemo(() => `23942-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`, []);
  const today = useMemo(
    () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
    [],
  );

  useEffect(() => {
    if (signInOutcome?.auth) {
      setAuth(signInOutcome.auth);
      setNotice(null);
    }
  }, [signInOutcome]);

  useEffect(() => {
    const draft = loadDraft();
    if (draft && draft.trim()) {
      setRaw((current) => {
        if (current) return current;
        return draft;
      });
      setSourceLabel((current) => (current === 'Nothing on the record yet' ? 'Transcript draft from before sign-in' : current));
    } else if (tab === 'specimen') {
      // Start with the specimen loaded so a first-time visitor sees a full record.
      setRaw((current) => current || SPECIMEN_TRANSCRIPT);
      setSourceLabel((current) => (current === 'Nothing on the record yet' ? `Specimen · ${SPECIMEN_TITLE}` : current));
    }
    // Run once on mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function handleSignIn() {
    setNotice(null);
    saveDraft(raw);
    try {
      await beginSignIn();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Sign-in could not start.');
    }
  }

  function handleSignOut() {
    clearAuth();
    setAuth(null);
    setNotice('Signed out. The gallery uses desk checks until you sign in again.');
  }

  function updateTranscript(value: string, label: string) {
    setRaw(value);
    setSourceLabel(label);
  }

  function loadSpecimen() {
    setTab('specimen');
    updateTranscript(SPECIMEN_TRANSCRIPT, `Specimen · ${SPECIMEN_TITLE}`);
    setError(null);
  }

  function handleFile(next: File | null) {
    setError(null);
    if (!next) {
      setFile(null);
      return;
    }
    if (!isAudioOrVideo(next)) {
      setFile(null);
      setError('That file does not look like audio or video. Use MP3, M4A, WAV, WebM, MP4 or MOV.');
      return;
    }
    if (next.size > MAX_UPLOAD_BYTES) {
      setFile(null);
      setError(`That file is ${formatBytes(next.size)}. The transcription service accepts up to 50 MB.`);
      return;
    }
    setFile(next);
  }

  async function handleTranscribe() {
    if (!file || transcribing) return;
    setError(null);
    if (!auth) {
      setNotice('Transcription needs a Pollinations sign-in so the minutes can be billed to your own balance. Your file stays in this tab.');
      return;
    }
    setTranscribing(true);
    try {
      const text = await transcribe(auth.token, file, file.name);
      if (!text.trim()) {
        setError('Clerk Wren heard no speech in that recording. Try a clearer clip.');
        return;
      }
      updateTranscript(text, `Upload · ${file.name}`);
      setFile(null);
      setTab('paste');
      setClaims([]);
      setChecked([]);
      setStage({ kind: 'idle' });
    } catch (e) {
      if (e instanceof PollinationsError) {
        setError(e.message);
        if (e.code === 'unauthorized') {
          clearAuth();
          setAuth(null);
        }
      } else {
        setError('The recording could not be transcribed. Try again.');
      }
    } finally {
      setTranscribing(false);
    }
  }

  async function runCourt() {
    if (busy) return;
    const text = raw.trim();
    if (text.length < MIN_TRANSCRIPT_CHARS) {
      setError('Clerk Wren needs a transcript to read. Paste at least a few sentences, upload a recording, or load the specimen.');
      return;
    }
    setError(null);
    setNotice(null);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setClaims([]);
    setChecked([]);
    setUsage(null);
    setStage({ kind: 'extracting' });
    const token = auth?.token ?? null;
    const runMode: 'evidence' | 'desk' = token ? 'evidence' : 'desk';
    const segs = segmentTranscript(text);
    const totals: Usage = { calls: 0, prompt: 0, completion: 0, searches: 0 };

    try {
      const extracted = await extractClaims({ token, transcript: text, segments: segs, signal: controller.signal });
      totals.calls += 1;
      totals.prompt += extracted.usage.promptTokens;
      totals.completion += extracted.usage.completionTokens;
      if (extracted.claims.length === 0) {
        setError('Clerk Wren found no checkable factual claims in this record. Try a newsier excerpt with numbers, dates or strong statements.');
        setStage({ kind: 'idle' });
        return;
      }
      setClaims(extracted.claims);
      setStage({ kind: 'checking', current: 0, total: extracted.claims.length, label: 'Bailiff Okafor opens the evidence file' });
      docketRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      const results: CheckedClaim[] = [];
      for (let i = 0; i < extracted.claims.length; i += 1) {
        if (controller.signal.aborted) return;
        const claim = extracted.claims[i];
        let sources: Source[] = [];
        let searchNote: string | undefined;
        if (runMode === 'evidence') {
          setStage({
            kind: 'checking',
            current: i,
            total: extracted.claims.length,
            label: `Bailiff Okafor searches the record for Count ${i + 1}`,
          });
          const evidence = await gatherEvidence(token, claim, { signal: controller.signal });
          sources = evidence.sources;
          searchNote = evidence.note;
          totals.searches += 1;
        }
        if (controller.signal.aborted) return;
        setStage({ kind: 'checking', current: i, total: extracted.claims.length, label: `Judge Marrow rules on Count ${i + 1}` });
        const ruled = await ruleOnClaim({
          token,
          claim,
          segments: segs,
          sources,
          mode: runMode,
          searchNote,
          signal: controller.signal,
        });
        totals.calls += 1;
        totals.prompt += ruled.usage.promptTokens;
        totals.completion += ruled.usage.completionTokens;
        results.push(ruled.checked);
        setChecked([...results]);
      }
      setUsage(totals);
      setStage({ kind: 'done' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      if (e instanceof PollinationsError) {
        if (!token && (e.code === 'unauthorized' || e.code === 'needs_key')) {
          setError('The trial line is closed right now. Sign in with Pollinations to open court with live evidence; your transcript is kept.');
        } else if (token && e.code === 'unauthorized') {
          clearAuth();
          setAuth(null);
          setError('Your Pollinations session ended. Sign in again to keep going; your transcript is kept.');
        } else {
          setError(e.message);
        }
      } else {
        setError('The court could not finish this sitting. Your transcript is kept; try again.');
      }
      setStage((prev) => (prev.kind === 'extracting' ? { kind: 'idle' } : checked.length > 0 ? { kind: 'done' } : { kind: 'idle' }));
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setStage(checked.length > 0 ? { kind: 'done' } : { kind: 'idle' });
  }

  const progressText =
    stage.kind === 'extracting'
      ? 'Clerk Wren reads the record and lists the claims…'
      : stage.kind === 'checking'
        ? stage.label
        : null;

  return (
    <div className="page">
      <header className="masthead">
        <div className="brand">
          <GavelMark className="brand-mark" />
          <div>
            <p className="kicker">Northlight courtroom desk · Quest #23942</p>
            <h1 className="brand-title">
              Tape <span className="amp">&amp;</span> Gavel
            </h1>
            <p className="brand-sub">Every clip stands trial.</p>
          </div>
        </div>
        <div className="session-box">
          {auth ? (
            <>
              <p className="session-who">
                Signed in{auth.user?.name || auth.user?.username ? ` as ${auth.user.name ?? auth.user.username}` : ''}
              </p>
              <p className="session-mode evidence">Evidence mode: live search, your Pollen</p>
              <button type="button" className="text-button" onClick={handleSignOut}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <p className="session-who">In the gallery</p>
              <p className="session-mode">Desk check: no live sources</p>
              <button type="button" className="button button-small" onClick={handleSignIn}>
                Sign in with Pollinations
              </button>
            </>
          )}
        </div>
      </header>

      <div className="ticker" role="presentation">
        <span>Vol. 1 · No. {docketNo}</span>
        <span>{today}</span>
        <span>One backend: Pollinations</span>
      </div>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <p className="hero-kicker">A newsroom courtroom for videos and podcasts</p>
            <h2 className="hero-title">
              Pause the clip.
              <br />
              <em>Check the claim.</em>
            </h2>
            <p className="hero-lede">
              Bring a transcript or a recording. Clerk Wren lists the checkable claims. Bailiff Okafor pulls live
              evidence. Judge Marrow rules on each count and shows the sources they leaned on.
            </p>
            <ul className="hero-points">
              <li>Up to six claims per clip, each with a stamped verdict and a plain-English reason.</li>
              <li>Sources are limited to pages the search really returned. No invented links.</li>
              <li>Runs entirely in your browser. Sign in with Pollinations Pay; your own balance pays for each call.</li>
            </ul>
          </div>
          <aside className="cast-card" aria-label="The court">
            <p className="eyebrow">The court</p>
            <ul className="cast-list">
              <li>
                <span className="cast-name">Judge Marrow</span>
                <span className="cast-role">Presides. Rules on each claim from the evidence and writes the reason.</span>
              </li>
              <li>
                <span className="cast-name">Clerk Wren</span>
                <span className="cast-role">Keeps the record. Turns the transcript or recording into a clean list of claims.</span>
              </li>
              <li>
                <span className="cast-name">Bailiff Okafor</span>
                <span className="cast-role">Admits the evidence. Searches the live web with Exa for every count.</span>
              </li>
            </ul>
          </aside>
        </section>

        {notice ? (
          <div className="banner banner-notice" role="status">
            <span>{notice}</span>
            <button type="button" className="text-button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
              Dismiss
            </button>
          </div>
        ) : null}
        {error ? (
          <div className="banner banner-error" role="alert">
            <span>{error}</span>
            <button type="button" className="text-button" onClick={() => setError(null)} aria-label="Dismiss message">
              Dismiss
            </button>
          </div>
        ) : null}

        <div className="court-grid">
          <div className="court-main">
            <section className="intake" aria-label="Bring the recording">
              <div className="intake-head">
                <div>
                  <p className="eyebrow">Intake desk</p>
                  <h3 className="panel-title">Bring the recording</h3>
                </div>
                <span className={`mode-pill mode-${mode}`}>{mode === 'evidence' ? 'Evidence check' : 'Desk check'}</span>
              </div>

              <div className="tabs" role="tablist" aria-label="How to bring the recording">
                <button
                  type="button"
                  role="tab"
                  id="tab-paste"
                  aria-selected={tab === 'paste'}
                  aria-controls="panel-paste"
                  className={`tab ${tab === 'paste' ? 'is-active' : ''}`}
                  onClick={() => setTab('paste')}
                >
                  Paste transcript
                </button>
                <button
                  type="button"
                  role="tab"
                  id="tab-upload"
                  aria-selected={tab === 'upload'}
                  aria-controls="panel-upload"
                  className={`tab ${tab === 'upload' ? 'is-active' : ''}`}
                  onClick={() => setTab('upload')}
                >
                  Upload recording
                </button>
                <button
                  type="button"
                  role="tab"
                  id="tab-specimen"
                  aria-selected={tab === 'specimen'}
                  aria-controls="panel-specimen"
                  className={`tab ${tab === 'specimen' ? 'is-active' : ''}`}
                  onClick={() => setTab('specimen')}
                >
                  Specimen
                </button>
              </div>

              {tab === 'upload' ? (
                <div className="tab-panel" role="tabpanel" id="panel-upload" aria-labelledby="tab-upload">
                  <label className="dropzone">
                    <input
                      type="file"
                      accept="audio/*,video/*,.mp3,.m4a,.wav,.ogg,.flac,.webm,.mp4,.mov,.mkv"
                      onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
                    />
                    <span className="dropzone-title">{file ? file.name : 'Choose an audio or video file'}</span>
                    <span className="dropzone-sub">
                      {file
                        ? `${formatBytes(file.size)} · ready for Clerk Wren`
                        : 'MP3, M4A, WAV, WebM, MP4 or MOV · up to 50 MB. The file stays in your browser until you transcribe.'}
                    </span>
                  </label>
                  <div className="upload-actions">
                    <button type="button" className="button" onClick={handleTranscribe} disabled={!file || transcribing}>
                      {transcribing ? 'Clerk Wren is listening…' : 'Transcribe with Clerk Wren'}
                    </button>
                    {file ? (
                      <button type="button" className="text-button" onClick={() => setFile(null)}>
                        Remove file
                      </button>
                    ) : null}
                  </div>
                  <p className="fine-print">
                    Transcription uses <code>microsoft/mai-transcribe-2.5</code> on Pollinations (Quest credit) and needs
                    sign-in. The transcript lands in the paste tab so you can fix names before opening court.
                  </p>
                </div>
              ) : null}

              {tab === 'specimen' ? (
                <div className="tab-panel" role="tabpanel" id="panel-specimen" aria-labelledby="tab-specimen">
                  <div className="specimen-card">
                    <div className="specimen-stamp">Specimen</div>
                    <p className="specimen-meta">{SPECIMEN_META}</p>
                    <h4 className="specimen-title">{SPECIMEN_TITLE}</h4>
                    <p className="specimen-intro">{SPECIMEN_INTRO}</p>
                    <div className="upload-actions">
                      <button type="button" className="button button-outline" onClick={loadSpecimen}>
                        Load the specimen into the record
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="transcript-field">
                <div className="field-head">
                  <label htmlFor="transcript">Transcript</label>
                  <span className="field-stats">
                    {stats.words} words · {stats.lines} {stats.lines === 1 ? 'line' : 'lines'}
                    {stats.marked ? ` · marks up to ${stats.duration}` : ' · no [mm:ss] marks'}
                  </span>
                </div>
                <textarea
                  id="transcript"
                  value={raw}
                  onChange={(event) => updateTranscript(event.target.value, 'Pasted transcript')}
                  placeholder={'Paste a transcript here. Optional time marks like [00:16] help the court point back to the exact line.'}
                  rows={9}
                  spellCheck={false}
                />
                <p className="fine-print">
                  Optional time marks: <code>[00:16]</code> or <code>01:02:10</code> at the start of a line. Without marks,
                  Clerk Wren still finds the claims, but counts cannot link back to a moment.
                </p>
              </div>

              <div className="run-row">
                <button type="button" className="button button-primary" onClick={runCourt} disabled={busy || raw.trim().length < MIN_TRANSCRIPT_CHARS}>
                  {busy ? 'Court is sitting…' : mode === 'evidence' ? 'Open court' : 'Open court (trial)'}
                </button>
                {busy ? (
                  <button type="button" className="text-button" onClick={handleStop}>
                    Stop
                  </button>
                ) : null}
                <p className="run-note">
                  {mode === 'evidence'
                    ? 'Uses your Pollen: up to 6 live searches (about $0.007 each) and 7 short text rulings.'
                    : 'Trial uses the free text model without sign-in. If the trial line is closed, you will be asked to sign in.'}
                </p>
              </div>

              <div className="progress" aria-live="polite">
                {progressText ? (
                  <>
                    <span className="progress-dot" aria-hidden="true" />
                    <span>{progressText}</span>
                  </>
                ) : stage.kind === 'done' && usage ? (
                  <span className="progress-done">
                    Court is adjourned. {usage.calls} model {usage.calls === 1 ? 'call' : 'calls'} · {usage.prompt + usage.completion}{' '}
                    tokens{usage.searches > 0 ? ` · ${usage.searches} live ${usage.searches === 1 ? 'search' : 'searches'}` : ''} ·
                    billed to your Pollinations balance.
                  </span>
                ) : null}
              </div>
            </section>

            <div ref={docketRef}>
              <Docket
                claims={claims}
                checked={checked}
                segments={segments}
                mode={mode}
                checkingIndex={stage.kind === 'checking' ? stage.current : null}
                finished={stage.kind === 'done'}
              />
            </div>

            {claims.length === 0 && stage.kind === 'idle' ? (
              <section className="empty-docket" aria-label="How a sitting works">
                <p className="eyebrow">How a sitting works</p>
                <ol className="steps">
                  <li>
                    <strong>Intake.</strong> Paste a transcript, upload a recording, or load the specimen.
                  </li>
                  <li>
                    <strong>Counts.</strong> Clerk Wren lists up to six checkable factual claims, each with its quote and
                    time mark.
                  </li>
                  <li>
                    <strong>Evidence.</strong> Bailiff Okafor runs a live web search per claim when you are signed in.
                  </li>
                  <li>
                    <strong>Ruling.</strong> Judge Marrow stamps each count Supported, Misleading, Disputed, Unsupported or
                    Not checkable, and explains why.
                  </li>
                </ol>
              </section>
            ) : null}
          </div>

          <aside className="court-side" aria-label="The record sidebar">
            <TranscriptPanel segments={segments} sourceLabel={sourceLabel} />
            <div className="price-note">
              <p className="eyebrow">On the record about cost</p>
              <p>
                Text rulings use <code>openai/gpt-5.4-nano</code> (Quest credit). Evidence search uses the hosted Exa MCP
                server, <code>web_search_exa</code>, about $0.007 per search, also on Quest credit. Transcription uses{' '}
                <code>microsoft/mai-transcribe-2.5</code>. No paid-only models are used.
              </p>
            </div>
          </aside>
        </div>
      </main>

      <footer className="footer">
        <p>
          <strong>Tape &amp; Gavel</strong> — built for{' '}
          <a href="https://github.com/pollinations/pollinations/issues/23942" target="_blank" rel="noopener noreferrer">
            Pollinations quest #23942
          </a>
          . Verdicts come from a language model and a web search; they are a starting point for your own reading, not a
          final word. <span className="footer-sign">GekkeTovie · MIT licence</span>
        </p>
      </footer>
    </div>
  );
}
