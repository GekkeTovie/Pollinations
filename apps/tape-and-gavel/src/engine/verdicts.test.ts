import { describe, expect, it } from 'vitest';
import { SPECIMEN_TRANSCRIPT } from '../data/specimen';
import { PollinationsError } from './api';
import { segmentTranscript } from './transcript';
import {
  applySourceWhitelist,
  clerkMessages,
  domainOf,
  evidenceQuery,
  extractClaims,
  gatherEvidence,
  judgeMessages,
  parseVerdict,
  ruleOnClaim,
  summariseDocket,
  validateClaims,
  validateVerdict,
  verdictTone,
  VERDICTS,
  type CheckedClaim,
  type Claim,
  type Source,
} from './verdicts';

const segments = segmentTranscript(SPECIMEN_TRANSCRIPT);

function fakeFetch(status: number, body: unknown): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;
}

function chatEnvelope(content: string) {
  return {
    model: 'openai/gpt-5.4-nano',
    choices: [{ message: { role: 'assistant', content } }],
    usage: { prompt_tokens: 100, completion_tokens: 40 },
  };
}

describe('claim validation', () => {
  it('accepts well-formed claims and normalises marks to the record', () => {
    const claims = validateClaims(
      {
        claims: [
          { claim: 'Honey found in Egyptian tombs is still edible.', quote: 'pots of honey in ancient Egyptian tombs that are still edible', timestamp: '00:16', whyItMatters: 'A common saying' },
          { claim: 'The Eiffel Tower grows in summer heat.', quote: 'fifteen centimetres taller', timestamp: '[00:34]', whyItMatters: '' },
        ],
      },
      segments,
    );
    expect(claims).not.toBeNull();
    expect(claims).toHaveLength(2);
    expect(claims![0]).toMatchObject({ id: 'c1', timestamp: '00:16', seconds: 16 });
    expect(claims![1]).toMatchObject({ id: 'c2', timestamp: '00:34', seconds: 34 });
  });

  it('drops a timestamp that is not in the record and falls back to null', () => {
    const claims = validateClaims(
      { claims: [{ claim: 'Lightning never strikes twice.', quote: 'lightning never strikes the same place twice', timestamp: '[09:59]', whyItMatters: '' }] },
      segments,
    );
    expect(claims![0].timestamp).toBeNull();
    expect(claims![0].seconds).toBeNull();
  });

  it('drops empty, duplicate and too-short entries and caps at six', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      claim: `Checkable claim number ${i + 1} about the coast.`,
      quote: `quote number ${i + 1}`,
      timestamp: null,
      whyItMatters: '',
    }));
    const withJunk = [
      { claim: '', quote: 'x' },
      { claim: 'short', quote: 'long enough quote' },
      { claim: 'Checkable claim number 1 about the coast!', quote: 'duplicate' },
      ...many,
    ];
    const claims = validateClaims({ claims: withJunk }, segments);
    expect(claims).toHaveLength(6);
    expect(new Set(claims!.map((c) => c.claim.toLowerCase())).size).toBe(6);
  });

  it('returns null when nothing usable remains', () => {
    expect(validateClaims({ claims: [] }, segments)).toBeNull();
    expect(validateClaims({ nope: true }, segments)).toBeNull();
    expect(validateClaims('text', segments)).toBeNull();
  });

  it('clerk prompt carries the transcript and the JSON shape', () => {
    const messages = clerkMessages(SPECIMEN_TRANSCRIPT, segments);
    expect(messages[0].content).toContain('Clerk Wren');
    expect(messages[0].content).toContain('whyItMatters');
    expect(messages[1].content).toContain('[00:16] Mara Voss');
  });
});

