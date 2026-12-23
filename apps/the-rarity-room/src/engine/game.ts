import type { AnswerRecord, Mark, PanelResult, RarityTier, Validity } from './types';

export const PANEL_SIZE = 24;
export const QUESTIONS_PER_SITTING = 5;
export const MAX_POINTS_PER_QUESTION = 100;
export const MIN_VALID_POINTS = 10;
export const MAX_ANSWER_CHARS = 140;
export const MIN_ANSWER_CHARS = 2;
export const MAX_TOTAL = QUESTIONS_PER_SITTING * MAX_POINTS_PER_QUESTION;

/** Words that do not count as a shared meaning when two answers are compared. */
const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'and', 'or', 'that', 'this', 'it', 'is', 'are', 'be',
  'as', 'by', 'from', 'your', 'you', 'my', 'some', 'something', 'one', 'very', 'really', 'just', 'like', 'about',
]);

/** Lowercase, drop diacritics and punctuation, drop leading articles, collapse spaces. */
export function normalizeAnswer(raw: string): string {
  let text = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  text = text.toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9\s-]/g, ' ').replace(/-/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  let changed = true;
  while (changed) {
    changed = false;
    const stripped = text.replace(/^(a|an|the)\s+/, '');
    if (stripped !== text) {
      text = stripped;
      changed = true;
    }
  }
  return text;
}

/** Content words in a normalized answer (used for partial matches). */
export function contentTokens(normalized: string): string[] {
  return normalized
    .split(' ')
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

/**
 * How much one panellist's answer matches the player's answer:
 *  1   = the same answer after normalization ("a hammer" / "Hammer!")
 *  0.5 = partial: one answer contains the other as a whole-word phrase ("watch" / "pocket watch")
 *        or they share at least one content word ("a lemon" / "lemon tree")
 *  0   = otherwise
 */
export function matchWeight(guess: string, panelAnswer: string): 0 | 0.5 | 1 {
  const g = normalizeAnswer(guess);
  const p = normalizeAnswer(panelAnswer);
  if (!g || !p) return 0;
  if (g === p) return 1;
  const gPad = ` ${g} `;
  const pPad = ` ${p} `;
  if (g.length >= 3 && pPad.includes(gPad)) return 0.5;
  if (p.length >= 3 && gPad.includes(pPad)) return 0.5;
  const gTokens = new Set(contentTokens(g));
  if (gTokens.size === 0) return 0;
  for (const token of contentTokens(p)) {
    if (gTokens.has(token)) return 0.5;
  }
  return 0;
}

/** Tier bands on the weighted share of the panel that matched. */
export function tierFor(share: number, validity: Validity): RarityTier {
  if (validity === false) return 'invalid';
  if (share <= 0.125) return 'rarest';
  if (share <= 0.3) return 'rare';
  if (share <= 0.55) return 'uncommon';
  return 'ordinary';
}

/** Points for a valid answer: round(100 * (1 - share)), never below 10. Invalid answers score 0. */
export function pointsFor(share: number, validity: Validity): number {
  if (validity === false) return 0;
  const clamped = Math.min(1, Math.max(0, share));
  return Math.max(MIN_VALID_POINTS, Math.round(MAX_POINTS_PER_QUESTION * (1 - clamped)));
}

/** Compare the player's answer with the 24 panellists' answers. */
export function judgePanel(guess: string, panelAnswers: string[], validity: Validity): PanelResult {
  if (validity === false) {
    return {
      // An invalid answer never polls the panel, so there are no dots to show.
      dots: [],
      full: 0,
      half: 0,
      share: 0,
      points: 0,
      tier: 'invalid',
    };
  }
  const dots = panelAnswers.map((answer) => matchWeight(guess, answer));
  const full = dots.filter((d) => d === 1).length;
  const half = dots.filter((d) => d === 0.5).length;
  const shared = Math.min(panelAnswers.length, PANEL_SIZE);
  const share = shared > 0 ? Math.min(1, (full + half * 0.5) / shared) : 0;
  return {
    dots,
    full,
    half,
    share,
    points: pointsFor(share, validity),
    tier: tierFor(share, validity),
  };
}

/** Local screen before any model call. Returns a reason when the answer is refused. */
export function screenAnswer(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Write an answer before handing the card to Madame Odile.';
  if (trimmed.length < MIN_ANSWER_CHARS) return 'That is a little too short to mark. Write at least a word.';
  if (trimmed.length > MAX_ANSWER_CHARS) return `Keep it under ${MAX_ANSWER_CHARS} characters. The card has no room for more.`;
  return null;
}

/** Parse the marker's JSON reply. Returns null when the shape is unusable. */
export function parseMark(value: unknown): Mark | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const raw = record.valid;
  let validity: Validity | null = null;
  if (raw === true || raw === false) validity = raw;
  else if (typeof raw === 'string') {
    const v = raw.trim().toLowerCase();
    if (v === 'true' || v === 'yes' || v === 'valid') validity = true;
    else if (v === 'false' || v === 'no' || v === 'invalid') validity = false;
    else if (v === 'partial' || v === 'partly') validity = 'partial';
  }
  if (validity === null) return null;
  const reason = typeof record.reason === 'string' && record.reason.trim() ? record.reason.trim().slice(0, 260) : '';
  const remark = typeof record.remark === 'string' && record.remark.trim() ? record.remark.trim().slice(0, 200) : '';
  if (!reason) return null;
  return {
    validity,
    reason,
    remark: remark || fallbackRemark(validity),
  };
}

