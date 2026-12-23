import type { ChatMessage } from './api';

export interface Garment {
  id: string;
  label: string;
  /** Wording for the image prompt. */
  phrase: string;
  /** One line of shop-counter help. */
  note: string;
}

export interface Fit {
  id: 'slim' | 'true' | 'loose';
  label: string;
  /** Plain English explanation shown under the choice. */
  blurb: string;
  /** Words handed to the image model. */
  words: string;
}

export interface MiraVerdict {
  headline: string;
  verdict: string;
  fitScore: number;
  tip: string;
}

export const GARMENTS: Garment[] = [
  { id: 'dress', label: 'Dress', phrase: 'a dress', note: 'Waist, hem and shoulder line all matter.' },
  { id: 'shirt', label: 'Shirt', phrase: 'a shirt', note: 'Watch the collar and the sleeve length.' },
  { id: 'blouse', label: 'Blouse', phrase: 'a blouse', note: 'Soft fabric shows wherever it pulls.' },
  { id: 'jacket', label: 'Jacket', phrase: 'a jacket', note: 'Shoulders first, then the button line.' },
  { id: 'coat', label: 'Coat', phrase: 'an overcoat', note: 'Room for a jumper underneath.' },
  { id: 'knitwear', label: 'Knitwear', phrase: 'a knitted jumper', note: 'Check the sleeves and the ribbing.' },
  { id: 'trousers', label: 'Trousers', phrase: 'a pair of trousers', note: 'Rise, leg length and break at the shoe.' },
  { id: 'skirt', label: 'Skirt', phrase: 'a skirt', note: 'Waistband and where the hem lands.' },
];

export const FITS: Fit[] = [
  {
    id: 'slim',
    label: 'Slim',
    blurb: 'Close to the body, cut in at the waist.',
    words: 'a slim, close fit that follows the body line with a shaped waist',
  },
  {
    id: 'true',
    label: 'True',
    blurb: "The label's own fit, as the shop intends it.",
    words: 'a true-to-size regular fit with normal ease at the shoulders and waist',
  },
  {
    id: 'loose',
    label: 'Loose',
    blurb: 'Relaxed and roomy, with drape.',
    words: 'a loose, relaxed fit with extra room through the body and a soft drape',
  },
];

export const GARMENT_BY_ID: Record<string, Garment> = Object.fromEntries(GARMENTS.map((g) => [g.id, g]));
export const FIT_BY_ID: Record<string, Fit> = Object.fromEntries(FITS.map((f) => [f.id, f]));

export const MAX_NOTES_LENGTH = 140;

export function fitWords(fitId: string): string {
  return FIT_BY_ID[fitId]?.words ?? FIT_BY_ID.true.words;
}

/** Words we will not send to an image model from the notes box. */
const BLOCKED_NOTES = [
  'nude',
  'naked',
  'undress',
  'remove clothes',
  'child',
  'minor',
  'underage',
  'teen',
  'schoolgirl',
  'schoolboy',
];

export interface NotesScreen {
  ok: boolean;
  reason?: string;
  clean: string;
}

/** Trim, fold whitespace and screen the notes box before it reaches a model. */
export function screenNotes(raw: string): NotesScreen {
  const clean = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTES_LENGTH);
  const lower = clean.toLowerCase();
  for (const word of BLOCKED_NOTES) {
    if (lower.includes(word)) {
      return {
        ok: false,
        clean,
        reason: "Mira keeps the fitting room kind and grown-up: that note can't go to the model. Try describing the fit instead, like 'sleeves to the wrist'.",
      };
    }
  }
  return { ok: true, clean };
}

export interface TryOnPromptInput {
  garmentId: string;
  fitId: string;
  notes?: string;
}

/**
 * The image-edit instruction. Image 1 is the person, image 2 is the garment.
 * Kept deliberately strict so the person's identity and background survive.
 */
export function buildTryOnPrompt({ garmentId, fitId, notes = '' }: TryOnPromptInput): string {
  const garment = GARMENT_BY_ID[garmentId] ?? GARMENTS[0];
  const screen = screenNotes(notes);
  const parts = [
    'Use the first image as the person and the second image as the clothing reference.',
    `Dress the person from the first image in the ${garment.phrase} shown in the second image, keeping its colour, pattern, fabric and main details.`,
    `Fit: ${fitWords(fitId)}.`,
    'Keep the same person: same face, hair, skin tone, body shape, pose and hands. Keep the same background and lighting.',
    'Show the garment naturally on the body, with believable folds and shadows, like a clean online clothing-store photo.',
    'Do not change the person into someone else and do not add text or watermarks.',
  ];
  if (screen.ok && screen.clean) parts.push(`Extra note from the shopper: ${screen.clean}.`);
  return parts.join(' ');
}

