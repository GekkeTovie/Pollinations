import { describe, expect, it } from 'vitest';
import {
  dateKeyUtc,
  dayNumberFor,
  deck,
  formatDateKey,
  pickSitting,
  shiftDateKey,
  shortDateKey,
  validateDeck,
} from './deck';
import { buildSpecimenRecords } from '../data/specimen';
import {
  clearSitting,
  loadArchive,
  loadPanel,
  loadSitting,
  memoryStore,
  panelKey,
  saveArchiveEntry,
  savePanel,
  saveSitting,
  sittingKey,
} from './storage';
import type { AnswerRecord, SittingState } from './types';

describe('community question deck', () => {
  it('is valid and covers at least 30 sittings of five questions', () => {
    expect(validateDeck(deck)).toEqual([]);
    expect(deck.sittings.length).toBeGreaterThanOrEqual(30);
    for (const sitting of deck.sittings) expect(sitting.questions).toHaveLength(5);
    const ids = deck.sittings.flatMap((s) => s.questions.map((q) => q.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const q of deck.sittings.flatMap((s) => s.questions)) {
      expect(q.markingNotes.length).toBeGreaterThan(20);
    }
  });
  it('reports a broken deck', () => {
    expect(validateDeck(null)).toEqual(['Deck is not an object.']);
    expect(validateDeck({ sittings: [] })[0]).toContain('at least 30');
    const broken = {
      sittings: [
        { id: 'a', title: 'A', theme: 'T', questions: [{ id: 'q1', prompt: 'Short', markingNotes: 'x' }] },
        { id: 'a', title: 'B', theme: 'T', questions: [] },
      ],
    };
    const problems = validateDeck(broken);
    expect(problems.some((p) => p.includes('exactly 5'))).toBe(true);
    expect(problems.some((p) => p.includes('Duplicate sitting id'))).toBe(true);
  });
});

describe('daily seeding', () => {
  it('formats UTC date keys', () => {
    expect(dateKeyUtc(new Date(Date.UTC(2026, 11, 23, 23, 59)))).toBe('2026-12-23');
    expect(dateKeyUtc(new Date('2026-12-24T00:01:00Z'))).toBe('2026-12-24');
    expect(dayNumberFor('1970-01-01')).toBe(0);
    expect(dayNumberFor('1970-01-02')).toBe(1);
    expect(Number.isNaN(dayNumberFor('23-12-2026'))).toBe(true);
  });
  it('picks the same sitting for the same UTC day for everyone', () => {
    const morning = pickSitting(deck, '2026-12-23');
    const night = pickSitting(deck, '2026-12-23');
    expect(morning.sitting.id).toBe(night.sitting.id);
    expect(morning.index).toBe(dayNumberFor('2026-12-23') % deck.sittings.length);
    expect(morning.number).toBe(morning.index + 1);
  });
  it('moves one sitting forward each UTC day and wraps after the deck', () => {
    const today = pickSitting(deck, '2026-12-23');
    const tomorrow = pickSitting(deck, '2026-12-24');
    expect(tomorrow.index).toBe((today.index + 1) % deck.sittings.length);
    const afterDeck = shiftDateKey('2026-12-23', deck.sittings.length);
    expect(pickSitting(deck, afterDeck).index).toBe(today.index);
    expect(pickSitting(deck, afterDeck).sitting.id).toBe(today.sitting.id);
  });
  it('handles dates before 1970 without negative indexes', () => {
    expect(pickSitting(deck, '1969-12-31').index).toBeGreaterThanOrEqual(0);
  });
  it('formats dates for headings and share cards', () => {
    expect(formatDateKey('2026-12-23')).toBe('23 December 2026');
    expect(shortDateKey('2026-12-23')).toBe('23 Dec 2026');
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDateKey('2027-01-01', -1)).toBe('2026-12-31');
  });
});

function record(overrides: Partial<AnswerRecord>): AnswerRecord {
  return { ...buildSpecimenRecords()[0], ...overrides };
}

