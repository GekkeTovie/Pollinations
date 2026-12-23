# Between Two Words — scoring rules

This is the rulebook the app follows. It lives in `community/` so anyone can read it, check it or
propose a better curve. The code that implements it is `src/engine/game.ts`; the unit tests in
`src/engine/game.test.ts` pin every number on this page.

## The idea

Pollinations turns a word into a vector with `openai/text-embedding-3-small` through
`POST https://gen.pollinations.ai/v1/embeddings`. Two words that mean alike have vectors that point in a
similar direction. The game only ever looks at *direction* (cosine similarity), never at vector length.

Let each word vector be normalised to unit length before use.

## Bridge rounds (three per day)

- Two anchor words **A** and **B** are pinned.
- A guess **G** is scored against the anchors:
  - `cA = cosine(G, A)` and `cB = cosine(G, B)`
  - `mid = normalize(A + B)` — the midpoint of the two anchor directions
  - `cosMid = cosine(G, mid)`
  - `balance = 2·min(cA, cB) / (cA + cB)` when `cA + cB > 0`, otherwise `0`, clamped to 0..1
  - `bridge = max(0, cosMid · balance)`
  - `score = round(100 · clamp((bridge − 0.35) / (0.62 − 0.35), 0, 1))`
- **Pass mark: 72.** A guess scoring 72 or more crosses the bridge and ends the round.
- **Five tries** per bridge. If none scores 72, the bridge closes after the fifth try.
- **Points:** the best score on that bridge (0–100), whether the bridge was crossed or not.
- A guess that matches either anchor, or repeats an earlier guess on the same bridge, is **free**: it
  uses no try and costs no embedding call.

Why the balance factor: a word that sits right on top of one anchor has a high cosine to the midpoint
(for two unrelated anchors `cos(anchor, mid)` can be about 0.8) but it is not a bridge. `balance`
drops towards 0 as a guess leans to one side, so the pin stays low on the slope.

The 0.35 and 0.62 numbers are a calibration choice, not a law of nature. They were picked so that a
clear bridging word lands above 72 and a one-sided word lands near 0. They have **not** yet been tuned
against a large set of live `text-embedding-3-small` scores (see the README's development status). If
you measure better constants, send them with your data.

## Buried word round (one per day)

- One word **S** is sealed under the centre of the rings.
- Each guess **G** reports `similarity = cosine(G, S)`, shown as a number out of 100 (rounded).
- Temperature bands:

| Band | Similarity |
| --- | --- |
| Blazing | 0.82 and up |
| Hot | 0.72 – 0.819… |
| Warm | 0.62 – 0.719… |
| Cool | 0.52 – 0.619… |
| Cold | 0.42 – 0.519… |
| Glacial | below 0.42 |

- **Seven digs.** The exact word (ignoring case, spaces and wrapping punctuation) finds the word.
  A guess can be Blazing without being the word: only an exact match solves the round.
- **Points when found:** `max(20, round(100 − 80 · (used − 1) / 6))`, which gives
  100, 87, 73, 60, 47, 33, 20 points for 1..7 digs. **0** if the word is not found.
- A repeated guess or an invalid entry is free: no dig, no embedding call.

## Daily map

- The deck (`community/puzzle-deck.json`) rotates one map per UTC day, in order, starting at
  `2026-01-01` (day 1). Deck index = UTC day offset mod `days.length`, so the same UTC date always
  gives everyone the same map. When the deck runs out it starts again at day 1.
- Each map has 3 bridges and 1 buried word.

## Total and share card

- Total = sum of the three bridge best scores + buried-word points, out of **400**.
- The share card shows tries and marks only, never the answers:

```text
Between Two Words · 2026-12-23
Bridge 1 🟫⬜⬜⬜⬜ 100 ✓
Buried   🟦🟦🟦🟦⬜⬜⬜ 60 ✓
Map total: 290 / 400
```

- `🟫` = a bridge try used, `🟦` = a dig used, `⬜` = unused, `✓` = bridge crossed or word found.
