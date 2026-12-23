import { describe, expect, it } from 'vitest';
import { fitWithin, MAX_UPLOAD_BYTES, validateImageFile } from './images';

describe('validateImageFile', () => {
  it('accepts jpg, png and webp', () => {
    expect(validateImageFile({ name: 'a.jpg', type: 'image/jpeg', size: 1024 }).ok).toBe(true);
    expect(validateImageFile({ name: 'a.png', type: 'image/png', size: 1024 }).ok).toBe(true);
    expect(validateImageFile({ name: 'a.webp', type: 'image/webp', size: 1024 }).ok).toBe(true);
  });

  it('rejects other types with a clear message', () => {
    const result = validateImageFile({ name: 'a.gif', type: 'image/gif', size: 1024 });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/JPG, PNG or WebP/);
    expect(validateImageFile({ name: 'a.pdf', type: 'application/pdf', size: 10 }).ok).toBe(false);
  });

  it('rejects empty files and files over 8 MB', () => {
    expect(validateImageFile({ name: 'a.png', type: 'image/png', size: 0 }).ok).toBe(false);
    expect(validateImageFile({ name: 'a.png', type: 'image/png', size: MAX_UPLOAD_BYTES + 1 }).ok).toBe(false);
    expect(validateImageFile({ name: 'a.png', type: 'image/png', size: MAX_UPLOAD_BYTES }).ok).toBe(true);
  });
});

describe('fitWithin', () => {
  it('never enlarges a small photo', () => {
    expect(fitWithin(400, 300, 1024)).toEqual({ width: 400, height: 300 });
  });

  it('scales the longest side down and keeps the ratio', () => {
    expect(fitWithin(2048, 1024, 1024)).toEqual({ width: 1024, height: 512 });
    expect(fitWithin(1024, 2048, 1024)).toEqual({ width: 512, height: 1024 });
    expect(fitWithin(1600, 1200, 1024)).toEqual({ width: 1024, height: 768 });
  });

  it('handles odd sizes and broken input', () => {
    expect(fitWithin(1000, 333, 1024)).toEqual({ width: 1000, height: 333 });
    expect(fitWithin(100, 100, 100)).toEqual({ width: 100, height: 100 });
    expect(fitWithin(0, 100, 1024)).toEqual({ width: 1, height: 1 });
    expect(fitWithin(Number.NaN, 100, 1024)).toEqual({ width: 1, height: 1 });
    expect(fitWithin(3000, 3000, 220)).toEqual({ width: 220, height: 220 });
  });
});