export interface VerdictInput {
  garmentId: string;
  fitId: string;
  notes?: string;
}

export const MIRA_SYSTEM = `You are Mira, the fitter in a small neighbourhood haberdashery called Mira's Fitting Room. You are warm, direct and honest, the way a good tailor is: you never flatter, never insult, and always give the shopper something useful to do.
You write short, plain, upbeat English for shoppers. No jargon, no emoji, no exclamation marks, no bullet points.
Return only a JSON object with these keys:
- "headline": up to 60 characters, the short sentence Mira would say over the curtain.
- "verdict": exactly two sentences, up to 240 characters in total, about how this garment and fit sit on this shopper.
- "fitScore": a whole number from 1 to 10 for how well the garment and fit suit the shopper.
- "tip": one practical sentence, up to 160 characters, about sizing, styling or what to ask the shop.`;

export function buildVerdictMessages({ garmentId, fitId, notes = '' }: VerdictInput): ChatMessage[] {
  const garment = GARMENT_BY_ID[garmentId] ?? GARMENTS[0];
  const fit = FIT_BY_ID[fitId] ?? FIT_BY_ID.true;
  const screen = screenNotes(notes);
  const cleanNotes = screen.ok ? screen.clean : '';
  const user = [
    `Garment: ${garment.label} (${garment.phrase}).`,
    `Requested fit: ${fit.label} (${fit.words}).`,
    cleanNotes ? `Shopper's note: ${cleanNotes}.` : 'Shopper left no extra note.',
    'You have just seen the try-on picture: the shopper now wears this garment in this fit. Judge how the garment and fit look on them and give your honest, kind verdict.',
  ].join('\n');
  return [
    { role: 'system', content: MIRA_SYSTEM },
    { role: 'user', content: user },
  ];
}

function cleanLine(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Validate and clamp a model reply into a MiraVerdict. Returns null when unusable. */
export function validateVerdict(value: unknown): MiraVerdict | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const headline = cleanLine(record.headline, 60);
  const verdict = cleanLine(record.verdict, 240);
  const tip = cleanLine(record.tip, 160);
  if (!headline || !verdict || !tip) return null;
  const rawScore = typeof record.fitScore === 'string' ? Number(record.fitScore) : record.fitScore;
  const score = typeof rawScore === 'number' && Number.isFinite(rawScore) ? Math.round(rawScore) : null;
  if (score === null) return null;
  return { headline, verdict, tip, fitScore: Math.min(10, Math.max(1, score)) };
}

/** Fallback verdict when the model's reply does not fit the shape after a retry. */
export function fallbackVerdict(garmentId: string, fitId: string): MiraVerdict {
  const garment = GARMENT_BY_ID[garmentId] ?? GARMENTS[0];
  const fit = FIT_BY_ID[fitId] ?? FIT_BY_ID.true;
  return {
    headline: 'The mirror is holding its tongue',
    verdict: 'I could not put this fitting into words, but the picture is on the rail beside you. Look at the shoulders and the waist first.',
    fitScore: 6,
    tip: `For a ${garment.label.toLowerCase()}, check the ${fit.label.toLowerCase()} fit at the shoulders and waist first.`,
  };
}

const FIT_TIPS: Record<string, string> = {
  slim: 'Slim cuts show every pull, so check you can pinch a thumb of fabric at the waist.',
  true: 'True fit is the label\u2019s own cut: compare it with a garment you already like.',
  loose: 'Loose cuts can swamp a small frame, so keep the shoulder seam on your shoulder bone.',
};

/**
 * Mira's free trial note. Written in the browser from the shop notebook: no AI
 * call, no photo, no picture. Labelled as a trial note in the UI.
 */
export function buildCounterNote(garmentId: string, fitId: string): MiraVerdict {
  const garment = GARMENT_BY_ID[garmentId] ?? GARMENTS[0];
  const fit = FIT_BY_ID[fitId] ?? FIT_BY_ID.true;
  const tip = `${garment.note} ${FIT_TIPS[fit.id] ?? FIT_TIPS.true}`.slice(0, 160);
  return {
    headline: 'A note from the counter, before the curtain',
    verdict: `I have not seen this on you yet, so this is only a shop-counter guide to the ${garment.label.toLowerCase()} in a ${fit.label.toLowerCase()} fit. Sign in with both photos and I will try it on properly.`,
    fitScore: 6,
    tip,
  };
}
