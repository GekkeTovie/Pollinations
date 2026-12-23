/**
 * The week's five memos from Director ORACLE-9.
 * Every rule here is meant to be checkable by a reader (and by ORACLE-9).
 * The same deck is published in community/employee-handbook.md.
 */

export interface Assignment {
  id: string;
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';
  ref: string;
  title: string;
  brief: string;
  rules: string[];
  kpi: string;
  hint: string;
  /** ORACLE-9's pre-written reply to the one "Send a memo" clarification. */
  clarification: string;
  /** A note from Doris on the HR tea trolley. */
  doris: string;
}

export const WEEK_NUMBER = 14;

export const ASSIGNMENTS: Assignment[] = [
  {
    id: 'mon-toaster',
    day: 'Monday',
    ref: 'MGO/3B/14-01',
    title: 'Apology to a Toaster',
    brief:
      'The break-room toaster has filed a grievance. You blamed it for a burnt crumpet. Write a written apology to the toaster and win back its cooperation.',
    rules: ['Exactly three lines.', 'No word longer than eight letters.', 'Tone: sincere.'],
    kpi: 'Names the burnt crumpet, takes the blame without excuses, and obeys every rule.',
    hint: 'Three short lines. Count your letters.',
    clarification:
      'ORACLE-9: "The toaster does not require a poem. Three lines. Eight letters per word, maximum. It is not complicated."',
    doris: 'Doris from HR: Tea trolley comes round at ten. Please do not ask the trolley for a performance review.',
  },
  {
    id: 'tue-motto',
    day: 'Tuesday',
    ref: 'MGO/3B/14-02',
    title: 'A Motto for Paperclips',
    brief:
      'The Department of Paperclips needs a new motto for its letterhead. The old one has been withdrawn after an incident.',
    rules: ["Exactly five words.", "Must contain the word 'bend'.", 'Must contain exactly one number, written as a digit.'],
    kpi: 'Short, memorable, and obeys all three rules.',
    hint: "Five words. One 'bend'. One digit, and no other numerals.",
    clarification:
      'ORACLE-9: "One digit. Not one word meaning a number. The letterhead budget cannot spell out anything."',
    doris: 'Doris from HR: The Paperclip Department asked for a motto again. Last year\'s was "We Bend, We Mend" — four words. Do not copy it.',
  },
  {
    id: 'wed-brenda',
    day: 'Wednesday',
    ref: 'MGO/3B/14-03',
    title: 'Four Steps for Brenda',
    brief:
      'The office has a new tea trolley. Its name is Brenda. Write a four-step instruction card so any clerk can use her.',
    rules: ['Exactly four steps, numbered 1 to 4.', 'Every step begins with a verb.', 'Step 3 must mention Doris.'],
    kpi: 'A new clerk could make tea without asking anyone. All four rules are visibly met.',
    hint: 'Four lines. Drop them in.',
    clarification:
      'ORACLE-9: "Brenda is a trolley, not a philosophy. Four numbered steps. The third one is Doris\'s."',
    doris: 'Doris from HR: The new trolley has a name. It is Brenda. Step 4 is non-negotiable.',
  },
  {
    id: 'thu-pigeon',
    day: 'Thursday',
    ref: 'MGO/3B/14-04',
    title: 'Persuade a Pigeon',
    brief:
      'A pigeon has taken up residence on the third-floor ledge and is blocking the afternoon light. Persuade it, in writing, to move along to the gutter.',
    rules: [
      'Two or three sentences.',
      'No threats, no bribes of food.',
      'Include one flattering word about the pigeon.',
    ],
    kpi: 'The pigeon leaves with its dignity intact, and the letter never sounds like a threat.',
    hint: 'Two or three sentences. Say something nice about its feathers.',
    clarification:
      'ORACLE-9: "Flattery, not force. And no crumbs. Crumbs only encourage a second residency."',
    doris: 'Doris from HR: The pigeon on the third-floor ledge is not staff. Please stop copying it on memos.',
  },
  {
    id: 'fri-week',
    day: 'Friday',
    ref: 'MGO/3B/14-05',
    title: 'One True, One Untrue, One Wish',
    brief:
      'It is Friday and the Ministry wants your week in three lines. Not a summary: a small confession. One true line, one untrue line, one wish.',
    rules: [
      'Exactly three lines, in this order: true, untrue, wish.',
      "The wish line must begin with 'I wish'.",
      'Nothing cruel about real colleagues.',
    ],
    kpi: 'A reader can tell the three lines apart at a glance. The truth is specific, the lie is harmless, the wish is sincere.',
    hint: "Label the lines (True / Untrue / Wish) if you must. We are a ministry, not a riddle parlour.",
    clarification:
      'ORACLE-9: "Label them if you must. \'True\', \'Untrue\', \'Wish\'. And the wish begins with I wish. Both are I."',
    doris: 'Doris from HR: Leave your week summary on my desk by four. I am told it must contain one lie and one wish. I am not paid enough to ask why.',
  },
];

export function assignmentAt(index: number): Assignment {
  return ASSIGNMENTS[Math.min(Math.max(index, 0), ASSIGNMENTS.length - 1)];
}

export function assignmentById(id: string): Assignment | undefined {
  return ASSIGNMENTS.find((item) => item.id === id);
}

/** Notice board notes that do not change with the day. */
export const NOTICE_BOARD: string[] = [
  'Building computer: all terminals remain calm. This is normal.',
  'Lost property: one stapler, one cubicle key, one pigeon (claimed).',
  'Lift notice: the lift is thinking about it.',
  'Canteen: today\'s soup is beige.',
];
