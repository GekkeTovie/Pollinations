/**
 * Shared Pollinations client for the GekkeTovie quest apps.
 * One backend only: https://gen.pollinations.ai + https://enter.pollinations.ai.
 *
 * Text models work without a key in trial mode (free models only).
 * Image edits, embeddings, speech and transcription need the player's own
 * Pollinations key (returned by oauth.ts after Pollinations Pay sign-in).
 */

export const GEN_BASE = 'https://gen.pollinations.ai';
export const ENTER_BASE = 'https://enter.pollinations.ai';

export const TEXT_MODEL = 'openai/gpt-5.4-nano';
export const IMAGE_EDIT_MODEL = 'microsoft/mai-image-2.7-flash';
export const EMBEDDING_MODEL = 'openai/text-embedding-3-small';
export const TRANSCRIBE_MODEL = 'microsoft/mai-transcribe-2.5';
export const SPEECH_MODEL = 'openai/tts-1';

export type PollinationsErrorCode =
  | 'unauthorized'
  | 'insufficient'
  | 'rate_limited'
  | 'timeout'
  | 'network'
  | 'server'
  | 'bad_output'
  | 'needs_key'
  | 'aborted';

export class PollinationsError extends Error {
  readonly code: PollinationsErrorCode;
  readonly status: number | null;
  constructor(code: PollinationsErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = 'PollinationsError';
    this.code = code;
    this.status = status;
  }
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

function errorCodeFor(status: number): PollinationsErrorCode {
  if (status === 401) return 'unauthorized';
  if (status === 402 || status === 403) return 'insufficient';
  if (status === 429) return 'rate_limited';
  return 'server';
}

function extractErrorMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const error = record.error;
  if (error && typeof error === 'object') {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === 'string' && message.trim()) return message.trim().slice(0, 300);
  }
  if (typeof error === 'string' && error.trim()) return error.trim().slice(0, 300);
  if (typeof record.message === 'string' && record.message.trim()) return record.message.trim().slice(0, 300);
  return null;
}

async function toPollinationsError(response: Response): Promise<PollinationsError> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // Status still tells enough.
  }
  const detail = extractErrorMessage(payload);
  const code = errorCodeFor(response.status);
  if (code === 'unauthorized') {
    return new PollinationsError('unauthorized', 'Your Pollinations session has ended. Sign in again to continue.', 401);
  }
  if (code === 'insufficient') {
    return new PollinationsError('insufficient', detail ?? 'This request was not allowed. Check your Pollinations balance or model permissions.', response.status);
  }
  if (code === 'rate_limited') {
    return new PollinationsError('rate_limited', 'Pollinations is busy right now. Wait a moment and try again.', 429);
  }
  return new PollinationsError('server', detail ?? 'Pollinations could not finish this request. Try again.', response.status);
}

function fetchError(error: unknown, signal?: AbortSignal): PollinationsError {
  if (signal?.aborted) return new PollinationsError('aborted', 'The request was cancelled.');
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return new PollinationsError('timeout', 'Pollinations took too long to answer.');
  }
  return new PollinationsError('network', 'Could not reach Pollinations. Check your connection and try again.');
}

