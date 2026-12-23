import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { DayMap } from '../engine/deck';
import { DIFFICULTY_LABEL, MAP_STEPS, TEMPERATURE_COPY } from '../data/content';
import {
  BRIDGE_TRIES,
  BURIED_TRIES,
  PASS_SCORE,
  bridgeCrossed,
  bridgePoints,
  buriedPoints,
} from '../engine/game';
import type { BridgeGuess, DayProgress } from '../engine/game';
import { BridgeChart, BuriedChart } from './Charts';

interface Props {
  day: DayMap;
  dateKey: string;
  progress: DayProgress;
  ready: boolean;
  busy: boolean;
  error: string | null;
  notice: string | null;
  onBridgeGuess: (raw: string) => Promise<boolean>;
  onBuriedGuess: (raw: string) => Promise<boolean>;
  onAdvance: () => void;
  onRetry: () => void;
}

function stepState(step: number, progress: DayProgress): 'done' | 'current' | 'todo' {
  const currentStep = progress.phase === 'bridge' ? progress.currentBridge : progress.phase === 'buried' ? 3 : 4;
  if (step < currentStep) return 'done';
  if (step === currentStep) return 'current';
  return 'todo';
}

function bridgeSummary(guess: BridgeGuess, bestWord: string | null): string {
  const pieces = [`${guess.word}`, `${guess.score} / 100`, guess.label];
  if (guess.word === bestWord) pieces.push('best so far');
  return pieces.join(' · ');
}

