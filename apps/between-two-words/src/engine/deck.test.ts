import { describe, expect, it } from 'vitest';
import { DECK, checkDeck, dateKeyToUtcMs, dayWords, deckIndexFor, mapNumber, pickDay, utcDateKey, utcDayOffset } from './deck';
import type { PuzzleDeck } from './deck';

describe('deck content', () => {
  it('has at least 30 days, 60 anchor pairs and 30 buried words', () => {
    expect(DECK.days.length).toBeGreaterThanOrEqual(30);
    const pairs = DECK.days.reduce((sum, day) => sum + day.bridges.length, 0);
    const buried = new Set(DECK.days.map((day) => day.buried.word.toLowerCase()));
    expect(pairs).toBeGreaterThanOrEqual(60);
    expect(buried.size).toBeGreaterThanOrEqual(30);
  });

  it('passes its own structural checks', () => {
    expect(checkDeck()).toEqual([]);
  });

  it('reports broken decks', () => {
    const broken: PuzzleDeck = {
      ...DECK,
      epoch: 'not-a-date',
      days: [
        {
          index: 1,
          bridges: [
            { id: 'x', left: 'same', right: 'SAME', difficulty: 'gentle' },
            { id: 'x', left: 'a', right: 'b', difficulty: 'spicy' as never },
          ],
          buried: { id: 'x', word: 'a', difficulty: 'gentle' },
        },
      ],
    };
    const problems = checkDeck(broken);
    expect(problems.some((p) => p.includes('epoch'))).toBe(true);
    expect(problems.some((p) => p.includes('instead of 3'))).toBe(true);
    expect(problems.some((p) => p.includes('same word twice'))).toBe(true);
    expect(problems.some((p) => p.includes('unknown difficulty'))).toBe(true);
    expect(problems.some((p) => p.includes('Duplicate'))).toBe(true);
    expect(problems.some((p) => p.includes('also an anchor'))).toBe(true);
  });
});

describe('daily selection', () => {
  it('formats UTC date keys', () => {
    expect(utcDateKey(new Date('2026-12-23T23:30:00-05:00'))).toBe('2026-12-24');
    expect(utcDateKey(new Date('2026-01-05T00:00:00Z'))).toBe('2026-01-05');
    expect(utcDateKey(new Date())).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('rejects malformed date keys', () => {
    expect(() => dateKeyToUtcMs('2026-13-01')).toThrow();
    expect(() => dateKeyToUtcMs('23-12-2026')).toThrow();
    expect(() => dateKeyToUtcMs('2026-02-30')).toThrow();
  });

  it('counts UTC days from the epoch', () => {
    expect(utcDayOffset('2026-01-01')).toBe(0);
    expect(utcDayOffset('2026-01-02')).toBe(1);
    expect(utcDayOffset('2025-12-31')).toBe(-1);
    expect(mapNumber('2026-01-01')).toBe(1);
    expect(mapNumber('2026-12-23')).toBe(357);
  });

  it('gives everyone on the same UTC date the same map', () => {
    const a = pickDay('2026-12-23');
    const b = pickDay('2026-12-23');
    expect(a).toEqual(b);
    expect(a.index).toBe(pickDay('2026-12-23', DECK).index);
    // Deck index follows the UTC day offset modulo the deck length.
    expect(deckIndexFor('2026-01-01', DECK.days.length)).toBe(0);
    expect(deckIndexFor('2026-01-02', DECK.days.length)).toBe(1);
    expect(deckIndexFor(DECK.days[DECK.days.length - 1].index === 0 ? '2026-01-01' : '2026-01-01', DECK.days.length)).toBe(0);
  });

  it('rotates one map per day and wraps around', () => {
    const n = DECK.days.length;
    const epoch = dateKeyToUtcMs('2026-01-01');
    const dayAfterFullDeck = new Date(epoch + n * 86_400_000).toISOString().slice(0, 10);
    expect(pickDay(dayAfterFullDeck)).toEqual(pickDay('2026-01-01'));
    const nextDay = new Date(epoch + 86_400_000).toISOString().slice(0, 10);
    expect(pickDay(nextDay)).not.toEqual(pickDay('2026-01-01'));
    // A day before the epoch wraps to the end of the deck.
    expect(pickDay('2025-12-31').index).toBe(n);
  });

  it('uses a two-digit-safe date offset across a year boundary', () => {
    expect(utcDayOffset('2027-01-01')).toBe(365);
    expect(mapNumber('2027-01-01')).toBe(366);
  });

  it('lists seven words per day: six anchors and the buried word', () => {
    const words = dayWords(DECK.days[0]);
    expect(words).toHaveLength(7);
    expect(words.slice(0, 6)).toEqual(['ferry', 'moon', 'library', 'campfire', 'glacier', 'violin']);
    expect(words[6]).toBe('lantern');
    for (const day of DECK.days) expect(dayWords(day)).toHaveLength(7);
  });

  it('never repeats a word inside one day', () => {
    for (const day of DECK.days) {
      const words = dayWords(day).map((w) => w.toLowerCase());
      expect(new Set(words).size).toBe(words.length);
    }
  });
});
