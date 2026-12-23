import { describe, expect, it } from 'vitest';
import {
  BRUSH_SIZES,
  CHALK_COLOURS,
  DOODLE_BOARD,
  DOODLE_BOARD_RGB,
  clampBrushSize,
  hasDoodleContent,
  isPngDataUrl,
  toolColour,
} from './doodle';

function solidBoard(width: number, height: number): number[] {
  const pixels: number[] = [];
  for (let i = 0; i < width * height; i += 1) pixels.push(DOODLE_BOARD_RGB.r, DOODLE_BOARD_RGB.g, DOODLE_BOARD_RGB.b, 255);
  return pixels;
}

describe('chalk palette', () => {
  it('has exactly three chalk colours plus the slate eraser colour', () => {
    expect(CHALK_COLOURS.map((c) => c.id)).toEqual(['chalk', 'amber', 'red']);
    expect(toolColour('chalk')).toBe('#f6eedc');
    expect(toolColour('amber')).toBe('#e9b24c');
    expect(toolColour('red')).toBe('#d0472f');
    expect(toolColour('eraser')).toBe(DOODLE_BOARD);
  });
});

describe('brush sizes', () => {
  it('offers three sizes and snaps to the nearest', () => {
    expect([...BRUSH_SIZES]).toEqual([4, 9, 18]);
    expect(clampBrushSize(1)).toBe(4);
    expect(clampBrushSize(6)).toBe(4);
    expect(clampBrushSize(8)).toBe(9);
    expect(clampBrushSize(14)).toBe(18);
    expect(clampBrushSize(99)).toBe(18);
  });
});

describe('hasDoodleContent (canvas-to-PNG guard)', () => {
  it('is false for an untouched slate', () => {
    expect(hasDoodleContent(solidBoard(40, 40), 40, 40)).toBe(false);
  });

  it('is false for a few stray pixels below the threshold', () => {
    const pixels = solidBoard(40, 40);
    for (let i = 0; i < 5; i += 1) {
      const offset = i * 4;
      pixels[offset] = 246;
      pixels[offset + 1] = 238;
      pixels[offset + 2] = 220;
    }
    expect(hasDoodleContent(pixels, 40, 40)).toBe(false);
  });

  it('is true once there is a real chalk mark', () => {
    const pixels = solidBoard(40, 40);
    for (let i = 0; i < 20; i += 1) {
      const offset = (100 + i) * 4;
      pixels[offset] = 233;
      pixels[offset + 1] = 178;
      pixels[offset + 2] = 76;
    }
    expect(hasDoodleContent(pixels, 40, 40)).toBe(true);
  });

  it('ignores transparent pixels and never reads past the width x height area', () => {
    const pixels = solidBoard(10, 10);
    for (let i = 0; i < 10; i += 1) {
      const offset = i * 4;
      pixels[offset] = 255;
      pixels[offset + 3] = 0; // transparent
    }
    expect(hasDoodleContent(pixels, 10, 10)).toBe(false);
    expect(hasDoodleContent([], 0, 0)).toBe(false);
  });

  it('respects a custom minimum pixel count', () => {
    const pixels = solidBoard(20, 20);
    for (let i = 0; i < 6; i += 1) {
      const offset = i * 4;
      pixels[offset] = 255;
    }
    expect(hasDoodleContent(pixels, 20, 20, 6)).toBe(true);
    expect(hasDoodleContent(pixels, 20, 20, 7)).toBe(false);
  });
});

describe('isPngDataUrl', () => {
  it('accepts a real-looking PNG payload and rejects other strings', () => {
    expect(isPngDataUrl('data:image/png;base64,' + 'A'.repeat(200))).toBe(true);
    expect(isPngDataUrl('data:image/png;base64,short')).toBe(false);
    expect(isPngDataUrl('data:image/jpeg;base64,' + 'A'.repeat(200))).toBe(false);
    expect(isPngDataUrl('https://example.com/a.png')).toBe(false);
    expect(isPngDataUrl(null)).toBe(false);
    expect(isPngDataUrl(123)).toBe(false);
  });
});
