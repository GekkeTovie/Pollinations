import { describe, expect, it } from 'vitest';
import { addToWall, loadWall, saveWall, WALL_KEY, WALL_LIMIT, type WallEntry, type WallStorage } from './gallery';
import { validateScript, type DrawingScript, type PainterId } from './script';

function memoryStorage(): WallStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

const script: DrawingScript = {
  title: 'Tower',
  painter: 'vera',
  strokes: [
    { kind: 'wash', color: 'ink', x: 0, y: 0, w: 50, h: 50, opacity: 0.2 },
    { kind: 'line', color: 'ink', x1: 10, y1: 10, x2: 90, y2: 90, width: 1 },
    { kind: 'dot', color: 'ink', x: 30, y: 30, r: 1 },
    { kind: 'dot', color: 'vermilion', x: 20, y: 20, r: 1 },
  ],
};

function entry(i: number, painter: PainterId = 'vera'): WallEntry {
  // Every painter may use "ink", so the same test script validates for all of them.
  const safeScript: DrawingScript = { ...script, painter, strokes: script.strokes.filter((stroke) => stroke.color === 'ink') };
  const checked = validateScript(safeScript, painter);
  return {
    id: `w-${i}`,
    title: `Study ${i}`,
    painter,
    prompt: 'a test',
    seed: i,
    createdAt: 1000 + i,
    script: checked.script!,
  };
}

describe('studio wall', () => {
  it('starts empty and round-trips entries', () => {
    const storage = memoryStorage();
    expect(loadWall(storage)).toEqual([]);
    const entries = [entry(1), entry(2, 'pip')];
    expect(saveWall(entries, storage)).toBe(true);
    const loaded = loadWall(storage);
    expect(loaded).toHaveLength(2);
    expect(loaded[0].title).toBe('Study 1');
    expect(loaded[1].painter).toBe('pip');
  });

  it('adds newest first and caps the wall at six', () => {
    let entries: WallEntry[] = [];
    for (let i = 1; i <= 9; i += 1) entries = addToWall(entries, entry(i));
    expect(entries).toHaveLength(WALL_LIMIT);
    expect(entries[0].title).toBe('Study 9');
    expect(entries.map((e) => e.title)).not.toContain('Study 1');
  });

  it('replaces an entry with the same painter, title and seed', () => {
    const first = entry(1);
    const updated = { ...entry(1), id: 'w-new', createdAt: 9999 };
    const result = addToWall([first], updated);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('w-new');
  });

  it('drops corrupt storage and invalid entries', () => {
    const storage = memoryStorage();
    storage.setItem(WALL_KEY, '{not json');
    expect(loadWall(storage)).toEqual([]);
    storage.setItem(
      WALL_KEY,
      JSON.stringify([
        entry(1),
        { id: 'bad', painter: 'nobody', script },
        { id: 'bad2', painter: 'vera', script: { strokes: [] } },
        null,
      ]),
    );
    const loaded = loadWall(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe('w-1');
  });

  it('fails gracefully when storage throws or is missing', () => {
    expect(loadWall(null)).toEqual([]);
    const broken: WallStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => undefined,
    };
    expect(loadWall(broken)).toEqual([]);
    expect(saveWall([entry(1)], broken)).toBe(false);
  });
});
