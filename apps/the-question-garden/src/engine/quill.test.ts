import { describe, expect, it } from 'vitest';
import { PollinationsError, type ChatMessage } from './api';
import {
  askQuill,
  buildHarvestMessages,
  buildQuillMessages,
  FALLBACK_HARVEST,
  fallbackQuestion,
  guardQuestion,
  harvestQuestions,
  QUILL_SYSTEM_PROMPT,
  validateHarvest,
} from './quill';
import { SEED_TOPICS } from './seeds';
import {
  addLearnerCard,
  addQuillCard,
  canHarvest,
  markAha,
  questionsAsked,
  setHarvest,
  startSession,
  topicFromCustom,
  topicFromSeed,
  type GardenSession,
} from './session';

function sessionForSeasons(): GardenSession {
  return startSession(topicFromSeed(SEED_TOPICS[0]), 1_700_000_000_000);
}

describe('guardQuestion — question-only guard', () => {
  it('accepts one plain question', () => {
    const result = guardQuestion('What do you already notice about the year where you live?');
    expect(result.ok).toBe(true);
    expect(result.question).toBe('What do you already notice about the year where you live?');
  });

  it('strips a "Quill:" label, wrapping quotes and code fences', () => {
    expect(guardQuestion('Quill: "What made you say that?"').question).toBe('What made you say that?');
    expect(guardQuestion('```\nWhat made you say that?\n```').question).toBe('What made you say that?');
  });

  it('accepts a tiny conversational lead-in before the question', () => {
    const result = guardQuestion('Good. What else?');
    expect(result.ok).toBe(true);
  });

  it('rejects a statement without a question mark', () => {
    const result = guardQuestion('The Earth tilts on its axis.');
    expect(result.ok).toBe(false);
    expect(result.reasons).toContain('statement');
  });

  it('rejects two questions in one reply', () => {
    const result = guardQuestion('Why is it cold? What do you think about the light?');
    expect(result.ok).toBe(false);
    expect(result.reasons).toContain('multiple');
  });

  it('rejects a statement after the question mark', () => {
    const result = guardQuestion('What do you think the light does? It is tilted.');
    expect(result.ok).toBe(false);
    expect(result.reasons).toContain('trailing_statement');
  });

  it('rejects a long explanation before the question', () => {
    const result = guardQuestion(
      'You are doing very well and making good progress on this today. What else?',
    );
    expect(result.ok).toBe(false);
    expect(result.reasons).toContain('trailing_statement');
  });

  it('rejects lists and multi-line replies', () => {
    expect(guardQuestion('- What is tilt?\n- What is light?').reasons).toContain('list');
    expect(guardQuestion('First, think about the sun.\nWhat happens at night?').reasons).toContain(
      'list',
    );
  });

  it('rejects an answer-shaped reply even with a question mark', () => {
    const result = guardQuestion('The answer is that the Earth tilts?');
    expect(result.ok).toBe(false);
    expect(result.reasons).toContain('answer_like');
  });

  it('rejects empty, too short and too long replies', () => {
    expect(guardQuestion('   ').reasons).toContain('empty');
    expect(guardQuestion('Hm?').reasons).toContain('too_short');
    const long = `What ${'really '.repeat(60)}matters?`;
    expect(guardQuestion(long).reasons).toContain('too_long');
  });

  it('every hand-written fallback question passes the guard', () => {
    const session = sessionForSeasons();
    for (const seed of SEED_TOPICS) {
      expect(guardQuestion(seed.starter).ok).toBe(true);
    }
    for (const action of ['start', 'answer', 'stuck', 'nudge'] as const) {
      for (let i = 0; i < 6; i += 1) {
        const next = i === 0 ? session : addLearnerCard(session, `reply ${i}`);
        const question = fallbackQuestion(next, action);
        expect(guardQuestion(question).ok).toBe(true);
      }
    }
    for (const question of FALLBACK_HARVEST) {
      expect(guardQuestion(question).ok).toBe(true);
    }
  });

  it('fallbackQuestion avoids a question that was already asked', () => {
    let session = sessionForSeasons();
    session = addQuillCard(session, 'What made you say that?', 'answer', 'model');
    let found = fallbackQuestion(session, 'answer');
    expect(found).not.toBe('What made you say that?');
    session = addQuillCard(session, found, 'answer', 'fallback');
    found = fallbackQuestion(session, 'answer');
    expect(found).not.toBe('What made you say that?');
  });
});

