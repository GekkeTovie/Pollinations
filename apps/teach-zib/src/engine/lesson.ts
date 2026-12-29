/**
 * Teach Zib — the lesson engine.
 *
 * Zib is a curious visitor from planet Fennel-9 who knows nothing about the
 * thing the learner is teaching. The engine is pure and testable: prompts,
 * parsing/validation of Zib's JSON replies, the personal-detail guard, the
 * flow helpers and the two Pollinations calls (askZib, tryZib).
 *
 * A whole lesson is at most four short text replies on the free Quest-credit
 * model: two curious questions and two attempts. Nothing else is ever called.
 */
import { chatJson, PollinationsError, TEXT_MODEL, type ChatMessage, type ChatUsage } from './api';

export type LessonKind = 'skill' | 'word' | 'game' | 'idea';
export type Phase = 'setup' | 'teach' | 'try' | 'card';
export type Verdict = 'nailed' | 'close' | 'nope';

/** Replies a signed-out visitor may use before the sign-in gate opens. */
export const TRIAL_LIMIT = 2;
/** Zib asks at most two curious questions. */
export const MAX_QUESTIONS = 2;
/** Zib tries at most twice (a first go and one more after your tip). */
export const MAX_ATTEMPTS = 2;
/** Hard cap on replies per lesson: 2 questions + 2 attempts. */
export const MAX_REPLIES = 4;

export const MAX_TOPIC = 60;
export const MIN_NOTES = 15;
export const MAX_NOTES = 1200;
export const MAX_ANSWER = 500;
export const MAX_CORRECTION = 300;
export const MAX_QUESTION_WORDS = 28;
export const MAX_REACTION_WORDS = 32;
export const MAX_ATTEMPT_WORDS = 110;
export const MAX_REMEMBER_WORDS = 20;

export interface KindInfo {
  id: LessonKind;
  label: string;
  blurb: string;
  placeholder: string;
}

export const KINDS: KindInfo[] = [
  {
    id: 'skill',
    label: 'A skill or how-to',
    blurb: 'Something you do in steps, like a knot or a kitchen trick.',
    placeholder: 'e.g. How to tie a bowline knot',
  },
  {
    id: 'word',
    label: 'A word or phrase',
    blurb: 'A word from your dialect, a family saying or a bit of slang.',
    placeholder: 'e.g. The word \u201cdreich\u201d (Scots for grey weather)',
  },
  {
    id: 'game',
    label: 'A game or its rules',
    blurb: 'A card game, a playground game or a sport.',
    placeholder: 'e.g. How to play Go Fish',
  },
  {
    id: 'idea',
    label: 'A fact or an idea',
    blurb: 'Something about the world you wish everyone knew.',
    placeholder: 'e.g. Why the moon has phases',
  },
];

export function isLessonKind(value: unknown): value is LessonKind {
  return value === 'skill' || value === 'word' || value === 'game' || value === 'idea';
}

export function getKind(id: LessonKind): KindInfo {
  return KINDS.find((kind) => kind.id === id) ?? KINDS[0];
}

export interface ZibExchange {
  reaction: string;
  question: string | null;
  /** null while the question is waiting for an answer; '' when the learner skipped it. */
  answer: string | null;
}

export interface Attempt {
  text: string;
  remember: string;
  correction: string | null;
  verdict: Verdict | null;
}

export function isPendingQuestion(exchanges: ZibExchange[]): boolean {
  const last = exchanges[exchanges.length - 1];
  return Boolean(last && last.question !== null && last.answer === null);
}

/** True once Zib has read something from the learner and no question is waiting. */
export function canTry(exchanges: ZibExchange[]): boolean {
  return exchanges.length > 0 && !isPendingQuestion(exchanges);
}

/** The step index (0..3) the lesson is on, for the stamp ribbon. */
export function computeStep(phase: Phase, exchanges: ZibExchange[]): number {
  switch (phase) {
    case 'setup':
      return 0;
    case 'teach':
      return exchanges.length === 0 ? 0 : 1;
    case 'try':
      return 2;
    case 'card':
      return 3;
    default:
      return 0;
  }
}

export const STEP_LABELS = ['Teach', 'Zib asks', 'Zib tries', 'Lesson card'] as const;

