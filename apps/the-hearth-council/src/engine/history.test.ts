import { describe, expect, it } from 'vitest';
import {
  clearHistory,
  loadHistory,
  makeHistoryEntry,
  parseHistory,
  saveCouncil,
  type SavedCouncil,
} from './history';
import type { KeeperNote } from './types';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
}

const keeper: KeeperNote = {
  commonThread: 'A thread.',
  whereItSplits: 'A split.',
  oneThingToTry: 'A try.',
  closingLine: 'A line.',
};

function entry(question: string, createdAt: number): SavedCouncil {
  return {
    id: `id-${createdAt}`,
    createdAt,
    question,
    answers: [
      { voiceId: 'ilse', text: 'Take the crossing.', words: 3 },
      { voiceId: 'ansel', text: 'Ask what you carry.', words: 4 },
      { voiceId: 'nia', text: 'Move home.', words: 2 },
    ],
    keeper,
    calls: 4,
    promptTokens: 1200,
    completionTokens: 240,
    costUsd: 0.00041,
    model: 'openai/gpt-5.4-nano',
  };
}

describe('saved councils', () => {
  it('starts empty and round-trips one council', () => {
    const storage = new MemoryStorage();
    expect(loadHistory(storage)).toEqual([]);
    const saved = saveCouncil(entry('Should I stay?', 1000), storage);
    expect(saved).toHaveLength(1);
    expect(loadHistory(storage)[0].question).toBe('Should I stay?');
  });

  it('keeps the newest five and drops an older copy of the same question', () => {
    const storage = new MemoryStorage();
    for (let i = 0; i < 6; i += 1) saveCouncil(entry(`Question ${i}?`, 1000 + i), storage);
    const list = loadHistory(storage);
    expect(list).toHaveLength(5);
    expect(list[0].question).toBe('Question 5?');
    expect(list.map((x) => x.question)).not.toContain('Question 0?');

    saveCouncil(entry('Question 5?', 2000), storage);
    const deduped = loadHistory(storage);
    expect(deduped.filter((x) => x.question === 'Question 5?')).toHaveLength(1);
    expect(deduped[0].createdAt).toBe(2000);
  });

  it('drops corrupt or foreign items instead of crashing', () => {
    expect(parseHistory('not json')).toEqual([]);
    expect(parseHistory('{"a":1}')).toEqual([]);
    const mixed = JSON.stringify([entry('Good?', 1), { id: 'x' }, null, { ...entry('Bad?', 2), answers: [] }]);
    const parsed = parseHistory(mixed);
    expect(parsed.map((x) => x.question)).toEqual(['Good?']);
  });

  it('clears the shelf', () => {
    const storage = new MemoryStorage();
    saveCouncil(entry('Should I stay?', 1000), storage);
    clearHistory(storage);
    expect(loadHistory(storage)).toEqual([]);
  });

  it('builds a history entry from a council result, with a stable id per question', () => {
    const made = makeHistoryEntry({
      question: 'Should I stay?',
      answers: [
        { voiceId: 'ilse', text: 'Take the crossing.', words: 3 },
        { voiceId: 'ansel', text: 'Ask what you carry.', words: 4 },
        { voiceId: 'nia', text: 'Move home.', words: 2 },
      ],
      keeper,
      calls: 4,
      promptTokens: 10,
      completionTokens: 20,
      costUsd: 0.0001,
      model: 'openai/gpt-5.4-nano',
    });
    expect(made.answers).toHaveLength(3);
    expect(made.id).toContain('-');
    expect(made.keeper).toEqual(keeper);
    expect(made.calls).toBe(4);
  });
});
