# Teach Zib — open lesson starters

The lesson desk offers six starter ideas and one hand-written sample lesson so a visitor can see the whole loop
before spending a reply. Both are plain data; change them freely.

- Starter ideas: `src/data/ideas.ts` (mirrored below).
- Sample lesson: `src/data/sampleLesson.ts` (mirrored below). It makes zero network calls and is never sent to a
  model.

A starter only fills in the lesson title and the kind. The learner still writes the explanation in their own
words, which is the point of the app: Zib learns it from them, not from a textbook.

## Starter ideas

| id | Tag | Kind | Title |
| --- | --- | --- | --- |
| `bowline` | A knot | A skill or how-to | How to tie a bowline knot |
| `gofish` | A card game | A game or its rules | How to play Go Fish |
| `dreich` | A dialect word | A word or phrase | The word “dreich” (Scots for grey, drizzly weather) |
| `hopscotch` | A playground game | A game or its rules | How to play hopscotch |
| `omelette` | A kitchen trick | A skill or how-to | How to fold an omelette |
| `moon` | A bit of science | A fact or an idea | Why the moon has phases |

The four lesson kinds are: a skill or how-to, a word or phrase, a game or its rules, and a fact or an idea. The
kind is passed to Zib so it knows what "trying" means: doing the steps, using the word in a sentence, playing a
turn, or explaining the idea back.

## Sample lesson: How to tie a bowline

**Learner's explanation**

> Make a small loop in the rope. Bring the tail up through the loop, around the long standing part, then back down
> through the same little loop. Hold the loop and pull the long part: it makes a loop that will not slip.

**Zib asks two curious questions**

1. *"A loop that will not slip! I have four hands, so I will go slowly."*
   - **Zib:** Which part is the “standing part”?
   - **You:** The long part of the rope that is not the short tail.
2. *"The long part. Got it!"*
   - **Zib:** When I bring the tail back down, does it go through the same little loop?
   - **You:** Yes, the same little loop.

**Zib tries**

> Right! I make a small loop. I push the tail up through it. I wrap the tail around the long part... and now I am
> stuck: do I go down through the loop next, or around the long part again?

- **Zib will remember:** Little loop, up, round the long part, back down through the loop.
- **You marked it:** Nearly
- **Your tip:** Back down through the little loop. Then hold the loop, not the tail, and pull the long part to
  tighten.

**Zib tries again with your tip**

> Little loop first. Tail up through it, around the long part, then back down through the little loop. I hold the
> loop and pull the long part... it tightens and will not slip. I made a bowline! I shall hang my hat on it.

- **Zib will remember:** Small loop, up, round, down, hold the loop and pull the long part.
- **Stamp:** Nailed it on the second try

## How to add a starter

1. Add an entry to `IDEAS` in `src/data/ideas.ts` with a unique `id`, a short `topic` (under 60 characters), one
   of the four `kind` values and a short `tag`.
2. Keep titles neutral and free of personal details; children may pick them.
3. Run `npm test`. `src/data/ideas.test.ts` checks the list (six or more ideas, unique ids, valid kinds, topic
   length) and the sample lesson (two questions, two attempts, stamps and tips).