export function stepStates(phase: Phase, exchanges: ZibExchange[]): Array<'done' | 'now' | 'todo'> {
  const current = computeStep(phase, exchanges);
  return STEP_LABELS.map((_, index) => (index < current ? 'done' : index === current ? 'now' : 'todo'));
}

export function validateSetup(topic: string, notes: string): string | null {
  const cleanTopic = topic.trim();
  const cleanNotes = notes.trim();
  if (cleanTopic.length < 2) return 'Give the lesson a short title first (at least 2 characters).';
  if (cleanTopic.length > MAX_TOPIC) return `Keep the title under ${MAX_TOPIC} characters.`;
  if (cleanNotes.length < MIN_NOTES) return `Tell Zib a little more in your own words (at least ${MIN_NOTES} characters).`;
  if (cleanNotes.length > MAX_NOTES) return `That is a bit long for Zib. Keep it under ${MAX_NOTES} characters.`;
  return null;
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

export function cleanLine(raw: string): string {
  let text = raw.trim();
  text = text.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '');
  text = text.replace(/[*_`#]+/g, '');
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith('\u201c') && text.endsWith('\u201d')))) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

export function capWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  const cut = words.slice(0, maxWords).join(' ');
  const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (lastStop > cut.length * 0.55) return cut.slice(0, lastStop + 1);
  return `${cut.replace(/[,;:\u2014-]+$/, '')}\u2026`;
}

/** Tidy a question into one short line with exactly one question mark. */
export function normalizeQuestion(raw: string): string | null {
  let text = cleanLine(raw).replace(/\?+/g, ' ').trim();
  text = text.replace(/^(question|zib)\s*:\s*/i, '');
  if (!/[a-z]/i.test(text)) return null;
  text = capWords(text, MAX_QUESTION_WORDS).replace(/[\s,;:.\u2014-]+$/, '');
  if (!text) return null;
  return `${text}?`;
}

export const SAFE_FALLBACK_QUESTION = 'Can you give me one small example or a tip that makes it easier?';

/**
 * Guard for Zib's questions: children may play, so Zib may never ask for a
 * name, age, school, address, contact detail, photo or family information.
 */
const PERSONAL_PATTERN =
  /\b(your|ur|you)\s+(real\s+|full\s+|last\s+|first\s+)?(name|surname|age|school|address|phone|number|email|e-mail|instagram|snapchat|tiktok|discord|password|photo|picture|selfie|family|parents|mum|mom|dad|birthday|house|home|street|town|city|class|teacher|friends|brothers?|sisters?)\b|\bhow\s+old\s+are\s+you\b|\bwhere\s+(do|did)\s+you\s+live\b|\bwhat\s+school\b|\bwho\s+are\s+you\b|\bwhat'?s\s+your\s+name\b|\bwhat\s+is\s+your\s+name\b|\bsend\s+(me\s+)?a\s+(photo|picture|selfie)\b/i;

export function asksPersonalDetail(text: string): boolean {
  return PERSONAL_PATTERN.test(text);
}

/* ------------------------------------------------------------------ */
/* Parsing Zib's replies                                               */
/* ------------------------------------------------------------------ */

export interface TeachPayload {
  reaction: string;
  question: string | null;
  /** True when Zib asked for a personal detail and the question was replaced. */
  guarded: boolean;
}

export function parseTeachPayload(value: unknown, questionNumber: number): TeachPayload | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.reaction !== 'string') return null;
  const reaction = capWords(cleanLine(record.reaction), MAX_REACTION_WORDS);
  if (!reaction) return null;
  const rawQuestion = record.question;
  if (rawQuestion !== null && rawQuestion !== undefined && typeof rawQuestion !== 'string') return null;
  let question: string | null = null;
  let guarded = false;
  if (typeof rawQuestion === 'string' && questionNumber <= MAX_QUESTIONS) {
    question = normalizeQuestion(rawQuestion);
    if (question && asksPersonalDetail(question)) {
      question = SAFE_FALLBACK_QUESTION;
      guarded = true;
    }
  }
  return { reaction, question, guarded };
}

export interface TryPayload {
  attempt: string;
  remember: string;
}

export function parseTryPayload(value: unknown): TryPayload | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.attempt !== 'string' || typeof record.remember !== 'string') return null;
  const attempt = capWords(cleanLine(record.attempt), MAX_ATTEMPT_WORDS);
  const remember = capWords(cleanLine(record.remember), MAX_REMEMBER_WORDS);
  if (attempt.length < 8 || remember.length < 4) return null;
  return { attempt, remember };
}

/* ------------------------------------------------------------------ */
/* Prompts                                                             */
/* ------------------------------------------------------------------ */

export const ZIB_VOICE =
  'You are Zib, a curious and friendly visitor from planet Fennel-9 who has landed in a seaside town and has one afternoon to learn one earth thing. You know nothing about the topic yet. You are honest, eager and a little literal. You speak in short, warm, bouncy sentences.';

export const ZIB_SAFETY =
  'Never ask for names, ages, school, address, email, family, photos, voice or any other personal detail from anyone. If the learner mentions a personal detail, do not repeat it. Children may be playing.';

export const TEACH_FORMAT =
  'Read what the learner wrote and reply with JSON only, exactly this shape: {"reaction": "one short in-character reaction of at most 25 words", "question": "one curious question of at most 25 words ending with ?"}. Ask ONE question about the thing being taught that you really need before you can try it, or set "question" to null if you have enough. Never ask more than one question, never ask about the learner, and do not explain the topic back yet.';

export const TRY_FORMAT =
  'Now you TRY the thing the learner taught you. Reply with JSON only, exactly this shape: {"attempt": "your honest attempt in 2 to 4 short sentences, first person, at most 100 words", "remember": "one short sentence of at most 18 words: the rule you will try to remember"}. Show yourself doing it: tie the knot step by step, make your first move or play a turn, use the word in a sentence and say what you think it means, or explain the idea back in your own words. Use ONLY what the learner told you; do not look anything up and do not invent extra rules. You may get it slightly wrong, as long as you honestly try.';

export interface TeachInput {
  topic: string;
  kind: LessonKind;
  notes: string;
  exchanges: ZibExchange[];
  questionNumber: number;
}

/** The teaching so far, written out for Zib. Skipped questions are named as skipped. */
export function buildTranscript(input: { topic: string; kind: LessonKind; notes: string; exchanges: ZibExchange[] }): string {
  const lines = [
    `Topic: ${input.topic}`,
    `Kind of thing: ${getKind(input.kind).label}`,
    `Learner's explanation: ${input.notes}`,
  ];
  input.exchanges.forEach((exchange) => {
    if (!exchange.question) return;
    lines.push(`Zib asked: ${exchange.question}`);
    if (exchange.answer === null) return;
    lines.push(exchange.answer ? `Learner answered: ${exchange.answer}` : 'Learner skipped this question.');
  });
  return lines.join('\n');
}

export function buildTeachMessages(input: TeachInput): ChatMessage[] {
  const system = `${ZIB_VOICE} ${ZIB_SAFETY} ${TEACH_FORMAT} This is question ${Math.min(input.questionNumber, MAX_QUESTIONS)} of ${MAX_QUESTIONS}, so after this answer you must try the thing.`;
  const user = `${buildTranscript(input)}\n\nThis is the learner's turn to hear from you. Ask question ${Math.min(input.questionNumber, MAX_QUESTIONS)} of ${MAX_QUESTIONS}, or set "question" to null if you are ready to try.`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export interface TryInput {
  topic: string;
  kind: LessonKind;
  notes: string;
  exchanges: ZibExchange[];
  attemptNumber: number;
  previous?: { attempt: string; verdict: Verdict; correction: string };
}

export function buildTryMessages(input: TryInput): ChatMessage[] {
  const second = input.attemptNumber > 1;
  const system = `${ZIB_VOICE} ${ZIB_SAFETY} ${TRY_FORMAT}${second ? ' This is your second and final attempt. The learner marked your first attempt and gave you a tip: use the tip and fix what was wrong, without inventing anything the learner did not teach you.' : ' This is your first attempt: do your honest best with what the learner told you so far.'}`;
  let user = buildTranscript(input);
  if (second && input.previous) {
    user += `\n\nYour first attempt: ${input.previous.attempt}`;
    user += `\nThe learner marked it: ${verdictLabel(input.previous.verdict)}.`;
    user += `\nThe learner's tip: ${input.previous.correction.trim() || '(no extra tip; look again at what the learner already told you)'}`;
  }
  user += `\n\nWrite attempt ${Math.min(input.attemptNumber, MAX_ATTEMPTS)} of ${MAX_ATTEMPTS} now.`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/* ------------------------------------------------------------------ */
/* Pollinations calls                                                  */
/* ------------------------------------------------------------------ */

export interface ZibCallBase {
  token: string | null;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface ZibReplyMeta {
  usage: ChatUsage;
  model: string;
}

/** One curious reply from Zib: a short reaction and at most one question. */
export async function askZib(
  input: TeachInput & ZibCallBase,
): Promise<{ reaction: string; question: string | null; guarded: boolean; usage: ChatUsage; model: string }> {
  const { token, signal, fetchImpl, ...teach } = input;
  const result = await chatJson<TeachPayload>({
    token,
    model: TEXT_MODEL,
    messages: buildTeachMessages(teach),
    maxTokens: 320,
    temperature: 0.65,
    reasoningEffort: 'minimal',
    timeoutMs: 60_000,
    signal,
    fetchImpl,
    validate: (value) => parseTeachPayload(value, teach.questionNumber),
  });
  return { ...result.data, usage: result.usage, model: result.model };
}

/** One attempt from Zib: a concrete try and the rule it will remember. */
export async function tryZib(input: TryInput & ZibCallBase): Promise<TryPayload & ZibReplyMeta> {
  const { token, signal, fetchImpl, ...attempt } = input;
  const result = await chatJson<TryPayload>({
    token,
    model: TEXT_MODEL,
    messages: buildTryMessages(attempt),
    maxTokens: 460,
    temperature: 0.7,
    reasoningEffort: 'minimal',
    timeoutMs: 60_000,
    signal,
    fetchImpl,
    validate: (value) => parseTryPayload(value),
  });
  return { ...result.data, usage: result.usage, model: result.model };
}

export function lessonErrorMessage(error: unknown): string {
  if (error instanceof PollinationsError) {
    switch (error.code) {
      case 'unauthorized':
        return 'Your Pollinations session has ended. Sign in again to carry on with Zib.';
      case 'insufficient':
        return 'Pollinations did not allow that reply. Check your Pollen balance or sign in again.';
      case 'rate_limited':
        return 'Zib needs a little breather. Wait a moment and try again.';
      case 'timeout':
        return 'Zib took too long to answer. Try that step again.';
      case 'network':
        return 'Could not reach Pollinations. Check your connection and try again.';
      case 'bad_output':
        return 'Zib mumbled something unreadable. Try that step again.';
      case 'needs_key':
        return 'Sign in with Pollinations Pay to keep teaching Zib.';
      case 'aborted':
        return 'That reply was cancelled.';
      default:
        return 'Something went wrong on the way to Zib. Try that step again.';
    }
  }
  return 'Something went wrong on the way to Zib. Try that step again.';
}

/* ------------------------------------------------------------------ */
/* Labels and small flow helpers                                       */
/* ------------------------------------------------------------------ */

export function verdictLabel(verdict: Verdict): string {
  switch (verdict) {
    case 'nailed':
      return 'Nailed it';
    case 'close':
      return 'Nearly';
    case 'nope':
      return 'Not yet';
    default:
      return '';
  }
}

/**
 * The stamp on the lesson card. Only the first attempt gets a learner's verdict, so
 * the second-try stamp names the tip instead of claiming a second "Nailed it".
 */
export function stampFor(attempts: Attempt[]): string {
  return attempts.length <= 1 ? 'Nailed it on the first try' : 'Second try, with your tip';
}

export function canSpendTrial(trialUsed: number): boolean {
  return trialUsed < TRIAL_LIMIT;
}

export function trialLabel(trialUsed: number): string {
  const left = Math.max(0, TRIAL_LIMIT - trialUsed);
  return `Trial mode: ${left} of ${TRIAL_LIMIT} free replies left`;
}

export function repliesUsed(phase: Phase, exchanges: ZibExchange[], attempts: Attempt[]): number {
  const asked = exchanges.length;
  const correctedTries = attempts.length;
  // A lesson can use at most two question replies and two try replies.
  return Math.min(MAX_REPLIES, (phase === 'setup' ? 0 : asked) + correctedTries);
}
