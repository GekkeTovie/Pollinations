import { describe, expect, it } from 'vitest';
import { SPECIMEN_TRANSCRIPT } from '../data/specimen';
import {
  parseTimestamp,
  secondsToTimestamp,
  segmentAnchor,
  segmentIndexForTimestamp,
  segmentsForPrompt,
  segmentTranscript,
  transcriptStats,
} from './transcript';

describe('parseTimestamp', () => {
  it('reads bracketed, bare and parenthesised marks', () => {
    expect(parseTimestamp('[00:16]')).toEqual({ timestamp: '00:16', seconds: 16 });
    expect(parseTimestamp('1:02:03')).toEqual({ timestamp: '1:02:03', seconds: 3723 });
    expect(parseTimestamp('(12:30)')).toEqual({ timestamp: '12:30', seconds: 750 });
  });

  it('rejects nonsense and out-of-range marks', () => {
    expect(parseTimestamp('hello')).toBeNull();
    expect(parseTimestamp('12:99')).toBeNull();
    expect(parseTimestamp('1:99:00')).toBeNull();
    expect(parseTimestamp('')).toBeNull();
    expect(parseTimestamp(null as unknown as string)).toBeNull();
  });
});

describe('secondsToTimestamp', () => {
  it('formats minutes and hours', () => {
    expect(secondsToTimestamp(0)).toBe('00:00');
    expect(secondsToTimestamp(86)).toBe('01:26');
    expect(secondsToTimestamp(3723)).toBe('1:02:03');
    expect(secondsToTimestamp(-4)).toBe('00:00');
  });
});

describe('segmentTranscript', () => {
  it('turns the specimen into six marked lines with speakers', () => {
    const segments = segmentTranscript(SPECIMEN_TRANSCRIPT);
    expect(segments).toHaveLength(6);
    expect(segments[0]).toMatchObject({ index: 0, timestamp: '00:04', seconds: 4, speaker: 'Presenter Mara Voss' });
    expect(segments[0].text.startsWith('Good evening from the harbour studio')).toBe(true);
    expect(segments[5].timestamp).toBe('01:26');
  });

  it('accepts marks with a dash or no brackets', () => {
    const segments = segmentTranscript('00:05 - First line here.\n00:12 Second line here.\n(01:00) Third line here.');
    expect(segments.map((s) => s.timestamp)).toEqual(['00:05', '00:12', '01:00']);
    expect(segments[0].text).toBe('First line here.');
    expect(segments[2].seconds).toBe(60);
  });

  it('continues the previous line when an unmarked line follows a marked one', () => {
    const segments = segmentTranscript('[00:10] Clerk: The first part.\nand this continues it.\n[00:20] Clerk: The second part.');
    expect(segments).toHaveLength(2);
    expect(segments[0].text).toBe('The first part. and this continues it.');
  });

  it('splits unmarked prose into readable chunks', () => {
    const prose = Array.from({ length: 8 }, (_, i) => `Sentence number ${i + 1} says something checkable about the harbour.`).join(' ');
    const segments = segmentTranscript(prose);
    expect(segments.length).toBeGreaterThan(1);
    for (const segment of segments) {
      expect(segment.timestamp).toBeNull();
      expect(segment.seconds).toBeNull();
      expect(segment.text.length).toBeLessThanOrEqual(340);
    }
    expect(segments.map((s) => s.text).join(' ')).toContain('Sentence number 8');
  });

  it('is empty for blank input', () => {
    expect(segmentTranscript('   \n  ')).toEqual([]);
  });

  it('builds prompt lines and deep links', () => {
    const segments = segmentTranscript(SPECIMEN_TRANSCRIPT);
    expect(segmentsForPrompt(segments).split('\n')[1]).toContain('[00:16] Mara Voss: First');
    expect(segmentAnchor(1)).toBe('line-2');
    expect(segmentIndexForTimestamp(segments, '[00:52]')).toBe(3);
    expect(segmentIndexForTimestamp(segments, null)).toBeNull();
    expect(segmentIndexForTimestamp(segments, '[09:59]')).toBeNull();
  });
});

describe('transcriptStats', () => {
  it('counts words, lines and the last mark', () => {
    const segments = segmentTranscript(SPECIMEN_TRANSCRIPT);
    const stats = transcriptStats(SPECIMEN_TRANSCRIPT, segments);
    expect(stats.lines).toBe(6);
    expect(stats.marked).toBe(true);
    expect(stats.duration).toBe('01:26');
    expect(stats.words).toBeGreaterThan(100);
    expect(transcriptStats('').words).toBe(0);
  });
});
