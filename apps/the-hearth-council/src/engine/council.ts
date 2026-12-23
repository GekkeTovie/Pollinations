import {
  ALLOWED_TTS_VOICES,
  HOUSE_RULES,
  KEEPER_ID,
  MIN_REGULARS,
  REGULAR_ORDER,
  VOICES,
} from '../data/voices';
import { MAX_QUESTION_CHARS, MIN_QUESTION_CHARS } from '../data/examples';
import {
  chat,
  chatJson,
  parseJsonLoose,
  PollinationsError,
  SPEECH_MODEL,
  TEXT_MODEL,
  type ChatMessage,
  type ChatUsage,
} from './api';
import type {
  CouncilAnswer,
  CouncilResult,
  KeeperNote,
  RegularVoiceId,
  Voice,
  VoiceId,
} from './types';

export const MAX_ANSWER_WORDS = 90;
export const MIN_ANSWER_WORDS = 8;
export const TTS_MODEL = SPEECH_MODEL;
export const KEEPER_MODEL = TEXT_MODEL;

/** List prices in USD per million tokens from GET https://gen.pollinations.ai/models, checked 2026-12-23. */
export const PRICE_PER_MILLION = {
  prompt: 0.15,
  completion: 0.9375,
} as const;

export type QuestionCheck = { ok: true; question: string } | { ok: false; reason: string };

/** Trim, collapse whitespace and cap the question at 240 characters. */
export function sanitizeQuestion(raw: string): QuestionCheck {
  const question = raw.replace(/\s+/g, ' ').trim();
  if (question.length < MIN_QUESTION_CHARS) {
    return { ok: false, reason: 'Write a little more so the table has something to answer.' };
  }
  if (question.length > MAX_QUESTION_CHARS) {
    return { ok: false, reason: `Keep the question under ${MAX_QUESTION_CHARS} characters so everyone gets a fair turn.` };
  }
  return { ok: true, question };
}

/** Keep only real regulars, drop duplicates, put them in clockwise table order. */
export function normalizeSelection(ids: readonly string[]): RegularVoiceId[] {
  const wanted = new Set(ids);
  return REGULAR_ORDER.filter((id) => wanted.has(id));
}

/** Null when the table can be seated, otherwise a sentence for the asker. */
export function selectionIssue(ids: readonly string[]): string | null {
  const count = normalizeSelection(ids).length;
  if (count < MIN_REGULARS) return `Seat at least ${MIN_REGULARS} regulars at the table, or the conversation has no shape.`;
  return null;
}

/** Regulars clockwise, then the Keeper last. */
export function councilSeats(ids: readonly string[]): Voice[] {
  return [...normalizeSelection(ids).map((id) => VOICES[id]), VOICES[KEEPER_ID]];
}

/** Toggle a regular in a selection list. Never removes the last allowed seat. */
export function toggleSeat(ids: readonly RegularVoiceId[], id: RegularVoiceId): RegularVoiceId[] {
  const current = normalizeSelection(ids);
  if (current.includes(id)) {
    if (current.length <= MIN_REGULARS) return current;
    return current.filter((x) => x !== id);
  }
  return normalizeSelection([...current, id]);
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

const LIST_MARKER = /^\s*(?:[-*•–—]\s+|\d+[.)]\s+|[a-z][.)]\s+)/i;
const SPEAKER_PREFIX = /^(?:ilse|brother ansel|ansel|nia|old tobias|tobias|rook|the keeper|keeper)\s*[:\-–—]\s*/i;

/**
 * Turn raw model text into a clean, spoken answer of at most 90 words.
 * Strips markdown and list markers, drops a speaker label, cuts at a sentence
 * boundary when it runs long, and returns null when there is too little left.
 */