function authHeaders(token: string | null | undefined): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface ChatOptions {
  token?: string | null;
  model?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  json?: boolean;
  temperature?: number;
  reasoningEffort?: 'low' | 'minimal';
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ChatResult {
  text: string;
  usage: ChatUsage;
  model: string;
}

/** One chat completion. No hidden retries. */
export async function chat({
  token,
  model = TEXT_MODEL,
  messages,
  maxTokens = 1200,
  json = false,
  temperature,
  reasoningEffort,
  signal,
  timeoutMs = 90_000,
  fetchImpl = fetch,
}: ChatOptions): Promise<ChatResult> {
  const body: Record<string, unknown> = { model, messages, max_tokens: maxTokens };
  if (json) body.response_format = { type: 'json_object' };
  if (typeof temperature === 'number') body.temperature = temperature;
  if (reasoningEffort) body.reasoning_effort = reasoningEffort;

  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let response: Response;
  try {
    response = await fetchImpl(`${GEN_BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: combined,
    });
  } catch (error) {
    throw fetchError(error, signal);
  }
  if (!response.ok) throw await toPollinationsError(response);

  let envelope: unknown;
  try {
    envelope = await response.json();
  } catch {
    throw new PollinationsError('bad_output', 'Pollinations returned an unreadable response.');
  }
  const record = envelope && typeof envelope === 'object' ? (envelope as Record<string, unknown>) : {};
  const choices = Array.isArray(record.choices) ? record.choices : [];
  const first = choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : null;
  const message = first && first.message && typeof first.message === 'object' ? (first.message as Record<string, unknown>) : null;
  let text = '';
  if (message) {
    if (typeof message.content === 'string') text = message.content;
    else if (Array.isArray(message.content)) {
      text = message.content
        .map((part) => (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string' ? ((part as Record<string, unknown>).text as string) : ''))
        .join('');
    }
  }
  if (!text.trim()) throw new PollinationsError('bad_output', 'Pollinations returned an empty answer.');
  const rawUsage = record.usage && typeof record.usage === 'object' ? (record.usage as Record<string, unknown>) : {};
  const usage: ChatUsage = {
    promptTokens: typeof rawUsage.prompt_tokens === 'number' ? rawUsage.prompt_tokens : 0,
    completionTokens: typeof rawUsage.completion_tokens === 'number' ? rawUsage.completion_tokens : 0,
  };
  return { text: text.trim(), usage, model: typeof record.model === 'string' ? record.model : model };
}

/** Parse a JSON object from model text, tolerating code fences and chatter around it. */
export function parseJsonLoose<T>(raw: string): T | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const attempts = [cleaned];
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) attempts.push(cleaned.slice(start, end + 1));
  const arrStart = cleaned.indexOf('[');
  const arrEnd = cleaned.lastIndexOf(']');
  if (arrStart >= 0 && arrEnd > arrStart) attempts.push(cleaned.slice(arrStart, arrEnd + 1));
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt) as T;
    } catch {
      // try the next shape
    }
  }
  return null;
}

export interface ChatJsonOptions<T> extends Omit<ChatOptions, 'json'> {
  /** Validate the parsed value. Return null to reject. */
  validate?: (value: unknown) => T | null;
  /** Called once before every model attempt, including the one repair retry. */
  onAttempt?: () => void;
}

/** Chat completion that must return a JSON value matching `validate`. Retries once on bad output. */
export async function chatJson<T>(options: ChatJsonOptions<T>): Promise<{ data: T; usage: ChatUsage; model: string }> {
  let lastError: PollinationsError | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    options.onAttempt?.();
    const result = await chat({ ...options, json: true });
    const parsed = parseJsonLoose<unknown>(result.text);
    const checked = parsed !== null && options.validate ? options.validate(parsed) : (parsed as T | null);
    if (checked !== null && checked !== undefined) return { data: checked, usage: result.usage, model: result.model };
    lastError = new PollinationsError('bad_output', 'The model answer was not in the expected shape.');
  }
  throw lastError ?? new PollinationsError('bad_output', 'The model answer was not in the expected shape.');
}

function requireKey(token: string | null | undefined, feature: string): string {
  if (!token) throw new PollinationsError('needs_key', `Sign in with Pollinations to use ${feature}.`);
  return token;
}

export interface EditImageOptions {
  prompt: string;
  /** Source images as data URLs or public URLs. */
  images: string | string[];
  model?: string;
  size?: string;
  seed?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** Edit or combine images. Returns a data URL (image/png base64 by default). */
export async function editImage(
  token: string | null | undefined,
  { prompt, images, model = IMAGE_EDIT_MODEL, size = '1024x1024', seed, timeoutMs = 120_000, signal, fetchImpl = fetch }: EditImageOptions,
): Promise<{ dataUrl: string }> {
  const key = requireKey(token, 'try-on and image tools');
  const list = Array.isArray(images) ? images : [images];
  const body: Record<string, unknown> = {
    model,
    prompt,
    image: list.map((url) => ({ image_url: { url } })),
    size,
    response_format: 'b64_json',
  };
  if (typeof seed === 'number') body.seed = seed;
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetchImpl(`${GEN_BASE}/v1/images/edits`, {
      method: 'POST',
      headers: { ...authHeaders(key), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: combined,
    });
  } catch (error) {
    throw fetchError(error, signal);
  }
  if (!response.ok) throw await toPollinationsError(response);
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const data = payload && Array.isArray(payload.data) ? (payload.data[0] as Record<string, unknown> | undefined) : undefined;
  if (data && typeof data.b64_json === 'string' && data.b64_json) return { dataUrl: `data:image/png;base64,${data.b64_json}` };
  if (data && typeof data.url === 'string' && data.url) return { dataUrl: data.url };
  throw new PollinationsError('bad_output', 'The image service returned no picture.');
}

export interface EmbedOptions {
  input: string[];
  model?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** POST /v1/embeddings. Needs a key. Returns one vector per input, in order. */
export async function embed(
  token: string | null | undefined,
  { input, model = EMBEDDING_MODEL, timeoutMs = 45_000, signal, fetchImpl = fetch }: EmbedOptions,
): Promise<number[][]> {
  const key = requireKey(token, 'the embeddings game');
  if (input.length === 0) return [];
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetchImpl(`${GEN_BASE}/v1/embeddings`, {
      method: 'POST',
      headers: { ...authHeaders(key), 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, input }),
      signal: combined,
    });
  } catch (error) {
    throw fetchError(error, signal);
  }
  if (!response.ok) throw await toPollinationsError(response);
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const rows = payload && Array.isArray(payload.data) ? payload.data : [];
  const vectors = rows
    .map((row) => (row && typeof row === 'object' ? (row as Record<string, unknown>).embedding : null))
    .filter((v): v is number[] => Array.isArray(v) && v.every((n) => typeof n === 'number'));
  if (vectors.length !== input.length) throw new PollinationsError('bad_output', 'The embedding service returned an unexpected shape.');
  return (rows as Array<Record<string, unknown>>)
    .slice()
    .sort((a, b) => (typeof a.index === 'number' ? a.index : 0) - (typeof b.index === 'number' ? b.index : 0))
    .map((row) => row.embedding as number[]);
}

/** POST /v1/audio/transcriptions. Needs a key. Returns plain text. */
export async function transcribe(
  token: string | null | undefined,
  file: Blob,
  filename = 'recording.webm',
  { model = TRANSCRIBE_MODEL, timeoutMs = 120_000, signal, fetchImpl = fetch }: { model?: string; timeoutMs?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<string> {
  const key = requireKey(token, 'recording uploads');
  const form = new FormData();
  form.set('file', file, filename);
  form.set('model', model);
  form.set('response_format', 'json');
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetchImpl(`${GEN_BASE}/v1/audio/transcriptions`, {
      method: 'POST',
      headers: authHeaders(key),
      body: form,
      signal: combined,
    });
  } catch (error) {
    throw fetchError(error, signal);
  }
  if (!response.ok) throw await toPollinationsError(response);
  const text = await response.text();
  if (!text.trim()) return '';
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (typeof parsed.text === 'string') return parsed.text.trim();
  } catch {
    // plain text response
  }
  return text.trim();
}

/** POST /v1/audio/speech. Needs a key. Returns an audio Blob (mp3). */
export async function speak(
  token: string | null | undefined,
  text: string,
  { voice = 'nova', model = SPEECH_MODEL, timeoutMs = 60_000, signal, fetchImpl = fetch }: { voice?: string; model?: string; timeoutMs?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<Blob> {
  const key = requireKey(token, 'spoken replies');
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetchImpl(`${GEN_BASE}/v1/audio/speech`, {
      method: 'POST',
      headers: { ...authHeaders(key), 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, input: text, voice, response_format: 'mp3' }),
      signal: combined,
    });
  } catch (error) {
    throw fetchError(error, signal);
  }
  if (!response.ok) throw await toPollinationsError(response);
  return response.blob();
}

export interface WebSearchHit {
  title: string;
  url: string;
  snippet?: string;
}

/** Call the hosted Exa MCP server (web_search_exa). Needs a key; costs about $0.007 per search. */
export async function searchWeb(
  token: string | null | undefined,
  query: string,
  { numResults = 3, timeoutMs = 40_000, signal, fetchImpl = fetch }: { numResults?: number; timeoutMs?: number; signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<WebSearchHit[]> {
  const key = requireKey(token, 'live source search');
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const rpc = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'web_search_exa', arguments: { query, numResults } },
  };
  let response: Response;
  try {
    response = await fetchImpl(`${GEN_BASE}/mcp/exa`, {
      method: 'POST',
      headers: { ...authHeaders(key), 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify(rpc),
      signal: combined,
    });
  } catch (error) {
    throw fetchError(error, signal);
  }
  if (!response.ok) throw await toPollinationsError(response);
  const raw = await response.text();
  // Accept plain JSON or an SSE stream ("data: {...}").
  let payload: unknown = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    const line = raw.split(/\r?\n/).find((l) => l.startsWith('data:'));
    if (line) {
      try {
        payload = JSON.parse(line.slice(5).trim());
      } catch {
        payload = null;
      }
    }
  }
  const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const result = record.result && typeof record.result === 'object' ? (record.result as Record<string, unknown>) : {};
  const content = Array.isArray(result.content) ? result.content : [];
  const text = content
    .map((part) => (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string' ? ((part as Record<string, unknown>).text as string) : ''))
    .join('\n')
    .trim();
  if (!text) return [];
  const parsed = parseJsonLoose<unknown>(text);
  const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).results) ? ((parsed as Record<string, unknown>).results as unknown[]) : [];
  const hits: WebSearchHit[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const url = typeof r.url === 'string' ? r.url : '';
    const title = typeof r.title === 'string' ? r.title : url;
    if (!url) continue;
    const snippet = typeof r.text === 'string' ? r.text.slice(0, 300) : typeof r.snippet === 'string' ? r.snippet.slice(0, 300) : undefined;
    hits.push({ title, url, snippet });
    if (hits.length >= numResults) break;
  }
  return hits;
}

export function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
