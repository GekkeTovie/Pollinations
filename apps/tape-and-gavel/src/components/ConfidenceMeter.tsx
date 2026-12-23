import type { Confidence } from '../engine/verdicts';

const ORDER: Confidence[] = ['low', 'medium', 'high'];

export function ConfidenceMeter({ confidence }: { confidence: Confidence }) {
  const level = ORDER.indexOf(confidence) + 1;
  return (
    <span className="confidence" title={`Judge Marrow's confidence: ${confidence}`}>
      <span className="confidence-label">Confidence</span>
      <span className="confidence-dots" aria-hidden="true">
        {ORDER.map((step) => (
          <span key={step} className={`confidence-dot ${ORDER.indexOf(step) < level ? 'on' : ''}`} />
        ))}
      </span>
      <span className="confidence-word">{confidence}</span>
    </span>
  );
}
