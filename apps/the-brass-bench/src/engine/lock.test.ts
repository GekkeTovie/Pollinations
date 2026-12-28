import { describe, expect, it } from 'vitest';
import {
  BLADE_BOTTOM_Y,
  blockingStacks,
  CHAMBER_TOP_Y,
  cutProfile,
  DRIVER_LENGTH,
  isOpen,
  keyForTurnState,
  KEY_PIN_LENGTHS,
  nextTurnState,
  PIN_COUNT,
  plugIsFree,
  RIDGE_Y,
  SHEAR_Y,
  springPath,
  springSpan,
  stackPositions,
  STACK_X,
  turnStatus,
  WRONG_EXTRA_DEPTH,
  WRONG_STACK_INDEX,
} from './lock';

describe('pin stacks with the right key', () => {
  const stacks = stackPositions('right');

  it('has five stacks, numbered 1 to 5', () => {
    expect(PIN_COUNT).toBe(5);
    expect(stacks).toHaveLength(5);
    expect(stacks.map((s) => s.number)).toEqual([1, 2, 3, 4, 5]);
    expect(stacks.map((s) => s.cx)).toEqual([...STACK_X]);
  });

  it('splits every stack exactly at the shear line', () => {
    for (const stack of stacks) {
      expect(stack.keyPinTopY).toBe(SHEAR_Y);
      expect(stack.driverBottomY).toBe(SHEAR_Y);
      expect(stack.driverTopY).toBe(SHEAR_Y - DRIVER_LENGTH);
      expect(stack.keyPinCrosses).toBe(false);
      expect(stack.driverCrosses).toBe(false);
      expect(stack.set).toBe(true);
    }
  });

  it('uses five different key pin lengths, all of them real pins', () => {
    expect(new Set(KEY_PIN_LENGTHS).size).toBe(5);
    for (const stack of stacks) {
      expect(stack.keyPinTopY - stack.keySurfaceY).toBe(-stack.keyPinLength);
      expect(stack.keySurfaceY).toBeGreaterThan(RIDGE_Y);
      expect(stack.keySurfaceY).toBeLessThan(BLADE_BOTTOM_Y);
    }
  });

  it('leaves the plug free and nothing blocking', () => {
    expect(blockingStacks('right')).toEqual([]);
    expect(plugIsFree('right')).toBe(true);
  });

  it('sits the top of the driver pin below the chamber ceiling so the spring has room', () => {
    for (const stack of stacks) {
      expect(stack.driverTopY).toBeGreaterThan(CHAMBER_TOP_Y);
      const span = springSpan(stack);
      expect(span.bottom).toBeGreaterThan(span.top);
      expect(span.bottom).toBeLessThan(stack.driverTopY);
    }
  });
});

describe('pin stacks with the wrong key', () => {
  const wrong = stackPositions('wrong');
  const right = stackPositions('right');

  it('blocks on exactly stack 4', () => {
    expect(blockingStacks('wrong')).toEqual([WRONG_STACK_INDEX + 1]);
    expect(plugIsFree('wrong')).toBe(false);
  });

  it('makes the fourth cut too deep, so stack 4 drops by the extra depth', () => {
    const stack = wrong[WRONG_STACK_INDEX];
    expect(stack.keySurfaceY).toBe(right[WRONG_STACK_INDEX].keySurfaceY + WRONG_EXTRA_DEPTH);
    expect(stack.keyPinTopY).toBe(SHEAR_Y + WRONG_EXTRA_DEPTH);
    expect(stack.driverBottomY).toBe(SHEAR_Y + WRONG_EXTRA_DEPTH);
    expect(stack.driverCrosses).toBe(true);
    expect(stack.keyPinCrosses).toBe(false);
    expect(stack.set).toBe(false);
    expect(stack.driverTopY).toBeLessThan(SHEAR_Y);
    expect(stack.driverBottomY).toBeGreaterThan(SHEAR_Y);
  });

  it('leaves the other four stacks set', () => {
    wrong.forEach((stack, index) => {
      if (index === WRONG_STACK_INDEX) return;
      expect(stack.set).toBe(true);
      expect(stack.driverCrosses).toBe(false);
      expect(stack.keyPinCrosses).toBe(false);
    });
  });

  it('compresses the spring less on the low stack (larger span)', () => {
    const wrongSpan = springSpan(wrong[WRONG_STACK_INDEX]);
    const rightSpan = springSpan(right[WRONG_STACK_INDEX]);
    expect(wrongSpan.bottom - wrongSpan.top).toBeGreaterThan(rightSpan.bottom - rightSpan.top);
  });
});

describe('cut profile and spring drawing helpers', () => {
  it('returns five cuts with the wrong cut on stack 4', () => {
    const profile = cutProfile('right');
    expect(profile.cuts).toHaveLength(5);
    expect(profile.ridgeY).toBe(RIDGE_Y);
    expect(profile.bottomY).toBe(BLADE_BOTTOM_Y);
    const wrong = cutProfile('wrong');
    expect(wrong.cuts[WRONG_STACK_INDEX]).toBe(profile.cuts[WRONG_STACK_INDEX] + WRONG_EXTRA_DEPTH);
    wrong.cuts.forEach((cut, index) => {
      if (index !== WRONG_STACK_INDEX) expect(cut).toBe(profile.cuts[index]);
    });
  });

  it('builds a zigzag spring path starting at the left of the chamber', () => {
    const stack = stackPositions('right')[0];
    const path = springPath(stack);
    expect(path.startsWith(`M ${stack.cx - 9} `)).toBe(true);
    expect(path.split(' ').filter((token) => token === 'L')).toHaveLength(12);
    expect(path).not.toContain('NaN');
  });
});

describe('turn state machine', () => {
  it('opens when the right key is turned', () => {
    expect(nextTurnState('ready', 'turn')).toBe('open');
    expect(isOpen('open')).toBe(true);
    expect(keyForTurnState('open')).toBe('right');
  });

  it('does not turn from the wrong-key state until the right key is back', () => {
    const wrong = nextTurnState('ready', 'wrong-key');
    expect(wrong).toBe('wrong');
    expect(keyForTurnState('wrong')).toBe('wrong');
    expect(nextTurnState(wrong, 'turn')).toBe('wrong');
    expect(nextTurnState(wrong, 'try-turn')).toBe('blocked');
    expect(keyForTurnState('blocked')).toBe('wrong');
    expect(nextTurnState('blocked', 'right-key')).toBe('ready');
    expect(nextTurnState('wrong', 'right-key')).toBe('ready');
    expect(nextTurnState('ready', 'try-turn')).toBe('ready');
    expect(nextTurnState('open', 'wrong-key')).toBe('open');
    expect(nextTurnState('open', 'lock')).toBe('ready');
    expect(nextTurnState('ready', 'lock')).toBe('ready');
  });

  it('has an honest status line for every state', () => {
    expect(turnStatus('ready')).toMatch(/shear line/i);
    expect(turnStatus('open')).toMatch(/cam pulled both locking bolts/i);
    expect(turnStatus('open')).toMatch(/shackle spring lifted/i);
    expect(turnStatus('wrong')).toMatch(/stack 4/i);
    expect(turnStatus('wrong')).toMatch(/crosses the shear line/i);
    expect(turnStatus('blocked')).toMatch(/will not budge/i);
    expect(turnStatus('blocked')).toMatch(/stack 4/i);
  });
});
