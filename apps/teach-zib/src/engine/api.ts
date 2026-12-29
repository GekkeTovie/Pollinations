/**
 * Pollinations client for Teach Zib.
 * One backend only: https://gen.pollinations.ai + https://enter.pollinations.ai.
 *
 * Teach Zib only ever calls one surface: the text chat completion endpoint.
 * No image, audio, embedding, transcription or search helper ships here, so the
 * app cannot accidentally spend credit on anything but short text replies.
 */

export const GEN_BASE = 'https://gen.pollinations.ai';
export const ENTER_BASE = 'https://enter.pollinations.ai';

export const TEXT_MODEL = 'openai/gpt-5.4-nano';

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
}

/**
 * Chat completion that must return a JSON value matching `validate`.
 * Retries once on an unreadable or invalid reply; HTTP errors are never retried.
 */
export async function chatJson<T>(options: ChatJsonOptions<T>): Promise<{ data: T; usage: ChatUsage; model: string }> {
  let lastError: PollinationsError | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await chat({ ...options, json: true });
    const parsed = parseJsonLoose<unknown>(result.text);
    const checked = parsed !== null && options.validate ? options.validate(parsed) : (parsed as T | null);
    if (checked !== null && checked !== undefined) return { data: checked, usage: result.usage, model: result.model };
    lastError = new PollinationsError('bad_output', 'The model answer was not in the expected shape.');
  }
  throw lastError ?? new PollinationsError('bad_output', 'The model answer was not in the expected shape.');
}
