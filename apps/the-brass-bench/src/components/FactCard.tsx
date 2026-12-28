import { getSource, type Part } from '../data/lockParts';

interface FactCardProps {
  part: Part;
  met: boolean;
  metCount: number;
  total: number;
}

export default function FactCard({ part, met, metCount, total }: FactCardProps) {
  const source = getSource(part.source);
  return (
    <article className="fact-card" data-testid="fact-card" data-part={part.id} aria-live="polite">
      <header className="fact-head">
        <span className="fact-no" data-testid="fact-no">
          Part {String(part.no).padStart(2, '0')} / {total}
        </span>
        <span className={`fact-met${met ? ' on' : ''}`} data-testid="fact-met">
          {met ? '\u2713 met' : 'new'}
        </span>
      </header>
      <h2 className="fact-name" data-testid="fact-name">
        {part.name}
      </h2>
      {part.aka ? <p className="fact-aka">also called {part.aka}</p> : null}
      <p className="fact-short">{part.short}</p>

      <dl className="fact-rows">
        <div className="fact-row">
          <dt>What it does</dt>
          <dd>{part.what}</dd>
        </div>
        <div className="fact-row">
          <dt>Without it</dt>
          <dd>{part.without}</dd>
        </div>
        <div className="fact-row true">
          <dt>True detail</dt>
          <dd>{part.detail}</dd>
        </div>
      </dl>

      <footer className="fact-foot">
        <span className="fact-source">
          Source:{' '}
          <a href={source.url} target="_blank" rel="noreferrer">
            {source.title}
          </a>
        </span>
        <span className="fact-progress" data-testid="met-count">
          {metCount} of {total} parts met
        </span>
      </footer>
    </article>
  );
}
