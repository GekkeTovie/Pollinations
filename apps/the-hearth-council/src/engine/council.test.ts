import { describe, expect, it, vi } from 'vitest';
import { EXAMPLE_QUESTIONS, MAX_QUESTION_CHARS } from '../data/examples';
import { ALLOWED_TTS_VOICES, DEFAULT_SELECTION, KEEPER_ID, MIN_REGULARS, REGULAR_ORDER, VOICES } from '../data/voices';
import {
  buildKeeperMessages,
  buildVoiceMessages,
  conveneCouncil,
  councilSeats,
  countWords,
  estimateCostUsd,
  fitAnswer,
  formatUsd,
  keeperSpeech,
  MAX_ANSWER_WORDS,
  MIN_ANSWER_WORDS,
  normalizeSelection,
  parseKeeperAnswer,
  sanitizeQuestion,
  selectionIssue,
  toggleSeat,
  ttsVoiceFor,
  validateKeeper,
} from './council';
import { PollinationsError } from './api';
import { SPECIMEN } from '../data/specimen';
import type { CouncilAnswer, RegularVoiceId } from './types';

const answerFor: Record<RegularVoiceId, string> = {
  ilse: 'I would take the morning crossing before you decide. Pack one bag, count what you truly use in a week, and then look at the rent you would save. The tide is kinder when you know what you are carrying.',
  ansel: 'You seem to be asking whether a home can be both a shelter and a step back. It can be. Ask yourself which choice you would explain to a younger version of yourself with a straight face. The answer usually lives there.',
  nia: 'Honestly? Friends who only live in the city you are leaving are not worth a second rent payment. Move home, save the money, and let them visit you on the train. If they come once, keep them.',
  tobias: 'A lad I knew at the harbour went back to his mother to save money and stayed six years. Another went back for one year and bought a boat. The difference was whether he wrote down the day he would leave. Set that day before you pack.',
  rook: 'Make it a trial run! Take a week at home with your laptop and see how the mornings feel before you give up the flat. If the week is good, set a moving date and tell your friends it is only two hours away.',
};

const keeperObject = {
  commonThread: 'Everyone at the table agrees the decision is mostly about what you are paying for: shelter or momentum.',
  whereItSplits: 'Ilse and Old Tobias ask what you are really carrying and for how long, while Nia and Rook would rather you move first and find out.',
  oneThingToTry: 'Write the date you would leave the city, then spend one week at home before you give notice.',
  closingLine: 'The door at the end of the mole is never locked for the night.',
};

