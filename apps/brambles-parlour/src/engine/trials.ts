import deck from '../../community/trials.json';

export type TrialMode = 'line' | 'doodle';

export interface Trial {
  id: string;
  mode: TrialMode;
  title: string;
  brief: string;
}

export interface Guest {
  id: string;
  name: string;
  role: string;
  note: string;
  min: number;
  max: number;
}

export interface ScoreRow {
  id: string;
  name: string;
  isPlayer: boolean;
  scores: Array<number | null>;
  total: number;
  rank: number;
}

export const GUESTS: Guest[] = [
  { id: 'widow', name: 'The Widow Pemberton', role: 'Retired tragedy actress', note: 'Scores generously when a line has drama in it.', min: 4, max: 9 },
  { id: 'colonel', name: 'The Colonel', role: 'Retired from somewhere official', note: 'Likes brevity and a well-aimed verb.', min: 3, max: 8 },
  { id: 'twins', name: 'The Twins', role: 'Two for the price of one', note: 'They confer. It counts as one guest and one score.', min: 5, max: 9 },
  { id: 'poet', name: 'The Poet', role: 'Between commissions', note: 'Marks an image highly, even when it makes no sense.', min: 3, max: 9 },
  { id: 'dog', name: 'The Dog', role: 'Belongs to nobody', note: 'Scores 2. Every time. Bramble has given up asking.', min: 2, max: 2 },
];

export const PLAYER_ID = 'player';
export const ROUNDS_PER_SITTING = 5;
export const DAILY_LINE_ROUNDS = 3;
export const DAILY_DOODLE_ROUNDS = 2;

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Small deterministic PRNG (mulberry32). Same seed, same sequence, everywhere. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface TrialDeck {
  version: number;
  trials: Trial[];
}

/** Check the deck once at load. A broken deck should fail loudly in tests, not in front of a player. */
export function validateDeck(input: unknown): TrialDeck | null {
  if (!input || typeof input !== 'object') return null;
  const record = input as Record<string, unknown>;
  if (!Array.isArray(record.trials)) return null;
  const seen = new Set<string>();
  const trials: Trial[] = [];
  for (const raw of record.trials) {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || !/^(line|doodle)-\d+$/.test(item.id)) return null;
    if (seen.has(item.id)) return null;
    seen.add(item.id);
    if (item.mode !== 'line' && item.mode !== 'doodle') return null;
    if (typeof item.title !== 'string' || item.title.trim().length < 3) return null;
    if (typeof item.brief !== 'string' || item.brief.trim().length < 3) return null;
    trials.push({ id: item.id, mode: item.mode, title: item.title.trim(), brief: item.brief.trim() });
  }
  const lines = trials.filter((t) => t.mode === 'line').length;
  const doodles = trials.filter((t) => t.mode === 'doodle').length;
  if (lines < DAILY_LINE_ROUNDS || doodles < DAILY_DOODLE_ROUNDS) return null;
  if (lines + doodles !== trials.length) return null;
  return { version: typeof record.version === 'number' ? record.version : 1, trials };
}

const DECK: TrialDeck = (() => {
  const checked = validateDeck(deck);
  if (!checked) throw new Error('The trial deck in community/trials.json is not valid.');
  return checked;
})();

export function allTrials(): Trial[] {
  return DECK.trials;
}

/** UTC date as YYYY-MM-DD. The sitting changes at midnight UTC for everyone at once. */
export function utcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** Draw five trials for a seed: 3 One Line and 2 Doodle, in a fixed, friendly rhythm. */
export function drawSitting(seed: string, source: Trial[] = DECK.trials): Trial[] {
  const rand = mulberry32(fnv1a(seed));
  const lines = shuffle(source.filter((t) => t.mode === 'line'), rand);
  const doodles = shuffle(source.filter((t) => t.mode === 'doodle'), rand);
  const picked = [
    lines[0],
    doodles[0],
    lines[1],
    lines[2],
    doodles[1],
  ];
  return picked.filter((t): t is Trial => Boolean(t));
}

export function dailySitting(dayKey: string, source: Trial[] = DECK.trials): Trial[] {
  return drawSitting(`bramble:${dayKey}`, source);
}

export function freeSitting(seed: string, source: Trial[] = DECK.trials): Trial[] {
  return drawSitting(`freeplay:${seed}`, source);
}

/** What the permanent guests scored for a trial. Deterministic for a sitting seed and trial. */
export function guestScore(guest: Guest, seed: string, trialId: string): number {
  if (guest.min === guest.max) return guest.min;
  const rand = mulberry32(fnv1a(`${seed}:${trialId}:${guest.id}`));
  return guest.min + Math.floor(rand() * (guest.max - guest.min + 1));
}

export function guestScoresFor(seed: string, trialId: string): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const guest of GUESTS) scores[guest.id] = guestScore(guest, seed, trialId);
  return scores;
}

/** All guest scores for a sitting: one array per guest, one value per trial in order. */
export function sittingGuestScores(seed: string, trials: Trial[]): Record<string, number[]> {
  const result: Record<string, number[]> = {};
  for (const guest of GUESTS) result[guest.id] = trials.map((t) => guestScore(guest, seed, t.id));
  return result;
}

export interface ScoreRowInput {
  playerName: string;
  trials: Trial[];
  guestTotals: Record<string, number[]>;
  playerScores: Array<number | null>;
}

/** Build the scoreboard: highest total first, ties broken by name. Unplayed rounds count as 0. */
export function buildScoreboard({ playerName, trials, guestTotals, playerScores }: ScoreRowInput): ScoreRow[] {
  const rows: ScoreRow[] = [
    {
      id: PLAYER_ID,
      name: playerName || 'The New Guest',
      isPlayer: true,
      scores: trials.map((_, i) => (typeof playerScores[i] === 'number' ? playerScores[i] : null)),
      total: 0,
      rank: 0,
    },
  ];
  for (const guest of GUESTS) {
    const values = trials.map((_, i) => {
      const value = guestTotals[guest.id]?.[i];
      return typeof value === 'number' ? value : null;
    });
    rows.push({
      id: guest.id,
      name: guest.name,
      isPlayer: false,
      scores: values,
      total: 0,
      rank: 0,
    });
  }
  for (const row of rows) {
    row.total = row.scores.reduce<number>((sum, value) => sum + (typeof value === 'number' ? value : 0), 0);
  }
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  let lastTotal: number | null = null;
  let lastRank = 0;
  rows.forEach((row, index) => {
    if (lastTotal !== null && row.total === lastTotal) {
      row.rank = lastRank;
    } else {
      row.rank = index + 1;
      lastRank = row.rank;
      lastTotal = row.total;
    }
  });
  return rows;
}

/** Share text for the visitors' book and social posts. */
export function sittingShareText(dayKey: string, playerName: string, rows: ScoreRow[], trials: Trial[], playerScores: Array<number | null>): string {
  const me = rows.find((row) => row.isPlayer);
  if (!me) return '';
  const marks = playerScores
    .slice(0, trials.length)
    .map((s) => (typeof s === 'number' ? s : '·'))
    .join('-');
  return `Bramble's Parlour · ${dayKey}\n${playerName || 'The New Guest'}: ${me.total}/${trials.length * 10} (${marks}) · place ${me.rank} of ${rows.length}\nFive silly trials, marked out of ten by Headmaster Bramble.`;
}
