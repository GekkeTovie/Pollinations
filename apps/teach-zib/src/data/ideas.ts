import type { LessonKind } from '../engine/lesson';

export interface Idea {
  id: string;
  topic: string;
  kind: LessonKind;
  tag: string;
}

/** Six starter lessons for the desk. They only fill in the title and kind; you still write the explanation. */
export const IDEAS: Idea[] = [
  { id: 'bowline', topic: 'How to tie a bowline knot', kind: 'skill', tag: 'A knot' },
  { id: 'gofish', topic: 'How to play Go Fish', kind: 'game', tag: 'A card game' },
  {
    id: 'dreich',
    topic: 'The word \u201cdreich\u201d (Scots for grey, drizzly weather)',
    kind: 'word',
    tag: 'A dialect word',
  },
  { id: 'hopscotch', topic: 'How to play hopscotch', kind: 'game', tag: 'A playground game' },
  { id: 'omelette', topic: 'How to fold an omelette', kind: 'skill', tag: 'A kitchen trick' },
  { id: 'moon', topic: 'Why the moon has phases', kind: 'idea', tag: 'A bit of science' },
];
