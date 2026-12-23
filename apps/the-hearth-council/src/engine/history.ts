import type { KeeperNote, RegularVoiceId } from './types';
import { REGULAR_ORDER, MIN_REGULARS } from '../data/voices';

const HISTORY_KEY = 'hearth_history_v1';
const MAX_SAVED = 5;

export interface SavedCouncil {
  id: string;
  createdAt: number;
  question: string;
  answers: Array<{ voiceId: RegularVoiceId; text: string; words: number }>;
  keeper: KeeperNote;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  model: string;
}

function storageOrNull(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isKeeperNote(value: unknown): value is KeeperNote {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.commonThread === 'string' &&
    typeof r.whereItSplits === 'string' &&
    typeof r.oneThingToTry === 'string' &&
    typeof r.closingLine === 'string'
  );
}

/** Drop anything that does not look like a saved council (old or hand-edited storage). */
export function parseHistory(raw: string | null): SavedCouncil[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const valid: SavedCouncil[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.question !== 'string' || typeof r.createdAt !== 'number') continue;
    if (!Array.isArray(r.answers) || !isKeeperNote(r.keeper)) continue;
    const answers: SavedCouncil['answers'] = [];
    let ok = true;
    for (const a of r.answers) {
      if (!a || typeof a !== 'object') {
        ok = false;
        break;
      }
      const ar = a as Record<string, unknown>;
      if (typeof ar.voiceId !== 'string' || !REGULAR_ORDER.includes(ar.voiceId as RegularVoiceId) || typeof ar.text !== 'string') {
        ok = false;
        break;
      }
      answers.push({
        voiceId: ar.voiceId as RegularVoiceId,
        text: ar.text,
        words: typeof ar.words === 'number' && Number.isFinite(ar.words) ? ar.words : 0,
      });
    }
    if (!ok || answers.length < MIN_REGULARS) continue;
    valid.push({
      id: r.id,
      createdAt: r.createdAt,
      question: r.question,
      answers,
      keeper: r.keeper,
      calls: typeof r.calls === 'number' ? r.calls : answers.length + 1,
      promptTokens: typeof r.promptTokens === 'number' ? r.promptTokens : 0,
      completionTokens: typeof r.completionTokens === 'number' ? r.completionTokens : 0,
      costUsd: typeof r.costUsd === 'number' ? r.costUsd : 0,
      model: typeof r.model === 'string' ? r.model : '',
    });
  }
  return valid.slice(0, MAX_SAVED);
}

export function loadHistory(storage?: Storage | null): SavedCouncil[] {
  try {
    return parseHistory(storageOrNull(storage)?.getItem(HISTORY_KEY) ?? null);
  } catch {
    return [];
  }
}

export function saveCouncil(entry: SavedCouncil, storage?: Storage | null): SavedCouncil[] {
  const current = loadHistory(storage);
  const next = [entry, ...current.filter((item) => item.id !== entry.id && item.question !== entry.question)].slice(0, MAX_SAVED);
  try {
    storageOrNull(storage)?.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Storage may be full or blocked; the council still works for this visit.
  }
  return next;
}

export function clearHistory(storage?: Storage | null): void {
  try {
    storageOrNull(storage)?.removeItem(HISTORY_KEY);
  } catch {
    // Nothing else to clear.
  }
}

export function makeHistoryEntry(result: {
  question: string;
  answers: Array<{ voiceId: RegularVoiceId; text: string; words: number }>;
  keeper: KeeperNote;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  model: string;
}): SavedCouncil {
  const createdAt = Date.now();
  const id = `${createdAt}-${Math.abs(hashString(result.question))}`;
  return {
    id,
    createdAt,
    question: result.question,
    answers: result.answers.map((a) => ({ voiceId: a.voiceId, text: a.text, words: a.words })),
    keeper: result.keeper,
    calls: result.calls,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    costUsd: result.costUsd,
    model: result.model,
  };
}

function hashString(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return hash;
}
