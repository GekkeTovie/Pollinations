import { shortDateKey } from './deck';
import { MAX_TOTAL, QUESTIONS_PER_SITTING, tierSquare } from './game';
import type { AnswerRecord } from './types';

/** Spoiler-free share grid: one square per answer by rarity tier, plus the total. */
export function shareGrid(dateKey: string, records: AnswerRecord[], specimen = false): string {
  const squares = records.map((record) => tierSquare(record.tier)).join('');
  const total = records.reduce((sum, record) => sum + record.points, 0);
  const lines = [
    `The Rarity Room${specimen ? ' (specimen)' : ''} · ${shortDateKey(dateKey)}`,
    `${squares || '·'.repeat(QUESTIONS_PER_SITTING)} ${total}/${MAX_TOTAL}`,
    '◆ rarest · ◇ rare · ○ uncommon · □ ordinary · × not valid',
  ];
  return lines.join('\n');
}

export function totalFor(records: AnswerRecord[]): number {
  return records.reduce((sum, record) => sum + record.points, 0);
}

export function finalLine(total: number, sashes: number): string {
  if (total >= 430) return 'The sash is practically stitched to your chair. Madame Odile bows.';
  if (sashes >= 3) return 'Three sashes or more. The society will talk of nothing else until Tuesday.';
  if (sashes >= 1) return 'A sash at midnight. Few leave the Rarity Room with one.';
  if (total >= 260) return 'A stout, respectable night. The candles burn a little brighter.';
  if (total >= 120) return 'A modest night. Madame Odile has seen stranger.';
  return 'The sash stays on the hook, but the tea was hot and the company rare.';
}
