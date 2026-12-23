import { describe, expect, it } from 'vitest';
import {
  JUDGE_SYSTEM_PROMPT,
  LINE_MAX,
  buildJudgeMessages,
  costUsd,
  judgeTrial,
  localRefusal,
  normaliseScore,
  parseVerdict,
  stampFor,
} from './prompts';
import type { Trial } from './trials';

const lineTrial: Trial = { id: 'line-01', mode: 'line', title: 'Apologise to the chair you just broke', brief: 'One line. No grovelling.' };
const doodleTrial: Trial = { id: 'doodle-01', mode: 'doodle', title: 'A lighthouse that has had enough', brief: 'Draw the keeper’s face.' };

function envelope(content: string) {
  return new Response(
    JSON.stringify({
      model: 'openai/gpt-5.4-nano',
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: 300, completion_tokens: 80 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('stampFor and score rounding', () => {
  it('buckets scores into the three stamps', () => {
    expect(stampFor(10)).toBe('Bramble approves');
    expect(stampFor(8)).toBe('Bramble approves');
    expect(stampFor(7.5)).toBe('Needs mustard');
    expect(stampFor(5)).toBe('Needs mustard');
    expect(stampFor(4.5)).toBe('See me after supper');
    expect(stampFor(0)).toBe('See me after supper');
  });

  it('rounds to halves and clamps to 0..10', () => {
    expect(normaliseScore(7.26)).toBe(7.5);
    expect(normaliseScore(7.24)).toBe(7);
    expect(normaliseScore(14)).toBe(10);
    expect(normaliseScore(-3)).toBe(0);
    expect(normaliseScore(Number.NaN)).toBe(0);
  });
});

describe('local refusal screen', () => {
  it('refuses a blank line', () => {
    expect(localRefusal({ mode: 'line', text: '   ', hasDrawing: false })).toContain('thin air');
  });

  it('refuses a line that is too long', () => {
    expect(localRefusal({ mode: 'line', text: 'a'.repeat(LINE_MAX + 1), hasDrawing: false })).toContain('not a sermon');
    expect(localRefusal({ mode: 'line', text: 'a'.repeat(LINE_MAX), hasDrawing: false })).toBeNull();
  });

  it('refuses a blank slate', () => {
    expect(localRefusal({ mode: 'doodle', text: '', hasDrawing: false })).toContain('blank slate');
    expect(localRefusal({ mode: 'doodle', text: '', hasDrawing: true })).toBeNull();
  });

  it('refuses a caption that is too long', () => {
    expect(localRefusal({ mode: 'doodle', text: 'x'.repeat(81), hasDrawing: true })).toContain('caption');
  });

  it('refuses hateful lines and captions, but lets ordinary cheek through', () => {
    expect(localRefusal({ mode: 'line', text: 'I will kill you', hasDrawing: false })).toContain('not parlour talk');
    expect(localRefusal({ mode: 'line', text: 'You retard', hasDrawing: false })).toContain('not parlour talk');
    expect(localRefusal({ mode: 'doodle', text: 'porn', hasDrawing: true })).toContain('not parlour talk');
    expect(localRefusal({ mode: 'line', text: 'Dear chair, I am sorry I broke your leg. Damn.', hasDrawing: false })).toBeNull();
  });
});

describe('parseVerdict', () => {
  it('accepts a good mark', () => {
    const verdict = parseVerdict({ score: 8, verdict: 'Bramble approves', why: 'A neat little joke.', oneTip: 'Name the chair first.' });
    expect(verdict).toEqual({ score: 8, verdict: 'Bramble approves', why: 'A neat little joke.', oneTip: 'Name the chair first.' });
  });

  it('clamps and rounds the score, and trims long strings', () => {
    const verdict = parseVerdict({ score: 15, verdict: 'x'.repeat(80), why: 'y'.repeat(500), oneTip: 'z'.repeat(300) })!;
    expect(verdict.score).toBe(10);
    expect(verdict.verdict.length).toBeLessThanOrEqual(48);
    expect(verdict.why.length).toBeLessThanOrEqual(360);
    expect(verdict.oneTip.length).toBeLessThanOrEqual(140);
  });

  it('accepts numeric strings and snake_case tips', () => {
    const verdict = parseVerdict({ score: '6.5', why: 'Fine.', one_tip: 'Push the image.' })!;
    expect(verdict.score).toBe(6.5);
    expect(verdict.oneTip).toBe('Push the image.');
    expect(verdict.verdict).toBe('Needs mustard');
  });

  it('falls back on missing fields and rejects unusable marks', () => {
    const sparse = parseVerdict({ score: 3, why: 'Too safe.' })!;
    expect(sparse.verdict).toBe('See me after supper');
    expect(sparse.oneTip.length).toBeGreaterThan(0);
    expect(parseVerdict(null)).toBeNull();
    expect(parseVerdict({ score: 'ten', why: 'No.' })).toBeNull();
    expect(parseVerdict({ score: 5, why: '   ' })).toBeNull();
    expect(parseVerdict({ why: 'No score at all.' })).toBeNull();
  });
});

describe('judge messages', () => {
  it('system prompt asks for JSON and the four keys and bans lists', () => {
    expect(JUDGE_SYSTEM_PROMPT).toContain('ONLY a JSON object');
    expect(JUDGE_SYSTEM_PROMPT).toContain('"score"');
    expect(JUDGE_SYSTEM_PROMPT).toContain('"verdict"');
    expect(JUDGE_SYSTEM_PROMPT).toContain('"why"');
    expect(JUDGE_SYSTEM_PROMPT).toContain('"oneTip"');
    expect(JUDGE_SYSTEM_PROMPT.toLowerCase()).toContain('do not use bullet points');
  });

  it('builds a text-only prompt for One Line', () => {
    const messages = buildJudgeMessages({ trial: lineTrial, text: 'Dear chair…', playerName: 'Ada' });
    expect(messages.length).toBe(2);
    expect(messages[0].role).toBe('system');
    expect(typeof messages[1].content).toBe('string');
    expect(messages[1].content as string).toContain('Mode: One Line');
    expect(messages[1].content as string).toContain('Entry (one line): Dear chair…');
    expect(messages[1].content as string).toContain('Player: Ada');
  });

  it('builds a vision prompt with the doodle data URL for Doodle', () => {
    const dataUrl = 'data:image/png;base64,' + 'A'.repeat(200);
    const messages = buildJudgeMessages({ trial: doodleTrial, text: 'It has been on since Tuesday.', doodleDataUrl: dataUrl, playerName: '' });
    const content = messages[1].content;
    expect(Array.isArray(content)).toBe(true);
    if (Array.isArray(content)) {
      expect(content[0]).toEqual({ type: 'text', text: expect.stringContaining('Caption from the player: It has been on since Tuesday.') });
      expect(content[1]).toEqual({ type: 'image_url', image_url: { url: dataUrl, detail: 'low' } });
      expect(content[0].type === 'text' ? content[0].text : '').toContain('Player: The New Guest');
    }
  });
});

describe('judgeTrial', () => {
  it('sends one call with bearer token and the right model, then returns the parsed mark', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
      });
      return envelope(JSON.stringify({ score: 9, verdict: 'Bramble approves', why: 'The chair forgives you.', oneTip: 'Bow once.' }));
    }) as typeof fetch;
    const result = await judgeTrial('sk_test_abc', { trial: lineTrial, text: 'Sorry, chair.', playerName: 'Ada' }, fakeFetch);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe('https://gen.pollinations.ai/v1/chat/completions');
    expect(calls[0].headers.Authorization).toBe('Bearer sk_test_abc');
    expect(calls[0].body.model).toBe('openai/gpt-5.4-nano');
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' });
    expect(result.verdict).toEqual({ score: 9, verdict: 'Bramble approves', why: 'The chair forgives you.', oneTip: 'Bow once.' });
    expect(result.usage).toEqual({ promptTokens: 300, completionTokens: 80 });
  });

  it('retries exactly once on a malformed mark, then gives up', async () => {
    let count = 0;
    const badFetch = (async () => {
      count += 1;
      return envelope(JSON.stringify({ score: 'not a number', why: '' }));
    }) as typeof fetch;
    await expect(judgeTrial('sk_test', { trial: lineTrial, text: 'Hi', playerName: '' }, badFetch)).rejects.toMatchObject({ code: 'bad_output' });
    expect(count).toBe(2);
  });

  it('recovers when the second answer is valid', async () => {
    let count = 0;
    const flutterFetch = (async () => {
      count += 1;
      if (count === 1) return envelope('not json at all');
      return envelope('```json\n{"score": 6.5, "verdict": "Needs mustard", "why": "Almost.", "oneTip": "Try harder."}\n```');
    }) as typeof fetch;
    const result = await judgeTrial('sk_test', { trial: lineTrial, text: 'Hi', playerName: '' }, flutterFetch);
    expect(count).toBe(2);
    expect(result.verdict.score).toBe(6.5);
  });

  it('calculates the list-price cost of a call', () => {
    expect(costUsd({ promptTokens: 1_000_000, completionTokens: 1_000_000 })).toBeCloseTo(0.15 + 0.9375, 6);
    expect(costUsd({ promptTokens: 0, completionTokens: 0 })).toBe(0);
  });
});
