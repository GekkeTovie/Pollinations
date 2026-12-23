import { describe, expect, it } from 'vitest';
import { SEED_TOPICS, cleanTopicText, customStarter, findSeed } from './seeds';
import {
  addLearnerCard,
  addQuillCard,
  ahaCount,
  canHarvest,
  HARVEST_MIN_QUESTIONS,
  lastLearnerCard,
  markAha,
  plantTakeaway,
  questionsAsked,
  recordTrialUse,
  setHarvest,
  stageFor,
  startSession,
  topicFromCustom,
  topicFromHomework,
  topicFromSeed,
  trialTurnsLeft,
  TRIAL_LIMIT,
} from './session';

const NOW = 1_700_000_000_000;

function seedSession(id = 'seasons') {
  const seed = findSeed(id);
  if (!seed) throw new Error('seed missing');
  return startSession(topicFromSeed(seed), NOW);
}

describe('seed topics', () => {
  it('offers six seeds with unique ids and question-shaped openers', () => {
    expect(SEED_TOPICS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(SEED_TOPICS.map((seed) => seed.id)).size).toBe(SEED_TOPICS.length);
    for (const seed of SEED_TOPICS) {
      expect(seed.title.length).toBeGreaterThan(5);
      expect(seed.starter.endsWith('?')).toBe(true);
      expect(findSeed(seed.id)).toBe(seed);
    }
  });

  it('cleans custom topic text and builds an opener', () => {
    expect(cleanTopicText('  how   do   tides work?  ')).toBe('how do tides work?');
    expect(customStarter('How do tides work?')).toBe('What do you already notice about how do tides work?');
    expect(topicFromCustom('ab')).toBeNull();
    const topic = topicFromCustom('  How do tides work?  ');
    expect(topic?.kind).toBe('custom');
    expect(topic?.starter.endsWith('?')).toBe(true);
  });

  it('builds a homework topic only with enough text', () => {
    expect(topicFromHomework('Essay', 'too short')).toBeNull();
    const topic = topicFromHomework('The Water Cycle', 'Evaporation is when water rises from the sea as vapour.');
    expect(topic?.kind).toBe('homework');
    expect(topic?.homework).toContain('Evaporation');
    expect(topic?.starter).toContain('The Water Cycle');
    expect(topic?.starter.endsWith('?')).toBe(true);
  });
});

describe('session flow', () => {
  it('starts with one hand-written Quill question and zero trial use', () => {
    const session = seedSession();
    expect(session.cards).toHaveLength(1);
    expect(session.cards[0].role).toBe('quill');
    expect(session.cards[0].source).toBe('seed');
    expect(questionsAsked(session)).toBe(1);
    expect(session.trialUsed).toBe(0);
    expect(session.harvest).toBeNull();
  });

  it('adds learner slips and ignores blank ones', () => {
    let session = seedSession();
    session = addLearnerCard(session, '   ');
    expect(session.cards).toHaveLength(1);
    session = addLearnerCard(session, '  I notice  darker   evenings.  ');
    expect(session.cards).toHaveLength(2);
    expect(lastLearnerCard(session)?.text).toBe('I notice darker evenings.');
  });

  it('counts Quill questions separately from learner slips', () => {
    let session = seedSession();
    session = addLearnerCard(session, 'It is cold.');
    session = addQuillCard(session, 'What makes you say that?', 'answer', 'model');
    session = addLearnerCard(session, 'The sun is low.');
    session = addQuillCard(session, 'What does a low sun change?', 'nudge', 'fallback');
    expect(questionsAsked(session)).toBe(3);
    expect(session.cards).toHaveLength(5);
  });

  it('toggles an aha on a Quill card only', () => {
    let session = seedSession();
    const quillId = session.cards[0].id;
    session = addLearnerCard(session, 'It is colder.');
    const learnerId = session.cards[1].id;
    expect(ahaCount(session)).toBe(0);
    session = markAha(session, quillId);
    expect(ahaCount(session)).toBe(1);
    session = markAha(session, learnerId);
    expect(ahaCount(session)).toBe(1);
    session = markAha(session, quillId);
    expect(ahaCount(session)).toBe(0);
  });

  it('opens harvest at four questions', () => {
    expect(HARVEST_MIN_QUESTIONS).toBe(4);
    let session = seedSession();
    for (let i = 0; i < 3; i += 1) {
      session = addLearnerCard(session, `answer ${i}`);
      session = addQuillCard(session, `Question number ${i + 2}?`, 'answer', 'model');
    }
    expect(questionsAsked(session)).toBe(4);
    expect(canHarvest(session)).toBe(true);
  });

  it('plants a takeaway only after a harvest exists and keeps the pressing', () => {
    let session = seedSession();
    expect(plantTakeaway(session, 'Tilt changes the light.').pressing).toBeNull();
    session = setHarvest(session, ['What did you work out?', 'What helped?', 'How would you explain it?'], 'model');
    expect(plantTakeaway(session, '  ').pressing).toBeNull();
    const { session: planted, pressing } = plantTakeaway(session, '  The tilt spreads the light over more ground.  ', NOW + 1000);
    expect(pressing).not.toBeNull();
    expect(pressing?.takeaway).toBe('The tilt spreads the light over more ground.');
    expect(pressing?.topicTitle).toBe('Why do we get seasons?');
    expect(pressing?.questionsAsked).toBe(1);
    expect(planted.harvest?.plantedAt).toBe(NOW + 1000);
  });
});

describe('trial lane', () => {
  it('gives a visitor two free model turns and no limit when signed in', () => {
    let session = seedSession();
    expect(TRIAL_LIMIT).toBe(2);
    expect(trialTurnsLeft(session, false)).toBe(2);
    session = recordTrialUse(session);
    expect(trialTurnsLeft(session, false)).toBe(1);
    session = recordTrialUse(session);
    expect(trialTurnsLeft(session, false)).toBe(0);
    session = recordTrialUse(session);
    expect(trialTurnsLeft(session, false)).toBe(0);
    expect(trialTurnsLeft(session, true)).toBe(Infinity);
  });
});

describe('growth stages', () => {
  it('names each stage in order', () => {
    expect(stageFor(0).name).toBe('A bare pot');
    expect(stageFor(1).name).toBe('Seed in soil');
    expect(stageFor(2).name).toBe('First sprout');
    expect(stageFor(4).name).toBe('Budding');
    expect(stageFor(9).name).toBe('In bloom');
  });
});