export function fitAnswer(raw: string): { text: string; words: number } | null {
  if (typeof raw !== 'string') return null;
  let text = raw.replace(/```[\s\S]*?```/g, ' ').replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text
    .split(/\r?\n/)
    .map((line) => line.replace(LIST_MARKER, ''))
    .join(' ')
    .replace(/\*\*|__|`|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(SPEAKER_PREFIX, '')
    .replace(/^\s*["“](.*)["”]\s*$/s, '$1')
    .trim();
  if (!text) return null;

  let tokens = text.split(' ');
  if (tokens.length < MIN_ANSWER_WORDS) return null;

  if (tokens.length > MAX_ANSWER_WORDS) {
    let cut = -1;
    for (let i = MAX_ANSWER_WORDS - 1; i >= 11; i -= 1) {
      if (/[.!?…]["'”’)]?$/.test(tokens[i])) {
        cut = i + 1;
        break;
      }
    }
    if (cut > 0) {
      tokens = tokens.slice(0, cut);
    } else {
      tokens = tokens.slice(0, MAX_ANSWER_WORDS);
      tokens[MAX_ANSWER_WORDS - 1] = `${tokens[MAX_ANSWER_WORDS - 1].replace(/[,;:]$/, '')}…`;
    }
  }

  let joined = tokens.join(' ').replace(/\s+([,.!?;:])/g, '$1').trim();
  if (!/[.!?…]["'”’)]?$/.test(joined)) joined = `${joined.replace(/[,;:]$/, '')}.`;
  const words = countWords(joined);
  if (words > MAX_ANSWER_WORDS) return null;
  return { text: joined, words };
}

export function buildVoiceMessages(voice: Voice, question: string, present: readonly RegularVoiceId[]): ChatMessage[] {
  const others = present
    .filter((id) => id !== voice.id)
    .map((id) => `${VOICES[id].name} (${VOICES[id].role})`)
    .join(', ');
  const system = [voice.system, HOUSE_RULES].filter(Boolean).join('\n\n');
  const user = [
    `The question on the table: "${question}"`,
    others ? `The other regulars at the table tonight: ${others}. The Keeper takes the chair and sums up after you.` : 'You are the only regular at the table tonight; the Keeper still takes the chair.',
    'Give your answer now, in character, in 2 to 4 sentences and at most 90 words.',
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export const KEEPER_RULES = [
  'You are The Keeper, the chair of the Hearth Council at the lighthouse inn. You are 45 and keep the inn and the light at the end of the mole.',
  'You do not argue a side. You have heard every voice at the table and now you draw the table together for the person who asked.',
  'Reply with one JSON object and nothing else, with exactly these keys:',
  '{"commonThread": "...", "whereItSplits": "...", "oneThingToTry": "...", "closingLine": "..."}',
  'commonThread: 1 to 2 warm, plain sentences on what the voices agree on, grounded in what was said.',
  'whereItSplits: 1 to 2 sentences naming where the table honestly divides, naming voices by name.',
  'oneThingToTry: 1 to 2 sentences with one small, concrete thing the asker could try this week.',
  'closingLine: one short closing sentence, plain and kind, no clichés.',
  'Each value must be under 60 words. Do not use lists or markdown inside the strings. Never mention being an AI.',
  'If the question touches health, safety, the law or money trouble, include a gentle pointer to a real professional or someone the asker trusts.',
].join('\n');

export function buildKeeperMessages(question: string, answers: readonly CouncilAnswer[]): ChatMessage[] {
  const transcript = answers
    .map((answer) => `${VOICES[answer.voiceId].name} (${VOICES[answer.voiceId].role}): ${answer.text}`)
    .join('\n');
  const user = [
    `The question on the table: "${question}"`,
    'What was said around the table, in order:',
    transcript,
    'Now reply with the JSON object only.',
  ].join('\n');
  return [
    { role: 'system', content: KEEPER_RULES },
    { role: 'user', content: user },
  ];
}

function cleanField(value: unknown, maxChars: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastStop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastStop > maxChars * 0.5) return slice.slice(0, lastStop + 1);
  return `${slice.replace(/[,;:\s]+$/, '')}…`;
}

/** Validate the Keeper's JSON object. Returns null when a required block is missing. */
export function validateKeeper(value: unknown): KeeperNote | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const commonThread = cleanField(record.commonThread, 420);
  const whereItSplits = cleanField(record.whereItSplits, 420);
  const oneThingToTry = cleanField(record.oneThingToTry, 420);
  if (!commonThread || !whereItSplits || !oneThingToTry) return null;
  const closingLine = cleanField(record.closingLine, 200) ?? '';
  return { commonThread, whereItSplits, oneThingToTry, closingLine };
}

export function parseKeeperAnswer(raw: string): KeeperNote | null {
  return validateKeeper(parseJsonLoose<unknown>(raw));
}

/** Spoken words for the Keeper card (used by "Hear the table"). */
export function keeperSpeech(note: KeeperNote): string {
  return [note.commonThread, note.whereItSplits, note.oneThingToTry, note.closingLine].filter(Boolean).join(' ');
}

/** The tts-1 voice for a seat. All six are distinct and in the official list. */
export function ttsVoiceFor(id: VoiceId): string {
  const voice = VOICES[id].ttsVoice;
  if (!ALLOWED_TTS_VOICES.has(voice)) {
    throw new Error(`No speech voice is mapped for ${id}.`);
  }
  return voice;
}

export function estimateCostUsd(promptTokens: number, completionTokens: number): number {
  const cost = (promptTokens * PRICE_PER_MILLION.prompt + completionTokens * PRICE_PER_MILLION.completion) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(5)}`;
  return `$${value.toFixed(2)}`;
}

export interface ConveneOptions {
  question: string;
  selected: readonly string[];
  /** The player's Pollinations key from oauth.ts. Live chats need a key; anonymous calls get 401. */
  token: string;
  signal?: AbortSignal;
  onAnswer?: (answer: CouncilAnswer, index: number, total: number) => void;
  onKeeperStart?: () => void;
  fetchImpl?: typeof fetch;
}

export interface ConveneOutcome extends CouncilResult {
  usage: ChatUsage;
}

/**
 * Run one council: every seated regular answers in order, then the Keeper sums up.
 * Makes exactly selected + 1 calls. No hidden retries beyond one Keeper JSON shape retry.
 */
export async function conveneCouncil({
  question,
  selected,
  token,
  signal,
  onAnswer,
  onKeeperStart,
  fetchImpl,
}: ConveneOptions): Promise<ConveneOutcome> {
  const check = sanitizeQuestion(question);
  if (!check.ok) throw new PollinationsError('bad_output', check.reason);
  const issue = selectionIssue(selected);
  if (issue) throw new PollinationsError('bad_output', issue);

  const regulars = normalizeSelection(selected);
  const answers: CouncilAnswer[] = [];
  let promptTokens = 0;
  let completionTokens = 0;
  let model = TEXT_MODEL;

  for (let index = 0; index < regulars.length; index += 1) {
    const voice = VOICES[regulars[index]];
    if (signal?.aborted) throw new PollinationsError('aborted', 'The council was interrupted.');
    const reply = await chat({
      token,
      model: TEXT_MODEL,
      messages: buildVoiceMessages(voice, check.question, regulars),
      maxTokens: 320,
      temperature: 0.8,
      reasoningEffort: 'minimal',
      signal,
      fetchImpl,
    });
    model = reply.model;
    const fitted = fitAnswer(reply.text);
    if (!fitted) {
      throw new PollinationsError('bad_output', `${voice.name} did not give a usable answer. Try once more.`);
    }
    const answer: CouncilAnswer = {
      voiceId: voice.id as RegularVoiceId,
      text: fitted.text,
      words: fitted.words,
      model: reply.model,
      promptTokens: reply.usage.promptTokens,
      completionTokens: reply.usage.completionTokens,
    };
    promptTokens += reply.usage.promptTokens;
    completionTokens += reply.usage.completionTokens;
    answers.push(answer);
    onAnswer?.(answer, index, regulars.length);
  }

  if (signal?.aborted) throw new PollinationsError('aborted', 'The council was interrupted.');
  onKeeperStart?.();
  const keeperReply = await chatJson<KeeperNote>({
    token,
    model: KEEPER_MODEL,
    messages: buildKeeperMessages(check.question, answers),
    maxTokens: 700,
    temperature: 0.5,
    reasoningEffort: 'minimal',
    signal,
    fetchImpl,
    validate: validateKeeper,
  });
  promptTokens += keeperReply.usage.promptTokens;
  completionTokens += keeperReply.usage.completionTokens;

  const result: ConveneOutcome = {
    question: check.question,
    answers,
    keeper: keeperReply.data,
    keeperModel: keeperReply.model,
    model,
    calls: regulars.length + 1,
    promptTokens,
    completionTokens,
    costUsd: estimateCostUsd(promptTokens, completionTokens),
    usage: { promptTokens, completionTokens },
  };
  return result;
}
