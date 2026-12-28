import { STEP_LABELS, stepStates, type Phase, type ZibExchange } from '../engine/lesson';

interface StageRibbonProps {
  phase: Phase;
  exchanges: ZibExchange[];
}

/** Four stamped steps across the top of the lesson desk. */
export default function StageRibbon({ phase, exchanges }: StageRibbonProps) {
  const states = stepStates(phase, exchanges);
  return (
    <ol className="ribbon" aria-label="Lesson steps" data-testid="ribbon">
      {STEP_LABELS.map((label, index) => {
        const state = states[index];
        return (
          <li
            key={label}
            className={`ribbon-step ${state}`}
            data-testid={`ribbon-${index}`}
            data-state={state}
            aria-current={state === 'now' ? 'step' : undefined}
          >
            <span className="ribbon-stamp" aria-hidden="true">
              {state === 'done' ? '\u2713' : index + 1}
            </span>
            <span className="ribbon-label">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
