import { KEEPER_ID, VOICES } from '../data/voices';
import type { Phase, RegularVoiceId, VoiceId } from '../engine/types';
import { Emblem } from './Emblem';

const SEATS: Array<{ id: VoiceId; short: string; className: string }> = [
  { id: 'keeper', short: 'The Keeper', className: 'seat-top' },
  { id: 'ilse', short: 'Ilse', className: 'seat-upper-right' },
  { id: 'ansel', short: 'Brother Ansel', className: 'seat-lower-right' },
  { id: 'nia', short: 'Nia', className: 'seat-bottom' },
  { id: 'tobias', short: 'Old Tobias', className: 'seat-lower-left' },
  { id: 'rook', short: 'Rook', className: 'seat-upper-left' },
];

interface RoundTableProps {
  selected: RegularVoiceId[];
  activeVoice: VoiceId | null;
  phase: Phase;
  locked: boolean;
  onToggle: (id: RegularVoiceId) => void;
}

function statusText(selected: RegularVoiceId[], activeVoice: VoiceId | null, phase: Phase): { title: string; note: string } {
  if ((phase === 'running' || phase === 'stalled') && activeVoice === KEEPER_ID) {
    return { title: 'The Keeper', note: 'draws it together' };
  }
  if (phase === 'running' && activeVoice && activeVoice !== KEEPER_ID) {
    return { title: `${VOICES[activeVoice].name} is speaking`, note: 'pass the question on' };
  }
  if (phase === 'done') return { title: 'Well answered', note: 'the candles are low' };
  if (phase === 'stalled') return { title: 'The table paused', note: 'try the question again' };
  return {
    title: `${selected.length} at the table`,
    note: selected.length === 5 ? 'a full bench' : 'the Keeper chairs',
  };
}

export function RoundTable({ selected, activeVoice, phase, locked, onToggle }: RoundTableProps) {
  const status = statusText(selected, activeVoice, phase);

  return (
    <div className="round-table" aria-label="The round table at the Lighthouse Inn">
      <div className="table-disc" aria-hidden="true" />
      <div className="table-centre">
        <div className={`flame-halo ${phase === 'running' ? 'is-busy' : ''}`}>
          <Emblem name="flame" className="flame-icon" />
        </div>
        <p className="table-status" aria-hidden="true">
          <strong>{status.title}</strong>
          <span>{status.note}</span>
        </p>
      </div>

      {SEATS.map(({ id, short, className }) => {
        const voice = VOICES[id];
        const isKeeper = id === 'keeper';
        const isSelected = isKeeper || selected.includes(id as RegularVoiceId);
        const isActive = activeVoice === id && (phase === 'running' || phase === 'stalled');
        const classes = [
          'seat',
          className,
          isKeeper ? 'is-keeper' : '',
          isSelected ? 'is-selected' : '',
          isActive ? 'is-active' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const inner = (
          <>
            <span className="seat-orb" style={{ ['--seat-accent' as string]: voice.accent }}>
              <Emblem name={voice.emblem} className="seat-icon" />
            </span>
            <span className="seat-label">
              {short}
              {isKeeper && <em>chair</em>}
            </span>
          </>
        );

        if (isKeeper) {
          return (
            <div key={id} className={classes} title="The Keeper takes the chair and always speaks last">
              {inner}
            </div>
          );
        }

        return (
          <button
            key={id}
            type="button"
            className={classes}
            aria-pressed={isSelected}
            aria-label={`${isSelected ? 'Remove' : 'Seat'} ${voice.name}, ${voice.role}`}
            title={voice.blurb}
            disabled={locked}
            onClick={() => onToggle(id as RegularVoiceId)}
          >
            {inner}
          </button>
        );
      })}
    </div>
  );
}
