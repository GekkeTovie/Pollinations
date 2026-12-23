import type { Segment } from '../engine/transcript';
import { segmentAnchor } from '../engine/transcript';

export function TranscriptPanel({ segments, sourceLabel }: { segments: Segment[]; sourceLabel: string }) {
  if (segments.length === 0) return null;
  return (
    <section className="record-panel" aria-label="The record">
      <div className="record-head">
        <p className="eyebrow">The record</p>
        <p className="record-source">{sourceLabel}</p>
      </div>
      <ol className="record-lines">
        {segments.map((segment) => (
          <li key={segment.index} id={segmentAnchor(segment.index)} className="record-line">
            <span className="record-mark">{segment.timestamp ?? '—'}</span>
            <span className="record-body">
              {segment.speaker ? <span className="record-speaker">{segment.speaker}</span> : null}
              {segment.text}
            </span>
          </li>
        ))}
      </ol>
      <p className="record-foot">Clerk Wren keeps these lines verbatim. Each count links back to its line.</p>
    </section>
  );
}
