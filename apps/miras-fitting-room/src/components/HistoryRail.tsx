import type { FittingRecord } from '../engine/history';

interface Props {
  history: FittingRecord[];
  activeId: string | null;
  onSelect: (record: FittingRecord) => void;
  onClear: () => void;
}

function shortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export default function HistoryRail({ history, activeId, onSelect, onClear }: Props) {
  if (history.length === 0) {
    return (
      <section className="rail" aria-labelledby="rail-title">
        <div className="rail-head">
          <h2 id="rail-title">On the fitting-room rail</h2>
        </div>
        <p className="rail-empty">
          Your last six fittings hang here, so you can compare two sizes without starting over. Nothing on the rail
          leaves this browser.
        </p>
      </section>
    );
  }

  return (
    <section className="rail" aria-labelledby="rail-title">
      <div className="rail-head">
        <h2 id="rail-title">On the fitting-room rail</h2>
        <button type="button" className="text-btn" onClick={onClear}>
          Empty the rail
        </button>
      </div>
      <ul className="rail-list" data-testid="history-rail">
        {history.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={`rail-card${activeId === item.id ? ' is-active' : ''}`}
              onClick={() => onSelect(item)}
              aria-label={`Show saved fitting: ${item.garmentLabel}, ${item.fitLabel} fit, score ${item.verdict.fitScore} of 10`}
            >
              <span className="rail-thumb">
                <img src={item.trial ? item.beforeThumb : item.afterThumb} alt="" />
                <span className="rail-score">{item.verdict.fitScore}</span>
              </span>
              <span className="rail-meta">
                <strong>{item.garmentLabel}</strong>
                <span>
                  {item.fitLabel} fit · {shortDate(item.at)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
