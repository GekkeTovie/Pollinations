/**
 * A hand-written specimen from the training folder. No model is called for it.
 * It shows a signed-out visitor what a graded memo looks like.
 */

export interface Specimen {
  label: string;
  assignmentRef: string;
  title: string;
  from: string;
  to: string;
  clerkDraft: string;
  verdict: {
    accepted: boolean;
    score: number;
    review: string;
    remark: string;
    nextAssignmentHint: string;
  };
}

export const SPECIMEN: Specimen = {
  label: 'Specimen from the training folder. Hand-written example. No model was called.',
  assignmentRef: 'MGO/3B/14-01',
  title: 'Apology to a Toaster',
  from: 'Director ORACLE-9',
  to: 'Junior Prompt Clerk (Training Copy)',
  clerkDraft:
    'Dear Toaster,\nI wrongly blamed you for my burnt crumpet.\nIt was the dial, not you, and I am truly sorry.',
  verdict: {
    accepted: true,
    score: 8,
    review:
      'The apology names the burnt crumpet, blames the dial and stops at three lines, as ordered. Not one word outgrows eight letters. A tidy piece of filing, clerk.',
    remark: 'ACCEPTED. THE DIAL CONFESSES.',
    nextAssignmentHint: 'Tuesday brings paperclips and a rule about numbers.',
  },
};
