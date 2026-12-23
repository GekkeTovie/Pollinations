import type { CouncilAnswer, Voice } from '../engine/types';
import { Emblem } from './Emblem';

interface VoiceCardProps {
  voice: Voice;
  index: number;
  answer?: CouncilAnswer;
  active: boolean;
  speaking: boolean;
  onSpeak: (voice: Voice, text: string) => void;
}

export function VoiceCard({ voice, index, answer, active, speaking, onSpeak }: VoiceCardProps) {
  const state = answer ? 'done' : active ? 'active' : 'pending';
  const tilt = index % 2 === 0 ? 'tilt-left' : 'tilt-right';

  return (
    <article
      className={`paper-card voice-card ${tilt} state-${state}`}
      style={{ ['--accent' as string]: voice.accent }}
      aria-labelledby={`voice-${voice.id}`}
      aria-busy={state === 'active'}
    >
      <header className="card-head">
        <span className="card-orb" aria-hidden="true">
          <Emblem name={voice.emblem} className="card-icon" />
        </span>
        <div>
          <h3 id={`voice-${voice.id}`}>{voice.name}</h3>
          <p className="card-role">{voice.role}</p>
        </div>
      </header>

      {state === 'done' && answer && (
        <>
          <p className="voice-text">
            <span className="quote-mark" aria-hidden="true">
              “
            </span>
            {answer.text}
          </p>
          <footer className="card-foot">
            <span className="word-count">{answer.words} words</span>
            <button
              type="button"
              className="listen-btn"
              aria-pressed={speaking}
              onClick={() => onSpeak(voice, answer.text)}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" className="listen-icon">
                {speaking ? (
                  <path d="M6 6h8v8H6z" fill="currentColor" />
                ) : (
                  <>
                    <path d="M4 8h3l4-3v10l-4-3H4z" fill="currentColor" />
                    <path d="M14 7c1.4 1.7 1.4 4.3 0 6M16 5c2.4 2.7 2.4 7.3 0 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </>
                )}
              </svg>
              {speaking ? 'Silence' : 'Hear this'}
            </button>
          </footer>
        </>
      )}

      {state === 'active' && (
        <div className="card-waiting" role="status">
          <span className="waiting-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span>{voice.name} is turning it over…</span>
        </div>
      )}

      {state === 'pending' && (
        <div className="card-skeleton" aria-hidden="true">
          <span className="skel" />
          <span className="skel" />
          <span className="skel short" />
          <p className="card-listen-note">Waiting for a turn</p>
        </div>
      )}
    </article>
  );
}
