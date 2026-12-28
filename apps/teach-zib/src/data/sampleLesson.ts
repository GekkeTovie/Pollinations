import type { Attempt, LessonKind, ZibExchange } from '../engine/lesson';

export interface SampleLesson {
  title: string;
  topic: string;
  kind: LessonKind;
  notes: string;
  exchanges: ZibExchange[];
  attempts: Attempt[];
}

/**
 * A complete hand-written lesson shown in the "Peek at a sample lesson" postcard.
 * It makes zero network calls and is never sent to a model.
 */
export const SAMPLE_LESSON: SampleLesson = {
  title: 'How to tie a bowline',
  topic: 'How to tie a bowline knot',
  kind: 'skill',
  notes:
    'Make a small loop in the rope. Bring the tail up through the loop, around the long standing part, then back down through the same little loop. Hold the loop and pull the long part: it makes a loop that will not slip.',
  exchanges: [
    {
      reaction: 'A loop that will not slip! I have four hands, so I will go slowly.',
      question: 'Which part is the \u201cstanding part\u201d?',
      answer: 'The long part of the rope that is not the short tail.',
    },
    {
      reaction: 'The long part. Got it!',
      question: 'When I bring the tail back down, does it go through the same little loop?',
      answer: 'Yes, the same little loop.',
    },
  ],
  attempts: [
    {
      text: 'Right! I make a small loop. I push the tail up through it. I wrap the tail around the long part... and now I am stuck: do I go down through the loop next, or around the long part again?',
      remember: 'Little loop, up, round the long part, back down through the loop.',
      correction: 'Back down through the little loop. Then hold the loop, not the tail, and pull the long part to tighten.',
      verdict: 'close',
    },
    {
      text: 'Little loop first. Tail up through it, around the long part, then back down through the little loop. I hold the loop and pull the long part... it tightens and will not slip. I made a bowline! I shall hang my hat on it.',
      remember: 'Small loop, up, round, down, hold the loop and pull the long part.',
      correction: null,
      verdict: null,
    },
  ],
};
