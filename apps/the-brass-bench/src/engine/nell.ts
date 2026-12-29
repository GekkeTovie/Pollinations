/**
 * Nell Tumbler, the locksmith at the bench.
 *
 * One chat call per question, on the free Quest-credit text model. Nell is
 * grounded: her system prompt carries only the fact card of the part the
 * visitor selected, and she is told to say so when the card does not answer
 * the question. She never explains how to pick, bypass or break a lock.
 */
import { chat, PollinationsError, TEXT_MODEL, type ChatMessage, type ChatUsage } from './api';
import type { Part } from '../data/lockParts';

/** Questions a signed-out visitor may ask before the sign-in gate opens. */
export const TRIAL_LIMIT = 2;
export const MAX_QUESTION_CHARS = 280;
export const MAX_ANSWER_WORDS = 95;

export interface QaTurn {
  question: string;
  answer: string;
}

/**
 * Local guard: questions about getting past a lock are answered by Nell's
 * refusal without spending a model call.
 */
const LOCK_OWNER = '(?:(?:this|that|my|a|the|our|his|her|their)\\s+)?';
const LOCK_NOUN = '(?:pad)?locks?';
const PICKING_PATTERN = new RegExp(
  `\\b(pick(?:ing|ed|s)?\\s+${LOCK_OWNER}${LOCK_NOUN}|lock\\s*pick\\w*|bypass\\w*|rake|raking|shim\\w*|bump(?:ing)?\\s+${LOCK_OWNER}${LOCK_NOUN}|lock\\s*bump\\w*|drill(?:ing)?\\s+${LOCK_OWNER}${LOCK_NOUN}|break\\s+into|breaking\\s+into|breaking\\s+in|break\\s+in|steal|hotwire|(?:open(?:ing|ed|s)?|unlock(?:ing|ed|s)?|get\\s+(?:in|into|past)|get\\s+(?:it|the\\s+lock|this\\s+lock)\\s+open|break\\s+into)\\b[^.?!]{0,40}\\bwithout\\s+(?:a\\s+|the\\s+|my\\s+)?key|force\\s+(?:it|the\\s+lock|this\\s+lock)\\s+open)\\b`,
  'i',
);

export const PICKING_REFUSAL =
  "Nell rests a hand on the bench. \u201cI\u2019ll show you how a lock is built, not how to get past one you don\u2019t own. Ask me what a part does, and I\u2019ll tell you straight.\u201d";

export function isPickingQuestion(question: string): boolean {
  return PICKING_PATTERN.test(question);
}

/** The bench card Nell is allowed to use for one part. */
export function partCard(part: Part): string {
  const lines = [
    `Part: ${part.name}${part.aka ? ` (also called ${part.aka})` : ''}`,
    `What it does: ${part.what}`,
    `Without it: ${part.without}`,
    `True detail: ${part.detail}`,
  ];
  return lines.join('\n');
}

export const NELL_RULES = [
  'You are Nell Tumbler, a locksmith with thirty years at her bench in a small English workshop.',
  'A visitor is taking a five-pin brass padlock apart on your bench. They tapped one part and asked you about it.',
  'Answer about that part only, using ONLY the bench card below. Do not invent parts, sizes, numbers, dates, materials or history that are not on the card. If the card does not answer the question, say so plainly and point back to what the card does say.',
  'Speak plainly and warmly, like a good apprentice teacher: 2 or 3 short sentences, 80 words at most.',
  'Never explain how to pick, bypass, shim, bump, drill, force or break a lock, and never help anyone open a lock they do not own. If asked, say you only show how locks are built and used.',
  'No markdown, no lists, no emoji, no roleplay actions in asterisks.',
].join(' ');

export const NELL_GREETING =
  'Nell wipes her hands on her apron. \u201cTap a part, and ask me what it\u2019s for. I\u2019ll tell you what\u2019s on the card: nothing more, nothing made up.\u201d';

export function buildNellMessages(part: Part, question: string, history: QaTurn[]): ChatMessage[] {
  const system = `${NELL_RULES}\n\nBench card for the selected part:\n${partCard(part)}`;
  const messages: ChatMessage[] = [{ role: 'system', content: system }];
  const recent = history.slice(-2);
  for (const turn of recent) {
    messages.push({ role: 'user', content: turn.question });
    messages.push({ role: 'assistant', content: turn.answer });
  }
  messages.push({ role: 'user', content: `About ${part.name}: ${question.trim()}` });
  return messages;
}

/** Cut text at a word limit, preferring the last full sentence. */
export function capWords(text: string, maxWords = MAX_ANSWER_WORDS): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  const cut = words.slice(0, maxWords).join(' ');
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (lastStop > cut.length * 0.55) return cut.slice(0, lastStop + 1);
  return `${cut.replace(/[,;:\u2014-]+$/, '')}\u2026`;
}

/** Tidy a raw model answer and cap its length. Returns null when nothing is left. */
export function cleanNellAnswer(raw: string): string | null {
  let text = raw.trim();
  if (!text) return null;
  text = text.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '');
  text = text.replace(/[*_`#]+/g, '');
  text = text.replace(/^(nell|nell tumbler)\s*:\s*/i, '');
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith('\u201c') && text.endsWith('\u201d')))) {
    text = text.slice(1, -1).trim();
  }
  if (!text) return null;
  return capWords(text);
}

export interface AskNellOptions {
  token: string | null;
  part: Part;
  question: string;
  history: QaTurn[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface AskNellResult {
  text: string;
  usage: ChatUsage;
  model: string;
}

/** Ask Nell one question about one part. One text call, no hidden retries. */
export async function askNell({ token, part, question, history, signal, fetchImpl }: AskNellOptions): Promise<AskNellResult> {
  const result = await chat({
    token,
    model: TEXT_MODEL,
    messages: buildNellMessages(part, question, history),
    maxTokens: 220,
    temperature: 0.35,
    reasoningEffort: 'minimal',
    timeoutMs: 60_000,
    signal,
    fetchImpl,
  });
  const text = cleanNellAnswer(result.text);
  if (!text) throw new PollinationsError('bad_output', 'Nell\u2019s answer came back empty.');
  return { text, usage: result.usage, model: result.model };
}

export function nellErrorMessage(error: unknown): string {
  if (error instanceof PollinationsError) {
    switch (error.code) {
      case 'unauthorized':
        return 'Your Pollinations session has ended. Sign in again to keep asking Nell.';
      case 'insufficient':
        return 'Pollinations did not allow that call. Check your Pollen balance or sign in again.';
      case 'rate_limited':
        return 'Nell is swamped at the bench. Wait a moment and ask again.';
      case 'timeout':
        return 'Nell took too long to answer. Ask again in a moment.';
      case 'network':
        return 'Could not reach Pollinations. Check your connection and ask again.';
      case 'bad_output':
        return 'Nell\u2019s answer came back garbled. Ask again.';
      case 'needs_key':
        return 'Sign in with Pollinations Pay to ask Nell.';
      case 'aborted':
        return 'The question was cancelled.';
      default:
        return 'Something went wrong on the way to the bench. Try again.';
    }
  }
  return 'Something went wrong on the way to the bench. Try again.';
}

export function trialLabel(used: number): string {
  const left = Math.max(0, TRIAL_LIMIT - used);
  return `Trial mode: ${left} of ${TRIAL_LIMIT} free questions left`;
}
