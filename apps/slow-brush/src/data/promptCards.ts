export interface PromptCard {
  id: string;
  text: string;
  mood: string;
}

/** The studio's deck of prompt cards. Mirrored in community/prompt-cards.json. */
export const PROMPT_CARDS: PromptCard[] = [
  { id: 'lighthouse-fog', text: 'a lighthouse in fog', mood: 'quiet, mysterious' },
  { id: 'cat-radiator', text: 'sleeping cat on a radiator', mood: 'cozy' },
  { id: 'last-tram', text: 'the last tram', mood: 'night street' },
  { id: 'teapot-opinions', text: 'a teapot with opinions', mood: 'funny' },
  { id: 'canal-rain', text: 'rain on the canal', mood: 'melancholy' },
  { id: 'fox-library', text: 'a fox in a library', mood: 'storybook' },
  { id: 'moon-harbour', text: 'the moon over the harbour', mood: 'wide and calm' },
  { id: 'bicycle-wall', text: 'a bicycle leaning on a wall', mood: 'everyday' },
  { id: 'three-pears', text: 'three pears on a windowsill', mood: 'still life' },
  { id: 'coffee-midnight', text: 'a cup of coffee at midnight', mood: 'late' },
  { id: 'whale-rooftops', text: 'a whale above the rooftops', mood: 'surreal' },
  { id: 'clock-tower', text: 'the old clock tower', mood: 'monumental' },
];

export function cardsForPainter(_painterId: string): PromptCard[] {
  return PROMPT_CARDS;
}
