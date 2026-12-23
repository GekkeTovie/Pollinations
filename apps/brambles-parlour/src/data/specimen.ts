/**
 * A hand-written specimen sitting by "Miss Ada Quill" so a signed-out visitor can see exactly
 * what a marked card looks like. No network calls are made for these cards.
 */

export interface SpecimenMark {
  id: string;
  mode: 'line' | 'doodle';
  trialTitle: string;
  trialBrief: string;
  player: string;
  entry?: string;
  caption?: string;
  doodle?: 'lighthouse' | 'cat';
  score: number;
  stamp: string;
  why: string;
  oneTip: string;
  guests: Array<{ id: string; name: string; score: number }>;
}

export const SPECIMEN_SITTING: SpecimenMark[] = [
  {
    id: 'spec-line',
    mode: 'line',
    trialTitle: 'Apologise to the chair you just broke',
    trialBrief: 'The chair was Mrs. Bramble’s favourite. Write the apology, in one line. No grovelling.',
    player: 'Miss Ada Quill',
    entry: 'Dear chair: I meant only to sit, and now I know exactly how much of you was holding me up.',
    score: 8.5,
    stamp: 'Bramble approves',
    why: 'You turn a small accident into a compliment to the chair’s hard work, which is far more charming than a pile of apologies. The colon is a neat little hinge.',
    oneTip: 'Name the chair sooner and let the joke land last.',
    guests: [
      { id: 'widow', name: 'The Widow Pemberton', score: 9 },
      { id: 'colonel', name: 'The Colonel', score: 6 },
      { id: 'twins', name: 'The Twins', score: 7 },
      { id: 'poet', name: 'The Poet', score: 8 },
      { id: 'dog', name: 'The Dog', score: 2 },
    ],
  },
  {
    id: 'spec-doodle',
    mode: 'doodle',
    trialTitle: 'A lighthouse that has had enough',
    trialBrief: 'Draw the keeper’s face when it has been warning ships all night and nobody listens.',
    player: 'Miss Ada Quill',
    caption: 'It has been on since Tuesday.',
    doodle: 'lighthouse',
    score: 7,
    stamp: 'Needs mustard',
    why: 'The weary beam, the cross little windows and the tiny shrug are all readable at once, and the caption sharpens the complaint. The base gets lost against the slate, though.',
    oneTip: 'Give the tower a bright chalk outline so it stands off the slate.',
    guests: [
      { id: 'widow', name: 'The Widow Pemberton', score: 8 },
      { id: 'colonel', name: 'The Colonel', score: 5 },
      { id: 'twins', name: 'The Twins', score: 7 },
      { id: 'poet', name: 'The Poet', score: 8 },
      { id: 'dog', name: 'The Dog', score: 2 },
    ],
  },
];
