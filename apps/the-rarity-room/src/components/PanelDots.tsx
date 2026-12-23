import { normalizeAnswer } from '../engine/game';
import type { PanelResult } from '../engine/types';

interface PanelDotsProps {
  panel: string[];
  dots: PanelResult['dots'];
}

interface Group {
  text: string;
  count: number;
}

/** Group identical panellist answers (after normalization) for the chips under the dots. */
export function groupPanel(panel: string[]): Group[] {
  const map = new Map<string, Group>();
  for (const answer of panel) {
    const key = normalizeAnswer(answer) || answer.trim().toLowerCase();
    const existing = map.get(key);
    if (existing) existing.count += 1;
    else map.set(key, { text: answer.trim(), count: 1 });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
}

/**
 * "Your answer, the panel": one dot per panellist. Filled gold = same answer,
 * half-filled = partial match, hollow = a different answer.
 */
export function PanelDots({ panel, dots }: PanelDotsProps) {
  if (panel.length === 0) {
    return (
      <div className="panel panel-empty">
        <p className="panel-title">Your answer, the panel</p>
        <p className="panel-empty-note">The panel was not polled for an invalid answer. No points tonight.</p>
      </div>
    );
  }
  const full = dots.filter((d) => d === 1).length;
  const half = dots.filter((d) => d === 0.5).length;
  const groups = groupPanel(panel);
  const repeated = groups.filter((g) => g.count >= 2);
  return (
    <figure className="panel">
      <figcaption className="panel-title">Your answer, the panel</figcaption>
      <div
        className="panel-dots"
        role="img"
        aria-label={`${panel.length} panellists: ${full} said the same answer, ${half} gave a partial match, ${panel.length - full - half} gave a different answer.`}
      >
        {dots.map((dot, index) => (
          <span
            key={index}
            className={`panel-dot ${dot === 1 ? 'dot-full' : dot === 0.5 ? 'dot-half' : 'dot-none'}`}
            title={`Panellist ${index + 1}: ${panel[index] ?? ''}`}
          >
            {dot === 1 ? '✓' : dot === 0.5 ? '½' : ''}
          </span>
        ))}
      </div>
      <p className="panel-count">
        <strong>{full}</strong> of {panel.length} said the same{half > 0 ? `, ${half} partly matched` : ''}.
      </p>
      {repeated.length > 0 ? (
        <ul className="panel-chips" aria-label="What the panellists said most">
          {repeated.slice(0, 8).map((group) => (
            <li key={group.text} className="panel-chip">
              {group.text} <span aria-hidden="true">×</span>
              <span className="sr-only"> times </span>
              {group.count}
            </li>
          ))}
        </ul>
      ) : null}
    </figure>
  );
}
