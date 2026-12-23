import { odileTierLine, tierLabel } from '../engine/game';
import type { AnswerRecord } from '../engine/types';
import { PanelDots } from './PanelDots';
import { TierBadge } from './Ornament';

interface VerdictCardProps {
  record: AnswerRecord;
  specimen: boolean;
  nextLabel: string;
  onNext: () => void;
}

function stampText(validity: AnswerRecord['validity']): string {
  if (validity === true) return 'Correct';
  if (validity === 'partial') return 'Half right';
  return 'Not valid';
}

/** One marked answer: stamp, marks, Madame Odile's remark, the panel and the points. */
export function VerdictCard({ record, specimen, nextLabel, onNext }: VerdictCardProps) {
  const stampTone = record.validity === true ? 'stamp-good' : record.validity === 'partial' ? 'stamp-partial' : 'stamp-bad';
  return (
    <article className="verdict-card" aria-live="polite">
      <header className="verdict-head">
        <div>
          <p className="eyebrow">Your card, marked</p>
          <p className="verdict-answer">&ldquo;{record.answer}&rdquo;</p>
        </div>
        <span className={`ink-stamp ${stampTone}`} aria-label={`Mark: ${stampText(record.validity)}`}>
          {stampText(record.validity)}
        </span>
      </header>

      <div className="verdict-marks">
        <p className="verdict-reason">{record.reason}</p>
        <p className="verdict-remark">
          <span className="remark-by">Madame Odile</span> &ldquo;{record.remark}&rdquo;
        </p>
      </div>

      <div className="verdict-score">
        <div className="score-number">
          <span className="score-value">+{record.points}</span>
          <span className="score-unit">points</span>
        </div>
        <div className="score-meta">
          <TierBadge tier={record.tier} label={tierLabel(record.tier)} />
          <p className="score-line">{odileTierLine(record.tier, record.points)}</p>
        </div>
      </div>

      <PanelDots panel={record.panel} dots={record.dots} />

      <footer className="verdict-foot">
        <button type="button" className="btn btn-primary" onClick={onNext}>
          {nextLabel}
        </button>
        {specimen ? <span className="specimen-tag">Specimen card · no calls made</span> : null}
      </footer>
    </article>
  );
}
