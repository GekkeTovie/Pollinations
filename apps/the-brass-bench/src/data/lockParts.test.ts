import { describe, expect, it } from 'vitest';
import {
  getPart,
  getSource,
  getStage,
  HISTORY_NOTE,
  isPartInStage,
  PARTS,
  partsInStage,
  PART_BY_ID,
  SOURCES,
  STAGES,
} from './lockParts';

describe('the lock fact pack', () => {
  it('lists twelve parts, numbered 1 to 12, with unique ids', () => {
    expect(PARTS).toHaveLength(12);
    expect(PARTS.map((p) => p.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(new Set(PARTS.map((p) => p.id)).size).toBe(12);
    expect(Object.keys(PART_BY_ID)).toHaveLength(12);
  });

  it('gives every part a short role, a full fact card and a real source', () => {
    for (const part of PARTS) {
      expect(part.short.length, part.id).toBeGreaterThan(20);
      expect(part.what.length, part.id).toBeGreaterThan(80);
      expect(part.without.length, part.id).toBeGreaterThan(50);
      expect(part.detail.length, part.id).toBeGreaterThan(50);
      expect(part.stages.length, part.id).toBeGreaterThan(0);
      expect(getSource(part.source).url, part.id).toMatch(/^https:\/\//);
      expect(part.what.endsWith('.'), part.id).toBe(true);
      expect(part.without.endsWith('.'), part.id).toBe(true);
      expect(part.detail.endsWith('.'), part.id).toBe(true);
    }
  });

  it('uses only known stages and shows every part in at least one stage', () => {
    const stageIds = STAGES.map((s) => s.id);
    expect(stageIds).toEqual(['whole', 'open', 'stack', 'turn']);
    const seen = new Set<string>();
    for (const part of PARTS) {
      for (const stage of part.stages) {
        expect(stageIds).toContain(stage);
        seen.add(part.id);
      }
    }
    expect(seen.size).toBe(PARTS.length);
  });

  it('shows four parts on the whole lock, eleven in the cutaway and all twelve across the bench', () => {
    expect(partsInStage('whole').map((p) => p.id)).toEqual(['shackle', 'body', 'keyway', 'key']);
    expect(partsInStage('open')).toHaveLength(11);
    expect(partsInStage('open').map((p) => p.id)).not.toContain('keyway');
    expect(partsInStage('stack').map((p) => p.id)).toEqual(['key', 'shear-line', 'key-pins', 'driver-pins', 'springs']);
    expect(partsInStage('turn')).toHaveLength(11);
    const every = new Set([...partsInStage('whole'), ...partsInStage('open')].map((p) => p.id));
    expect(every.size).toBe(12);
  });

  it('gives every stage a sensible focus part that is visible in it', () => {
    for (const stage of STAGES) {
      expect(isPartInStage(stage.focusPart, stage.id), stage.id).toBe(true);
      expect(stage.lead.length).toBeGreaterThan(40);
      expect(stage.caption.length).toBeGreaterThan(30);
    }
    expect(STAGES.map((s) => s.nextLabel)).toEqual([
      'Take the body off',
      'Zoom in on one pin stack',
      'Put the key in and turn it',
      null,
    ]);
    expect(getStage('open').focusPart).toBe('plug');
  });

  it('has four sources with https URLs', () => {
    expect(SOURCES).toHaveLength(4);
    for (const source of SOURCES) {
      expect(source.title.length).toBeGreaterThan(10);
      expect(source.url).toMatch(/^https:\/\//);
      expect(getSource(source.id)).toBe(source);
    }
  });

  it('never uses AI-invented pictures for teaching: facts live in text and checked diagrams', () => {
    for (const part of PARTS) {
      expect(part.what).not.toMatch(/\bAI\b/);
      expect(part.detail).not.toMatch(/\bAI\b/);
    }
  });

  it('keeps the short history note true to the sources', () => {
    expect(HISTORY_NOTE).toMatch(/ancient Egypt/);
    expect(HISTORY_NOTE).toMatch(/1861/);
    expect(HISTORY_NOTE).toMatch(/Linus Yale Jr\./);
    expect(HISTORY_NOTE).toMatch(/Linus Yale Sr\./);
    expect(getPart('cam').aka).toMatch(/tailpiece/);
  });
});
