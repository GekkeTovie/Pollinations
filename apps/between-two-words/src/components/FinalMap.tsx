import { useState } from 'react';
import { DIFFICULTY_LABEL } from '../data/content';
import { BURIED_TRIES, BRIDGE_TRIES, bridgePoints, buriedPoints, cartographerNote, maxTotal, totalScore } from '../engine/game';
import type { DayProgress } from '../engine/game';
import { shareText } from '../engine/share';
import { averageScore } from '../engine/stats';
import type { Stats } from '../engine/stats';
import { CompassRose } from './Charts';

export function FinalMap({ progress, stats }: { progress: DayProgress; stats: Stats }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const text = shareText(progress);
  const total = totalScore(progress);
  const max = maxTotal(progress.bridges.length);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  }

  return (
    <section className="board sheet final-map" id="board" aria-labelledby="final-title">
      <div className="final-head">
        <CompassRose size={56} className="final-rose decorative" />
        <div>
          <p className="eyebrow">Final map · Day {progress.mapIndex} · {progress.dateKey}</p>
          <h2 id="final-title">The Cartographer&rsquo;s tally</h2>
        </div>
      </div>

      <div className="final-total">
        <p className="final-score">
          {total}
          <small> / {max}</small>
        </p>
        <p className="final-note">{cartographerNote(total, max)}</p>
      </div>

      <div className="final-grid">
        <table className="tally">
          <caption className="sr-only">Score breakdown for today&rsquo;s map</caption>
          <thead>
            <tr>
              <th scope="col">Leg</th>
              <th scope="col">Result</th>
              <th scope="col">Tries</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {progress.bridges.map((bridge, index) => (
              <tr key={bridge.anchors.join('-')}>
                <th scope="row">
                  Bridge {index + 1}
                  <span className="tally-anchors">
                    {bridge.anchors[0]} &harr; {bridge.anchors[1]}
                  </span>
                </th>
                <td>
                  {bridge.status === 'passed' ? 'Crossed' : 'Closed'} <span className="tally-diff">{DIFFICULTY_LABEL[bridge.difficulty]}</span>
                </td>
                <td>
                  {bridge.guesses.length} / {BRIDGE_TRIES}
                </td>
                <td className="tally-points">{bridgePoints(bridge)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">
                Buried word
                <span className="tally-anchors">{progress.buried.status === 'solved' ? 'dug up' : 'stayed buried'}</span>
              </th>
              <td>{progress.buried.status === 'solved' ? 'Found' : 'Missed'}</td>
              <td>
                {progress.buried.guesses.length} / {BURIED_TRIES}
              </td>
              <td className="tally-points">{buriedPoints(progress.buried)}</td>
            </tr>
          </tbody>
        </table>

        <div className="share-card">
          <h3>Your share card</h3>
          <pre className="share-grid" aria-label="Shareable result">
            {text}
          </pre>
          <div className="share-actions">
            <button type="button" className="btn btn-primary" onClick={copy}>
              {copyState === 'copied' ? 'Copied to clipboard' : 'Copy result'}
            </button>
            <span className="share-status" role="status">
              {copyState === 'failed' ? 'Clipboard is blocked here. Select the text above and copy it by hand.' : ''}
            </span>
          </div>
          <p className="fine-print">The share card shows tries and marks only, never the answers. Spoilers stay off the chart.</p>
        </div>
      </div>

      <div className="stats-row" aria-label="Your chart room record">
        <div className="stat">
          <span className="stat-num">{stats.played}</span>
          <span className="stat-label">maps drawn</span>
        </div>
        <div className="stat">
          <span className="stat-num">{stats.best}</span>
          <span className="stat-label">best map</span>
        </div>
        <div className="stat">
          <span className="stat-num">{averageScore(stats)}</span>
          <span className="stat-label">average</span>
        </div>
        <div className="stat">
          <span className="stat-num">{stats.streak}</span>
          <span className="stat-label">day streak</span>
        </div>
        <div className="stat">
          <span className="stat-num">{stats.bestStreak}</span>
          <span className="stat-label">longest streak</span>
        </div>
      </div>

      <p className="come-back">
        The Cartographer redraws the country at midnight UTC. Your streak keeps counting if you return tomorrow; a new map with three fresh
        bridges and a new buried word will be waiting.
      </p>
    </section>
  );
}