/** Parse the crowd panel's JSON reply: 24 short answers. */
export function parsePanel(value: unknown): string[] | null {
  let list: unknown = null;
  if (Array.isArray(value)) list = value;
  else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.answers)) list = record.answers;
    else if (Array.isArray(record.panel)) list = record.panel;
  }
  if (!Array.isArray(list)) return null;
  const answers = (list as unknown[])
    .map((item) => (typeof item === 'string' ? item.trim().replace(/\s+/g, ' ').slice(0, 80) : ''))
    .filter((item) => item.length > 0);
  if (answers.length < PANEL_SIZE) return null;
  return answers.slice(0, PANEL_SIZE);
}

export function fallbackRemark(validity: Validity): string {
  if (validity === true) return 'Correct, and said in your own words. The room approves.';
  if (validity === 'partial') return 'Half right. The room will allow it, with a raised eyebrow.';
  return 'Not quite right, I am afraid. The room hears you, but the sash stays on the hook.';
}

/** Madame Odile's fixed line on the rarity tier (shown beside the model's remark). */
export function odileTierLine(tier: RarityTier, points: number): string {
  switch (tier) {
    case 'rarest':
      return `Nobody else at the table said that. ${points} points and the sash is yours.`;
    case 'rare':
      return `Only a few around the table thought of that. ${points} points.`;
    case 'uncommon':
      return `A fair answer, though not unheard of. ${points} points.`;
    case 'ordinary':
      return `Half the room said the same. Correct, and comfortably common: ${points} points.`;
    default:
      return 'No points tonight, but the room likes your nerve.';
  }
}

export function tierLabel(tier: RarityTier): string {
  switch (tier) {
    case 'rarest':
      return 'Rarest';
    case 'rare':
      return 'Rare';
    case 'uncommon':
      return 'Uncommon';
    case 'ordinary':
      return 'Ordinary';
    default:
      return 'Not valid';
  }
}

export function tierSquare(tier: RarityTier): string {
  switch (tier) {
    case 'rarest':
      return '◆';
    case 'rare':
      return '◇';
    case 'uncommon':
      return '○';
    case 'ordinary':
      return '□';
    default:
      return '×';
  }
}

export interface ChatLikeMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** The marker's system prompt. Shared by the app and the community marking guide. */
export const MARKER_SYSTEM_PROMPT =
  'You are the marker for The Rarity Room, a nightly trivia parlour. You receive one open question, the marking notes and a player answer. Decide whether the answer is VALID (true), PARTLY right ("partial") or NOT valid (false) against the marking notes. Be generous to correct synonyms, spelling slips and playful phrasing; be firm on answers that miss the question or name no real thing. Then give "reason": one short, kind sentence to the player explaining the mark. Then give "remark": one playful one-line remark from Madame Odile, the host, about the answer itself (never about rarity or points). Reply with a JSON object only: {"valid": true | false | "partial", "reason": "...", "remark": "..."}.';

export function buildMarkMessages(questionPrompt: string, markingNotes: string, answer: string): ChatLikeMessage[] {
  return [
    { role: 'system', content: MARKER_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Question: ${questionPrompt}\nMarking notes: ${markingNotes}\nPlayer answer: ${answer.trim()}\n\nMark the answer.`,
    },
  ];
}

/** The crowd panel's system prompt. Shared by the app and the community marking guide. */
export const PANEL_SYSTEM_PROMPT =
  'You are the crowd panel for The Rarity Room, a trivia game about how common answers are. You receive one open question. Answer it as 24 different ordinary people would on a quick guess: plain, short answers, mostly from the first things that come to mind. Ordinary people often agree, so let some answers repeat exactly. Use lowercase words or short phrases, at most 5 words each. No numbering, no commentary, no proper names of the panellists. Reply with a JSON object only: {"answers": ["...", "... 24 short answers in total ..."]}.';

export function buildPanelMessages(questionPrompt: string): ChatLikeMessage[] {
  return [
    { role: 'system', content: PANEL_SYSTEM_PROMPT },
    { role: 'user', content: `Question: ${questionPrompt}\n\nGive the 24 panellist answers.` },
  ];
}

export function totalOf(records: AnswerRecord[]): number {
  return records.reduce((sum, record) => sum + record.points, 0);
}

export function countSashes(records: AnswerRecord[]): number {
  return records.filter((record) => record.tier === 'rarest').length;
}
