# Tape & Gavel — verdict rubric

This is the marking guide Judge Marrow uses on every count, and the exact rules in the
judge's system prompt (`src/engine/verdicts.ts`, `JUDGE_SYSTEM_PROMPT`). Feel free to copy
it into your own fact-checking tool, classroom or newsroom.

## The five verdicts

| Verdict | Meaning | Example |
| --- | --- | --- |
| **Supported** | Reliable sources agree with the claim as stated. | "The Eiffel Tower can stand about 15 cm taller on hot summer days." |
| **Misleading** | Some facts are right, but context is missing or true and false parts are mixed to give a wrong impression. | "The Great Wall of China is the only man-made object visible from space with the naked eye." |
| **Disputed** | Credible sources disagree, or the evidence points both ways. | A contested figure that two reputable bodies report differently. |
| **Unsupported** | No reliable evidence was found, or the evidence contradicts the claim. | "Lightning never strikes the same place twice." |
| **Not checkable** | A prediction, opinion, joke or value judgement that evidence cannot settle. | "This will be the best summer the coast has had in years." |

## Rules for the Judge

1. **One claim, one verdict.** Pick exactly one of the five. Do not hedge with two.
2. **Reason first, verdict second.** The reason is a short paragraph (2 to 4 sentences) in plain
   English. Explain what the evidence says, not just the conclusion.
3. **Confidence is separate from the verdict.** `low`, `medium` or `high`. A confident
   "Unsupported" is possible when the evidence clearly contradicts the claim.
4. **Cite only admitted evidence.** `citedUrls` may contain only URLs from the EVIDENCE list the
   Bailiff gathered for that claim, copied exactly. Never invent or guess a URL. If the list is
   empty, `citedUrls` must be `[]`.
5. **Desk check is not an evidence check.** When no live search was run (signed-out visitor,
   search failed, or the visitor chose no evidence), the ruling says so, cites nothing, and
   confidence never goes above `medium`.
6. **No claim is "Supported" just because it sounds familiar.** A famous fact still needs
   evidence before it gets the top stamp.

## What the app enforces in code

- `parseVerdict` accepts only the five values, case-insensitively. Anything else is rejected and
  the model is asked once more (`chatJson` retries once on a bad shape).
- `applySourceWhitelist` keeps only sources whose URL was actually returned by Exa for that claim
  (trailing slashes and letter case normalised). A hallucinated URL such as
  `https://invented.example/...` is dropped even if the Judge cites it.
- In `desk` mode the returned source list is emptied before it reaches the Judge, any citation is
  ignored, and `"high"` confidence is clamped to `"medium"`.
- The Bailiff's search failure never blocks the ruling: the reason is shown, the card says the
  search was unavailable, and the ruling is marked as a desk check for that claim.

## Claims the Clerk does not list

Clerk Wren skips greetings, opinions, jokes, questions and filler. The Clerk lists at most six
claims per sitting, most important first, and drops duplicates and entries shorter than a real
sentence. Each claim carries a verbatim quote from the transcript (max 280 characters) and the
`[mm:ss]` mark of the line where it starts, when the record has marks.

## Reusing this rubric

Copy this file and `JUDGE_SYSTEM_PROMPT` from `src/engine/verdicts.ts` into your own project and
adapt the five verdicts to your beat (science, sports, elections, product launches). Keep the
"cite only admitted evidence" rule; it is what stops a language model from making up sources.
