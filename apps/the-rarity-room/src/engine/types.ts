export type Validity = true | false | 'partial';

export interface Question {
  id: string;
  prompt: string;
  markingNotes: string;
}

export interface Sitting {
  id: string;
  title: string;
  theme: string;
  questions: Question[];
}

export interface Deck {
  version: number;
  title: string;
  note: string;
  sittings: Sitting[];
}

export interface Mark {
  validity: Validity;
  reason: string;
  remark: string;
}

export interface PanelResult {
  /** One entry per panellist: 1 = same answer, 0.5 = partial match, 0 = different. */
  dots: Array<0 | 0.5 | 1>;
  full: number;
  half: number;
  /** Weighted share of the panel that matched, 0..1. */
  share: number;
  points: number;
  tier: RarityTier;
}

export type RarityTier = 'rarest' | 'rare' | 'uncommon' | 'ordinary' | 'invalid';

export interface AnswerRecord {
  questionId: string;
  prompt: string;
  answer: string;
  validity: Validity;
  reason: string;
  remark: string;
  panel: string[];
  dots: Array<0 | 0.5 | 1>;
  share: number;
  points: number;
  tier: RarityTier;
  usage: {
    /** Model attempts made for the marker (1, or 2 when the first reply needed repair). */
    markerAttempts: number;
    validityPrompt: number;
    validityCompletion: number;
    panelPrompt: number;
    panelCompletion: number;
    panelCached: boolean;
  };
}

export interface SittingState {
  dateKey: string;
  sittingId: string;
  step: number;
  records: AnswerRecord[];
  startedAt: number;
}

export interface ArchiveEntry {
  dateKey: string;
  sittingId: string;
  title: string;
  total: number;
  maxTotal: number;
  tiers: RarityTier[];
  grid: string;
  completedAt: number;
  specimen?: boolean;
}