describe('verdicts', () => {
  it('knows the five verdicts and nothing else', () => {
    expect(VERDICTS).toEqual(['Supported', 'Misleading', 'Disputed', 'Unsupported', 'Not checkable']);
    expect(parseVerdict('supported')).toBe('Supported');
    expect(parseVerdict('NOT CHECKABLE')).toBe('Not checkable');
    expect(parseVerdict('probably true')).toBeNull();
    expect(parseVerdict(7)).toBeNull();
  });

  it('validates a ruling, clamps confidence and keeps cited urls as strings', () => {
    const good = validateVerdict({
      verdict: 'misleading',
      confidence: 'HIGH',
      reason: 'The wall is long, but it cannot be seen from space with the naked eye.',
      citedUrls: ['https://example.org/a', 42, ' https://example.org/b ', ''],
    });
    expect(good).toMatchObject({ verdict: 'Misleading', confidence: 'high' });
    expect(good!.citedUrls).toEqual(['https://example.org/a', 'https://example.org/b']);
    expect(validateVerdict({ verdict: 'Misleading', confidence: 'certain', reason: 'A long enough reason here.' })!.confidence).toBe('low');
    expect(validateVerdict({ verdict: 'Maybe', reason: 'A long enough reason here.' })).toBeNull();
    expect(validateVerdict({ verdict: 'Supported', reason: 'short' })).toBeNull();
  });

  it('whitelists sources against what search actually returned', () => {
    const returned: Source[] = [
      { title: 'NASA', url: 'https://www.nasa.gov/wall', snippet: 'Astronauts cannot see it.' },
      { title: 'Britannica', url: 'https://www.britannica.com/topic/great-wall' },
    ];
    const cited = ['https://www.nasa.gov/wall/', 'https://invented.example/fake', 'https://www.britannica.com/topic/great-wall', 'https://www.nasa.gov/wall'];
    const kept = applySourceWhitelist(cited, returned);
    expect(kept.map((s) => s.url)).toEqual(['https://www.nasa.gov/wall', 'https://www.britannica.com/topic/great-wall']);
    expect(applySourceWhitelist(['https://invented.example'], returned)).toEqual([]);
    expect(applySourceWhitelist([], returned)).toEqual([]);
  });

  it('desk check drops any URL and caps confidence at medium', async () => {
    const claim: Claim = { id: 'c1', claim: 'Lightning never strikes the same place twice.', quote: 'lightning never strikes the same place twice', timestamp: '00:52', seconds: 52, whyItMatters: '' };
    const fetchImpl = fakeFetch(
      200,
      chatEnvelope(JSON.stringify({ verdict: 'Unsupported', confidence: 'high', reason: 'Tall towers and strike towers are hit many times a year.', citedUrls: ['https://invented.example/x'] })),
    );
    const { checked } = await ruleOnClaim({ claim, segments, sources: [{ title: 'x', url: 'https://x.test' }], mode: 'desk', fetchImpl });
    expect(checked.mode).toBe('desk');
    expect(checked.confidence).toBe('medium');
    expect(checked.sources).toEqual([]);
    expect(checked.verdict).toBe('Unsupported');
  });

  it('evidence check keeps only returned sources and sends them to the judge', async () => {
    const claim: Claim = { id: 'c1', claim: 'The Great Wall is visible from space.', quote: 'the Great Wall of China', timestamp: '01:08', seconds: 68, whyItMatters: '' };
    const sources: Source[] = [{ title: 'NASA', url: 'https://www.nasa.gov/wall', snippet: 'Not visible to the naked eye.' }];
    const messages = judgeMessages({ claim, segments, sources, mode: 'evidence' });
    expect(messages[1].content).toContain('https://www.nasa.gov/wall');
    expect(messages[1].content).toContain('CLAIM: The Great Wall is visible from space.');
    const fetchImpl = fakeFetch(
      200,
      chatEnvelope(JSON.stringify({ verdict: 'Misleading', confidence: 'high', reason: 'NASA says the wall is too narrow to see without help.', citedUrls: ['https://www.nasa.gov/wall', 'https://fake.example/nope'] })),
    );
    const { checked } = await ruleOnClaim({ claim, segments, sources, mode: 'evidence', fetchImpl });
    expect(checked.sources.map((s) => s.url)).toEqual(['https://www.nasa.gov/wall']);
    expect(checked.verdict).toBe('Misleading');
  });

  it('retries once when the judge returns a bad shape', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      const content = calls === 1 ? 'not json at all' : JSON.stringify({ verdict: 'Supported', confidence: 'medium', reason: 'Source one agrees with the claim as stated.' });
      return new Response(JSON.stringify(chatEnvelope(content)), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    const claim: Claim = { id: 'c1', claim: 'Honey does not spoil.', quote: 'honey never spoils', timestamp: null, seconds: null, whyItMatters: '' };
    const { checked } = await ruleOnClaim({ token: 'sk_test', claim, segments, sources: [], mode: 'desk', fetchImpl });
    expect(calls).toBe(2);
    expect(checked.verdict).toBe('Supported');
  });

  it('builds a search query and domain labels', () => {
    expect(evidenceQuery({ id: 'c1', claim: 'The Eiffel Tower grows in summer.', quote: 'q', timestamp: null, seconds: null, whyItMatters: '' })).toBe('The Eiffel Tower grows in summer. fact check evidence');
    expect(domainOf('https://www.nasa.gov/wall')).toBe('nasa.gov');
    expect(domainOf('not a url')).toBe('not a url');
  });

  it('summarises the docket', () => {
    const base: Claim = { id: 'c1', claim: 'x', quote: 'q', timestamp: null, seconds: null, whyItMatters: '' };
    const checked: CheckedClaim[] = [
      { ...base, verdict: 'Supported', confidence: 'high', reason: 'r', sources: [], mode: 'evidence' },
      { ...base, id: 'c2', verdict: 'Unsupported', confidence: 'low', reason: 'r', sources: [], mode: 'desk' },
    ];
    const summary = summariseDocket(checked);
    expect(summary.total).toBe(2);
    expect(summary.counts.Supported).toBe(1);
    expect(summary.counts.Misleading).toBe(0);
    expect(summary.headline).toBe('The court finds 1 supported, 1 unsupported.');
    expect(summariseDocket([]).headline).toBe('No counts on the docket.');
    expect(verdictTone('Not checkable')).toBe('neutral');
    expect(verdictTone('Misleading')).toBe('misleading');
  });
});

