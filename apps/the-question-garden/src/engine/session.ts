import { customStarter, homeworkStarter, type SeedTopic } from './seeds';

export type TopicKind = 'seed' | 'custom' | 'homework';

export interface Topic {
  kind: TopicKind;
  title: string;
  short: string;
  starter: string;
  seedId?: string;
  flower?: SeedTopic['flower'];
  homework?: string;
}

export type AskAction = 'start' | 'answer' | 'stuck' | 'nudge';

export interface Card {
  id: string;
  role: 'quill' | 'learner';
  text: string;
  /** For a Quill card: what kind of question it is. */
  action?: AskAction;
  /** 'model' = first answer, 'retry' = accepted on the repair try, 'fallback' = safe template, 'seed' = hand-written starter. */
  source?: 'model' | 'retry' | 'fallback' | 'seed';
  /** Learner marked this Quill question as an aha. */
  aha?: boolean;
  at: number;
}

export interface Harvest {
  questions: string[];
  source: 'model' | 'fallback';
  takeaway?: string;
  plantedAt?: number;
}

export interface GardenSession {
  id: string;
  topic: Topic;
  cards: Card[];
  /** Model calls spent without signing in (trial lane). */
  trialUsed: number;
  harvest: Harvest | null;
  createdAt: number;
}

export interface Pressing {
  id: string;
  topicTitle: string;
  takeaway: string;
  questionsAsked: number;
  ahas: number;
  plantedAt: number;
}

/** Free trial turns for a visitor without a Pollinations key. */
export const TRIAL_LIMIT = 2;
/** Turns needed before Harvest opens. */
export const HARVEST_MIN_QUESTIONS = 4;

export const SESSION_KEY = 'question_garden_session_v1';
export const PRESSINGS_KEY = 'question_garden_pressings_v1';

let idCounter = 0;
export function newId(prefix = 'card'): string {
  idCounter += 1;
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${random}`;
}

export function topicFromSeed(seed: SeedTopic): Topic {
  return {
    kind: 'seed',
    title: seed.title,
    short: seed.short,
    starter: seed.starter,
    seedId: seed.id,
    flower: seed.flower,
  };
}

export function topicFromCustom(rawTitle: string): Topic | null {
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (title.length < 3) return null;
  return {
    kind: 'custom',
    title,
    short: title.slice(0, 60),
    starter: customStarter(title),
    flower: 'clover',
  };
}

export function topicFromHomework(rawTitle: string, rawText: string): Topic | null {
  const homework = rawText.replace(/\r\n/g, '\n').trim().slice(0, 2400);
  if (homework.length < 20) return null;
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, 100) || 'My homework';
  return {
    kind: 'homework',
    title,
    short: title.slice(0, 60),
    starter: homeworkStarter(title),
    homework,
    flower: 'fern',
  };
}

/** Start a session with Quill's hand-written opening question (zero model calls). */
export function startSession(topic: Topic, now = Date.now()): GardenSession {
  return {
    id: newId('garden'),
    topic,
    cards: [
      {
        id: newId('q'),
        role: 'quill',
        text: topic.starter,
        action: 'start',
        source: 'seed',
        at: now,
      },
    ],
    trialUsed: 0,
    harvest: null,
    createdAt: now,
  };
}

export function addLearnerCard(session: GardenSession, text: string, now = Date.now()): GardenSession {
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 1200);
  if (!clean) return session;
  return {
    ...session,
    cards: [...session.cards, { id: newId('l'), role: 'learner', text: clean, at: now }],
  };
}

export function addQuillCard(
  session: GardenSession,
  question: string,
  action: AskAction,
  source: Card['source'],
  now = Date.now(),
): GardenSession {
  return {
    ...session,
    cards: [...session.cards, { id: newId('q'), role: 'quill', text: question, action, source, at: now }],
  };
}

export function markAha(session: GardenSession, cardId: string): GardenSession {
  return {
    ...session,
    cards: session.cards.map((card) =>
      card.id === cardId && card.role === 'quill' ? { ...card, aha: !card.aha } : card,
    ),
  };
}

export function quillCards(session: GardenSession): Card[] {
  return session.cards.filter((card) => card.role === 'quill');
}

export function questionsAsked(session: GardenSession): number {
  return quillCards(session).length;
}

export function ahaCount(session: GardenSession): number {
  return quillCards(session).filter((card) => card.aha).length;
}

export function lastLearnerCard(session: GardenSession): Card | undefined {
  for (let i = session.cards.length - 1; i >= 0; i -= 1) {
    if (session.cards[i].role === 'learner') return session.cards[i];
  }
  return undefined;
}

export function canHarvest(session: GardenSession): boolean {
  return !session.harvest && questionsAsked(session) >= HARVEST_MIN_QUESTIONS;
}

export function setHarvest(session: GardenSession, questions: string[], source: Harvest['source']): GardenSession {
  return { ...session, harvest: { questions, source } };
}

export function plantTakeaway(session: GardenSession, takeaway: string, now = Date.now()): { session: GardenSession; pressing: Pressing | null } {
  const clean = takeaway.replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!session.harvest || clean.length < 4) return { session, pressing: null };
  const next: GardenSession = {
    ...session,
    harvest: { ...session.harvest, takeaway: clean, plantedAt: now },
  };
  return {
    session: next,
    pressing: {
      id: newId('pressing'),
      topicTitle: session.topic.title,
      takeaway: clean,
      questionsAsked: questionsAsked(session),
      ahas: ahaCount(session),
      plantedAt: now,
    },
  };
}

export function trialTurnsLeft(session: GardenSession, signedIn: boolean): number {
  if (signedIn) return Infinity;
  return Math.max(0, TRIAL_LIMIT - session.trialUsed);
}

export function recordTrialUse(session: GardenSession): GardenSession {
  return { ...session, trialUsed: session.trialUsed + 1 };
}

export function stageFor(questionCount: number): { name: string; blurb: string } {
  if (questionCount <= 0) return { name: 'A bare pot', blurb: 'Nothing planted yet.' };
  if (questionCount === 1) return { name: 'Seed in soil', blurb: 'One question, just under the surface.' };
  if (questionCount === 2) return { name: 'First sprout', blurb: 'A shoot breaks through.' };
  if (questionCount === 3) return { name: 'Leafing', blurb: 'Leaves are opening to the light.' };
  if (questionCount === 4) return { name: 'Budding', blurb: 'A bud is forming. Harvest is open.' };
  return { name: 'In bloom', blurb: 'The plant is full and still growing.' };
}

export function loadSession(): GardenSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GardenSession;
    if (!parsed || typeof parsed !== 'object' || !parsed.topic || !Array.isArray(parsed.cards)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: GardenSession): void {
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // A full storage must not stop the lesson.
  }
}

export function clearSession(): void {
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
}

export function loadPressings(): Pressing[] {
  try {
    const raw = window.localStorage.getItem(PRESSINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Pressing[];
    return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
  } catch {
    return [];
  }
}

export function savePressing(pressing: Pressing): Pressing[] {
  const next = [pressing, ...loadPressings().filter((item) => item.id !== pressing.id)].slice(0, 30);
  try {
    window.localStorage.setItem(PRESSINGS_KEY, JSON.stringify(next));
  } catch {
    // Keep the pressing in memory for this visit.
  }
  return next;
}
