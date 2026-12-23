import type { Difficulty } from '../engine/deck';
import type { Temperature } from '../engine/game';

export const REPO_URL = 'https://github.com/GekkeTovie/between-two-words';
export const QUEST_URL = 'https://github.com/pollinations/pollinations/issues/23936';
export const DECK_URL = `${REPO_URL}/blob/main/community/puzzle-deck.json`;
export const SCORING_URL = `${REPO_URL}/blob/main/community/scoring.md`;

export const CARTOGRAPHER = {
  name: 'The Cartographer',
  role: 'Keeper of the map room',
  lines: [
    'Every word is a place. Words that mean alike lie close together, and words that mean nothing alike lie across the province from each other.',
    'Each morning I pin two anchor words on the chart and ask for the word that sits between them. Then I bury one word under the hill and hand you seven shovels.',
    'I do not judge by taste. The chart is measured with word embeddings from Pollinations, so the ridge is wherever the meaning really lies.',
  ],
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  gentle: 'Gentle',
  tricky: 'Tricky',
  wild: 'Wild',
};

export const WORKED_EXAMPLE = {
  note: "A worked example from the Cartographer's notebook. These are sample numbers, not today's map and not live scores.",
  bridge: {
    left: 'ferry',
    right: 'moon',
    goodGuess: { word: 'harbour', score: 78, label: 'On the ridge — bridge crossed' },
    weakGuess: { word: 'boat', score: 17, label: 'Off the path' },
  },
  buried: {
    word: 'lantern',
    guesses: [
      { word: 'candle', temperature: 'hot' as Temperature, note: 'Close in meaning, not the sealed word.' },
      { word: 'telescope', temperature: 'cold' as Temperature, note: 'Same evening, different place.' },
    ],
  },
};

export const TEMPERATURE_COPY: Record<Temperature, { word: string; hint: string }> = {
  blazing: { word: 'Blazing', hint: 'Almost on top of it.' },
  hot: { word: 'Hot', hint: 'Very close in meaning.' },
  warm: { word: 'Warm', hint: 'The right neighbourhood.' },
  cool: { word: 'Cool', hint: 'Same island, wrong field.' },
  cold: { word: 'Cold', hint: 'Far across the map.' },
  glacial: { word: 'Glacial', hint: 'Nothing in common yet.' },
};

export const RULES = [
  {
    title: 'Bridge',
    stamp: 'Three a day',
    body: 'Two anchor words sit on the chart. Write the word that sits between them in meaning. You get five tries per bridge. A score of 72 or more crosses the bridge. Repeats and anchor words are free.',
  },
  {
    title: 'Buried word',
    stamp: 'Seven shovels',
    body: 'One word is buried under the hill. Each guess tells you how close it lies in meaning: blazing down to glacial, and whether it is your closest dig so far. Find the exact word to score.',
  },
  {
    title: 'The score',
    stamp: 'Measured, not guessed',
    body: 'Every word becomes a vector with the Pollinations embedding model. Bridges are scored on cosine closeness to the midpoint of the two anchors, kept honest towards the middle. The buried word is scored on how few digs it took.',
  },
];

export const MAP_STEPS = ['Bridge one', 'Bridge two', 'Bridge three', 'Buried word', 'Final map'];

export const ERROR_HELP: Record<string, string> = {
  unauthorized: 'Your Pollinations session has ended. Sign in again and the map will still be here.',
  insufficient: 'Pollinations refused this request. Check your balance or your key permissions, then try again.',
  rate_limited: 'Pollinations is busy right now. Wait a moment and press the button again.',
  network: 'Could not reach Pollinations. Check your connection and try again.',
  timeout: 'Pollinations took too long. Try again.',
  bad_output: 'Pollinations sent an unexpected answer. Try again.',
  needs_key: 'Sign in with Pollinations first.',
};
