import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildScriptMessages, PAINTER_IDS, painterSystemPrompt } from './painters';
import { PROMPT_CARDS } from './promptCards';
import { SPECIMENS } from './specimens';
import { requestPainting, paintErrorMessage } from '../engine/paint';
import { PollinationsError } from '../engine/api';
import { chatJson } from '../engine/api';

describe('painters', () => {
  it('gives every painter its own allowed colours and a seal', () => {
    for (const id of PAINTER_IDS) {
      const prompt = painterSystemPrompt(id);
      expect(prompt).toMatch(/Allowed colours for you/);
      expect(prompt).toMatch(/seal/);
      expect(prompt).toContain('JSON');
    }
    expect(painterSystemPrompt('vera')).toContain('"vermilion"');
    expect(painterSystemPrompt('vera')).not.toContain('"tomato"');
    expect(painterSystemPrompt('pip')).toContain('"mustard"');
    expect(painterSystemPrompt('moss')).toContain('"sage"');
  });

  it('builds a user message with the trimmed prompt and the seed', () => {
    const messages = buildScriptMessages('pip', '  the last tram  ', 77);
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[1].content).toContain('"the last tram"');
    expect(messages[1].content).toContain('77');
  });
});

describe('prompt cards', () => {
  it('has a non-empty deck with unique ids', () => {
    expect(PROMPT_CARDS.length).toBeGreaterThanOrEqual(8);
    const ids = new Set(PROMPT_CARDS.map((c) => c.id));
    expect(ids.size).toBe(PROMPT_CARDS.length);
    for (const card of PROMPT_CARDS) {
      expect(card.text.trim().length).toBeGreaterThan(3);
      expect(card.mood.trim().length).toBeGreaterThan(2);
    }
  });

  it('matches the open community JSON file', () => {
    const raw = readFileSync(resolve(process.cwd(), 'community/prompt-cards.json'), 'utf8');
    expect(JSON.parse(raw)).toEqual(PROMPT_CARDS);
  });
});

describe('studio specimens', () => {
  it('are valid scripts for their painter', () => {
    expect(SPECIMENS.length).toBe(3);
    for (const specimen of SPECIMENS) {
      expect(specimen.script.strokes.length).toBeGreaterThanOrEqual(15);
      expect(specimen.script.strokes.length).toBeLessThanOrEqual(160);
      expect(specimen.script.painter).toBe(specimen.painter);
    }
  });

  it('include one specimen per painter', () => {
    expect(new Set(SPECIMENS.map((s) => s.painter))).toEqual(new Set(PAINTER_IDS));
  });

  it('notes report the real stroke count', () => {
    for (const specimen of SPECIMENS) {
      expect(specimen.note).toContain(`${specimen.script.strokes.length} strokes`);
    }
  });
});

describe('requestPainting', () => {
  const goodScript = JSON.stringify({
    title: 'Test tower',
    strokes: [
      { kind: 'wash', color: 'ink', x: 0, y: 0, w: 100, h: 50, opacity: 0.2 },
      { kind: 'line', color: 'ink', x1: 10, y1: 10, x2: 90, y2: 90, width: 1 },
      { kind: 'seal', color: 'vermilion', x: 86, y: 88, size: 6, label: 'VV' },
    ],
  });

  function response(content: string) {
    return new Response(
      JSON.stringify({
        model: 'openai/gpt-5.4-nano',
        choices: [{ message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }

  it('returns a checked script and the usage from the model', async () => {
    const fetchImpl = vi.fn(async () => response(goodScript)) as unknown as typeof fetch;
    const result = await requestPainting('sk_test', 'vera', 'a tower', 12, { fetchImpl });
    expect(result.script.title).toBe('Test tower');
    expect(result.script.strokes).toHaveLength(3);
    expect(result.usage).toEqual({ promptTokens: 100, completionTokens: 50 });
    expect(result.check).toEqual({ dropped: 0, clamped: 0, truncated: 0 });
    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[0]).toContain('/v1/chat/completions');
    const body = JSON.parse((call[1] as RequestInit).body as string);
    expect(body.model).toBe('openai/gpt-5.4-nano');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect((call[1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer sk_test' });
  });

  it('retries once on an unusable script and then fails cleanly', async () => {
    const bad = JSON.stringify({ title: 'Nothing', strokes: [] });
    const fetchImpl = vi.fn(async () => response(bad)) as unknown as typeof fetch;
    await expect(requestPainting('sk_test', 'vera', 'nothing', 1, { fetchImpl })).rejects.toMatchObject({ code: 'bad_output' });
    expect((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);
  });

  it('uses chatJson retry for fenced JSON', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async () => {
      calls.push('call');
      return response('```json\n' + goodScript + '\n```');
    }) as unknown as typeof fetch;
    const result = await chatJson({
      token: 'sk_test',
      messages: [{ role: 'user', content: 'hi' }],
      fetchImpl,
      validate: (v) => (v && typeof v === 'object' ? (v as { title: string }) : null),
    });
    expect(result.data.title).toBe('Test tower');
    expect(calls).toHaveLength(1);
  });

  it('maps error codes to calm studio copy', () => {
    expect(paintErrorMessage(new PollinationsError('needs_key', 'x'))).toMatch(/Sign in/);
    expect(paintErrorMessage(new PollinationsError('insufficient', 'x'))).toMatch(/balance|model permissions/i);
    expect(paintErrorMessage(new PollinationsError('rate_limited', 'x'))).toMatch(/busy/);
    expect(paintErrorMessage(new PollinationsError('bad_output', 'Script broke'))).toBe('Script broke');
    expect(paintErrorMessage(new Error('boom'))).toMatch(/snag/);
  });
});
