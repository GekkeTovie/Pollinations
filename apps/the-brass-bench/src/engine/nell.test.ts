import { describe, expect, it, vi } from 'vitest';
import { PollinationsError, TEXT_MODEL } from './api';
import { getPart, PARTS } from '../data/lockParts';
import {
  askNell,
  buildNellMessages,
  capWords,
  cleanNellAnswer,
  isPickingQuestion,
  MAX_ANSWER_WORDS,
  MAX_QUESTION_CHARS,
  NELL_GREETING,
  NELL_RULES,
  nellErrorMessage,
  partCard,
  PICKING_REFUSAL,
  TRIAL_LIMIT,
  trialLabel,
} from './nell';

function chatReply(content: string): Response {
  return new Response(
    JSON.stringify({
      model: TEXT_MODEL,
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: 180, completion_tokens: 40 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('the bench card', () => {
  it('carries every fact field of the selected part and nothing else', () => {
    const part = getPart('shear-line');
    const card = partCard(part);
    expect(card).toContain(part.name);
    expect(card).toContain(part.what);
    expect(card).toContain(part.without);
    expect(card).toContain(part.detail);
    expect(card).not.toContain(getPart('cam').what);
  });

  it('is non-empty for all twelve parts', () => {
    expect(PARTS).toHaveLength(12);
    for (const part of PARTS) {
      const card = partCard(part);
      expect(card.length).toBeGreaterThan(120);
      expect(card).toContain(part.name);
    }
  });
});

describe('Nell’s rules and messages', () => {
  const part = getPart('driver-pins');

  it('grounds her on the card and forbids invention and lockpicking', () => {
    expect(NELL_RULES).toMatch(/ONLY the bench card/);
    expect(NELL_RULES).toMatch(/Do not invent/);
    expect(NELL_RULES).toMatch(/Never explain how to pick, bypass, shim, bump, drill, force or break a lock/);
    expect(NELL_RULES).toMatch(/80 words at most/);
    expect(NELL_RULES).toMatch(/Nell Tumbler/);
  });

  it('sends the card as system prompt and the question with the part name last', () => {
    const messages = buildNellMessages(part, '  Why are they all the same length?  ', []);
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(String(messages[0].content)).toContain(part.what);
    expect(String(messages[0].content)).toContain(part.detail);
    expect(messages[1]).toEqual({ role: 'user', content: 'About Driver pins: Why are they all the same length?' });
  });

  it('keeps at most the last two question/answer turns from history', () => {
    const history = [
      { question: 'q1', answer: 'a1' },
      { question: 'q2', answer: 'a2' },
      { question: 'q3', answer: 'a3' },
    ];
    const messages = buildNellMessages(part, 'q4', history);
    expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(messages[1].content).toBe('q2');
    expect(messages[2].content).toBe('a2');
    expect(messages[3].content).toBe('q3');
    expect(messages[4].content).toBe('a3');
    expect(messages[5].content).toBe(`About ${part.name}: q4`);
  });

  it('has a greeting in character', () => {
    expect(NELL_GREETING).toMatch(/Nell/);
    expect(NELL_GREETING).toMatch(/nothing made up/);
  });
});

describe('local picking guard', () => {
  it('refuses questions about getting past a lock', () => {
    for (const question of [
      'How do I pick this lock?',
      'how to pick a lock with a paperclip',
      'Can you teach me lock picking?',
      'How do I open it without a key?',
      'How to open this padlock without a key?',
      'Can you unlock it without the key?',
      'How can I get it open without my key?',
      'How do I get past this lock without a key?',
      'What is the best way to rake this lock?',
      'How do I shim a padlock?',
      'Can you bump this lock?',
      'How to break into my neighbour’s shed?',
      'How do I drill the lock?',
      'how to force it open',
    ]) {
      expect(isPickingQuestion(question), question).toBe(true);
    }
  });

  it('lets honest questions about how the parts work through', () => {
    for (const question of [
      'What does the cam do?',
      'Why are the driver pins all the same length?',
      'What happens if a spring breaks?',
      'Why is the plug a tight fit?',
      'What is a key pin made of?',
      'How does the shackle spring lift the shackle?',
      'Which part is called the tailpiece?',
      'Why does a pin cross the shear line?',
      'Why won’t the plug turn without the key?',
      'How does the lock stay shut without a key?',
      'What holds the shackle without the key?',
      'Why do the springs push down when there is no key in the lock?',
    ]) {
      expect(isPickingQuestion(question), question).toBe(false);
    }
  });

  it('has a polite refusal that stays in character', () => {
    expect(PICKING_REFUSAL).toMatch(/Nell/);
    expect(PICKING_REFUSAL).toMatch(/not how to get past one/);
  });
});

describe('answer cleaning', () => {
  it('strips markdown, labels, fences and wrapping quotes', () => {
    expect(cleanNellAnswer('**Nell:** `The plug turns.`')).toBe('The plug turns.');
    expect(cleanNellAnswer('```text\nThe cam pulls the bolts back.\n```')).toBe('The cam pulls the bolts back.');
    expect(cleanNellAnswer('\u201cThe springs push the pins down.\u201d')).toBe('The springs push the pins down.');
    expect(cleanNellAnswer('Nell Tumbler: A key pin is brass.')).toBe('A key pin is brass.');
  });

  it('rejects empty or punctuation-only replies', () => {
    expect(cleanNellAnswer('')).toBeNull();
    expect(cleanNellAnswer('   ')).toBeNull();
    expect(cleanNellAnswer('```\n\n```')).toBeNull();
    expect(cleanNellAnswer('**')).toBeNull();
  });

  it('caps long answers at the word limit, preferring a full sentence', () => {
    const words = Array.from({ length: MAX_ANSWER_WORDS + 30 }, (_, i) => `word${i + 1}`);
    const sentence = `${words.slice(0, 60).join(' ')}. ${words.slice(60).join(' ')}`;
    const capped = capWords(sentence);
    expect(capped.endsWith('.')).toBe(true);
    expect(capped.split(/\s+/).length).toBeLessThanOrEqual(MAX_ANSWER_WORDS);
    expect(capWords('one two three')).toBe('one two three');
    const noStop = capWords(words.join(' '));
    expect(noStop.endsWith('\u2026')).toBe(true);
    expect(noStop.split(/\s+/).length).toBeLessThanOrEqual(MAX_ANSWER_WORDS);
  });
});

describe('askNell request', () => {
  const part = getPart('springs');

  it('makes one free-model text call and returns the cleaned answer', async () => {
    const fetchImpl = vi.fn(async () => chatReply('**The springs keep the pins down.**'));
    const result = await askNell({
      token: 'sk_test_token',
      part,
      question: 'Why are they needed?',
      history: [],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.text).toBe('The springs keep the pins down.');
    expect(result.model).toBe(TEXT_MODEL);
    expect(result.usage).toEqual({ promptTokens: 180, completionTokens: 40 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://gen.pollinations.ai/v1/chat/completions');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk_test_token');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(TEXT_MODEL);
    expect(body.max_tokens).toBe(220);
    expect(body.temperature).toBe(0.35);
    expect(body.reasoning_effort).toBe('minimal');
    expect(body.response_format).toBeUndefined();
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain(part.what);
    expect(body.messages[1].content).toBe('About Pin springs: Why are they needed?');
  });

  it('sends no Authorization header in trial mode', async () => {
    const fetchImpl = vi.fn(async () => chatReply('Springs push the pins down.'));
    await askNell({ token: null, part, question: 'What do they do?', history: [], fetchImpl: fetchImpl as unknown as typeof fetch });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('throws PollinationsError bad_output when the reply is empty after cleaning', async () => {
    const fetchImpl = vi.fn(async () => chatReply('**'));
    await expect(
      askNell({ token: null, part, question: 'What do they do?', history: [], fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: 'bad_output' });
  });

  it('passes an abort signal through to fetch', async () => {
    const fetchImpl = vi.fn(async () => chatReply('Fine.'));
    const controller = new AbortController();
    await askNell({ token: null, part, question: 'What do they do?', history: [], signal: controller.signal, fetchImpl: fetchImpl as unknown as typeof fetch });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe('error copy and trial counter', () => {
  it('maps every Pollinations error code to calm bench copy', () => {
    expect(nellErrorMessage(new PollinationsError('unauthorized', 'x', 401))).toMatch(/session has ended/);
    expect(nellErrorMessage(new PollinationsError('insufficient', 'x', 402))).toMatch(/Pollen balance/);
    expect(nellErrorMessage(new PollinationsError('rate_limited', 'x', 429))).toMatch(/Wait a moment/);
    expect(nellErrorMessage(new PollinationsError('timeout', 'x'))).toMatch(/took too long/);
    expect(nellErrorMessage(new PollinationsError('network', 'x'))).toMatch(/Could not reach Pollinations/);
    expect(nellErrorMessage(new PollinationsError('bad_output', 'x'))).toMatch(/garbled/);
    expect(nellErrorMessage(new PollinationsError('needs_key', 'x'))).toMatch(/Sign in/);
    expect(nellErrorMessage(new PollinationsError('aborted', 'x'))).toMatch(/cancelled/);
    expect(nellErrorMessage(new Error('boom'))).toMatch(/went wrong/);
  });

  it('labels the trial honestly and never goes below zero', () => {
    expect(TRIAL_LIMIT).toBe(2);
    expect(MAX_QUESTION_CHARS).toBe(280);
    expect(trialLabel(0)).toBe('Trial mode: 2 of 2 free questions left');
    expect(trialLabel(1)).toBe('Trial mode: 1 of 2 free questions left');
    expect(trialLabel(2)).toBe('Trial mode: 0 of 2 free questions left');
    expect(trialLabel(5)).toBe('Trial mode: 0 of 2 free questions left');
  });
});