describe('buildQuillMessages', () => {
  it('sends the persona, the topic and the conversation', () => {
    let session = sessionForSeasons();
    session = addLearnerCard(session, 'It gets darker earlier in winter.');
    session = addQuillCard(session, 'What happens to the light in the afternoon?', 'answer', 'model');
    const messages = buildQuillMessages(session, 'nudge');
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toBe(QUILL_SYSTEM_PROMPT);
    const user = String(messages[1].content);
    expect(user).toContain('TOPIC: Why do we get seasons?');
    expect(user).toContain('Learner: It gets darker earlier in winter.');
    expect(user).toContain('Quill: What happens to the light in the afternoon?');
  });

  it('keeps the learner last slip out of the transcript and in the task text', () => {
    let session = sessionForSeasons();
    session = addLearnerCard(session, 'The sun is closer in summer.');
    const user = String(buildQuillMessages(session, 'answer')[1].content);
    expect(user).toContain('The learner just wrote: "The sun is closer in summer."');
    expect(user).not.toContain('Learner: The sun is closer in summer.');
  });

  it('includes homework text and a homework-specific opening question', () => {
    const topic = topicFromCustom('Photosynthesis');
    expect(topic).not.toBeNull();
    const session = startSession(topic!);
    const user = String(buildQuillMessages(session, 'start')[1].content);
    expect(user).toContain('TOPIC: Photosynthesis');
    expect(user).toContain('Open the lesson');
  });
});

describe('askQuill — retry once, then safe fallback', () => {
  it('returns the first reply when it passes the guard', async () => {
    const calls: ChatMessage[][] = [];
    const asked = await askQuill({
      session: sessionForSeasons(),
      action: 'answer',
      complete: async (messages) => {
        calls.push(messages);
        return 'What tells you that the sun is closer in summer?';
      },
    });
    expect(asked.source).toBe('model');
    expect(asked.question).toBe('What tells you that the sun is closer in summer?');
    expect(asked.rejected).toHaveLength(0);
    expect(calls).toHaveLength(1);
  });

  it('repairs once when the first reply is a statement', async () => {
    const calls: ChatMessage[][] = [];
    const asked = await askQuill({
      session: sessionForSeasons(),
      action: 'answer',
      complete: async (messages) => {
        calls.push(messages);
        if (calls.length === 1) return 'Because the Earth tilts on its axis.';
        return 'What might the tilt change about the sunlight?';
      },
    });
    expect(calls).toHaveLength(2);
    expect(asked.source).toBe('retry');
    expect(asked.question).toBe('What might the tilt change about the sunlight?');
    expect(asked.rejected).toHaveLength(1);
    expect(asked.rejected[0].reasons).toContain('statement');
    const repair = String(calls[1][calls[1].length - 1].content);
    expect(repair).toContain('rejected');
    expect(repair).toContain('Because the Earth tilts on its axis.');
  });

  it('falls back to a safe question after two bad replies', async () => {
    const asked = await askQuill({
      session: sessionForSeasons(),
      action: 'nudge',
      complete: async () => 'Here is a hint: the Earth tilts. Also, it spins.',
    });
    expect(asked.source).toBe('fallback');
    expect(asked.rejected).toHaveLength(2);
    expect(guardQuestion(asked.question).ok).toBe(true);
  });

  it('treats an empty model output as a bad reply and repairs it', async () => {
    let count = 0;
    const asked = await askQuill({
      session: sessionForSeasons(),
      action: 'answer',
      complete: async () => {
        count += 1;
        if (count === 1) throw new PollinationsError('bad_output', 'empty');
        return 'What did you notice first?';
      },
    });
    expect(asked.source).toBe('retry');
    expect(asked.rejected[0].reasons).toContain('empty');
  });

  it('passes auth and network errors through to the screen', async () => {
    await expect(
      askQuill({
        session: sessionForSeasons(),
        action: 'answer',
        complete: async () => {
          throw new PollinationsError('unauthorized', 'no key', 401);
        },
      }),
    ).rejects.toMatchObject({ code: 'unauthorized' });
  });
});

