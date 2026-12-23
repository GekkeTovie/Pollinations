import { EMBEDDING_MODEL, PollinationsError, embed } from './api';

export const VECTOR_CACHE_KEY = 'btw_vectors_v1';

export type VectorCache = Record<string, number[]>;

export function vectorKey(word: string, model: string = EMBEDDING_MODEL): string {
  return `${model}::${word}`;
}

function isVector(value: unknown): value is number[] {
  return Array.isArray(value) && value.length > 0 && value.every((n) => typeof n === 'number' && Number.isFinite(n));
}

export function readVectorCache(): VectorCache {
  try {
    const raw = window.localStorage.getItem(VECTOR_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: VectorCache = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (isVector(value)) clean[key] = value;
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeVectorCache(cache: VectorCache): void {
  try {
    window.localStorage.setItem(VECTOR_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Storage can be full. The in-memory cache still works for this visit.
  }
}

export function getCachedVector(cache: VectorCache, word: string, model: string = EMBEDDING_MODEL): number[] | null {
  const found = cache[vectorKey(word, model)];
  return isVector(found) ? found : null;
}

export interface EmbedWordsResult {
  vectors: Map<string, number[]>;
  cache: VectorCache;
  /** Words that had to be requested from Pollinations in this call (one batch). */
  requested: string[];
}

/**
 * Return one vector per word. Cached words cost nothing. All missing words go out in one batch.
 * Never mutates the passed cache; returns a new cache object to save by the caller.
 */
export async function embedWords({
  token,
  words,
  cache,
  model = EMBEDDING_MODEL,
  fetchImpl = fetch,
}: {
  token: string | null | undefined;
  words: string[];
  cache: VectorCache;
  model?: string;
  fetchImpl?: typeof fetch;
}): Promise<EmbedWordsResult> {
  const unique: string[] = [];
  for (const word of words) {
    if (!unique.includes(word)) unique.push(word);
  }
  const nextCache: VectorCache = { ...cache };
  const vectors = new Map<string, number[]>();
  const missing: string[] = [];
  for (const word of unique) {
    const cached = getCachedVector(nextCache, word, model);
    if (cached) vectors.set(word, cached);
    else missing.push(word);
  }
  if (missing.length > 0) {
    const rows = await embed(token, { input: missing, model, fetchImpl });
    if (rows.length !== missing.length) {
      throw new PollinationsError('bad_output', 'The embedding service returned an unexpected number of vectors.');
    }
    missing.forEach((word, index) => {
      vectors.set(word, rows[index]);
      nextCache[vectorKey(word, model)] = rows[index];
    });
  }
  return { vectors, cache: nextCache, requested: missing };
}
