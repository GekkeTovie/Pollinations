import { chatJson, TEXT_MODEL, type ChatMessage, type ChatUsage } from './api';
import type { Trial } from './trials';

export interface Verdict {
  score: number;
  verdict: string;
  why: string;
  oneTip: string;
}

export const VERDICT_MAX = 48;
export const WHY_MAX = 360;
export const TIP_MAX = 140;
export const LINE_MAX = 280;
export const CAPTION_MAX = 80;

/** Prices in USD per million tokens from GET https://gen.pollinations.ai/models, checked 2026-12-23. */
export const PRICE_PROMPT_PER_M = 0.15;
export const PRICE_COMPLETION_PER_M = 0.9375;

export function stampFor(score: number): string {
  if (score >= 8) return 'Bramble approves';
  if (score >= 5) return 'Needs mustard';
  return 'See me after supper';
}

/** Normalise British roundings: whole numbers and halves, 0 to 10. */
export function normaliseScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.min(10, Math.max(0, value));
  return Math.round(clamped * 2) / 2;
}

const HATEFUL_PATTERNS: RegExp[] = [
  /\b(nigg(?:er|a)|fagg?(?:ot)?|kike|chink|spic|wetback|tranny|retard(?:ed)?|towelhead)\w*/i,
  /\b(kill yourself|kys|go die|i(?:'| wi)ll kill|shoot up|behead|lynch|gas the)\b/i,
  /\b(rape|raping|porn|blowjob|handjob|nudes?)\b/i,
];

/**
 * Local screen before any model call. Returns a playful refusal line, or null when the entry is fine.
 * Blank entries and hateful entries never reach Pollinations.
 */
export function localRefusal(input: { mode: 'line' | 'doodle'; text: string; hasDrawing: boolean }): string | null {
  const text = input.text.trim();
  if (input.mode === 'line') {
    if (!text) return 'The Headmaster cannot mark thin air. Write one line first.';
    if (text.length > LINE_MAX) return `One line, not a sermon. Trim it to ${LINE_MAX} characters or fewer.`;
  } else {
    if (!input.hasDrawing) return 'A blank slate is not a doodle. Draw something first — even a bold scribble counts.';
    if (text.length > CAPTION_MAX) return `A caption, not a letter. Keep it under ${CAPTION_MAX} characters.`;
  }
  for (const pattern of HATEFUL_PATTERNS) {
    if (pattern.test(text)) return 'That is not parlour talk. Keep it civil and try again — the red pen is sharp enough already.';
  }
  return null;
}

/** Parse and clamp the Headmaster's JSON. Returns null when the mark is unusable so chatJson retries once. */
export function parseVerdict(value: unknown): Verdict | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  let numeric: number | null = null;
  if (typeof raw.score === 'number' && Number.isFinite(raw.score)) numeric = raw.score;
  else if (typeof raw.score === 'string' && raw.score.trim() !== '' && Number.isFinite(Number(raw.score))) numeric = Number(raw.score);
  if (numeric === null) return null;
  const score = normaliseScore(numeric);
  const why = typeof raw.why === 'string' ? raw.why.trim().slice(0, WHY_MAX) : '';
  if (!why) return null;
  const verdictRaw = typeof raw.verdict === 'string' ? raw.verdict.trim().replace(/[.\s]+$/g, '') : '';
  const verdict = verdictRaw ? verdictRaw.slice(0, VERDICT_MAX) : stampFor(score);
  const tipRaw = typeof raw.oneTip === 'string' ? raw.oneTip.trim().slice(0, TIP_MAX) : typeof raw.one_tip === 'string' ? raw.one_tip.trim().slice(0, TIP_MAX) : '';
  const oneTip = tipRaw || 'Say more with less next time.';
  return { score, verdict, why, oneTip };
}

export const JUDGE_SYSTEM_PROMPT = [
  'You are Headmaster Bramble, host of the after-supper parlour trials at Mrs. Bramble\'s boarding house.',
  'You mark each entry out of ten with a red pen. You are funny, exact, fair and fond of the player. You never insult or belittle them.',
  'Reply with ONLY a JSON object with these keys:',
  '{"score": number 0 to 10 (halves allowed), "verdict": a stamped phrase of at most 5 words, "why": one or two warm, specific sentences of at most 45 words addressed to the player, "oneTip": at most 12 words of practical advice for next time}',
  'Marking guide: 0 = blank, off-topic or hateful; 1-3 = dull or confused; 4-6 = competent; 7-8 = clever or surprising; 9-10 = unforgettable.',
  'Judge only what the trial asked for. Name the best thing in the entry and the one thing that holds it back. Do not use bullet points, markdown or emoji.',
  'If the entry is hateful or unsafe, give it 0 and say plainly in "why" that it is not parlour talk.',
].join(' ');

export interface JudgeInput {
  trial: Trial;
  /** The one line, or the optional caption for a doodle. */
  text: string;
  /** PNG data URL of the doodle for Doodle trials. */
  doodleDataUrl?: string;
  playerName: string;
}

export function buildJudgeMessages({ trial, text, doodleDataUrl, playerName }: JudgeInput): ChatMessage[] {
  const who = playerName.trim() || 'The New Guest';
  if (trial.mode === 'doodle') {
    const caption = text.trim();
    const intro = `Trial: ${trial.title}\nTask: ${trial.brief}\nMode: Doodle (a drawing on a slate, shown as an image)\nPlayer: ${who}\nCaption from the player: ${caption || '(none)'}\nMark the drawing out of ten. Judge what is actually drawn, and mention the caption only if it helps.`;
    return [
      { role: 'system', content: JUDGE_SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: intro },
          { type: 'image_url', image_url: { url: doodleDataUrl ?? '', detail: 'low' } },
        ],
      },
    ];
  }
  const prompt = `Trial: ${trial.title}\nTask: ${trial.brief}\nMode: One Line\nPlayer: ${who}\nEntry (one line): ${text.trim()}\nMark the line out of ten.`;
  return [
    { role: 'system', content: JUDGE_SYSTEM_PROMPT },
    { role: 'user', content: prompt },
  ];
}

export interface JudgeResult {
  verdict: Verdict;
  usage: ChatUsage;
  model: string;
}

export function costUsd(usage: ChatUsage): number {
  return (usage.promptTokens * PRICE_PROMPT_PER_M + usage.completionTokens * PRICE_COMPLETION_PER_M) / 1_000_000;
}

/** One marked trial. chatJson retries once on a malformed answer; there are no other retries. */
export async function judgeTrial(token: string | null | undefined, input: JudgeInput, fetchImpl?: typeof fetch): Promise<JudgeResult> {
  const result = await chatJson<Verdict>({
    token,
    model: TEXT_MODEL,
    messages: buildJudgeMessages(input),
    maxTokens: 420,
    temperature: 0.65,
    timeoutMs: 90_000,
    fetchImpl,
    validate: parseVerdict,
  });
  return { verdict: result.data, usage: result.usage, model: result.model };
}