function chatEnvelope(content: string, promptTokens = 100, completionTokens = 40) {
  return new Response(
    JSON.stringify({
      model: 'openai/gpt-5.4-nano',
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('example questions', () => {
  it('offers five short chips', () => {
    expect(EXAMPLE_QUESTIONS).toHaveLength(5);
  });

  it('every example passes the question check and fits the cap', () => {
    for (const example of EXAMPLE_QUESTIONS) {
      expect(example.label.length).toBeGreaterThan(2);
      expect(example.question.length).toBeLessThanOrEqual(MAX_QUESTION_CHARS);
      const check = sanitizeQuestion(example.question);
      expect(check.ok).toBe(true);
    }
  });
});

describe('sanitizeQuestion', () => {
  it('trims and collapses whitespace', () => {
    expect(sanitizeQuestion('  Should   I   stay?  ')).toEqual({ ok: true, question: 'Should I stay?' });
  });

  it('rejects a question that is too short', () => {
    const check = sanitizeQuestion('  hi ');
    expect(check.ok).toBe(false);
  });

  it('rejects a question over the cap', () => {
    const check = sanitizeQuestion('x'.repeat(MAX_QUESTION_CHARS + 1));
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toContain(String(MAX_QUESTION_CHARS));
  });
});

describe('seating the table', () => {
  it('keeps regulars in clockwise order and drops duplicates and strangers', () => {
    expect(normalizeSelection(['keeper', 'rook', 'ilse', 'rook', 'bogus'])).toEqual(['ilse', 'rook']);
  });

  it('needs at least three regulars', () => {
    expect(selectionIssue(['ilse', 'ansel'])).toContain(String(MIN_REGULARS));
    expect(selectionIssue(['ilse', 'ansel', 'nia'])).toBeNull();
    expect(selectionIssue(['ilse', 'ansel', 'nia', 'tobias', 'rook'])).toBeNull();
  });

  it('always seats the Keeper last', () => {
    const seats = councilSeats(['rook', 'ilse', 'nia']);
    expect(seats.map((v) => v.id)).toEqual(['ilse', 'nia', 'rook', KEEPER_ID]);
    expect(seats[seats.length - 1].name).toBe('The Keeper');
  });

  it('default selection gives four regulars plus the Keeper', () => {
    expect(DEFAULT_SELECTION).toHaveLength(4);
    expect(councilSeats(DEFAULT_SELECTION)).toHaveLength(5);
    expect(DEFAULT_SELECTION.every((id) => REGULAR_ORDER.includes(id))).toBe(true);
  });

  it('toggleSeat adds in order and refuses to drop below three', () => {
    const three: RegularVoiceId[] = ['ilse', 'ansel', 'nia'];
    expect(toggleSeat(three, 'ilse')).toEqual(three);
    expect(toggleSeat(three, 'rook')).toEqual(['ilse', 'ansel', 'nia', 'rook']);
    expect(toggleSeat(['ilse', 'ansel', 'nia', 'rook'], 'ilse')).toEqual(['ansel', 'nia', 'rook']);
  });
});

describe('fitAnswer', () => {
  it('keeps a normal spoken answer', () => {
    const fitted = fitAnswer(answerFor.ilse);
    expect(fitted).not.toBeNull();
    expect(fitted!.words).toBeLessThanOrEqual(MAX_ANSWER_WORDS);
    expect(fitted!.text).toBe(answerFor.ilse);
  });

  it('rejects empty or too-short text', () => {
    expect(fitAnswer('')).toBeNull();
    expect(fitAnswer('   ')).toBeNull();
    expect(fitAnswer('Yes, do it.')).toBeNull();
  });

  it('strips a speaker label, surrounding quotes, markdown and list markers', () => {
    const raw = '**Ilse:** "Take the morning crossing before you decide.\n- Pack one bag and count what you use.\n- Then look at the rent you would save."';
    const fitted = fitAnswer(raw);
    expect(fitted).not.toBeNull();
    expect(fitted!.text.startsWith('Take the morning crossing')).toBe(true);
    expect(fitted!.text).not.toContain('**');
    expect(fitted!.text).not.toContain('- ');
    expect(fitted!.text).not.toContain('Ilse:');
  });

  it('cuts a long answer at the last full sentence inside 90 words', () => {
    const first = 'This is a full sentence that ends cleanly. '.repeat(4).trim();
    const extra = 'word '.repeat(120);
    const fitted = fitAnswer(`${first} ${extra}`);
    expect(fitted).not.toBeNull();
    expect(fitted!.words).toBeLessThanOrEqual(MAX_ANSWER_WORDS);
    expect(fitted!.text.endsWith('cleanly.')).toBe(true);
  });

  it('caps an unpunctuated wall of words at 90 words with an ellipsis', () => {
    const fitted = fitAnswer(Array.from({ length: 140 }, (_, i) => `word${i}`).join(' '));
    expect(fitted).not.toBeNull();
    expect(fitted!.words).toBe(MAX_ANSWER_WORDS);
    expect(fitted!.text.endsWith('…')).toBe(true);
  });

  it('adds a full stop when the model forgot one', () => {
    const fitted = fitAnswer('Pack one bag and count what you truly use in a week before you decide');
    expect(fitted!.text.endsWith('.')).toBe(true);
  });

  it('counts words by whitespace', () => {
    expect(countWords('  one two   three ')).toBe(3);
    expect(countWords('')).toBe(0);
  });
});

describe('messages', () => {
  it('gives each voice its persona, the house rules and the exact question', () => {
    const messages = buildVoiceMessages(VOICES.ilse, 'Should I stay?', ['ilse', 'nia']);
    const system = messages[0].content as string;
    const user = messages[1].content as string;
    expect(messages[0].role).toBe('system');
    expect(system).toContain('You are Ilse, the Ferrywoman');
    expect(system).toContain('at most 90 words');
    expect(user).toContain('"Should I stay?"');
    expect(user).toContain('Nia (the Bowler)');
    expect(user).not.toContain('Ilse (the Ferrywoman)');
  });

  it('builds the Keeper transcript from every answer in order', () => {
    const answers: CouncilAnswer[] = [
      { voiceId: 'ilse', text: 'Crossing first.', words: 2, model: 'm', promptTokens: 1, completionTokens: 1 },
      { voiceId: 'nia', text: 'Move home.', words: 2, model: 'm', promptTokens: 1, completionTokens: 1 },
      { voiceId: 'rook', text: 'Trial run.', words: 2, model: 'm', promptTokens: 1, completionTokens: 1 },
    ];
    const [system, user] = buildKeeperMessages('Should I stay?', answers);
    const systemText = system.content as string;
    const userText = user.content as string;
    expect(systemText).toContain('commonThread');
    expect(systemText).toContain('whereItSplits');
    expect(systemText).toContain('oneThingToTry');
    expect(userText.indexOf('Ilse')).toBeLessThan(userText.indexOf('Nia'));
    expect(userText.indexOf('Nia')).toBeLessThan(userText.indexOf('Rook'));
  });
});

describe('the Keeper note', () => {
  it('accepts a complete object and trims the fields', () => {
    const note = validateKeeper({ ...keeperObject, commonThread: '  Shared ground.  ', closingLine: '  Good night.  ' });
    expect(note).toEqual({ ...keeperObject, commonThread: 'Shared ground.', closingLine: 'Good night.' });
  });

  it('rejects a missing or empty required block', () => {
    expect(validateKeeper({ ...keeperObject, oneThingToTry: '   ' })).toBeNull();
    expect(validateKeeper({ commonThread: 'a', whereItSplits: 'b' })).toBeNull();
    expect(validateKeeper(null)).toBeNull();
    expect(validateKeeper([keeperObject])).toBeNull();
  });

  it('truncates an overlong block instead of rejecting the note', () => {
    const long = `${'A thought that keeps going. '.repeat(40)}`;
    const note = validateKeeper({ ...keeperObject, commonThread: long });
    expect(note).not.toBeNull();
    expect(note!.commonThread.length).toBeLessThanOrEqual(420);
  });

  it('parses fenced JSON from the model', () => {
    const raw = '```json\n' + JSON.stringify(keeperObject) + '\n```';
    expect(parseKeeperAnswer(raw)).toEqual(keeperObject);
  });

  it('returns null for nonsense', () => {
    expect(parseKeeperAnswer('I think they agree, mostly.')).toBeNull();
  });

  it('joins the note into speech with the closing line last', () => {
    const speech = keeperSpeech({ ...keeperObject, closingLine: 'Sleep well.' });
    expect(speech.endsWith('Sleep well.')).toBe(true);
    expect(speech).toContain(keeperObject.oneThingToTry);
  });
});

describe('speech voices', () => {
  it('maps every seat to a distinct tts-1 voice from the official list', () => {
    const ids = [...REGULAR_ORDER, KEEPER_ID] as const;
    const voices = ids.map((id) => ttsVoiceFor(id));
    expect(new Set(voices).size).toBe(ids.length);
    for (const voice of voices) expect(ALLOWED_TTS_VOICES.has(voice)).toBe(true);
  });
});

describe('cost at list prices', () => {
  it('uses the live gpt-5.4-nano prices for the date of the build', () => {
    // 1,000,000 prompt tokens = $0.15; 1,000,000 completion tokens = $0.9375.
    expect(estimateCostUsd(1_000_000, 0)).toBeCloseTo(0.15, 5);
    expect(estimateCostUsd(0, 1_000_000)).toBeCloseTo(0.9375, 5);
    expect(estimateCostUsd(5000, 800)).toBeCloseTo(0.0015, 6);
  });

  it('formats tiny and normal amounts', () => {
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(0.001236)).toBe('$0.00124');
    expect(formatUsd(0.23)).toBe('$0.23');
  });
});

describe('conveneCouncil', () => {
  function stubFetch(options: { badFirstAnswer?: boolean; badKeeperTimes?: number } = {}) {
    let keeperCalls = 0;
    let answerCalls = 0;
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { messages: Array<{ role: string; content: string }>; response_format?: unknown };
      const system = body.messages[0]?.content ?? '';
      if (body.response_format) {
        keeperCalls += 1;
        if (keeperCalls <= (options.badKeeperTimes ?? 0)) return chatEnvelope('{not json');
        return chatEnvelope(JSON.stringify(keeperObject), 500, 120);
      }
      const match = Object.values(VOICES).find((v) => v.system && system.includes(v.system.slice(0, 48)));
      if (!match) throw new Error('Unknown persona in stub');
      answerCalls += 1;
      if (options.badFirstAnswer && answerCalls === 1) return chatEnvelope('Too short.');
      return chatEnvelope(answerFor[match.id as RegularVoiceId], 300, 50);
    });
    return fetchImpl;
  }

  it('seats regulars in order, then the Keeper, and totals usage', async () => {
    const fetchImpl = stubFetch();
    const seen: string[] = [];
    const onKeeperStart = vi.fn();
    const result = await conveneCouncil({
      question: 'Should I move back home?',
      selected: ['rook', 'ilse', 'nia', 'ansel'],
      token: 'sk_test_token',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onAnswer: (answer) => seen.push(answer.voiceId),
      onKeeperStart,
    });

    expect(seen).toEqual(['ilse', 'ansel', 'nia', 'rook']);
    expect(result.answers.map((a) => a.voiceId)).toEqual(['ilse', 'ansel', 'nia', 'rook']);
    expect(result.keeper).toEqual(keeperObject);
    expect(result.calls).toBe(5);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
    expect(onKeeperStart).toHaveBeenCalledTimes(1);
    expect(result.promptTokens).toBe(4 * 300 + 500);
    expect(result.completionTokens).toBe(4 * 50 + 120);
    expect(result.costUsd).toBeCloseTo(estimateCostUsd(1700, 320), 6);
    for (const answer of result.answers) expect(answer.words).toBeLessThanOrEqual(MAX_ANSWER_WORDS);

    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk_test_token');
  });

  it('uses a two-regular selection only for one more than the minimum', async () => {
    const fetchImpl = stubFetch();
    const result = await conveneCouncil({
      question: 'Is it too late to start over at 35?',
      selected: ['ilse', 'ansel', 'nia'],
      token: 'sk_test_token',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.calls).toBe(4);
  });

  it('refuses to convene with too few voices or an empty question', async () => {
    const fetchImpl = stubFetch();
    await expect(
      conveneCouncil({ question: 'Should I stay?', selected: ['ilse', 'ansel'], token: 'sk_test_token', fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toBeInstanceOf(PollinationsError);
    await expect(
      conveneCouncil({ question: 'hi', selected: ['ilse', 'ansel', 'nia'], token: 'sk_test_token', fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toBeInstanceOf(PollinationsError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('stops with a clear error when a voice gives unusable text', async () => {
    const fetchImpl = stubFetch({ badFirstAnswer: true });
    await expect(
      conveneCouncil({ question: 'Should I stay?', selected: ['ilse', 'ansel', 'nia'], token: 'sk_test_token', fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: 'bad_output', message: expect.stringContaining('Ilse') });
  });

  it('retries the Keeper once on a malformed note', async () => {
    const fetchImpl = stubFetch({ badKeeperTimes: 1 });
    const result = await conveneCouncil({
      question: 'Should I stay?',
      selected: ['ilse', 'ansel', 'nia'],
      token: 'sk_test_token',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.keeper).toEqual(keeperObject);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it('gives up after a second malformed Keeper note', async () => {
    const fetchImpl = stubFetch({ badKeeperTimes: 5 });
    await expect(
      conveneCouncil({ question: 'Should I stay?', selected: ['ilse', 'ansel', 'nia'], token: 'sk_test_token', fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: 'bad_output' });
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });
});

describe('hand-written specimen council', () => {
  it('seats four regulars and a Keeper note that pass the same checks as live output', () => {
    expect(SPECIMEN.regulars).toEqual(['ilse', 'ansel', 'nia', 'rook']);
    expect(SPECIMEN.answers).toHaveLength(4);
    expect(sanitizeQuestion(SPECIMEN.question).ok).toBe(true);
    for (const answer of SPECIMEN.answers) {
      expect(answer.words).toBeLessThanOrEqual(MAX_ANSWER_WORDS);
      expect(answer.words).toBeGreaterThanOrEqual(MIN_ANSWER_WORDS);
      expect(fitAnswer(answer.text)).not.toBeNull();
      expect(fitAnswer(answer.text)!.text).toBe(answer.text);
      expect(answer.model).toBe('hand-written specimen');
      expect(answer.promptTokens).toBe(0);
    }
    expect(validateKeeper(SPECIMEN.keeper)).toEqual(SPECIMEN.keeper);
  });
});
