import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TRIAL_LIMIT } from './nell';
import { loadTrialUsed, saveTrialUsed, TRIAL_KEY } from './trial';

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

const originalSession = (globalThis as Record<string, unknown>).sessionStorage;

beforeEach(() => {
  (globalThis as Record<string, unknown>).sessionStorage = new MemoryStorage();
});

afterEach(() => {
  if (originalSession === undefined) delete (globalThis as Record<string, unknown>).sessionStorage;
  else (globalThis as Record<string, unknown>).sessionStorage = originalSession;
});

describe('the tab-only trial counter', () => {
  it('starts at zero and round-trips through sessionStorage', () => {
    expect(TRIAL_LIMIT).toBe(2);
    expect(loadTrialUsed()).toBe(0);
    saveTrialUsed(1);
    expect(sessionStorage.getItem(TRIAL_KEY)).toBe('1');
    expect(loadTrialUsed()).toBe(1);
    saveTrialUsed(2);
    expect(loadTrialUsed()).toBe(2);
  });

  it('clamps counts to the trial limit and never stores a negative number', () => {
    saveTrialUsed(9);
    expect(loadTrialUsed()).toBe(TRIAL_LIMIT);
    saveTrialUsed(-4);
    expect(loadTrialUsed()).toBe(0);
    saveTrialUsed(1.9);
    expect(loadTrialUsed()).toBe(1);
  });

  it('ignores corrupt or out-of-range stored values', () => {
    sessionStorage.setItem(TRIAL_KEY, 'lots');
    expect(loadTrialUsed()).toBe(0);
    sessionStorage.setItem(TRIAL_KEY, '');
    expect(loadTrialUsed()).toBe(0);
    sessionStorage.setItem(TRIAL_KEY, '-2');
    expect(loadTrialUsed()).toBe(0);
    sessionStorage.setItem(TRIAL_KEY, '99');
    expect(loadTrialUsed()).toBe(TRIAL_LIMIT);
  });

  it('keeps working when sessionStorage is missing or throws', () => {
    delete (globalThis as Record<string, unknown>).sessionStorage;
    expect(loadTrialUsed()).toBe(0);
    expect(() => saveTrialUsed(1)).not.toThrow();
    const throwing = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    };
    (globalThis as Record<string, unknown>).sessionStorage = throwing;
    expect(loadTrialUsed()).toBe(0);
    expect(() => saveTrialUsed(2)).not.toThrow();
  });
});