export function GameBoard({ day, dateKey, progress, ready, busy, error, notice, onBridgeGuess, onBuriedGuess, onAdvance, onRetry }: Props) {
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const currentBridge = progress.bridges[progress.currentBridge];
  const currentStep = progress.phase === 'bridge' ? progress.currentBridge : progress.phase === 'buried' ? 3 : 4;

  useEffect(() => {
    setText('');
  }, [currentStep, progress.phase]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !ready) return;
    if (progress.phase === 'done') return;
    const clear = progress.phase === 'bridge' ? await onBridgeGuess(text) : await onBuriedGuess(text);
    if (clear) {
      setText('');
      inputRef.current?.focus();
    }
  }

  return (
    <section className="board sheet" id="board" aria-labelledby="board-title">
      <div className="board-head">
        <div>
          <p className="eyebrow">Today&rsquo;s map room</p>
          <h2 id="board-title">{progress.phase === 'done' ? 'The map is complete' : progress.phase === 'bridge' ? `Bridge ${progress.currentBridge + 1} of ${progress.bridges.length}` : 'The buried word'}</h2>
        </div>
        <p className="board-date">
          Day {progress.mapIndex} · <time dateTime={dateKey}>{dateKey}</time> · sheet for everyone on this UTC date
        </p>
      </div>

      <ol className="step-ribbon" aria-label="Map progress">
        {MAP_STEPS.map((label, index) => {
          const state = stepState(index, progress);
          return (
            <li key={label} className={`step step-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="step-num">{state === 'done' ? '✓' : index + 1}</span>
              <span className="step-label">{label}</span>
            </li>
          );
        })}
      </ol>

      {!ready && progress.phase !== 'done' && (
        <div className="map-loading" role="status">
          <CompassSpinner />
          <div>
            <p className="map-loading-title">Unrolling today&rsquo;s map…</p>
            <p className="map-loading-copy">Pinning the anchors and burying the word. This takes one embeddings call. Cached words are free.</p>
          </div>
        </div>
      )}

      {error && (
        <div className="banner banner-error" role="alert">
          <p>{error}</p>
          {!ready && (
            <button type="button" className="btn btn-small" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}

      {progress.phase === 'bridge' && currentBridge && (
        <div className="round">
          <div className="round-chart">
            <BridgeChart left={currentBridge.anchors[0]} right={currentBridge.anchors[1]} guesses={currentBridge.guesses} />
            <p className="chart-caption">
              The dashed line climbs to the midpoint of the two anchors. A pin high on the slope sits close to the middle in meaning.
            </p>
          </div>
          <div className="round-play">
            <p className="eyebrow">
              Bridge {currentBridge.index + 1} · {DIFFICULTY_LABEL[currentBridge.difficulty]} · anchors pinned
            </p>
            <h3 className="round-question">
              What word sits between <span className="anchor-word">{currentBridge.anchors[0]}</span> and{' '}
              <span className="anchor-word">{currentBridge.anchors[1]}</span>?
            </h3>
            <TriesPips used={currentBridge.guesses.length} total={BRIDGE_TRIES} label="tries" />

            {currentBridge.status === 'open' ? (
              <form className="guess-form" onSubmit={submit}>
                <label className="sr-only" htmlFor="bridge-guess">
                  Your bridge word
                </label>
                <input
                  id="bridge-guess"
                  ref={inputRef}
                  className="guess-input"
                  type="text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="one word, or up to three short words"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={32}
                  disabled={busy || !ready}
                />
                <button type="submit" className="btn btn-primary" disabled={busy || !ready || !text.trim()}>
                  {busy ? 'Measuring…' : 'Place on the map'}
                </button>
              </form>
            ) : (
              <BridgeResult state={currentBridge} isLast={progress.currentBridge === progress.bridges.length - 1} onAdvance={onAdvance} />
            )}

            {notice && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}

            {currentBridge.guesses.length > 0 && (
              <div className="guess-log">
                <h4>Pins on this sheet</h4>
                <ul aria-label="Bridge guesses so far">
                  {currentBridge.guesses
                    .slice()
                    .reverse()
                    .map((guess) => {
                      const best = currentBridge.guesses.reduce((top, item) => (item.score > top.score ? item : top), currentBridge.guesses[0]).word;
                      return (
                        <li key={guess.word} className={guess.passed ? 'guess guess-pass' : 'guess'}>
                          <span className="guess-word">{guess.word}</span>
                          <span className="guess-score">{guess.score}<small>/100</small></span>
                          <span className="guess-label">{bridgeSummary(guess, best).split(' · ').slice(2).join(' · ')}</span>
                        </li>
                      );
                    })}
                </ul>
              </div>
            )}
            <p className="fine-print">
              Pass mark: {PASS_SCORE}. Repeats and anchor words are free. Each guess asks Pollinations for one word embedding through{' '}
              <code>openai/text-embedding-3-small</code>.
            </p>
          </div>
        </div>
      )}

      {progress.phase === 'buried' && (
        <div className="round">
          <div className="round-chart">
            <BuriedChart guesses={progress.buried.guesses} solvedWord={progress.buried.status === 'solved' ? day.buried.word : null} />
            <p className="chart-caption">
              The rings mark closeness in meaning to the sealed word. Pins closer to the centre are warmer. A pin in the middle is the word
              itself.
            </p>
          </div>
          <div className="round-play">
            <p className="eyebrow">
              Buried word · {DIFFICULTY_LABEL[day.buried.difficulty]} · sealed under the hill
            </p>
            <h3 className="round-question">Dig for the buried word.</h3>
            <p className="round-lead">
              One word is sealed under the centre ring. Each dig tells you how close it lies in meaning, from glacial to blazing. Find the exact
              word to score. Fewer digs, more points.
            </p>
            <TriesPips used={progress.buried.guesses.length} total={BURIED_TRIES} label="shovels" />

            {progress.buried.status === 'open' ? (
              <form className="guess-form" onSubmit={submit}>
                <label className="sr-only" htmlFor="buried-guess">
                  Your buried-word guess
                </label>
                <input
                  id="buried-guess"
                  ref={inputRef}
                  className="guess-input"
                  type="text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="type a word to dig"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={32}
                  disabled={busy || !ready}
                />
                <button type="submit" className="btn btn-primary" disabled={busy || !ready || !text.trim()}>
                  {busy ? 'Digging…' : 'Dig here'}
                </button>
              </form>
            ) : (
              <div className={`result-card ${progress.buried.status === 'solved' ? 'result-win' : 'result-miss'}`}>
                <p className="result-stamp">{progress.buried.status === 'solved' ? 'Found it' : 'Still buried'}</p>
                {progress.buried.status === 'solved' ? (
                  <p className="result-line">
                    <strong>{day.buried.word}</strong> in {progress.buried.guesses.length} {progress.buried.guesses.length === 1 ? 'dig' : 'digs'} —{' '}
                    {buriedPoints(progress.buried)} points.
                  </p>
                ) : (
                  <p className="result-line">
                    The sealed word was <strong>{day.buried.word}</strong>. Seven digs and no find; no points for this one.
                  </p>
                )}
                <button type="button" className="btn btn-primary" onClick={onAdvance}>
                  Unroll the final map
                </button>
              </div>
            )}

            {notice && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}

            {progress.buried.guesses.length > 0 && (
              <div className="guess-log">
                <h4>Digs so far</h4>
                <ul aria-label="Buried-word guesses so far">
                  {progress.buried.guesses
                    .slice()
                    .reverse()
                    .map((guess) => {
                      const all = progress.buried.guesses;
                      const liveRank = 1 + all.filter((item) => item.similarity > guess.similarity).length;
                      const isClosest = guess.similarity >= Math.max(...all.map((item) => item.similarity));
                      return (
                        <li key={guess.word} className={guess.solved ? 'guess guess-pass' : 'guess'}>
                          <span className="guess-word">{guess.word}</span>
                          <span className="guess-score">{Math.round(guess.similarity * 100)}<small>/100</small></span>
                          <span className={`temp temp-${guess.temperature}`}>{guess.solved ? 'Found' : TEMPERATURE_COPY[guess.temperature].word}</span>
                          <span className="guess-label">
                            {isClosest ? 'closest yet' : `rank ${liveRank} of ${all.length}`}
                          </span>
                        </li>
                      );
                    })}
                </ul>
              </div>
            )}
            <p className="fine-print">
              Closeness is the cosine similarity between your word vector and the sealed word vector, shown as a number out of 100. A pin lands
              on the ring that matches.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

function BridgeResult({ state, isLast, onAdvance }: { state: DayProgress['bridges'][number]; isLast: boolean; onAdvance: () => void }) {
  const best = state.guesses.reduce((top, guess) => Math.max(top, guess.score), 0);
  const crossed = bridgeCrossed(state);
  return (
    <div className={`result-card ${crossed ? 'result-win' : 'result-miss'}`}>
      <p className="result-stamp">{crossed ? 'Bridge crossed' : 'Bridge closed'}</p>
      {crossed ? (
        <p className="result-line">
          Best pin: <strong>{best} / 100</strong> in {state.guesses.length} {state.guesses.length === 1 ? 'try' : 'tries'}. The ridge held.
        </p>
      ) : (
        <p className="result-line">
          No pin reached {PASS_SCORE}. Best pin: <strong>{best} / 100</strong> — {bridgePoints(state)} points count towards your map.
        </p>
      )}
      <button type="button" className="btn btn-primary" onClick={onAdvance}>
        {isLast ? 'Dig for the buried word' : `Next: bridge ${state.index + 2} of 3`}
      </button>
    </div>
  );
}

function TriesPips({ used, total, label }: { used: number; total: number; label: string }) {
  return (
    <p className="pips" aria-label={`${Math.max(0, total - used)} of ${total} ${label} left`}>
      <span className="pips-label">
        {Math.max(0, total - used)} of {total} {label} left
      </span>
      <span className="pips-row" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => (
          <span key={index} className={index < used ? 'pip pip-used' : 'pip'} />
        ))}
      </span>
    </p>
  );
}

export function CompassSpinner() {
  return (
    <svg className="spinner" width="34" height="34" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="5 7" />
      <path d="M32 10 L37 28 L52 32 L37 36 L32 54 L27 36 L12 32 L27 28 Z" fill="currentColor" opacity="0.8" />
    </svg>
  );
}
