import { verdictTone, type Verdict } from '../engine/verdicts';

export function VerdictStamp({ verdict, pending = false }: { verdict?: Verdict; pending?: boolean }) {
  if (pending || !verdict) {
    return (
      <span className="stamp stamp-pending" aria-label="Awaiting ruling">
        Awaiting ruling
      </span>
    );
  }
  return (
    <span className={`stamp stamp-${verdictTone(verdict)}`} data-verdict={verdict}>
      {verdict}
    </span>
  );
}
