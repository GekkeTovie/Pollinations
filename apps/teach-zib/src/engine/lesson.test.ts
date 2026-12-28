import { describe, expect, it, vi } from 'vitest';
import { PollinationsError, TEXT_MODEL } from './api';
import {
  asksPersonalDetail,
  askZib,
  buildTeachMessages,
  buildTranscript,
  buildTryMessages,
  canSpendTrial,
  canTry,
  capWords,
  cleanLine,
  computeStep,
  getKind,
  isLessonKind,
  isPendingQuestion,
  KINDS,
  lessonErrorMessage,
  MAX_ATTEMPTS,
  MAX_NOTES,
  MAX_QUESTIONS,
  MAX_REPLIES,
  MAX_TOPIC,
  MIN_NOTES,
  normalizeQuestion,
  parseTeachPayload,
  parseTryPayload,
  repliesUsed,
  SAFE_FALLBACK_QUESTION,
  stampFor,
  STEP_LABELS,
  stepStates,
  TEACH_FORMAT,
  TRIAL_LIMIT,
  trialLabel,
  tryZib,
  TRY_FORMAT,
  validateSetup,
  verdictLabel,
  ZIB_SAFETY,
  ZIB_VOICE,
  type Attempt,
  type ZibExchange,
} from './lesson';

