# The question ladder

A ladder of seed topics, first questions and follow-up questions for Quill. Each seed packet in the
app opens with its hand-written starter question (zero model calls), and then the model takes over.
Use these in your own classroom, study group or tutor.

## How a ladder works

1. **Starter** — finds out what the learner already notices. No facts, no definitions.
2. **Second rung** — asks for an example, a reason or a guess from the learner's own words.
3. **Tilt** — if the learner has a false idea, ask a question whose honest answer shows the crack.
4. **Test** — ask how they could check it (a lamp and a globe, a number line, a walk outside).
5. **Explain** — ask how they would explain it to someone younger.
6. **Harvest** — three questions that help the learner notice what they now understand, then the
   learner writes the takeaway in their own words.

## Seeds in the app

| No. | Seed | Starter question | Good follow-ups |
| --- | --- | --- | --- |
| 01 | Why do we get seasons? | What do you already notice about the year where you live? | What changes about the light in the afternoon? · If the Earth were not tilted, what would a year look like? · How could you test this with a lamp and a ball? |
| 02 | Fractions without fear | If you cut a cake into four equal pieces and eat one, what have you got? | Which is bigger: half of a half, or a third? · How could you show that with the same cake? · What would one whole be in quarters and in sixths at once? |
| 03 | What makes a poem a poem? | What is the shortest thing you would still call a poem? | What does a poem make you do that a shopping list does not? · Where does a poem use silence? · Try reading it aloud; what changes? |
| 04 | How does a leaf make food? | What does a plant need from outside itself to stay alive? | Where does the stuff a leaf is made of come from? · What happens to a leaf in the dark for a week? · What would you measure to know it is working? |
| 05 | What is electricity, really? | What happens in the room when you flip a light switch? | If nothing moves in the wire you can see, what could be moving inside it? · Why does a plastic ruler do something different from a coin? · What would a circuit need to keep going? |
| 06 | Why do some sums get bigger and some get smaller? | When you add a number, when does the answer move to the right on a number line? | Which way does −5 go from −2, and why? · What does adding a negative look like on the line? · When does "adding" act like taking away? |

## Ideas for your own seed topics

- Why is the sky blue at noon and red at sunset?
- What does a proof have to do before it counts as proof?
- Why do we remember some songs and forget whole years?
- Is zero a number or a nothing?
- What makes a story fair?
- How do maps lie?

Fine starters for any new topic:

- "What do you already notice about …?"
- "What would you look at first?"
- "What part of this feels most familiar to you?"

## Stuck and nudge questions (safe fallbacks)

These are hand-written and always pass the guard. The app uses them when a model reply fails twice.

**When the learner is stuck**

- What is the smallest part of this that you are sure about?
- What do you already know that touches this?
- If you had to make one guess, what would it be?

**When the learner asks for a nudge**

- What would change if you looked at it from the other side?
- Which clue in the question have you not used yet?
- What is one thing you could test or draw to see it more clearly?
- Where have you seen something like this before?

**When the model needs a safe follow-up**

- What made you say that?
- What would have to be true for that to work?
- Which part of that feels most certain to you?
- What is one example you have seen of that?
- How would you explain that to a younger friend?
- What else could be going on there?

## Harvest questions (safe fallbacks)

- What do you understand now that you did not understand when we started?
- Which clue or idea did the most work for you?
- How would you explain this idea to someone who has not studied it?

## Adding a seed to the app

Add an entry to `SEED_TOPICS` in [`src/engine/seeds.ts`](../src/engine/seeds.ts):

```ts
{
  id: 'your-seed',
  title: 'Your question as a title?',
  short: 'your topic',
  blurb: 'One sentence that makes the reader curious.',
  starter: 'What do you already notice about your topic?',
  flower: 'clover', // poppy | clover | cornflower | fern | daisy | rose
  promise: 'Two or three words about what they will work out.',
}
```

`starter` must itself pass the question guard: one question, one `?`, at least two words, under 280
characters. `src/engine/quill.test.ts` checks every seed's starter automatically.
