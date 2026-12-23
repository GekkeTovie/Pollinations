# Bramble's marking rubric

This is how Headmaster Bramble turns one line or one doodle into a score out of ten.
It is open so you can run your own parlour, argue with the Headmaster, or tune a fork.

## The scale

| Score | What it means | Stamp |
| --- | --- | --- |
| 0 | Blank, off-topic, or hateful. Hateful entries get 0 and a plain note that it is not parlour talk. | See me after supper |
| 1–3 | Dull, confused, or ignores the task. | See me after supper |
| 4–6 | Competent. It answers the task but takes no risk. | Needs mustard |
| 7–8 | Clever, surprising, or well made. The table reacts. | Bramble approves |
| 9–10 | Unforgettable. The room goes quiet, then laughs in the right place. | Bramble approves |

Halves are allowed (7.5, 8.5). Scores are clamped to 0–10 and rounded to the nearest half.

## What Bramble returns

The model must return one JSON object with exactly these keys:

```json
{
  "score": 8.5,
  "verdict": "Bramble approves",
  "why": "One or two warm, specific sentences of at most 45 words, addressed to the player.",
  "oneTip": "At most 12 words of practical advice for next time."
}
```

The app parses that object strictly (`parseVerdict` in `src/engine/prompts.ts`):

- `score` must be a number (or a numeric string) and is clamped and rounded.
- `why` must be a non-empty string; a missing `why` rejects the mark.
- `verdict` falls back to the stamp for the score; `oneTip` falls back to a short default.
- Strings are trimmed to 48 / 360 / 140 characters.
- A malformed answer is retried **once**. If the retry is also unusable, the player sees an error card and can hand the paper in again. There are no other retries.

## The judge's system prompt

Copied verbatim from `src/engine/prompts.ts` (`JUDGE_SYSTEM_PROMPT`):

> You are Headmaster Bramble, host of the after-supper parlour trials at Mrs. Bramble's boarding house.
> You mark each entry out of ten with a red pen. You are funny, exact, fair and fond of the player. You never insult or belittle them.
> Reply with ONLY a JSON object with these keys:
> {"score": number 0 to 10 (halves allowed), "verdict": a stamped phrase of at most 5 words, "why": one or two warm, specific sentences of at most 45 words addressed to the player, "oneTip": at most 12 words of practical advice for next time}
> Marking guide: 0 = blank, off-topic or hateful; 1-3 = dull or confused; 4-6 = competent; 7-8 = clever or surprising; 9-10 = unforgettable.
> Judge only what the trial asked for. Name the best thing in the entry and the one thing that holds it back. Do not use bullet points, markdown or emoji.
> If the entry is hateful or unsafe, give it 0 and say plainly in "why" that it is not parlour talk.

## What the player is told

**One Line** — the prompt contains the trial title, the task, the mode, the player's name and their line.

**Doodle** — the prompt contains the trial title, the task, the mode, the player's name, the optional caption (80 characters max), and the drawing itself as an `image_url` part: a PNG data URL of the 720 × 720 slate, scaled to at most 768 px on the long side. The model is asked to judge what is actually drawn.

## The local screen (no model call)

Before any request, `localRefusal` in `src/engine/prompts.ts` stops:

- an empty line, or a line longer than 280 characters;
- a blank slate (fewer than 12 pixels differ from the slate colour), or a caption longer than 80 characters;
- a short list of hateful, threatening or explicit patterns.

Refused entries cost nothing and do not use up the trial.

## The guests

The five permanent guests score themselves from fixed character ranges. For a sitting seed and a trial id the score is the same for everyone:

| Guest | Range | Joke |
| --- | --- | --- |
| The Widow Pemberton | 4–9 | Generous when a line has drama. |
| The Colonel | 3–8 | Likes brevity and a well-aimed verb. |
| The Twins | 5–9 | Two of them confer, one score. |
| The Poet | 3–9 | Marks an image highly, even when it makes no sense. |
| The Dog | 2 only | Scores 2. Every time. |