describe('claim extraction and evidence gathering', () => {
  it('extracts claims through chatJson', async () => {
    const fetchImpl = fakeFetch(
      200,
      chatEnvelope(JSON.stringify({ claims: [{ claim: 'The Great Wall is visible from space with the naked eye.', quote: 'It is the only man-made object that can be seen from space', timestamp: '[01:08]', whyItMatters: 'A famous space myth' }] })),
    );
    const result = await extractClaims({ transcript: SPECIMEN_TRANSCRIPT, segments, fetchImpl });
    expect(result.claims).toHaveLength(1);
    expect(result.claims[0].timestamp).toBe('01:08');
    expect(result.usage).toEqual({ promptTokens: 100, completionTokens: 40 });
  });

  it('parses Exa MCP replies (plain JSON and SSE) and reports a missing key softly', async () => {
    const claim: Claim = { id: 'c1', claim: 'Honey never spoils.', quote: 'honey never spoils', timestamp: null, seconds: null, whyItMatters: '' };
    const payload = {
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: JSON.stringify({ results: [{ title: 'Smithsonian', url: 'https://www.si.edu/honey', text: 'Honey keeps for millennia.' }] }) }] },
    };
    const jsonFetch = fakeFetch(200, payload);
    const hits = await gatherEvidence('sk_test', claim, { fetchImpl: jsonFetch });
    expect(hits.sources).toEqual([{ title: 'Smithsonian', url: 'https://www.si.edu/honey', snippet: 'Honey keeps for millennia.' }]);

    const sseFetch = (async () => new Response(`event: message\ndata: ${JSON.stringify(payload)}\n\n`, { status: 200 })) as unknown as typeof fetch;
    const sseHits = await gatherEvidence('sk_test', claim, { fetchImpl: sseFetch });
    expect(sseHits.sources).toHaveLength(1);

    const noKey = await gatherEvidence(null, claim);
    expect(noKey.sources).toEqual([]);
    expect(noKey.note).toContain('sign-in');

    const failingFetch = fakeFetch(401, { error: { message: 'Key expired' } });
    const failed = await gatherEvidence('sk_test', claim, { fetchImpl: failingFetch });
    expect(failed.sources).toEqual([]);
    expect(failed.note).toBeTruthy();
  });

  it('surfaces Pollinations errors with a stable code', async () => {
    const claim: Claim = { id: 'c1', claim: 'Something checkable here.', quote: 'quote', timestamp: null, seconds: null, whyItMatters: '' };
    const fetchImpl = fakeFetch(429, { error: { message: 'Slow down' } });
    await expect(ruleOnClaim({ claim, segments, sources: [], mode: 'desk', fetchImpl })).rejects.toMatchObject({ code: 'rate_limited' });
    const unauthorised = fakeFetch(401, { error: { message: 'Key needed' } });
    const error = await extractClaims({ transcript: 'x', segments, fetchImpl: unauthorised }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PollinationsError);
    expect((error as PollinationsError).code).toBe('unauthorized');
  });
});
