import type { CheckedClaim, Claim } from '../engine/verdicts';
import { summariseDocket, verdictTone } from '../engine/verdicts';
import { segmentAnchor, segmentIndexForTimestamp, type Segment } from '../engine/transcript';
import { ConfidenceMeter } from './ConfidenceMeter';
import { EvidenceTags } from './EvidenceTags';
import { VerdictStamp } from './VerdictStamp';

interface PendingClaimProps {
  claim: Claim;
  index: number;
  segments: Segment[];
  active: boolean;
}

function PendingClaim({ claim, index, segments, active }: PendingClaimProps) {
  const lineIndex = segmentIndexForTimestamp(segments, claim.timestamp);
  return (
    <article className={`docket-card docket-pending ${active ? 'is-active' : ''}`} aria-busy={active}>
      <div className="claim-head">
        <span className="count-label">Count {index + 1}</span>
        <VerdictStamp pending />
      </div>
      <h3 className="claim-text">{claim.claim}</h3>
      <blockquote className="claim-quote">
        <span>“{claim.quote}”</span>
        {claim.timestamp ? (
          <a className="record-link" href={`#${segmentAnchor(lineIndex ?? 0)}`}>
            Record {claim.timestamp}
          </a>
        ) : null}
      </blockquote>
      <p className="pending-note">{active ? 'The court is hearing this count…' : 'Waiting for the court…'}</p>
    </article>
  );
}

interface CheckedCardProps {
  claim: CheckedClaim;
  index: number;
  segments: Segment[];
}

function CheckedCard({ claim, index, segments }: CheckedCardProps) {
  const lineIndex = segmentIndexForTimestamp(segments, claim.timestamp);
  return (
    <article className={`docket-card tone-${verdictTone(claim.verdict)}`} id={`claim-${claim.id}`}>
      <div className="claim-head">
        <span className="count-label">Count {index + 1}</span>
        <VerdictStamp verdict={claim.verdict} />
      </div>
      <h3 className="claim-text">{claim.claim}</h3>
      {claim.whyItMatters ? <p className="claim-why">{claim.whyItMatters}</p> : null}
      <blockquote className="claim-quote">
        <span>“{claim.quote}”</span>
        {claim.timestamp ? (
          <a className="record-link" href={`#${segmentAnchor(lineIndex ?? 0)}`} title="Jump to this line in the record">
            Record {claim.timestamp}
          </a>
        ) : null}
      </blockquote>
      <div className="ruling">
        {claim.mode === 'desk' ? (
          <p className="desk-note">
            <strong>Desk check.</strong> No live sources were searched for this ruling.
          </p>
        ) : null}
        <p className="ruling-reason">{claim.reason}</p>
        {claim.searchNote ? <p className="search-note">{claim.searchNote}</p> : null}
      </div>
      <div className="claim-foot">
        <ConfidenceMeter confidence={claim.confidence} />
        <EvidenceTags sources={claim.sources} />
      </div>
      {claim.mode === 'evidence' && claim.sources.length === 0 ? (
        <p className="search-note">The Bailiff found evidence, but the Judge did not lean on a specific source, so none is shown.</p>
      ) : null}
    </article>
  );
}

interface DocketProps {
  claims: Claim[];
  checked: CheckedClaim[];
  segments: Segment[];
  mode: 'evidence' | 'desk';
  checkingIndex: number | null;
  finished: boolean;
}

export function Docket({ claims, checked, segments, mode, checkingIndex, finished }: DocketProps) {
  if (claims.length === 0) return null;
  const summary = summariseDocket(checked);
  const pending = finished ? [] : claims.slice(checked.length);
  return (
    <section className="docket" aria-label="Docket of claims" id="docket">
      <div className="docket-head">
        <div>
          <p className="eyebrow">The docket</p>
          <h2 className="docket-title">
            {checked.length} of {claims.length} {claims.length === 1 ? 'count' : 'counts'} heard
          </h2>
        </div>
        <span className={`mode-pill mode-${mode}`}>{mode === 'evidence' ? 'Evidence check' : 'Desk check'}</span>
      </div>
      {mode === 'desk' ? (
        <p className="desk-banner">
          <strong>Desk check.</strong> You are not signed in, so Bailiff Okafor could not search for live sources.
          These rulings come from the Judge’s own knowledge. Sign in to put evidence on the record.
        </p>
      ) : null}
      {finished && checked.length > 0 ? (
        <div className="summary" aria-live="polite">
          <p className="summary-headline">{summary.headline}</p>
          <ul className="tally">
            {Object.entries(summary.counts)
              .filter(([, count]) => count > 0)
              .map(([verdict, count]) => (
                <li key={verdict} className={`tally-chip tone-${verdictTone(verdict as CheckedClaim['verdict'])}`}>
                  {count} × {verdict}
                </li>
              ))}
          </ul>
        </div>
      ) : null}
      <div className="docket-list">
        {checked.map((claim, index) => (
          <CheckedCard key={claim.id} claim={claim} index={index} segments={segments} />
        ))}
        {pending.map((claim, offset) => {
          const index = checked.length + offset;
          return <PendingClaim key={claim.id} claim={claim} index={index} segments={segments} active={checkingIndex === index} />;
        })}
      </div>
    </section>
  );
}
