# House rules of the Hearth Council

Everything in this file is open for reuse under the MIT licence. Copy a voice card, change the town,
or build your own chair.

## 1. How the council runs

1. One question goes on the table, capped at 240 characters. Empty or very short questions are refused
   before any model call is made.
2. The asker seats 3 to 5 regulars. The Keeper always takes the chair and always speaks last.
3. Regulars answer in clockwise order: Ilse, Brother Ansel, Nia, Old Tobias, Rook.
   Each answer is one chat completion (`openai/gpt-5.4-nano`, max 320 output tokens, temperature 0.8,
   reasoning effort minimal).
4. Each raw answer is cleaned and checked before it is shown (`fitAnswer` in `src/engine/council.ts`):
   markdown and list markers are removed, a speaker label is dropped, the text is cut at a sentence
   boundary to at most 90 words, and anything under 8 words is rejected as unusable. The cleaned
   answer and its word count are shown on the paper card.
5. The Keeper receives the question and every cleaned answer, with the voice names, and must reply
   with one JSON object (`response_format: { "type": "json_object" }`, max 700 tokens, temperature 0.5):

   ```json
   {
     "commonThread": "1-2 sentences on what the voices agree on",
     "whereItSplits": "1-2 sentences naming where the table divides, naming voices",
     "oneThingToTry": "1-2 sentences with one small, concrete thing to try this week",
     "closingLine": "one short closing sentence"
   }
   ```

   Every field is checked for type, length and emptiness. A field over 420 characters is cut at a
   sentence boundary instead of rejecting the whole note. If the JSON is malformed, the Keeper call is
   retried once. A second failure is reported to the asker; there are no other hidden retries.
6. The council shows the real token counts returned by Pollinations and the cost at list prices:
   `(prompt_tokens × 0.15 + completion_tokens × 0.9375) / 1,000,000` USD for `openai/gpt-5.4-nano`
   (live model list, checked 23 December 2026).

## 2. The seven house rules (appended to every regular's persona)

- You are one of six regulars at a round stone table by the fire in the lighthouse inn at the end of the mole.
- Answer the asker directly, in the first person, as this character, in 2 to 4 spoken sentences.
- Use at most 90 words. No lists, no headings, no markdown, no preamble like "As a ferrywoman".
- Be specific and warm. One concrete image or piece of advice beats three general ones.
- Do not invent facts about the asker beyond what they wrote. If you need to know something, say what you would ask.
- Never mention being an AI, a model, a prompt or a chatbot. You are a person at the table.
- If the question touches health, safety, the law or money trouble, answer kindly and point the asker to a real professional or someone they trust. Never give instructions that could hurt someone.

## 3. Voice cards

The six cards live in [`voices.json`](voices.json): name, role, seat, a short blurb, the `openai/tts-1`
voice, an accent colour, an emblem name and the full persona prompt. The app keeps the same data in
`src/data/voices.ts`; the JSON is the community copy.

To add a regular of your own, copy one card, change the name, history and speech voice, and keep the
seven house rules. Then add it to `REGULAR_ORDER` in `src/data/voices.ts` and to the seat map in
`src/components/RoundTable.tsx`.

## 4. Speaking aloud (optional)

`openai/tts-1` (Quest credit, `paid_only: false`) reads an answer with the voice on its card:
Ilse `sage`, Brother Ansel `onyx`, Nia `nova`, Old Tobias `fable`, Rook `echo`, the Keeper `shimmer`.
The request is `POST https://gen.pollinations.ai/v1/audio/speech` with the player's own key. Spoken
answers are billed to the player at the tts-1 list price (see the live model list for the current
per-audio-token price); the council cost line counts text tokens only.

## 5. The colour and the type

Burgundy and ember on near-black, cream paper slips, Fraunces for display and Atkinson Hyperlegible
Next for reading. All six emblems are hand-drawn SVG paths in `src/components/Emblem.tsx`, released
with the code.

## 6. Credit

The Hearth Council, the Lamp & Anchor and the six regulars were written by GekkeTovie for Pollinations
quest [#23940](https://github.com/pollinations/pollinations/issues/23940). MIT licence.
