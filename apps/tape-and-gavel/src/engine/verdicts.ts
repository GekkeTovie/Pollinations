import {
  chatJson,
  PollinationsError,
  searchWeb,
  type ChatMessage,
  type ChatUsage,
  type WebSearchHit,
} from './api';
import type { Segment } from './transcript';
import { parseTimestamp, segmentsForPrompt } from './transcript';

export const VERDICTS = ['Supported', 'Misleading', 'Disputed', 'Unsupported', 'Not checkable'] as const;
export type Verdict = (typeof VERDICTS)[number];
export type Confidence = 'low' | 'medium' | 'high';
export const CONFIDENCES: Confidence[] = ['low', 'medium', 'high'];

export interface Claim {
  id: string;
  claim: string;
  quote: string;
  timestamp: string | null;
  seconds: number | null;
  whyItMatters: string;
}

export interface Source {
  title: string;
  url: string;
  snippet?: string;
}

export interface CheckedClaim extends Claim {
  verdict: Verdict;
  confidence: Confidence;
  reason: string;
  sources: Source[];
  /** evidence = live Exa search was used; desk = no live sources were searched. */
  mode: 'evidence' | 'desk';
  searchNote?: string;
}

export const MAX_CLAIMS = 6;
const MAX_QUOTE_CHARS = 280;

export const VERDICT_RUBRIC: Record<Verdict, string> = {
  Supported: 'Reliable sources agree with the claim as stated.',
  Misleading: 'Some facts are right, but the claim leaves out context or mixes true and false parts in a way that gives the wrong impression.',
  Disputed: 'Credible sources disagree, or the evidence points both ways.',
  Unsupported: 'No reliable evidence was found, or the evidence contradicts the claim.',
  'Not checkable': 'The claim is a prediction, opinion, joke or value judgement that cannot be settled with evidence.',
};

export const CLERK_SYSTEM_PROMPT = `You are Clerk Wren, the record keeper of Tape & Gavel, a small newsroom courtroom. You read a transcript and list the checkable factual claims in it for the docket.

Rules:
- A claim is one specific factual statement that can be checked against evidence: numbers, dates, causes, "is the only", "never", "always", "the first".
- Skip greetings, opinions, jokes, questions and filler.
- Return at most ${MAX_CLAIMS} claims, most important first.
- claim: one plain sentence in your own words.
- quote: the exact words from the transcript that carry the claim, copied verbatim, at most ${MAX_QUOTE_CHARS} characters.
- timestamp: the [mm:ss] mark of the line where the claim appears, exactly as written, or null when the record has no marks.
- whyItMatters: at most 14 words saying why a viewer should care.
- Answer with JSON only, in this shape:
{"claims":[{"claim":"...","quote":"...","timestamp":"[00:16]","whyItMatters":"..."}]}`;

export function clerkMessages(transcriptText: string, segments: Segment[]): ChatMessage[] {
  const user = `TRANSCRIPT (${segments.length} lines, marks are in square brackets):\n${segmentsForPrompt(segments)}\n\nRaw text:\n${transcriptText.slice(0, 12_000)}`;
  return [
    { role: 'system', content: CLERK_SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
}

function asString(value: unknown, max = 2000): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/**
 * Validate the Clerk's claims. Invalid entries are dropped; timestamps must come from the record.
 * Returns null when no usable claim remains (so chatJson retries once).
 */
export function validateClaims(value: unknown, segments: Segment[]): Claim[] | null {
  const rawList = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as Record<string, unknown>).claims)
      ? ((value as Record<string, unknown>).claims as unknown[])
      : null;
  if (!rawList) return null;
  const allowed = new Map<number, string>();
  for (const segment of segments) {
    if (segment.timestamp !== null && segment.seconds !== null) allowed.set(segment.seconds, segment.timestamp);
  }
  const seen = new Set<string>();
  const claims: Claim[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const claim = asString(record.claim, 400);
    const quote = asString(record.quote, MAX_QUOTE_CHARS);
    if (claim.length < 8 || quote.length < 4) continue;
    const key = claim.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const parsed = typeof record.timestamp === 'string' ? parseTimestamp(record.timestamp) : null;
    const timestamp = parsed && parsed.seconds !== null && allowed.has(parsed.seconds) ? allowed.get(parsed.seconds)! : null;
    claims.push({
      id: `c${claims.length + 1}`,
      claim,
      quote,
      timestamp,
      seconds: parsed && timestamp ? parsed.seconds : null,
      whyItMatters: asString(record.whyItMatters, 160),
    });
    if (claims.length >= MAX_CLAIMS) break;
  }
  return claims.length > 0 ? claims : null;
}

