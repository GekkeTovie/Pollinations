import { beforeEach, describe, expect, it } from 'vitest';
import { PollinationsError } from './api';
import { VECTOR_CACHE_KEY, embedWords, getCachedVector, readVectorCache, vectorKey, writeVectorCache } from './vectors';
import type { VectorCache } from './vectors';

function installMemoryStorage() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => (data.has(key) ? (data.get(key) ?? null) : null),
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => data.clear(),
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size;
    },
  };
  Object.defineProperty(globalThis, 'window', { value: { localStorage: storage }, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  return { data, storage };
}

const TOKEN = 'sk_test_token';

function fakeEmbedFetch(calls: string[][], vectorsFor: (word: string) => number[]): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { input: string[]; model: string };
    calls.push(body.input);
    const data = body.input.map((word, index) => ({ object: 'embedding', index, embedding: vectorsFor(word) }));
    return new Response(JSON.stringify({ object: 'list', data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
}

describe('vector cache', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('round-trips a cache through localStorage and drops bad entries', () => {
    writeVectorCache({ 'm::ferry': [1, 2, 3], 'm::bad': 'nope' as unknown as number[] });
    const raw = readVectorCache();
    expect(raw['m::ferry']).toEqual([1, 2, 3]);
    expect(raw['m::bad']).toBeUndefined();
    expect(getCachedVector(raw, 'ferry', 'm')).toEqual([1, 2, 3]);
    expect(getCachedVector(raw, 'moon', 'm')).toBeNull();
    expect(vectorKey('ferry')).toContain('::ferry');
  });

  it('survives corrupt or blocked storage', () => {
    window.localStorage.setItem(VECTOR_CACHE_KEY, '{not json');
    expect(readVectorCache()).toEqual({});
    window.localStorage.setItem(VECTOR_CACHE_KEY, '[1,2,3]');
    expect(readVectorCache()).toEqual({});
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: () => {
            throw new Error('blocked');
          },
          setItem: () => {
            throw new Error('blocked');
          },
        },
      },
      configurable: true,
      writable: true,
    });
    expect(readVectorCache()).toEqual({});
    expect(() => writeVectorCache({ a: [1] })).not.toThrow();
  });
});

describe('embedWords', () => {
  beforeEach(() => {
    installMemoryStorage();
  });

  it('batches all missing words into one request and caches them', async () => {
    const calls: string[][] = [];
    const fetchImpl = fakeEmbedFetch(calls, (word) => [word.length, 1, 0, 0]);
    const result = await embedWords({ token: TOKEN, words: ['ferry', 'moon', 'ferry', 'lantern'], cache: {}, fetchImpl });
    expect(calls).toEqual([['ferry', 'moon', 'lantern']]);
    expect(result.requested).toEqual(['ferry', 'moon', 'lantern']);
    expect(result.vectors.get('ferry')).toEqual([5, 1, 0, 0]);
    expect(result.vectors.get('moon')).toEqual([4, 1, 0, 0]);
    expect(result.vectors.get('lantern')).toEqual([7, 1, 0, 0]);
    expect(getCachedVector(result.cache, 'ferry')).toEqual([5, 1, 0, 0]);
  });

  it('requests only words that are not cached yet and never mutates the old cache', async () => {
    const calls: string[][] = [];
    const fetchImpl = fakeEmbedFetch(calls, (word) => [word.length, 2, 0, 0]);
    const first = await embedWords({ token: TOKEN, words: ['ferry', 'moon'], cache: {}, fetchImpl });
    const oldCache: VectorCache = first.cache;
    const snapshot = JSON.stringify(oldCache);
    const second = await embedWords({ token: TOKEN, words: ['ferry', 'moon', 'lantern'], cache: oldCache, fetchImpl });
    expect(calls).toEqual([['ferry', 'moon'], ['lantern']]);
    expect(second.requested).toEqual(['lantern']);
    expect(JSON.stringify(oldCache)).toBe(snapshot);
    expect(second.cache).not.toBe(oldCache);
    expect(getCachedVector(second.cache, 'lantern')).toEqual([7, 2, 0, 0]);
    // Everything already cached means zero requests.
    const third = await embedWords({ token: TOKEN, words: ['ferry', 'moon', 'lantern'], cache: second.cache, fetchImpl });
    expect(third.requested).toEqual([]);
    expect(calls).toHaveLength(2);
  });

  it('needs a key when a word is missing from the cache', async () => {
    const calls: string[][] = [];
    const fetchImpl = fakeEmbedFetch(calls, () => [1, 0]);
    await expect(embedWords({ token: null, words: ['ferry'], cache: {}, fetchImpl })).rejects.toMatchObject({ code: 'needs_key' });
    expect(calls).toHaveLength(0);
    // A fully cached word needs no key and no network.
    const cached: VectorCache = { [vectorKey('ferry')]: [0.5, 0.5] };
    const result = await embedWords({ token: null, words: ['ferry'], cache: cached, fetchImpl });
    expect(result.vectors.get('ferry')).toEqual([0.5, 0.5]);
    expect(calls).toHaveLength(0);
  });

  it('rejects a response with the wrong number of vectors', async () => {
    const badFetch = (async () =>
      new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 2] }] }), { status: 200 })) as unknown as typeof fetch;
    await expect(embedWords({ token: TOKEN, words: ['ferry', 'moon'], cache: {}, fetchImpl: badFetch })).rejects.toBeInstanceOf(PollinationsError);
  });

  it('maps HTTP 401 to an unauthorized error with a sign-in message', async () => {
    const unauthorized = (async () =>
      new Response(JSON.stringify({ success: false, error: { message: 'A valid API key is required.' } }), { status: 401 })) as unknown as typeof fetch;
    await expect(embedWords({ token: 'sk_expired', words: ['ferry'], cache: {}, fetchImpl: unauthorized })).rejects.toMatchObject({
      code: 'unauthorized',
      status: 401,
    });
  });

  it('keeps the request order when the API returns rows out of order', async () => {
    const outOfOrder = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { input: string[] };
      const data = body.input
        .map((word, index) => ({ index, embedding: [index + 1, word.length] }))
        .reverse();
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;
    const result = await embedWords({ token: TOKEN, words: ['aa', 'bbb', 'cccc'], cache: {}, fetchImpl: outOfOrder });
    expect(result.vectors.get('aa')).toEqual([1, 2]);
    expect(result.vectors.get('bbb')).toEqual([2, 3]);
    expect(result.vectors.get('cccc')).toEqual([3, 4]);
  });
});
