export interface ExampleQuestion {
  label: string;
  question: string;
}

/** Chips on the ask card. Short labels, real-life questions. */
export const EXAMPLE_QUESTIONS: ExampleQuestion[] = [
  {
    label: 'Move back home?',
    question: 'Should I move back home to save money, or stay in the city where my friends are?',
  },
  {
    label: 'A friend owes me',
    question: 'My friend owes me money and keeps "forgetting". How do I bring it up without losing the friendship?',
  },
  {
    label: 'The job I am not ready for',
    question: 'I got a job offer I do not feel ready for. Should I take it anyway?',
  },
  {
    label: 'Tired of being the planner',
    question: 'I am always the one who plans everything for my friend group. How do I stop being resentful about it?',
  },
  {
    label: 'Start over at 35?',
    question: 'Is it too late to start over in a new career at 35?',
  },
];

export const MAX_QUESTION_CHARS = 240;
export const MIN_QUESTION_CHARS = 6;
