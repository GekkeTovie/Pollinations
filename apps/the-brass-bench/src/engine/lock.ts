/**
 * Geometry and mechanics of the five-pin brass padlock on the bench.
 *
 * All numbers are pixels in the cutaway diagram (viewBox 760 x 540), chosen so
 * the drawing stays readable. The physics they show is the real thing:
 *  - key pins sit on the key cuts and have different lengths;
 *  - driver pins sit above them, all the same length, pushed down by springs;
 *  - the plug turns only when every pin stack is split exactly at the shear line.
 */

export const PIN_COUNT = 5;

/** Horizontal centres of the five pin chambers in the cutaway diagram. */
export const STACK_X = [318, 378, 438, 498, 558] as const;

/** Key pin lengths (px in the diagram). Deep cuts sit on long pins. */
export const KEY_PIN_LENGTHS = [44, 26, 54, 34, 50] as const;

/** Driver pins are all the same length. */
export const DRIVER_LENGTH = 34;

/** Y of the shear line: the top of the plug and the bottom of the housing. */
export const SHEAR_Y = 382;

/** Y of the top of the springs / the chamber ceiling. */
export const CHAMBER_TOP_Y = 282;

/** Y of the uncut ridge of the key blade. */
export const RIDGE_Y = 402;

/** Y of the bottom edge of the key blade. */
export const BLADE_BOTTOM_Y = 458;

/** Which stack a wrong key leaves blocking (index 3 = stack 4), and by how much. */
export const WRONG_STACK_INDEX = 3;
export const WRONG_EXTRA_DEPTH = 14;

export type KeyKind = 'right' | 'wrong';

export interface StackPosition {
  /** Zero-based index. */
  index: number;
  /** One-based stack number shown above the chambers (1 to 5). */
  number: number;
  /** Chamber centre x in the cutaway. */
  cx: number;
  /** Length of this stack's key pin. */
  keyPinLength: number;
  /** Top edge of the key cut at this stack (larger y = lower surface). */
  keySurfaceY: number;
  /** Y of the top of the key pin (the bottom of the driver pin rests on it). */
  keyPinTopY: number;
  /** Y of the top of the driver pin (the spring rests on it). */
  driverTopY: number;
  /** Y of the bottom of the driver pin. */
  driverBottomY: number;
  /** True when the key pin pokes up across the shear line into the housing. */
  keyPinCrosses: boolean;
  /** True when the driver pin pokes down across the shear line into the plug. */
  driverCrosses: boolean;
  /** True when the gap between key pin and driver pin sits exactly on the shear line. */
  set: boolean;
}

/**
 * Positions of all five pin stacks with the right key or with the wrong key.
 * With the wrong key the fourth cut is too deep: the stack sits low and its
 * driver pin still crosses the shear line.
 */
export function stackPositions(key: KeyKind): StackPosition[] {
  return KEY_PIN_LENGTHS.map((length, index) => {
    const extra = key === 'wrong' && index === WRONG_STACK_INDEX ? WRONG_EXTRA_DEPTH : 0;
    const keySurfaceY = SHEAR_Y + length + extra;
    const keyPinTopY = keySurfaceY - length;
    const driverBottomY = keyPinTopY;
    const driverTopY = driverBottomY - DRIVER_LENGTH;
    const keyPinCrosses = keyPinTopY < SHEAR_Y;
    const driverCrosses = driverTopY < SHEAR_Y && driverBottomY > SHEAR_Y;
    return {
      index,
      number: index + 1,
      cx: STACK_X[index],
      keyPinLength: length,
      keySurfaceY,
      keyPinTopY,
      driverTopY,
      driverBottomY,
      keyPinCrosses,
      driverCrosses,
      set: !keyPinCrosses && !driverCrosses,
    };
  });
}

/** One-based numbers of the stacks that block the plug. */
export function blockingStacks(key: KeyKind): number[] {
  return stackPositions(key)
    .filter((stack) => !stack.set)
    .map((stack) => stack.number);
}

/** True when every pin stack is split at the shear line and the plug is free. */
export function plugIsFree(key: KeyKind): boolean {
  return blockingStacks(key).length === 0;
}

/** Y of the uncut ridge at a given stack index (for drawing the key outline). */
export function cutProfile(key: KeyKind): { ridgeY: number; cuts: number[]; bottomY: number } {
  return {
    ridgeY: RIDGE_Y,
    cuts: stackPositions(key).map((stack) => stack.keySurfaceY),
    bottomY: BLADE_BOTTOM_Y,
  };
}

/** Y where the zigzag spring of a stack starts and ends. */
export function springSpan(stack: StackPosition): { top: number; bottom: number } {
  return { top: CHAMBER_TOP_Y + 8, bottom: stack.driverTopY - 4 };
}

/** Points of the coil spring for one stack (a zigzag around the chamber centre). */
export function springPath(stack: StackPosition, halfWidth = 9, turns = 6): string {
  const { top, bottom } = springSpan(stack);
  const steps = turns * 2;
  const points: string[] = [`M ${stack.cx - halfWidth} ${top}`];
  for (let step = 1; step <= steps; step += 1) {
    const y = top + ((bottom - top) * step) / steps;
    const x = stack.cx + (step % 2 === 0 ? -halfWidth : halfWidth);
    points.push(`L ${x} ${y}`);
  }
  return points.join(' ');
}

export type TurnState = 'ready' | 'open' | 'wrong' | 'blocked';
export type TurnAction = 'turn' | 'try-turn' | 'wrong-key' | 'right-key' | 'lock';

/**
 * The state machine for the "Turn the key" stage.
 *  - ready: right key in, all five stacks set, plug not yet turned.
 *  - open: plug turned, cam rotated, bolts pulled back, shackle lifted.
 *  - wrong: wrong key in, stack 4 blocking.
 *  - blocked: tried to turn the wrong key; the plug did not move.
 */
export function nextTurnState(state: TurnState, action: TurnAction): TurnState {
  switch (action) {
    case 'turn':
      return state === 'ready' ? 'open' : state;
    case 'wrong-key':
      return state === 'ready' || state === 'blocked' ? 'wrong' : state;
    case 'try-turn':
      return state === 'wrong' ? 'blocked' : state;
    case 'right-key':
      return state === 'wrong' || state === 'blocked' ? 'ready' : state;
    case 'lock':
      return state === 'open' ? 'ready' : state;
    default:
      return state;
  }
}

/** The key that is in the lock for each turn state. */
export function keyForTurnState(state: TurnState): KeyKind {
  return state === 'wrong' || state === 'blocked' ? 'wrong' : 'right';
}

/** True when the cutaway should animate the open lock. */
export function isOpen(state: TurnState): boolean {
  return state === 'open';
}

export function turnStatus(state: TurnState): string {
  switch (state) {
    case 'ready':
      return 'Key in, five stacks set: every gap sits right on the shear line. Turn the plug and see what happens.';
    case 'open':
      return 'Open. The plug turned a quarter turn, the cam pulled both locking bolts out of the shackle notches, and the shackle spring lifted the shackle.';
    case 'wrong':
      return 'Wrong key. The fourth cut is too deep, so stack 4 sits low and its driver pin still crosses the shear line.';
    case 'blocked':
      return 'It will not budge. The driver pin in stack 4 is still in the way, so the plug stays locked.';
    default:
      return '';
  }
}
