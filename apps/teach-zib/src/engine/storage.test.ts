import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearLessonSnapshot, LESSON_KEY, loadLessonSnapshot, sanitizeSnapshot, saveLessonSnapshot, type LessonSnapshot } from './storage';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

const SNAPSHOT: LessonSnapshot = {
  phase: 'try',
  topic: 'How to play Go Fish',
  kind: 'game',
  notes: 'Ask another player for a rank you already hold. If they have it, you get a pair.',
  exchanges: [
    { reaction: 'A matching game!', question: 'How many cards do I start with?', answer: 'Five cards each.' },
    { reaction: 'Five! Got it.', question: null, answer: null },
  ],
  attempts: [{ text: 'I ask Bo for a seven because I hold a seven.', remember: 'Ask only for ranks you hold.', correction: null, verdict: null }],
  correctionDraft: 'Only ask for ranks you hold.',
  trialUsed: 2,
};

const originalSession = (globalThis as Record<string, unknown>).sessionStorage;

beforeEach(() => {
  (globalThis as Record<string, unknown>).sessionStorage = new MemoryStorage();
});

afterEach(() => {
  if (originalSession === undefined) delete (globalThis as Record<string, unknown>).sessionStorage;
  else (globalThis as Record<string, unknown>).sessionStorage = originalSession;
});

describe('the tab-only lesson snapshot', () => {
  it('round-trips a full lesson through sessionStorage', () => {
    saveLessonSnapshot(SNAPSHOT);
    expect(JSON.parse((sessionStorage as unknown as MemoryStorage).getItem(LESSON_KEY) ?? '{}')).toMatchObject({ phase: 'try', kind: 'game' });
    expect(loadLessonSnapshot()).toEqual(SNAPSHOT);
  });

  it('returns null when there is no snapshot and after clearing', () => {
    expect(loadLessonSnapshot()).toBeNull();
    saveLessonSnapshot(SNAPSHOT);
    expect(loadLessonSnapshot()).not.toBeNull();
    clearLessonSnapshot();
    expect(loadLessonSnapshot()).toBeNull();
  });

  it('ignores corrupt JSON and bad top-level values', () => {
    sessionStorage.setItem(LESSON_KEY, '{not json');
    expect(loadLessonSnapshot()).toBeNull();
    expect(sanitizeSnapshot(null)).toBeNull();
    expect(sanitizeSnapshot('lesson')).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, phase: 'dance' })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, kind: 'joke' })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, topic: 7 })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, exchanges: 'none' })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, attempts: {} })).toBeNull();
  });

  it('rejects snapshots with too many turns or malformed entries', () => {
    expect(sanitizeSnapshot({ ...SNAPSHOT, exchanges: [SNAPSHOT.exchanges[0], SNAPSHOT.exchanges[1], SNAPSHOT.exchanges[0]] })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, attempts: [SNAPSHOT.attempts[0], SNAPSHOT.attempts[0], SNAPSHOT.attempts[0]] })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, exchanges: [null] })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, exchanges: [{ reaction: 'Hi', question: 4, answer: null }] })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, attempts: [{ text: 't', remember: 'r', correction: null, verdict: 'great' }] })).toBeNull();
    expect(sanitizeSnapshot({ ...SNAPSHOT, attempts: [{ text: 't', remember: 5, correction: null, verdict: null }] })).toBeNull();
  });

  it('caps long fields and clamps the trial counter instead of trusting storage', () => {
    const dirty = {
      ...SNAPSHOT,
      topic: 'x'.repeat(500),
      notes: 'y'.repeat(5000),
      correctionDraft: 'z'.repeat(1000),
      trialUsed: 99,
    };
    const clean = sanitizeSnapshot(dirty);
    expect(clean).not.toBeNull();
    expect(clean?.topic.length).toBeLessThanOrEqual(60);
    expect(clean?.notes.length).toBeLessThanOrEqual(1200);
    expect(clean?.correctionDraft.length).toBeLessThanOrEqual(300);
    expect(clean?.trialUsed).toBe(2);
    expect(sanitizeSnapshot({ ...SNAPSHOT, trialUsed: -3 })?.trialUsed).toBe(0);
    expect(sanitizeSnapshot({ ...SNAPSHOT, trialUsed: 'lots' })?.trialUsed).toBe(0);
  });

  it('keeps working when sessionStorage is missing or throws', () => {
    delete (globalThis as Record<string, unknown>).sessionStorage;
    expect(loadLessonSnapshot()).toBeNull();
    expect(() => saveLessonSnapshot(SNAPSHOT)).not.toThrow();
    expect(() => clearLessonSnapshot()).not.toThrow();
    const throwing = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
      removeItem() {
        throw new Error('blocked');
      },
    };
    (globalThis as Record<string, unknown>).sessionStorage = throwing;
    expect(loadLessonSnapshot()).toBeNull();
    expect(() => saveLessonSnapshot(SNAPSHOT)).not.toThrow();
    expect(() => clearLessonSnapshot()).not.toThrow();
  });
});
