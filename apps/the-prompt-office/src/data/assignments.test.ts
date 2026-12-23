import { describe, expect, it } from 'vitest';
import { ASSIGNMENTS, assignmentAt, assignmentById, NOTICE_BOARD } from './assignments';
import { SPECIMEN } from './specimen';

describe('the week deck', () => {
  it('has five memos, Monday to Friday', () => {
    expect(ASSIGNMENTS).toHaveLength(5);
    expect(ASSIGNMENTS.map((a) => a.day)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
  });

  it('has unique ids and refs, and every field filled in', () => {
    expect(new Set(ASSIGNMENTS.map((a) => a.id)).size).toBe(5);
    expect(new Set(ASSIGNMENTS.map((a) => a.ref)).size).toBe(5);
    for (const task of ASSIGNMENTS) {
      expect(task.title.length).toBeGreaterThan(3);
      expect(task.brief.length).toBeGreaterThan(40);
      expect(task.rules.length).toBeGreaterThanOrEqual(3);
      expect(task.kpi.length).toBeGreaterThan(20);
      expect(task.hint.length).toBeGreaterThan(10);
      expect(task.clarification.startsWith('ORACLE-9:')).toBe(true);
      expect(task.doris.startsWith('Doris from HR:')).toBe(true);
    }
  });

  it('looks up tasks safely', () => {
    expect(assignmentById('tue-motto')?.day).toBe('Tuesday');
    expect(assignmentById('nope')).toBeUndefined();
    expect(assignmentAt(-5).id).toBe(ASSIGNMENTS[0].id);
    expect(assignmentAt(99).id).toBe(ASSIGNMENTS[4].id);
  });

  it('has notice board notes', () => {
    expect(NOTICE_BOARD.length).toBeGreaterThanOrEqual(3);
    expect(NOTICE_BOARD.every((line) => line.length > 10)).toBe(true);
  });
});

describe('the training specimen', () => {
  it('obeys Monday\'s rules: three lines, no word longer than eight letters', () => {
    const lines = SPECIMEN.clerkDraft.split('\n');
    expect(lines).toHaveLength(3);
    const words = SPECIMEN.clerkDraft.match(/[A-Za-z]+/g) ?? [];
    expect(words.length).toBeGreaterThan(10);
    expect(Math.max(...words.map((w) => w.length))).toBeLessThanOrEqual(8);
  });

  it('is labelled as hand-written and scored like a real memo', () => {
    expect(SPECIMEN.label.toLowerCase()).toContain('no model was called');
    expect(SPECIMEN.verdict.accepted).toBe(true);
    expect(SPECIMEN.verdict.score).toBeGreaterThanOrEqual(0);
    expect(SPECIMEN.verdict.score).toBeLessThanOrEqual(10);
    expect(SPECIMEN.assignmentRef).toBe(ASSIGNMENTS[0].ref);
  });
});