export async function extractClaims(options: {
  token?: string | null;
  transcript: string;
  segments: Segment[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<{ claims: Claim[]; usage: ChatUsage; model: string }> {
  const result = await chatJson<Claim[]>({
    token: options.token,
    messages: clerkMessages(options.transcript, options.segments),
    maxTokens: 1400,
    temperature: 0.1,
    signal: options.signal,
    fetchImpl: options.fetchImpl,
    validate: (value) => validateClaims(value, options.segments),
  });
  return { claims: result.data, usage: result.usage, model: result.model };
}

/** Short search query for the Bailiff's evidence run. */
export function evidenceQuery(claim: Claim): string {
  const clean = claim.claim.replace(/\s+/g, ' ').trim();
  const base = clean.length > 170 ? `${clean.slice(0, 167)}...` : clean;
  return `${base} fact check evidence`;
}

export const JUDGE_SYSTEM_PROMPT = `You are Judge Marrow, presiding over Tape & Gavel, a newsroom courtroom. You rule on ONE factual claim from a video or podcast transcript.

Choose exactly one verdict:
- "Supported": reliable sources agree with the claim as stated.
- "Misleading": some facts are right, but context is missing or true and false parts are mixed to give a wrong impression.
- "Disputed": credible sources disagree, or the evidence points both ways.
- "Unsupported": no reliable evidence was found, or the evidence contradicts the claim.
- "Not checkable": a prediction, opinion, joke or value judgement that evidence cannot settle.

Rules:
- reason: one short paragraph (2 to 4 sentences) in plain English. Explain your ruling, not just your conclusion. Mention what the evidence says or, in a desk check, that you are relying on general knowledge.
- confidence: "low", "medium" or "high". In a desk check never go above "medium".
- citedUrls: copy URLs only from the EVIDENCE list you were given, exactly as written. Never invent a URL, never cite a URL that is not in the list. If no evidence list is given, citedUrls must be [].
- Answer with JSON only:
{"verdict":"Supported","confidence":"medium","reason":"...","citedUrls":["https://..."]}`;

export function judgeMessages(input: {
  claim: Claim;
  segments: Segment[];
  sources: Source[];
  mode: 'evidence' | 'desk';
}): ChatMessage[] {
  const { claim, segments, sources, mode } = input;
  const surrounding = segments
    .filter((segment) => claim.seconds === null || segment.seconds === null || Math.abs((segment.seconds ?? 0) - claim.seconds) <= 20)
    .slice(0, 6);
  const evidenceBlock =
    mode === 'evidence' && sources.length > 0
      ? sources.map((source, i) => `[${i + 1}] ${source.title}\nURL: ${source.url}\n${source.snippet ? `Excerpt: ${source.snippet}` : ''}`).join('\n\n')
      : 'NO LIVE EVIDENCE WAS SEARCHED. This is a desk check: rule from general knowledge only, set citedUrls to [] and keep confidence at "low" or "medium".';

  const user = [
    `CLAIM: ${claim.claim}`,
    `QUOTE FROM THE RECORD: "${claim.quote}"${claim.timestamp ? ` (at ${claim.timestamp})` : ''}`,
    claim.whyItMatters ? `WHY IT MATTERS: ${claim.whyItMatters}` : '',
    surrounding.length > 0 ? `NEARBY TRANSCRIPT:\n${segmentsForPrompt(surrounding)}` : '',
    `EVIDENCE:\n${evidenceBlock}`,
    `Mode: ${mode === 'evidence' ? 'evidence check with live search results' : 'desk check without live search'}. Return the JSON ruling now.`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return [
    { role: 'system', content: JUDGE_SYSTEM_PROMPT },
    { role: 'user', content: user },
  ];
}

export interface VerdictResult {
  verdict: Verdict;
  confidence: Confidence;
  reason: string;
  citedUrls: string[];
}

const VERDICT_LOOKUP = new Map<string, Verdict>(VERDICTS.map((v) => [v.toLowerCase(), v]));

export function parseVerdict(value: unknown): Verdict | null {
  if (typeof value !== 'string') return null;
  return VERDICT_LOOKUP.get(value.trim().toLowerCase()) ?? null;
}

export function validateVerdict(value: unknown): VerdictResult | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const verdict = parseVerdict(record.verdict);
  const reason = asString(record.reason, 1200);
  if (!verdict || reason.length < 12) return null;
  const rawConfidence = typeof record.confidence === 'string' ? record.confidence.trim().toLowerCase() : '';
  const confidence: Confidence = rawConfidence === 'high' || rawConfidence === 'medium' || rawConfidence === 'low' ? rawConfidence : 'low';
  const citedUrls = Array.isArray(record.citedUrls)
    ? record.citedUrls.filter((url): url is string => typeof url === 'string' && url.trim().length > 0).map((url) => url.trim()).slice(0, 8)
    : [];
  return { verdict, confidence, reason, citedUrls };
}

function normaliseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Keep only sources the Bailiff actually got back from search.
 * The judge may cite a subset; anything it invents is dropped.
 */
export function applySourceWhitelist(citedUrls: string[], returned: Source[]): Source[] {
  const byUrl = new Map<string, Source>();
  for (const source of returned) byUrl.set(normaliseUrl(source.url), source);
  const kept: Source[] = [];
  const seen = new Set<string>();
  for (const cited of citedUrls) {
    const key = normaliseUrl(cited);
    if (seen.has(key)) continue;
    const match = byUrl.get(key);
    if (match) {
      seen.add(key);
      kept.push(match);
    }
  }
  return kept;
}

export function toSources(hits: WebSearchHit[]): Source[] {
  return hits.map((hit) => ({ title: hit.title || hit.url, url: hit.url, snippet: hit.snippet }));
}

/** Bailiff Okafor's evidence run. A failed search never hides the ruling. */
export async function gatherEvidence(
  token: string | null | undefined,
  claim: Claim,
  options: { numResults?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<{ sources: Source[]; note?: string }> {
  if (!token) return { sources: [], note: 'No live search without sign-in.' };
  try {
    const hits = await searchWeb(token, evidenceQuery(claim), {
      numResults: options.numResults ?? 3,
      signal: options.signal,
      fetchImpl: options.fetchImpl,
    });
    return { sources: toSources(hits), note: hits.length === 0 ? 'The search returned no results.' : undefined };
  } catch (error) {
    const message = error instanceof PollinationsError ? error.message : 'The evidence search failed.';
    return { sources: [], note: `Evidence search unavailable: ${message}` };
  }
}

/** Rule on one claim. Citations are always filtered against the sources we were given. */
export async function ruleOnClaim(options: {
  token?: string | null;
  claim: Claim;
  segments: Segment[];
  sources: Source[];
  mode: 'evidence' | 'desk';
  searchNote?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<{ checked: CheckedClaim; usage: ChatUsage }> {
  const { claim, segments, sources, mode } = options;
  const usableSources = mode === 'evidence' ? sources : [];
  const result = await chatJson<VerdictResult>({
    token: options.token,
    messages: judgeMessages({ claim, segments, sources: usableSources, mode }),
    maxTokens: 700,
    temperature: 0.1,
    signal: options.signal,
    fetchImpl: options.fetchImpl,
    validate: validateVerdict,
  });
  const ruling = result.data;
  const checked: CheckedClaim = {
    ...claim,
    verdict: ruling.verdict,
    confidence: mode === 'desk' && ruling.confidence === 'high' ? 'medium' : ruling.confidence,
    reason: ruling.reason,
    sources: applySourceWhitelist(ruling.citedUrls, usableSources),
    mode,
    searchNote: options.searchNote,
  };
  return { checked, usage: result.usage };
}

export interface DocketSummary {
  total: number;
  counts: Record<Verdict, number>;
  headline: string;
}

export function summariseDocket(claims: CheckedClaim[]): DocketSummary {
  const counts = Object.fromEntries(VERDICTS.map((verdict) => [verdict, 0])) as Record<Verdict, number>;
  for (const claim of claims) counts[claim.verdict] += 1;
  const parts = VERDICTS.filter((verdict) => counts[verdict] > 0).map((verdict) => `${counts[verdict]} ${verdict.toLowerCase()}`);
  return {
    total: claims.length,
    counts,
    headline: claims.length === 0 ? 'No counts on the docket.' : `The court finds ${parts.join(', ')}.`,
  };
}

export function verdictTone(verdict: Verdict): string {
  switch (verdict) {
    case 'Supported':
      return 'supported';
    case 'Misleading':
      return 'misleading';
    case 'Disputed':
      return 'disputed';
    case 'Unsupported':
      return 'unsupported';
    case 'Not checkable':
      return 'neutral';
  }
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
