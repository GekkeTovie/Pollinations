import { shortDateKey } from '../engine/deck';
import { tierSquare } from '../engine/game';
import type { ArchiveEntry } from '../engine/types';

interface ArchiveListProps {
  entries: ArchiveEntry[];
  limit?: number;
}

/** Past nights kept in this browser, newest first. */
export function ArchiveList({ entries, limit }: ArchiveListProps) {
  if (entries.length === 0) return null;
  const shown = typeof limit === 'number' ? entries.slice(0, limit) : entries;
  return (
    <ul className="archive-list">
      {shown.map((entry) => (
        <li key={entry.dateKey} className="archive-row">
          <div className="archive-main">
            <span className="archive-date">{shortDateKey(entry.dateKey)}</span>
            <span className="archive-title">{entry.title}</span>
          </div>
          <div className="archive-stats">
            <span className="archive-squares" aria-label={`Answers: ${entry.tiers.join(', ')}`}>
              {entry.tiers.map((tier, index) => (
                <span key={index}>{tierSquare(tier)}</span>
              ))}
            </span>
            <span className="archive-total">
              {entry.total}
              <span className="archive-max">/{entry.maxTotal}</span>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
