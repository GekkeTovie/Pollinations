export interface SeedTopic {
  id: string;
  title: string;
  /** Short name Quill uses in fallback questions. */
  short: string;
  blurb: string;
  /** The first question Quill asks on this seed. Hand-written, so a seed starts with zero model calls. */
  starter: string;
  /** A pressed-flower glyph for the seed packet. */
  flower: 'poppy' | 'clover' | 'cornflower' | 'fern' | 'daisy' | 'rose';
  /** A small study hint shown under the packet, not an answer. */
  promise: string;
}

export const SEED_TOPICS: SeedTopic[] = [
  {
    id: 'seasons',
    title: 'Why do we get seasons?',
    short: 'the seasons',
    blurb: 'The Earth is closest to the Sun in January. So why is it cold here?',
    starter: 'What do you already notice about the year where you live?',
    flower: 'poppy',
    promise: 'Tilt, light and a spinning globe.',
  },
  {
    id: 'fractions',
    title: 'Fractions without fear',
    short: 'fractions',
    blurb: 'Half of a half of a pizza. Is it bigger or smaller than a third?',
    starter: 'If you cut a cake into four equal pieces and eat one, what have you got?',
    flower: 'clover',
    promise: 'Parts, wholes and fair shares.',
  },
  {
    id: 'poem',
    title: 'What makes a poem a poem?',
    short: 'a poem',
    blurb: 'No rhyme, no rules. So what is left that makes it poetry?',
    starter: 'What is the shortest thing you would still call a poem?',
    flower: 'rose',
    promise: 'Lines, white space and attention.',
  },
  {
    id: 'photosynthesis',
    title: 'How does a leaf make food?',
    short: 'a leaf making food',
    blurb: 'A leaf takes in air, water and light. Where does the food come from?',
    starter: 'What does a plant need from outside itself to stay alive?',
    flower: 'fern',
    promise: 'Air, sun and a hidden workshop.',
  },
  {
    id: 'electricity',
    title: 'What is electricity, really?',
    short: 'electricity',
    blurb: 'You cannot see it, yet it lights the room. What is moving?',
    starter: 'What happens in the room when you flip a light switch?',
    flower: 'cornflower',
    promise: 'Charges that push and flow.',
  },
  {
    id: 'inequality',
    title: 'Why do some sums get bigger and some get smaller?',
    short: 'inequalities',
    blurb: 'Add 3 to 5 and it grows. Add 3 to -5 and it shrinks. Which way is up?',
    starter: 'When you add a number, when does the answer move to the right on a number line?',
    flower: 'daisy',
    promise: 'Direction, balance and number lines.',
  },
];

export function findSeed(id: string): SeedTopic | undefined {
  return SEED_TOPICS.find((seed) => seed.id === id);
}

export function cleanTopicText(raw: string, max = 160): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, max);
}

export function cleanHomework(raw: string, max = 2400): string {
  return raw.replace(/\r\n/g, '\n').trim().slice(0, max);
}

export function customStarter(topic: string): string {
  const short = cleanTopicText(topic, 70);
  return `What do you already notice about ${short.replace(/[?.!]+$/, '').toLowerCase()}?`;
}

export function homeworkStarter(topicTitle: string): string {
  const title = cleanTopicText(topicTitle, 70) || 'this piece of work';
  return `Before we dig into “${title}”, what is the first thing in it that you feel sure about?`;
}
