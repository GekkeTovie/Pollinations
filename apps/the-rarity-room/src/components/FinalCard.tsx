import { MAX_TOTAL, countSashes, odileTierLine, tierLabel, tierSquare, totalOf } from '../engine/game';
import { finalLine } from '../engine/share';
import type { AnswerRecord, ArchiveEntry } from '../engine/types';
import { ArchiveList } from './Archive';
import { CardCorners, Sash, TierBadge } from './Ornament';

export const TEXT_PRICE_PER_MILLION = { prompt: 0.15, completion: 0.9375 };

export interface SittingUsage {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
}

/** What a set of records cost at the live list prices of openai/gpt-5.4-nano (checked 2026-12-23). */
export function usageOf(records: AnswerRecord[]): SittingUsage {
  let calls = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  for (const record of records) {
    calls += record.usage.markerAttempts + (record.validity !== false && !record.usage.panelCached ? 1 : 0);
    promptTokens += record.usage.validityPrompt + record.usage.panelPrompt;
    completionTokens += record.usage.validityCompletion + record.usage.panelCompletion;
  }
  const costUsd =
    (promptTokens / 1_000_000) * TEXT_PRICE_PER_MILLION.prompt +
    (completionTokens / 1_000_000) * TEXT_PRICE_PER_MILLION.completion;
  return { calls, promptTokens, completionTokens, costUsd };
}

export function formatUsd(value: number): string {
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(4)}`;
}

interface FinalCardProps {
  records: AnswerRecord[];
  dateLabel: string;
  title: string;
  specimen: boolean;
  grid: string;
  copied: boolean;
  onCopy: () => void;
  onBack: () => void;
  onSpecimen?: () => void;
  archive: ArchiveEntry[];
}

/** The end-of-night ledger: total, sashes, share grid, costs and the archive. */
export function FinalCard({ records, dateLabel, title, specimen, grid, copied, onCopy, onBack, onSpecimen, archive }: FinalCardProps) {
  const total = totalOf(records);
  const sashes = countSashes(records);
  const usage = usageOf(records);
  return (
    <section className="final-section" aria-labelledby="final-title">
      <article className="card ivory-card final-card">
        <CardCorners />
        <p className="eyebrow">{specimen ? 'Specimen ledger · written in advance' : 'The night is over · the candles gutter'}</p>
        <h2 id="final-title" className="final-title">
          {title}
        </h2>
        <p className="final-date">{dateLabel}</p>

        <div className="final-total">
          <div className="final-score">
            <span className="final-score-value">{total}</span>
            <span className="final-score-max">/ {MAX_TOTAL}</span>
          </div>
          <div className="final-sashes">
            <Sash size={54} />
            <div>
              <p className="final-sash-count">
                {sashes === 0 ? 'No sash tonight' : sashes === 1 ? '1 sash' : `${sashes} sashes`}
              </p>
              <p className="final-sash-note">{finalLine(total, sashes)}</p>
            </div>
          </div>
        </div>

        <div className="final-squares" aria-hidden="true">
          {records.map((record, index) => (
            <span key={index} className={`final-square sq-${record.tier}`}>
              {tierSquare(record.tier)}
            </span>
          ))}
        </div>

        <ol className="final-rows">
          {records.map((record, index) => (
            <li key={record.questionId} className="final-row">
              <div className="final-row-head">
                <span className="final-row-number">Card {index + 1}</span>
                <TierBadge tier={record.tier} label={tierLabel(record.tier)} />
                <span className="final-row-points">+{record.points}</span>
              </div>
              <p className="final-row-prompt">{record.prompt}</p>
              <p className="final-row-answer">&ldquo;{record.answer}&rdquo;</p>
              <p className="final-row-line">{odileTierLine(record.tier, record.points)}</p>
            </li>
          ))}
        </ol>

        <div className="share-box">
          <div className="share-head">
            <h3>Your share card</h3>
            <button type="button" className="btn btn-gold" onClick={onCopy}>
              {copied ? 'Copied to clipboard' : 'Copy share card'}
            </button>
          </div>
          <pre className="share-grid" aria-label="Share card text">
            {grid}
          </pre>
          <p className="share-note">Spoiler-free: only the tiers and your total. Your answers stay on your card.</p>
        </div>

        <p className="usage-line">
          {specimen
            ? 'Specimen sitting: written in advance, makes no model calls and costs nothing. It is never saved to your archive.'
            : `This night made ${usage.calls} model ${usage.calls === 1 ? 'call' : 'calls'} with openai/gpt-5.4-nano: ${usage.promptTokens.toLocaleString('en-GB')} prompt and ${usage.completionTokens.toLocaleString('en-GB')} completion tokens, about ${formatUsd(usage.costUsd)} at list prices (checked 23 December 2026). Billed to your own Pollinations balance; the default model runs on Quest credit.`}
        </p>

        <div className="final-actions">
          <button type="button" className="btn btn-primary" onClick={onBack}>
            Back to the room
          </button>
          {!specimen && onSpecimen ? (
            <button type="button" className="btn btn-ghost-dark" onClick={onSpecimen}>
              Read the specimen sitting
            </button>
          ) : null}
        </div>
      </article>

      {!specimen && archive.length > 0 ? (
        <aside className="card ivory-card archive-card" aria-labelledby="archive-title">
          <CardCorners />
          <p className="eyebrow">Kept in this browser</p>
          <h3 id="archive-title" className="archive-title">
            Earlier nights
          </h3>
          <ArchiveList entries={archive} />
        </aside>
      ) : null}
    </section>
  );
}
