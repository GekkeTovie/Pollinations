import { fitAnswer } from '../engine/council';
import type { CouncilAnswer, KeeperNote, RegularVoiceId } from '../engine/types';

/**
 * A hand-written specimen council, made by the author on 23 December 2026.
 * It shows how a council reads without calling a model. It is always labelled
 * as a specimen in the UI and never enters the saved shelf or the cost totals.
 */
export interface SpecimenCouncil {
  question: string;
  regulars: RegularVoiceId[];
  answers: CouncilAnswer[];
  keeper: KeeperNote;
}

const RAW: Array<{ voiceId: RegularVoiceId; text: string }> = [
  {
    voiceId: 'ilse',
    text: "I would take him on the morning crossing and say it plain before the boat leaves the quay. 'You still owe me forty, when can you pay?' No speech, no lecture. A friend who minds a straight question was never much of a friend. And if he is short this month, agree on a date and write it down.",
  },
  {
    voiceId: 'ansel',
    text: 'You are asking how to keep a friendship and a fair account at the same time. Notice what you are afraid of: not the money, but being seen as small-minded. Say the sum clearly, once, and leave the friendship out of the sentence. A true friend will hear both.',
  },
  {
    voiceId: 'nia',
    text: "Forty quid is not the problem; the little knot in your chest every time he orders chips is the problem. Send one message: 'Still waiting on that forty, can you send it Friday?' No essay, no emoji thesis. If he laughs it off twice, stop lending and keep the friendship on a cash basis.",
  },
  {
    voiceId: 'rook',
    text: "Do it before the next coffee, while you are both in a good mood. Keep it light and exact: 'Hey, the forty for tickets is still open, could you send it by Friday?' Most friends forgot, not dodged. Give him one date and a bank account, and make it easy to say yes.",
  },
];

function buildSpecimen(): SpecimenCouncil {
  const answers: CouncilAnswer[] = RAW.map(({ voiceId, text }) => {
    const fitted = fitAnswer(text);
    if (!fitted) throw new Error(`Specimen answer for ${voiceId} is not usable.`);
    return {
      voiceId,
      text: fitted.text,
      words: fitted.words,
      model: 'hand-written specimen',
      promptTokens: 0,
      completionTokens: 0,
    };
  });
  return {
    question: "My friend owes me money and keeps 'forgetting'. How do I bring it up without losing the friendship?",
    regulars: ['ilse', 'ansel', 'nia', 'rook'],
    answers,
    keeper: {
      commonThread:
        'All four agree that the sum is small and the sentence should be short: name the amount and a date without turning it into a trial.',
      whereItSplits:
        'Nia would stop lending and keep the friendship on a cash footing, while Rook and Ilse expect a true friend to pay up cheerfully once asked plainly; Brother Ansel cares most about not letting shame write the message.',
      oneThingToTry:
        'Send one friendly message this week with the exact amount and a day he can aim for, and no explanation longer than a sentence.',
      closingLine: 'A debt spoken plainly is lighter than one carried in silence.',
    },
  };
}

export const SPECIMEN: SpecimenCouncil = buildSpecimen();
