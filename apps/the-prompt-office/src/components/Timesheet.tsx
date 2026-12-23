import { ASSIGNMENTS, WEEK_NUMBER } from '../data/assignments';
import { stampFor, totalPoints, type OfficeState } from '../engine/office';
import { Stamp } from './Art';

export function Timesheet({ state }: { state: OfficeState }) {
  const points = totalPoints(state);
  return (
    <section className="timesheet" aria-labelledby="timesheet-title">
      <header className="timesheet__head">
        <h2 id="timesheet-title">Timesheet</h2>
        <p>Week {WEEK_NUMBER} · Room 3B</p>
      </header>
      <ol className="timesheet__list">
        {state.entries.map((entry, index) => {
          const task = ASSIGNMENTS[index];
          const current = state.phase === 'desk' && index === state.currentIndex;
          const stamp = stampFor(entry);
          return (
            <li key={entry.assignmentId} className={current ? 'ts-row ts-row--current' : 'ts-row'}>
              <div className="ts-row__day">
                <span>{task.day.slice(0, 3)}</span>
                {current && <em>on desk</em>}
              </div>
              <div className="ts-row__what">
                <strong>{task.title}</strong>
                <span>
                  {entry.score !== null ? `Marked ${entry.score}/10` : 'Not yet marked'}
                  {entry.points > 0 ? ` · ${entry.points} pts` : ''}
                  {entry.revisions === 2 && entry.status === 'accepted' ? ' · revised' : ''}
                </span>
              </div>
              <Stamp label={stamp.label} tone={stamp.tone} small />
            </li>
          );
        })}
      </ol>
      <div className="timesheet__total">
        <span>Brownie Points</span>
        <strong>{points}</strong>
      </div>
      <p className="timesheet__legend">First-time pass: 10 per mark plus 5. Returned twice: 5 per mark.</p>
    </section>
  );
}
