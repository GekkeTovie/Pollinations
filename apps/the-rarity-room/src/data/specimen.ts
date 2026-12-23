import { judgePanel } from '../engine/game';
import type { AnswerRecord, Mark } from '../engine/types';

/**
 * A hand-written specimen sitting, written by the author. It costs nothing, makes zero network calls
 * and is never saved to the archive or added to any score. It shows visitors the whole shape of a
 * night before they sign in.
 */
export const SPECIMEN_SITTING_ID = 'specimen';
export const SPECIMEN_DATE_LABEL = 'Specimen sitting — any night';
export const SPECIMEN_DATE_KEY = '2026-12-23';

export interface SpecimenItem {
  questionId: string;
  prompt: string;
  answer: string;
  mark: Mark;
  panel: string[];
}

/** Build a 24-answer panel from [answer, how many panellists said it] pairs. */
function panel(counts: Array<[string, number]>): string[] {
  const list: string[] = [];
  for (const [answer, count] of counts) {
    for (let i = 0; i < count; i += 1) list.push(answer);
  }
  if (list.length !== 24) throw new Error(`Specimen panel must have 24 answers, got ${list.length}`);
  return list;
}

export const SPECIMEN: SpecimenItem[] = [
  {
    questionId: 'specimen-q1',
    prompt: 'Name something you would find in a Victorian pocket.',
    answer: 'a pressed violet from a dance card',
    mark: {
      validity: true,
      reason: 'A pressed flower is exactly the sort of keepsake a pocket collects.',
      remark: 'A violet in a pocket! Romantic, secretive and entirely correct.',
    },
    panel: panel([
      ['a watch', 7],
      ['a handkerchief', 5],
      ['a coin', 4],
      ['a key', 3],
      ['a pocket knife', 3],
      ['a pipe', 2],
    ]),
  },
  {
    questionId: 'specimen-q2',
    prompt: 'Name a colour that is also a surname.',
    answer: 'Rose',
    mark: {
      validity: true,
      reason: 'Rose is a colour, a flower and a common surname.',
      remark: 'Rose. A colour with petals and a family tree.',
    },
    panel: panel([
      ['brown', 5],
      ['green', 4],
      ['white', 4],
      ['rose', 4],
      ['black', 3],
      ['gray', 2],
      ['gold', 2],
    ]),
  },
  {
    questionId: 'specimen-q3',
    prompt: 'Name a dish that is served in a bowl.',
    answer: 'porridge with honey',
    mark: {
      validity: true,
      reason: 'Porridge is a dish served in a bowl. The honey is a welcome extra.',
      remark: 'Porridge with honey. A sensible answer with a sweet tooth.',
    },
    panel: panel([
      ['soup', 5],
      ['cereal', 2],
      ['porridge', 16],
      ['stew', 1],
    ]),
  },
  {
    questionId: 'specimen-q4',
    prompt: 'Name a tool with a handle.',
    answer: 'hammer',
    mark: {
      validity: true,
      reason: 'A hammer has a handle and is a tool.',
      remark: 'A hammer. Solid, honest and everyone thought of it.',
    },
    panel: panel([
      ['hammer', 14],
      ['saw', 4],
      ['shovel', 2],
      ['knife', 2],
      ['axe', 2],
    ]),
  },
  {
    questionId: 'specimen-q5',
    prompt: 'Name a fruit that grows on a tree.',
    answer: 'a bicycle',
    mark: {
      validity: false,
      reason: 'A bicycle does not grow on a tree, I am afraid. An apple would have done nicely.',
      remark: 'A bicycle! The room admires the imagination, if not the botany.',
    },
    panel: panel([
      ['apple', 9],
      ['pear', 5],
      ['cherry', 4],
      ['plum', 3],
      ['orange', 3],
    ]),
  },
];

/** Run the hand-written specimen through the same scoring code as a live night. */
export function buildSpecimenRecords(): AnswerRecord[] {
  return SPECIMEN.map((item) => {
    const judged = judgePanel(item.answer, item.panel, item.mark.validity);
    return {
      questionId: item.questionId,
      prompt: item.prompt,
      answer: item.answer,
      validity: item.mark.validity,
      reason: item.mark.reason,
      remark: item.mark.remark,
      panel: item.mark.validity === false ? [] : item.panel,
      dots: judged.dots,
      share: judged.share,
      points: judged.points,
      tier: judged.tier,
      usage: {
        markerAttempts: 0,
        validityPrompt: 0,
        validityCompletion: 0,
        panelPrompt: 0,
        panelCompletion: 0,
        panelCached: true,
      },
    };
  });
}
