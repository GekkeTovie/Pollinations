import rawDeck from '../../community/puzzle-deck.json';

export type Difficulty = 'gentle' | 'tricky' | 'wild';

export interface BridgeSpec {
  id: string;
  left: string;
  right: string;
  difficulty: Difficulty;
}

export interface BuriedSpec {
  id: string;
  word: string;
  difficulty: Difficulty;
}

export interface DayMap {
  index: number;
  bridges: BridgeSpec[];
  buried: BuriedSpec;
}

export interface PuzzleDeck {
  title: string;
  version: number;
  epoch: string;
  howItWorks: string;
  difficultyTags: Record<Difficulty, string>;
  days: DayMap[];
}

export const DECK = rawDeck as unknown as PuzzleDeck;

const DAY_MS = 86_400_000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** YYYY-MM-DD in UTC. */
export function utcDateKey(date: Date = new Date()): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Milliseconds for midnight UTC of a YYYY-MM-DD key. Throws on malformed keys. */
export function dateKeyToUtcMs(dateKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) throw new Error(`Bad date key: ${dateKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new Error(`Bad date key: ${dateKey}`);
  }
  return ms;
}

/** Whole UTC days since the deck epoch (2026-01-01). Negative before the epoch. */
export function utcDayOffset(dateKey: string, epoch: string = DECK.epoch): number {
  return Math.floor((dateKeyToUtcMs(dateKey) - dateKeyToUtcMs(epoch)) / DAY_MS);
}

/** The map number shown to players: 1 on the epoch day. */
export function mapNumber(dateKey: string, epoch: string = DECK.epoch): number {
  return utcDayOffset(dateKey, epoch) + 1;
}

/** Same UTC date gives the same deck index for every player. */
export function deckIndexFor(dateKey: string, dayCount: number, epoch: string = DECK.epoch): number {
  if (dayCount <= 0) throw new Error('The deck is empty.');
  const offset = utcDayOffset(dateKey, epoch);
  return ((offset % dayCount) + dayCount) % dayCount;
}

/** The map for a UTC date. The deck rotates in order and repeats when it runs out. */
export function pickDay(dateKey: string, deck: PuzzleDeck = DECK): DayMap {
  if (!deck.days || deck.days.length === 0) throw new Error('The deck is empty.');
  return deck.days[deckIndexFor(dateKey, deck.days.length, deck.epoch)];
}

/** Every word the day needs, in one batch: six anchors, then the buried word. */
export function dayWords(day: DayMap): string[] {
  const words: string[] = [];
  for (const bridge of day.bridges) {
    words.push(bridge.left, bridge.right);
  }
  words.push(day.buried.word);
  return words;
}

/** Basic structural checks for the community deck. Returns human-readable problems. */
export function checkDeck(deck: PuzzleDeck = DECK): string[] {
  const problems: string[] = [];
  if (!deck.days || !Array.isArray(deck.days)) return ['The deck has no days array.'];
  try {
    dateKeyToUtcMs(deck.epoch);
  } catch {
    problems.push(`The epoch "${deck.epoch}" is not a YYYY-MM-DD date.`);
  }
  const seenIds = new Set<string>();
  deck.days.forEach((day, dayIndex) => {
    if (day.bridges.length !== 3) problems.push(`Day ${dayIndex + 1} has ${day.bridges.length} bridges instead of 3.`);
    const wordsHere = new Set<string>();
    day.bridges.forEach((bridge, bridgeIndex) => {
      for (const field of ['id', 'left', 'right', 'difficulty'] as const) {
        if (typeof bridge[field] !== 'string' || !bridge[field].trim()) {
          problems.push(`Day ${dayIndex + 1} bridge ${bridgeIndex + 1} is missing ${field}.`);
        }
      }
      if (seenIds.has(bridge.id)) problems.push(`Duplicate bridge id ${bridge.id}.`);
      seenIds.add(bridge.id);
      if (!['gentle', 'tricky', 'wild'].includes(bridge.difficulty)) {
        problems.push(`Day ${dayIndex + 1} bridge ${bridgeIndex + 1} has unknown difficulty ${bridge.difficulty}.`);
      }
      if (bridge.left.toLowerCase() === bridge.right.toLowerCase()) {
        problems.push(`Day ${dayIndex + 1} bridge ${bridgeIndex + 1} uses the same word twice.`);
      }
      wordsHere.add(bridge.left.toLowerCase());
      wordsHere.add(bridge.right.toLowerCase());
    });
    const buried = day.buried;
    if (!buried || typeof buried.word !== 'string' || !buried.word.trim()) {
      problems.push(`Day ${dayIndex + 1} has no buried word.`);
    } else {
      if (seenIds.has(buried.id)) problems.push(`Duplicate buried id ${buried.id}.`);
      seenIds.add(buried.id);
      if (wordsHere.has(buried.word.toLowerCase())) {
        problems.push(`Day ${dayIndex + 1}: the buried word is also an anchor.`);
      }
      if (!['gentle', 'tricky', 'wild'].includes(buried.difficulty)) {
        problems.push(`Day ${dayIndex + 1} buried word has unknown difficulty ${buried.difficulty}.`);
      }
    }
  });
  return problems;
}
