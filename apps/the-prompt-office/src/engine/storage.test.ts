import { beforeEach, describe, expect, it } from 'vitest';
import { createInitialState, recordReview } from './office';
import { draftKey, loadDraft, loadState, saveDraftFor, saveState } from './storage';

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
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  get length(): number {
    return this.map.size;
  }
}

let store: MemoryStorage;

beforeEach(() => {
  store = new MemoryStorage();
  (globalThis as unknown as { window: { localStorage: MemoryStorage } }).window = { localStorage: store };
});

describe('office state storage', () => {
  it('returns a fresh week when nothing is saved', () => {
    expect(loadState()).toEqual(createInitialState());
  });

  it('round-trips a played week', () => {
    let state = createInitialState();
    state = { ...state, clockedIn: true, clarified: ['mon-toaster'] };
    state = recordReview(state, {
      accepted: true,
      score: 9,
      review: 'Good work, clerk.',
      remark: 'FILED.',
      nextAssignmentHint: 'Paperclips tomorrow.',
    });
    state = { ...state, entries: state.entries.map((entry, i) => (i === 0 ? { ...entry, deliverable: 'Dear Toaster, ...' } : entry)) };
    saveState(state);
    expect(loadState()).toEqual(state);
  });

  it('falls back to a fresh week on corrupt or foreign storage', () => {
    store.setItem('prompt_office_state_v1', '{not json');
    expect(loadState()).toEqual(createInitialState());
    store.setItem('prompt_office_state_v1', JSON.stringify({ version: 99 }));
    expect(loadState()).toEqual(createInitialState());
    store.setItem('prompt_office_state_v1', JSON.stringify({ version: 1, entries: [{ status: 'weird' }] }));
    expect(loadState()).toEqual(createInitialState());
  });

  it('drops a weekly review that is missing or invalid', () => {
    const state = createInitialState();
    store.setItem(
      'prompt_office_state_v1',
      JSON.stringify({ ...state, phase: 'review-done', currentIndex: 5, weekly: { headline: 'x' } }),
    );
    const loaded = loadState();
    expect(loaded.phase).toBe('week-done');
    expect(loaded.weekly).toBeNull();
  });

  it('keeps drafts per assignment and attempt', () => {
    expect(loadDraft('mon-toaster', 0)).toBe('');
    saveDraftFor('mon-toaster', 0, 'Dear Toaster,');
    saveDraftFor('mon-toaster', 1, 'Dear Toaster, revised');
    expect(loadDraft('mon-toaster', 0)).toBe('Dear Toaster,');
    expect(loadDraft('mon-toaster', 1)).toBe('Dear Toaster, revised');
    expect(draftKey('mon-toaster', 0)).not.toBe(draftKey('mon-toaster', 1));
    saveDraftFor('mon-toaster', 0, '');
    expect(loadDraft('mon-toaster', 0)).toBe('');
  });
});