describe('harvest', () => {
  function chatEnvelope(content: string): Response {
    return new Response(
      JSON.stringify({
        model: 'openai/gpt-5.4-nano',
        choices: [{ message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 100, completion_tokens: 40 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }

  it('validates three questions and rejects statements or too few', () => {
    expect(
      validateHarvest({ questions: ['What did you notice?', 'What helped most?', 'How would you explain it?'] }),
    ).toHaveLength(3);
    expect(validateHarvest({ questions: ['Only one?'] })).toBeNull();
    expect(validateHarvest({ questions: 'not an array' })).toBeNull();
    expect(validateHarvest({ questions: ['Statement.', 'Another statement.', 'Third?'] })).toBeNull();
  });

  it('accepts a good JSON reply from the model', async () => {
    const fetchImpl = (async () =>
      chatEnvelope(
        JSON.stringify({
          questions: ['What did you work out first?', 'Which clue helped most?', 'How would you tell a friend?'],
        }),
      )) as unknown as typeof fetch;
    const result = await harvestQuestions({ session: sessionForSeasons(), fetchImpl });
    expect(result.source).toBe('model');
    expect(result.questions).toHaveLength(3);
    expect(result.usage.completionTokens).toBe(40);
  });

  it('falls back to the safe harvest questions when the model keeps failing', async () => {
    const fetchImpl = (async () => chatEnvelope('I think you learned about tilt and light.')) as unknown as typeof fetch;
    const result = await harvestQuestions({ session: sessionForSeasons(), fetchImpl });
    expect(result.source).toBe('fallback');
    expect(result.questions).toEqual(FALLBACK_HARVEST);
  });

  it('buildHarvestMessages keeps the question-only rule and asks for JSON', () => {
    const messages = buildHarvestMessages(sessionForSeasons());
    expect(String(messages[0].content)).toContain('{"questions"');
    expect(String(messages[0].content)).toContain('never explain');
    expect(String(messages[1].content)).toContain('TOPIC: Why do we get seasons?');
  });
});

describe('turn counter and harvest gate', () => {
  it('opens Harvest only after four Quill questions and closes it once harvested', () => {
    let session = sessionForSeasons();
    expect(questionsAsked(session)).toBe(1);
    expect(canHarvest(session)).toBe(false);
    session = addLearnerCard(session, 'It is colder because the sun is lower.');
    session = addQuillCard(session, 'What does a low sun do to the light?', 'answer', 'model');
    expect(questionsAsked(session)).toBe(2);
    expect(canHarvest(session)).toBe(false);
    session = addLearnerCard(session, 'It spreads out more.');
    session = addQuillCard(session, 'What does that do to a patch of ground?', 'answer', 'model');
    session = addLearnerCard(session, 'It gets less heat.');
    session = addQuillCard(session, 'What else changes as the Earth goes round?', 'answer', 'model');
    expect(questionsAsked(session)).toBe(4);
    expect(canHarvest(session)).toBe(true);
    session = markAha(session, session.cards[1].id);
    session = setHarvest(session, FALLBACK_HARVEST.slice(), 'fallback');
    expect(canHarvest(session)).toBe(false);
  });
});
