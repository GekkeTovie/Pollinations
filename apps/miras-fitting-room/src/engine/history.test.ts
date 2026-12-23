import { describe, expect, it } from 'vitest';
import { addToHistory, MAX_HISTORY, parseHistory, trimHistory, type FittingRecord } from './history';

function record(n: number, at?: string): FittingRecord {
  return {
    id: `fit-${n}`,
    at: at ?? `2026-12-23T10:${String(n).padStart(2, '0')}:00.000Z`,
    garmentId: 'jacket',
    garmentLabel: 'Jacket',
    fitId: 'true',
    fitLabel: 'True',
    verdict: { headline: `Head ${n}`, verdict: 'Two sentences here. They are kind.', fitScore: 7, tip: 'Try a size up.' },
    beforeThumb: 'data:image/jpeg;base64,AAAA',
    afterThumb: 'data:image/jpeg;base64,BBBB',
  };
}

describe('trimHistory', () => {
  it('sorts newest first and caps the list', () => {
    const list = Array.from({ length: 10 }, (_, i) => record(i));
    const trimmed = trimHistory(list);
    expect(trimmed).toHaveLength(MAX_HISTORY);
    expect(trimmed[0].id).toBe('fit-9');
    expect(trimmed[5].id).toBe('fit-4');
    expect(trimmed.every((item, i) => i === 0 || trimmed[i - 1].at >= item.at)).toBe(true);
  });

  it('drops malformed entries', () => {
    const list = [record(1), null as unknown as FittingRecord, { id: 4 } as unknown as FittingRecord];
    expect(trimHistory(list).map((r) => r.id)).toEqual(['fit-1']);
  });

  it('accepts a custom cap', () => {
    expect(trimHistory([record(1), record(2), record(3)], 2)).toHaveLength(2);
    expect(trimHistory([record(1)], 0)).toEqual([]);
  });
});

describe('addToHistory', () => {
  it('puts the new fitting first and keeps the cap', () => {
    let list: FittingRecord[] = [];
    for (let i = 0; i < 9; i += 1) list = addToHistory(list, record(i));
    expect(list).toHaveLength(MAX_HISTORY);
    expect(list[0].id).toBe('fit-8');
    expect(list.some((r) => r.id === 'fit-2')).toBe(false);
    expect(list.some((r) => r.id === 'fit-3')).toBe(true);
  });

  it('replaces an entry with the same id instead of duplicating it', () => {
    const list = addToHistory(addToHistory([], record(1)), { ...record(1), verdict: { headline: 'New', verdict: 'x', fitScore: 9, tip: 'y' } });
    expect(list).toHaveLength(1);
    expect(list[0].verdict.headline).toBe('New');
  });
});

describe('parseHistory', () => {
  it('reads saved fittings and trims them', () => {
    const raw = JSON.stringify(Array.from({ length: 8 }, (_, i) => record(i)));
    const parsed = parseHistory(raw);
    expect(parsed).toHaveLength(MAX_HISTORY);
    expect(parsed[0].id).toBe('fit-7');
  });

  it('returns an empty list for broken or foreign data', () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory('not json')).toEqual([]);
    expect(parseHistory('{"a":1}')).toEqual([]);
    expect(parseHistory('[{}, {"id": "x"}]')).toEqual([]);
  });

  it('keeps valid records next to invalid ones', () => {
    const raw = JSON.stringify([record(1), { id: 'bad', at: '2026-12-23T11:00:00.000Z' }, record(2)]);
    expect(parseHistory(raw).map((r) => r.id)).toEqual(['fit-2', 'fit-1']);
  });
});
