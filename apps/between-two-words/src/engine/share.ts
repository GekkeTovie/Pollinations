import { BURIED_TRIES, BRIDGE_TRIES, bridgePoints, buriedGridLine, buriedPoints, maxTotal, shareGridLine, totalScore } from './game';
import type { DayProgress } from './game';

/** Shareable result text. No answers, only tries, scores and marks. */
export function shareText(progress: DayProgress): string {
  const lines: string[] = [`Between Two Words · ${progress.dateKey}`];
  progress.bridges.forEach((bridge, index) => {
    const mark = bridge.status === 'passed' ? ' ✓' : '';
    lines.push(`Bridge ${index + 1} ${shareGridLine(bridge.guesses.length, BRIDGE_TRIES)} ${bridgePoints(bridge)}${mark}`);
  });
  const buriedMark = progress.buried.status === 'solved' ? ' ✓' : '';
  const buried = progress.buried.status === 'open' ? '—' : String(buriedPoints(progress.buried));
  lines.push(`Buried   ${buriedGridLine(progress.buried.guesses.length, BURIED_TRIES)} ${buried}${buriedMark}`);
  lines.push(`Map total: ${totalScore(progress)} / ${maxTotal(progress.bridges.length)}`);
  return lines.join('\n');
}