describe('storage', () => {
  it('caches a panel of 24 answers per date and question', () => {
    const store = memoryStore();
    const panel = Array.from({ length: 24 }, (_, i) => `answer ${i}`);
    expect(loadPanel(store, '2026-12-23', 's01q1')).toBeNull();
    savePanel(store, '2026-12-23', 's01q1', panel);
    expect(loadPanel(store, '2026-12-23', 's01q1')).toEqual(panel);
    expect(loadPanel(store, '2026-12-24', 's01q1')).toBeNull();
    expect(store.getItem(panelKey('2026-12-23', 's01q1'))).toBeTruthy();
    savePanel(store, '2026-12-23', 's01q2', panel.slice(0, 23));
    expect(loadPanel(store, '2026-12-23', 's01q2')).toBeNull();
  });
  it('corrupt panel entries are ignored', () => {
    const store = memoryStore({ [panelKey('2026-12-23', 's01q1')]: '{bad json' });
    expect(loadPanel(store, '2026-12-23', 's01q1')).toBeNull();
    expect(loadPanel(null, '2026-12-23', 's01q1')).toBeNull();
  });
  it('saves, loads and clears the sitting draft', () => {
    const store = memoryStore();
    const state: SittingState = { dateKey: '2026-12-23', sittingId: 'sitting-01', step: 2, records: [], startedAt: 1 };
    expect(loadSitting(store, '2026-12-23')).toBeNull();
    saveSitting(store, state);
    expect(loadSitting(store, '2026-12-23')).toEqual(state);
    expect(loadSitting(store, '2026-12-24')).toBeNull();
    expect(store.getItem(sittingKey('2026-12-23'))).toBeTruthy();
    clearSitting(store, '2026-12-23');
    expect(loadSitting(store, '2026-12-23')).toBeNull();
  });
  it('keeps the archive newest first, replaces the same night and ignores specimens', () => {
    const store = memoryStore();
    expect(loadArchive(store)).toEqual([]);
    saveArchiveEntry(store, { dateKey: '2026-12-21', sittingId: 'a', title: 'A', total: 200, maxTotal: 500, tiers: [], grid: '', completedAt: 1 });
    saveArchiveEntry(store, { dateKey: '2026-12-23', sittingId: 'b', title: 'B', total: 300, maxTotal: 500, tiers: [], grid: '', completedAt: 2 });
    saveArchiveEntry(store, { dateKey: '2026-12-22', sittingId: 'c', title: 'C', total: 250, maxTotal: 500, tiers: [], grid: '', completedAt: 3 });
    saveArchiveEntry(store, { dateKey: '2026-12-23', sittingId: 'b', title: 'B', total: 350, maxTotal: 500, tiers: [], grid: '', completedAt: 4 });
    saveArchiveEntry(store, { dateKey: '2026-12-20', sittingId: 'specimen', title: 'Specimen', total: 292, maxTotal: 500, tiers: [], grid: '', completedAt: 5, specimen: true });
    const archive = loadArchive(store);
    expect(archive.map((e) => e.dateKey)).toEqual(['2026-12-23', '2026-12-22', '2026-12-21']);
    expect(archive[0].total).toBe(350);
  });
  it('caps the archive at 30 nights', () => {
    const store = memoryStore();
    for (let i = 1; i <= 35; i += 1) {
      const day = String(i).padStart(2, '0');
      saveArchiveEntry(store, { dateKey: `2026-11-${day}`, sittingId: `s${i}`, title: 'T', total: i, maxTotal: 500, tiers: [], grid: '', completedAt: i });
    }
    // November has 30 days, so use valid dates across months for the 35 entries.
    store.removeItem('rarity_archive_v1');
    for (let i = 0; i < 35; i += 1) {
      const key = shiftDateKey('2026-11-01', i);
      saveArchiveEntry(store, { dateKey: key, sittingId: `s${i}`, title: 'T', total: i, maxTotal: 500, tiers: [], grid: '', completedAt: i });
    }
    const archive = loadArchive(store);
    expect(archive).toHaveLength(30);
    expect(archive[0].dateKey).toBe(shiftDateKey('2026-11-01', 34));
  });
  it('survives a storage that throws', () => {
    const store = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadArchive(store)).toEqual([]);
    expect(() => saveArchiveEntry(store, { dateKey: '2026-12-23', sittingId: 'x', title: 'X', total: 1, maxTotal: 500, tiers: [], grid: '', completedAt: 1 })).not.toThrow();
    expect(record({}).points).toBe(100);
  });
});
