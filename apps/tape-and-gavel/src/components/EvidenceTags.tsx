import type { Source } from '../engine/verdicts';
import { domainOf } from '../engine/verdicts';

export function EvidenceTags({ sources }: { sources: Source[] }) {
  if (sources.length === 0) return null;
  return (
    <ul className="evidence-tags" aria-label="Evidence sources">
      {sources.map((source) => (
        <li key={source.url}>
          <a href={source.url} target="_blank" rel="noopener noreferrer" title={source.title}>
            <span className="evidence-domain">{domainOf(source.url)}</span>
            <span className="evidence-title">{source.title}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
