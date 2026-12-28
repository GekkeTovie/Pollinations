import { describe, expect, it } from 'vitest';
import { IDEAS } from './ideas';
import { SAMPLE_LESSON } from './sampleLesson';
import { KINDS, MAX_NOTES, MAX_TOPIC, MAX_QUESTION_WORDS, MAX_ATTEMPT_WORDS, MAX_REMEMBER_WORDS, asksPersonalDetail, isPendingQuestion, validateSetup, verdictLabel } from '../engine/lesson';

describe('starter ideas', () => {
  it('offers six ideas with unique ids and real kinds', () => {
    expect(IDEAS).toHaveLength(6);
    expect(new Set(IDEAS.map((idea) => idea.id)).size).toBe(6);
    const kindIds = KINDS.map((kind) => kind.id);
    for (const idea of IDEAS) {
      expect(kindIds).toContain(idea.kind);
      expect(idea.topic.length).toBeGreaterThan(10);
      expect(idea.topic.length).toBeLessThanOrEqual(MAX_TOPIC);
      expect(idea.tag.length).toBeGreaterThan(3);
    }
  });

  it('covers knots, card games, dialect words and more', () => {
    expect(IDEAS.map((idea) => idea.topic).join(' | ')).toMatch(/bowline/);
    expect(IDEAS.map((idea) => idea.topic).join(' | ')).toMatch(/Go Fish/);
    expect(IDEAS.some((idea) => idea.kind === 'word' && /dreich/.test(idea.topic))).toBe(true);
    expect(IDEAS.some((idea) => idea.kind === 'idea')).toBe(true);
  });
});

describe('the sample lesson', () => {
  it('is a valid lesson without any AI call', () => {
    const sample = SAMPLE_LESSON;
    expect(validateSetup(sample.topic, sample.notes)).toBeNull();
    expect(sample.notes.length).toBeLessThanOrEqual(MAX_NOTES);
    expect(sample.exchanges).toHaveLength(2);
    expect(isPendingQuestion(sample.exchanges)).toBe(false);
    for (const exchange of sample.exchanges) {
      expect(exchange.reaction.length).toBeGreaterThan(10);
      expect(exchange.question).not.toBeNull();
      expect((exchange.question ?? '').endsWith('?')).toBe(true);
      expect((exchange.question ?? '').split(/\s+/).length).toBeLessThanOrEqual(MAX_QUESTION_WORDS);
      expect(asksPersonalDetail(exchange.question ?? '')).toBe(false);
      expect((exchange.answer ?? '').length).toBeGreaterThan(5);
    }
  });

  it('shows a first try with a correction and a second, better try', () => {
    const sample = SAMPLE_LESSON;
    expect(sample.attempts).toHaveLength(2);
    const [first, second] = sample.attempts;
    expect(first.verdict).toBe('close');
    expect(first.correction).not.toBeNull();
    expect(verdictLabel(first.verdict ?? 'close')).toBe('Nearly');
    expect(second.verdict).toBeNull();
    expect(second.correction).toBeNull();
    for (const attempt of sample.attempts) {
      expect(attempt.text.split(/\s+/).length).toBeLessThanOrEqual(MAX_ATTEMPT_WORDS);
      expect(attempt.remember.split(/\s+/).length).toBeLessThanOrEqual(MAX_REMEMBER_WORDS);
      expect(asksPersonalDetail(attempt.text)).toBe(false);
    }
    expect(second.text).not.toBe(first.text);
  });
});