function chatReply(content: string): Response {
  return new Response(
    JSON.stringify({
      model: TEXT_MODEL,
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: 200, completion_tokens: 60 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

const EXCHANGES: ZibExchange[] = [
  { reaction: 'A loop! I will go slowly.', question: 'Which part is the standing part?', answer: 'The long part of the rope.' },
  { reaction: 'Got it.', question: 'Same little loop?', answer: 'Yes, the same one.' },
];

describe('lesson kinds', () => {
  it('offers four kinds of thing to teach, each with a label and an example', () => {
    expect(KINDS.map((k) => k.id)).toEqual(['skill', 'word', 'game', 'idea']);
    for (const kind of KINDS) {
      expect(kind.label.length).toBeGreaterThan(5);
      expect(kind.blurb.length).toBeGreaterThan(20);
      expect(kind.placeholder.length).toBeGreaterThan(10);
      expect(isLessonKind(kind.id)).toBe(true);
    }
    expect(getKind('game').label).toBe('A game or its rules');
    expect(isLessonKind('dance')).toBe(false);
    expect(isLessonKind(null)).toBe(false);
  });

  it('has one kind per id and falls back safely', () => {
    expect(new Set(KINDS.map((k) => k.id)).size).toBe(4);
    expect(getKind('skill').id).toBe('skill');
  });
});

describe('setup validation', () => {
  it('needs a short title and a real explanation in the learner’s own words', () => {
    expect(validateSetup('', 'A long enough explanation here.')).toMatch(/short title/);
    expect(validateSetup('A', 'A long enough explanation here.')).toMatch(/short title/);
    expect(validateSetup('x'.repeat(MAX_TOPIC + 1), 'A long enough explanation here.')).toMatch(/under 60/);
    expect(validateSetup('How to tie a bowline', 'too short')).toMatch(/at least 15/);
    expect(validateSetup('How to tie a bowline', ' '.repeat(30))).toMatch(/at least 15/);
    expect(validateSetup('How to tie a bowline', 'x'.repeat(MAX_NOTES + 1))).toMatch(/under 1200/);
    expect(validateSetup('How to tie a bowline', 'Make a small loop, then bring the tail up through it.')).toBeNull();
    expect(validateSetup('  A lesson  ', '  0123456789abcde  ')).toBeNull();
    expect(MIN_NOTES).toBe(15);
  });
});

describe('text helpers', () => {
  it('cleans markdown, fences, wrapping quotes and whitespace', () => {
    expect(cleanLine('**A loop that will not slip!**')).toBe('A loop that will not slip!');
    expect(cleanLine('```json\n"Hello there"\n```')).toBe('Hello there');
    expect(cleanLine('\u201cGrey weather\u201d')).toBe('Grey weather');
    expect(cleanLine('  a   b  ')).toBe('a b');
    expect(cleanLine('')).toBe('');
  });

  it('caps words at the limit, preferring a full sentence', () => {
    const words = Array.from({ length: 60 }, (_, i) => `w${i + 1}`);
    const sentence = `${words.slice(0, 20).join(' ')}. ${words.slice(20).join(' ')}`;
    const capped = capWords(sentence, 30);
    expect(capped.endsWith('.')).toBe(true);
    expect(capped.split(/\s+/).length).toBeLessThanOrEqual(30);
    expect(capWords('short and sweet', 10)).toBe('short and sweet');
    const noStop = capWords(words.join(' '), 25);
    expect(noStop.endsWith('\u2026')).toBe(true);
    expect(noStop.split(/\s+/).length).toBeLessThanOrEqual(25);
  });

  it('normalizes a question to one short line with exactly one question mark', () => {
    expect(normalizeQuestion('Which part is the standing part?')).toBe('Which part is the standing part?');
    expect(normalizeQuestion('**Question:** What is the standing part??')).toBe('What is the standing part?');
    expect(normalizeQuestion('Zib: what does dreich mean')).toBe('what does dreich mean?');
    expect(normalizeQuestion('???')).toBeNull();
    expect(normalizeQuestion('')).toBeNull();
    const long = normalizeQuestion(Array.from({ length: 50 }, (_, i) => `word${i}`).join(' '));
    expect(long).not.toBeNull();
    expect(long?.endsWith('?')).toBe(true);
    expect(long?.match(/\?/g)).toHaveLength(1);
    expect((long ?? '').split(/\s+/).length).toBeLessThanOrEqual(28);
  });
});

describe('the personal-detail guard', () => {
  it('catches questions asking for names or personal details', () => {
    for (const question of [
      'What is your name?',
      "What's your real name?",
      'How old are you?',
      'Where do you live?',
      'What school do you go to?',
      'Can you send me a photo?',
      'What is your email address?',
      'What do your parents do?',
      'What is your phone number?',
      'Tell me your address?',
      'Who are you?',
    ]) {
      expect(asksPersonalDetail(question), question).toBe(true);
    }
  });

  it('lets honest questions about the lesson through', () => {
    for (const question of [
      'Which part is the standing part?',
      'How many cards do I hold?',
      'Is a bowline good for tying to a post?',
      'What does dreich mean?',
      'When I bring the tail back down, does it go through the same little loop?',
      'Does the moon make its own light?',
      'Do I hold the loop or the tail when I pull?',
    ]) {
      expect(asksPersonalDetail(question), question).toBe(false);
    }
  });
});

describe('parsing Zib’s teaching reply', () => {
  it('accepts a reaction and a single question', () => {
    const parsed = parseTeachPayload({ reaction: 'A loop that will not slip!', question: 'Which part is the standing part?' }, 1);
    expect(parsed).toEqual({ reaction: 'A loop that will not slip!', question: 'Which part is the standing part?', guarded: false });
  });

  it('accepts a null question when Zib has enough to try', () => {
    const parsed = parseTeachPayload({ reaction: 'That is clear!', question: null }, 1);
    expect(parsed).toEqual({ reaction: 'That is clear!', question: null, guarded: false });
  });

  it('rejects values that are not a reaction', () => {
    expect(parseTeachPayload(null, 1)).toBeNull();
    expect(parseTeachPayload('hello', 1)).toBeNull();
    expect(parseTeachPayload({ question: 'Why?' }, 1)).toBeNull();
    expect(parseTeachPayload({ reaction: '**', question: null }, 1)).toBeNull();
    expect(parseTeachPayload({ reaction: 'Okay', question: 7 }, 1)).toBeNull();
  });

  it('caps long reactions and long questions', () => {
    const longReaction = Array.from({ length: 80 }, (_, i) => `r${i}`).join(' ');
    const longQuestion = Array.from({ length: 60 }, (_, i) => `q${i}`).join(' ');
    const parsed = parseTeachPayload({ reaction: longReaction, question: longQuestion }, 1);
    expect(parsed).not.toBeNull();
    expect(parsed?.reaction.split(/\s+/).length).toBeLessThanOrEqual(32);
    expect(parsed?.question?.split(/\s+/).length).toBeLessThanOrEqual(28);
  });

  it('replaces a personal question with a safe fallback', () => {
    const parsed = parseTeachPayload({ reaction: 'Curious!', question: 'What is your name?' }, 1);
    expect(parsed?.guarded).toBe(true);
    expect(parsed?.question).toBe(SAFE_FALLBACK_QUESTION);
    expect(asksPersonalDetail(parsed?.question ?? '')).toBe(false);
  });

  it('never allows a third question even if the model sends one', () => {
    const parsed = parseTeachPayload({ reaction: 'More?', question: 'And another thing?' }, MAX_QUESTIONS + 1);
    expect(parsed?.question).toBeNull();
    expect(parsed?.reaction).toBe('More?');
  });

  it('turns a statement without a question mark into a question', () => {
    expect(parseTeachPayload({ reaction: 'Hmm', question: 'Which end do I hold' }, 1)?.question).toBe('Which end do I hold?');
  });
});

describe('parsing Zib’s attempt', () => {
  it('accepts an attempt and a remember line', () => {
    const parsed = parseTryPayload({ attempt: 'I make a small loop and push the tail up through it.', remember: 'Small loop, up, round, down.' });
    expect(parsed).toEqual({ attempt: 'I make a small loop and push the tail up through it.', remember: 'Small loop, up, round, down.' });
  });

  it('rejects incomplete or empty attempts', () => {
    expect(parseTryPayload(null)).toBeNull();
    expect(parseTryPayload({ attempt: 'Only an attempt without a remember line.' })).toBeNull();
    expect(parseTryPayload({ attempt: '   ', remember: 'Something' })).toBeNull();
    expect(parseTryPayload({ attempt: 'Tiny', remember: 'Remember this' })).toBeNull();
    expect(parseTryPayload({ attempt: 'A real attempt with enough words here.', remember: 'ok' })).toBeNull();
  });

  it('caps long attempts and remember lines', () => {
    const attempt = Array.from({ length: 200 }, (_, i) => `step${i}`).join(' ');
    const remember = Array.from({ length: 40 }, (_, i) => `rule${i}`).join(' ');
    const parsed = parseTryPayload({ attempt, remember });
    expect(parsed).not.toBeNull();
    expect(parsed?.attempt.split(/\s+/).length).toBeLessThanOrEqual(110);
    expect(parsed?.remember.split(/\s+/).length).toBeLessThanOrEqual(20);
  });
});

describe('prompts', () => {
  const base = {
    topic: 'How to tie a bowline knot',
    kind: 'skill' as const,
    notes: 'Make a small loop, bring the tail up through it, round the long part, back down the loop.',
  };

  it('gives Zib a friendly voice and a firm no-personal-details rule', () => {
    expect(ZIB_VOICE).toMatch(/Zib/);
    expect(ZIB_VOICE).toMatch(/Fennel-9/);
    expect(ZIB_SAFETY).toMatch(/Never ask for names, ages, school, address, email, family, photos, voice/);
    expect(ZIB_SAFETY).toMatch(/Children may be playing/);
    expect(TEACH_FORMAT).toMatch(/one curious question/);
    expect(TRY_FORMAT).toMatch(/Now you TRY/);
    expect(TRY_FORMAT).toMatch(/do not look anything up/);
  });

  it('writes out the teaching so far, naming skipped questions', () => {
    const transcript = buildTranscript({
      ...base,
      exchanges: [{ reaction: 'Nice', question: 'What is a loop?', answer: '' }],
    });
    expect(transcript).toContain('Topic: How to tie a bowline knot');
    expect(transcript).toContain('Kind of thing: A skill or how-to');
    expect(transcript).toContain("Learner's explanation: Make a small loop");
    expect(transcript).toContain('Zib asked: What is a loop?');
    expect(transcript).toContain('Learner skipped this question.');
    expect(transcript).not.toContain('Learner answered');
  });

  it('builds the question call with question number, transcript and the last-answer warning', () => {
    const messages = buildTeachMessages({ ...base, exchanges: [EXCHANGES[0]], questionNumber: 2 });
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(String(messages[0].content)).toContain('question 2 of 2');
    expect(String(messages[0].content)).toContain(ZIB_SAFETY);
    expect(String(messages[1].content)).toContain('Learner answered: The long part of the rope.');
    expect(String(messages[1].content)).toContain('Ask question 2 of 2');
  });

  it('builds the first attempt without previous-attempt feedback', () => {
    const messages = buildTryMessages({ ...base, exchanges: EXCHANGES, attemptNumber: 1 });
    expect(String(messages[0].content)).toContain('Now you TRY');
    expect(String(messages[0].content)).toContain('first attempt');
    expect(String(messages[1].content)).toContain('Write attempt 1 of 2 now.');
    expect(String(messages[1].content)).not.toContain('Your first attempt:');
  });

  it('builds the second attempt with the first attempt, verdict and the learner’s tip', () => {
    const messages = buildTryMessages({
      ...base,
      exchanges: EXCHANGES,
      attemptNumber: 2,
      previous: { attempt: 'I got stuck after going round the long part.', verdict: 'close', correction: 'Back down through the little loop.' },
    });
    expect(String(messages[0].content)).toContain('second and final attempt');
    const user = String(messages[1].content);
    expect(user).toContain('Your first attempt: I got stuck after going round the long part.');
    expect(user).toContain('The learner marked it: Nearly.');
    expect(user).toContain("The learner's tip: Back down through the little loop.");
    expect(user).toContain('Write attempt 2 of 2 now.');
  });

  it('handles a second attempt without a written tip', () => {
    const messages = buildTryMessages({
      ...base,
      exchanges: EXCHANGES,
      attemptNumber: 2,
      previous: { attempt: 'A first try that missed.', verdict: 'nope', correction: '   ' },
    });
    expect(String(messages[1].content)).toContain('(no extra tip; look again at what the learner already told you)');
  });
});

describe('askZib', () => {
  const base = {
    topic: 'How to play Go Fish',
    kind: 'game' as const,
    notes: 'Ask another player for a rank you already hold. If they have it, you get a pair.',
    exchanges: [],
    questionNumber: 1,
  };

  it('makes one JSON-mode call on the free model and returns the validated reply', async () => {
    const fetchImpl = vi.fn(async () => chatReply(JSON.stringify({ reaction: 'A matching game! I have four hands.', question: 'How many cards do I start with?' })));
    const result = await askZib({ token: 'sk_test', ...base, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result.reaction).toBe('A matching game! I have four hands.');
    expect(result.question).toBe('How many cards do I start with?');
    expect(result.guarded).toBe(false);
    expect(result.usage).toEqual({ promptTokens: 200, completionTokens: 60 });
    expect(result.model).toBe(TEXT_MODEL);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://gen.pollinations.ai/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk_test');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(TEXT_MODEL);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.max_tokens).toBe(320);
    expect(body.temperature).toBe(0.65);
    expect(body.reasoning_effort).toBe('minimal');
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('Never ask for names');
    expect(body.messages[1].content).toContain('Topic: How to play Go Fish');
    expect(body.messages[1].content).toContain('Ask another player for a rank');
  });

  it('sends no Authorization header in trial mode', async () => {
    const fetchImpl = vi.fn(async () => chatReply(JSON.stringify({ reaction: 'Ooh!', question: null })));
    const result = await askZib({ token: null, ...base, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result.question).toBeNull();
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('retries once when Zib replies with unreadable JSON, then succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(chatReply('not json at all'))
      .mockResolvedValueOnce(chatReply(JSON.stringify({ reaction: 'Understood!', question: 'Do I hold seven cards?' })));
    const result = await askZib({ token: null, ...base, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result.question).toBe('Do I hold seven cards?');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('fails cleanly after two unreadable replies', async () => {
    const fetchImpl = vi.fn(async () => chatReply(JSON.stringify({ wrong: true })));
    await expect(askZib({ token: null, ...base, fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toMatchObject({ code: 'bad_output' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('reports a 401 as unauthorized', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'A valid API key is required' } }), { status: 401 }));
    await expect(askZib({ token: null, ...base, fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toMatchObject({ code: 'unauthorized' });
  });
});

describe('tryZib', () => {
  const base = {
    topic: 'How to play Go Fish',
    kind: 'game' as const,
    notes: 'Ask another player for a rank you already hold. If they have it, you get a pair.',
    exchanges: EXCHANGES,
    attemptNumber: 2,
    previous: { attempt: 'I ask for any card at all.', verdict: 'close' as const, correction: 'Only ask for a rank you already hold.' },
  };

  it('makes one JSON-mode call with the correction in the user message', async () => {
    const fetchImpl = vi.fn(async () => chatReply(JSON.stringify({ attempt: 'I look at my cards and ask Bo for a seven, because I hold a seven.', remember: 'Ask only for ranks you already hold.' })));
    const result = await tryZib({ token: 'sk_test', ...base, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result.attempt).toContain('I look at my cards');
    expect(result.remember).toBe('Ask only for ranks you already hold.');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://gen.pollinations.ai/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk_test');
    expect(headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(TEXT_MODEL);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.max_tokens).toBe(460);
    expect(body.temperature).toBe(0.7);
    expect(body.messages[0].content).toContain('Now you TRY');
    expect(body.messages[0].content).toContain('second and final attempt');
    expect(body.messages[1].content).toContain("The learner's tip: Only ask for a rank you already hold.");
  });

  it('accepts a successful reply without a token in trial mode', async () => {
    const fetchImpl = vi.fn(async () => chatReply(JSON.stringify({ attempt: 'I make a small loop and thread the tail up through it.', remember: 'Small loop first.' })));
    const result = await tryZib({ token: null, ...base, attemptNumber: 1, previous: undefined, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result.remember).toBe('Small loop first.');
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('throws bad_output when both replies are unreadable', async () => {
    const fetchImpl = vi.fn(async () => chatReply('nope'));
    await expect(tryZib({ token: null, ...base, fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toBeInstanceOf(PollinationsError);
  });
});

describe('flow helpers', () => {
  it('knows when a question is waiting and when Zib can try', () => {
    expect(isPendingQuestion([])).toBe(false);
    expect(canTry([])).toBe(false);
    expect(isPendingQuestion([{ reaction: 'Ooh', question: 'Why?', answer: null }])).toBe(true);
    expect(canTry([{ reaction: 'Ooh', question: 'Why?', answer: null }])).toBe(false);
    expect(canTry([{ reaction: 'Ooh', question: 'Why?', answer: 'Because.' }])).toBe(true);
    expect(canTry([{ reaction: 'Ooh', question: 'Why?', answer: '' }])).toBe(true);
    expect(canTry([{ reaction: 'Ooh', question: null, answer: null }])).toBe(true);
  });

  it('tracks the four-step ribbon', () => {
    expect(computeStep('setup', [])).toBe(0);
    expect(computeStep('teach', [])).toBe(0);
    expect(computeStep('teach', [EXCHANGES[0]])).toBe(1);
    expect(computeStep('try', EXCHANGES)).toBe(2);
    expect(computeStep('card', EXCHANGES)).toBe(3);
    expect(STEP_LABELS).toEqual(['Teach', 'Zib asks', 'Zib tries', 'Lesson card']);
    expect(stepStates('setup', [])).toEqual(['now', 'todo', 'todo', 'todo']);
    expect(stepStates('teach', [EXCHANGES[0]])).toEqual(['done', 'now', 'todo', 'todo']);
    expect(stepStates('card', EXCHANGES)).toEqual(['done', 'done', 'done', 'now']);
  });

  it('counts replies honestly and caps at four', () => {
    expect(MAX_REPLIES).toBe(4);
    expect(repliesUsed('setup', [], [])).toBe(0);
    expect(repliesUsed('teach', [EXCHANGES[0]], [])).toBe(1);
    expect(repliesUsed('try', EXCHANGES, [{ text: 'attempt one', remember: 'rule', correction: null, verdict: null }])).toBe(3);
    expect(repliesUsed('card', EXCHANGES, [1, 2].map((n) => ({ text: `attempt ${n}`, remember: 'rule', correction: null, verdict: null })) as Attempt[])).toBe(4);
  });

  it('labels verdicts, stamps, trials and attempt numbers', () => {
    expect(verdictLabel('nailed')).toBe('Nailed it');
    expect(verdictLabel('close')).toBe('Nearly');
    expect(verdictLabel('nope')).toBe('Not yet');
    const first: Attempt = { text: 't', remember: 'r', correction: null, verdict: 'nailed' };
    const second: Attempt = { text: 't2', remember: 'r2', correction: null, verdict: null };
    expect(stampFor([first])).toBe('Nailed it on the first try');
    expect(stampFor([first, second])).toBe('Nailed it on the second try');
    expect(TRIAL_LIMIT).toBe(2);
    expect(MAX_ATTEMPTS).toBe(2);
    expect(canSpendTrial(0)).toBe(true);
    expect(canSpendTrial(1)).toBe(true);
    expect(canSpendTrial(2)).toBe(false);
    expect(trialLabel(0)).toBe('Trial mode: 2 of 2 free replies left');
    expect(trialLabel(1)).toBe('Trial mode: 1 of 2 free replies left');
    expect(trialLabel(2)).toBe('Trial mode: 0 of 2 free replies left');
    expect(trialLabel(7)).toBe('Trial mode: 0 of 2 free replies left');
  });
});

describe('error copy', () => {
  it('maps every Pollinations error code to calm Zib copy', () => {
    expect(lessonErrorMessage(new PollinationsError('unauthorized', 'x', 401))).toMatch(/session has ended/);
    expect(lessonErrorMessage(new PollinationsError('insufficient', 'x', 402))).toMatch(/Pollen balance/);
    expect(lessonErrorMessage(new PollinationsError('rate_limited', 'x', 429))).toMatch(/breather/);
    expect(lessonErrorMessage(new PollinationsError('timeout', 'x'))).toMatch(/took too long/);
    expect(lessonErrorMessage(new PollinationsError('network', 'x'))).toMatch(/Could not reach Pollinations/);
    expect(lessonErrorMessage(new PollinationsError('bad_output', 'x'))).toMatch(/mumbled/);
    expect(lessonErrorMessage(new PollinationsError('needs_key', 'x'))).toMatch(/Sign in/);
    expect(lessonErrorMessage(new PollinationsError('aborted', 'x'))).toMatch(/cancelled/);
    expect(lessonErrorMessage(new Error('boom'))).toMatch(/went wrong/);
  });
});
