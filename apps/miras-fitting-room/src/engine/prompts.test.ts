import { describe, expect, it } from 'vitest';
import {
  buildCounterNote,
  buildTryOnPrompt,
  buildVerdictMessages,
  fallbackVerdict,
  FIT_BY_ID,
  FITS,
  fitWords,
  GARMENTS,
  MAX_NOTES_LENGTH,
  screenNotes,
  validateVerdict,
} from './prompts';

describe('fit words', () => {
  it('maps every fit to its own words', () => {
    expect(fitWords('slim')).toContain('slim');
    expect(fitWords('true')).toContain('true-to-size');
    expect(fitWords('loose')).toContain('loose');
    expect(new Set(FITS.map((f) => fitWords(f.id))).size).toBe(FITS.length);
  });

  it('falls back to the true fit for an unknown id', () => {
    expect(fitWords('oversized')).toBe(FIT_BY_ID.true.words);
  });
});

describe('screenNotes', () => {
  it('folds whitespace and caps the length', () => {
    const long = `  keep   my glasses ${'x'.repeat(300)}  `;
    const result = screenNotes(long);
    expect(result.ok).toBe(true);
    expect(result.clean.length).toBeLessThanOrEqual(MAX_NOTES_LENGTH);
    expect(result.clean.startsWith('keep my glasses')).toBe(true);
    expect(result.clean).not.toMatch(/\s{2,}/);
  });

  it('refuses blocked words case-insensitively', () => {
    expect(screenNotes('make it Nude please').ok).toBe(false);
    expect(screenNotes('like a schoolgirl').ok).toBe(false);
    expect(screenNotes('sleeves to the wrist').ok).toBe(true);
  });

  it('returns a kind reason when refusing', () => {
    const result = screenNotes('undress the person');
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/fitting room/i);
  });
});

describe('buildTryOnPrompt', () => {
  it('names the two images, the garment and the fit', () => {
    const prompt = buildTryOnPrompt({ garmentId: 'jacket', fitId: 'loose', notes: 'sleeves to the wrist' });
    expect(prompt).toContain('first image as the person');
    expect(prompt).toContain('second image as the clothing reference');
    expect(prompt).toContain('a jacket');
    expect(prompt).toContain(FIT_BY_ID.loose.words);
    expect(prompt).toContain('same face, hair, skin tone');
    expect(prompt).toContain('Extra note from the shopper: sleeves to the wrist.');
  });

  it('uses a sensible garment for an unknown id', () => {
    const prompt = buildTryOnPrompt({ garmentId: 'spacesuit', fitId: 'true' });
    expect(prompt).toContain(GARMENTS[0].phrase);
  });

  it('never forwards blocked notes to the model', () => {
    const prompt = buildTryOnPrompt({ garmentId: 'shirt', fitId: 'true', notes: 'naked version' });
    expect(prompt).not.toContain('naked');
    expect(prompt).not.toContain('Extra note from the shopper');
  });

  it('omits the note line when there is no note', () => {
    const prompt = buildTryOnPrompt({ garmentId: 'dress', fitId: 'slim', notes: '   ' });
    expect(prompt).not.toContain('Extra note');
  });
});

describe('buildVerdictMessages', () => {
  it('asks for the JSON shape in the system message', () => {
    const messages = buildVerdictMessages({ garmentId: 'coat', fitId: 'true' });
    expect(messages[0].role).toBe('system');
    expect(String(messages[0].content)).toContain('"fitScore"');
    expect(String(messages[0].content)).toContain('"headline"');
    expect(String(messages[1].content)).toContain('You have just seen the try-on picture');
  });

  it('drops blocked notes from the user message', () => {
    const messages = buildVerdictMessages({ garmentId: 'shirt', fitId: 'true', notes: 'nude' });
    expect(String(messages[1].content)).not.toContain('nude');
  });
});

describe('validateVerdict', () => {
  const good = { headline: 'Lovely line', verdict: 'It sits well. Take it to the till.', fitScore: 8, tip: 'Try one size up.' };

  it('accepts a good reply', () => {
    expect(validateVerdict(good)).toEqual(good);
  });

  it('clamps and rounds the score', () => {
    expect(validateVerdict({ ...good, fitScore: 99 })?.fitScore).toBe(10);
    expect(validateVerdict({ ...good, fitScore: 0 })?.fitScore).toBe(1);
    expect(validateVerdict({ ...good, fitScore: 7.6 })?.fitScore).toBe(8);
    expect(validateVerdict({ ...good, fitScore: '9' })?.fitScore).toBe(9);
  });

  it('caps overly long text', () => {
    const long = validateVerdict({ ...good, headline: 'a'.repeat(90), verdict: 'b'.repeat(400), tip: 'c'.repeat(300) });
    expect(long?.headline.length).toBeLessThanOrEqual(60);
    expect(long?.verdict.length).toBeLessThanOrEqual(240);
    expect(long?.tip.length).toBeLessThanOrEqual(160);
  });

  it('rejects missing or broken fields', () => {
    expect(validateVerdict(null)).toBeNull();
    expect(validateVerdict('nope')).toBeNull();
    expect(validateVerdict({ ...good, headline: '' })).toBeNull();
    expect(validateVerdict({ ...good, verdict: '   ' })).toBeNull();
    expect(validateVerdict({ ...good, tip: 5 })).toBeNull();
    expect(validateVerdict({ ...good, fitScore: 'great' })).toBeNull();
    expect(validateVerdict({ ...good, fitScore: Number.NaN })).toBeNull();
  });
});

describe('fallbackVerdict', () => {
  it('returns a complete verdict with a score', () => {
    const normal = fallbackVerdict('dress', 'loose');
    expect(normal.verdict.length).toBeGreaterThan(10);
    expect(normal.fitScore).toBe(6);
    expect(normal.tip).toContain('dress');
  });
});

describe('buildCounterNote', () => {
  it('writes a local trial note that admits it has not seen the shopper', () => {
    const note = buildCounterNote('jacket', 'loose');
    expect(note.verdict).toContain('not seen this on you yet');
    expect(note.verdict).toContain('jacket');
    expect(note.verdict).toContain('loose fit');
    expect(note.verdict.length).toBeLessThanOrEqual(240);
    expect(note.headline.length).toBeLessThanOrEqual(60);
    expect(note.tip.length).toBeLessThanOrEqual(160);
    expect(note.tip).toContain('shoulder');
  });

  it('gives a different tip per fit and a complete note for every garment', () => {
    expect(buildCounterNote('dress', 'slim').tip).not.toBe(buildCounterNote('dress', 'loose').tip);
    for (const garment of GARMENTS) {
      for (const fit of FITS) {
        const note = buildCounterNote(garment.id, fit.id);
        expect(note.headline.length).toBeGreaterThan(5);
        expect(note.tip.length).toBeLessThanOrEqual(160);
        expect(note.fitScore).toBe(6);
      }
    }
    expect(buildCounterNote('unknown', 'unknown').verdict).toContain('dress');
  });
});
