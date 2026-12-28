# Pollinations app submissions (9 app quests)

Prepared 2026-12-27. **Posted 2026-12-27 15:29 UTC** as GekkeTovie on `pollinations/pollinations` after
Merlijn gave go. All nine issues carry `APP-SUBMISSION` and `APP-REVIEW`, and the pre-review bot posted
"App pre-review: ready for human review" on each one. The Question Garden README badge was added first
(commit `d1609016` on `GekkeTovie/the-question-garden`).

Status on 2026-12-28: all nine are still open with `APP-SUBMISSION` + `APP-REVIEW` and no maintainer
comment yet; they wait for `APP-APPROVED`. Four of them (#24392, #24394, #24395, #24397) also got the
Actions "one open item at a time" comment; CONTRIBUTING exempts quest work and voodoohop reviews app
submissions (#24048), so that is not a blocker. See `docs/quest-status-2026-12-28.md`.

| Quest | App | Issue | Pre-review |
| --- | --- | --- | --- |
| #23943 | Button Up | #24394 · https://github.com/pollinations/pollinations/issues/24394 | ready for human review |
| #23942 | Tape & Gavel | #24399 · https://github.com/pollinations/pollinations/issues/24399 | ready for human review |
| #23941 | The Question Garden | #24396 · https://github.com/pollinations/pollinations/issues/24396 | ready for human review |
| #23940 | The Hearth Council | #24398 · https://github.com/pollinations/pollinations/issues/24398 | ready for human review |
| #23939 | Bramble's Parlour | #24397 · https://github.com/pollinations/pollinations/issues/24397 | ready for human review |
| #23938 | The Prompt Office | #24393 · https://github.com/pollinations/pollinations/issues/24393 | ready for human review |
| #23937 | Slow Brush | #24392 · https://github.com/pollinations/pollinations/issues/24392 | ready for human review |
| #23936 | Between Two Words | #24395 · https://github.com/pollinations/pollinations/issues/24395 | ready for human review |
| #23934 | The Rarity Room | #24400 · https://github.com/pollinations/pollinations/issues/24400 | ready for human review |

Note: the API created the issues without labels (GekkeTovie has no label rights on the upstream repo);
the pre-review bot added `APP-SUBMISSION` and `APP-REVIEW` itself.

All nine were checked for real against the Pollinations app-submission form and pre-review rules
(`validate-submission.js` / `submission.js` from `pollinations/pollinations`): every prepared body parses
with all required fields, description length 152–169 characters (limit 200), a supported
`raw.githubusercontent.com` screenshot URL, valid category, platform, language and quest number.

Live check: clean Chromium context per app (1280x720, no cookies, no storage, no sign-in), 2026-12-27
15:20–15:22 UTC. Logs and timestamps: [`live/report.json`](live/report.json). Screenshots:
[`live/<app>-landing.png`](live/) (1280x720, 16:9) and `live/<app>-flow.png` (the walked flow).

| Quest | App | Live URL | Repo | Category | Description chars | Live HTTP | Signed-out flow result | Open gap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| #23943 | [Button Up](button-up.md) | https://buttonup-app.vercel.app | https://github.com/GekkeTovie/button-up | image | 164 | 200 | Two photos uploaded, jacket/Loose fit, free local trial note shown, 0 errors | Live try-on after sign-in untested; extension not tried on a shop page |
| #23942 | [Tape & Gavel](tape-and-gavel.md) | https://tape-and-gavel.vercel.app | https://github.com/GekkeTovie/tape-and-gavel | video_audio | 165 | 200 | "Open court (trial)" hit anonymous chat 401; clear "trial line is closed" banner shown | Trial could not finish (API refuses anonymous key); real court untested |
| #23941 | [The Question Garden](the-question-garden.md) | https://the-question-garden.vercel.app | https://github.com/GekkeTovie/the-question-garden | learn | 166 | 200 | Seed sown, reply accepted, Quill asked question 1; trial-closed notice after 401 | Real lesson untested; **README is missing the Made with pollinations.ai badge** |
| #23940 | [The Hearth Council](the-hearth-council.md) | https://the-hearth-council.vercel.app | https://github.com/GekkeTovie/the-hearth-council | chat | 164 | 200 | Specimen council: 4 voices + Keeper, 0 errors | Live council and TTS untested |
| #23939 | [Bramble's Parlour](brambles-parlour.md) | https://brambles-parlour.vercel.app | https://github.com/GekkeTovie/brambles-parlour | games | 152 | 200 | Line submitted signed out → clear Pollinations Pay sign-in gate, specimen cards shown, 0 errors | Live text/vision judging untested |
| #23938 | [The Prompt Office](the-prompt-office.md) | https://the-prompt-office.vercel.app | https://github.com/GekkeTovie/the-prompt-office | games | 166 | 200 | Specimen memo opened; clocked in, draft submitted → clear sign-in gate, draft kept, 0 errors | Live marking and week untested |
| #23937 | [Slow Brush](slow-brush.md) | https://slow-brush.vercel.app | https://github.com/GekkeTovie/slow-brush | image | 169 | 200 | Specimen painted to "Finished. 24 strokes in all.", canvas has real paint; Paint signed out → sign-in gate, 0 errors | Model-written script untested |
| #23936 | [Between Two Words](between-two-words.md) | https://between-two-words.vercel.app | https://github.com/GekkeTovie/between-two-words | games | 164 | 200 | Today's sheet, 3 rule cards and worked-example map shown, 0 errors | Play needs sign-in (embeddings), untested; repo desktop.jpg is a tall full page |
| #23934 | [The Rarity Room](the-rarity-room.md) | https://the-rarity-room.vercel.app | https://github.com/GekkeTovie/the-rarity-room | games | 163 | 200 | Full specimen sitting finished: 5 cards, 24-dot panel, 292/500, 1 sash, 0 errors | Live signed-in night untested |

## What is missing or broken

1. **No real signed-in run.** Pollinations Pay sign-in and live model calls were not executed from this VM
   (no account). Every app handles signed-out visitors with a labelled specimen or a clear sign-in gate.
2. **Anonymous trial lane is closed.** `gen.pollinations.ai/v1/chat/completions` answered the browser calls
   with HTTP 401 "A valid API key is required" (a plain curl from the VM returned 200). The two apps that
   offer a free trial turn (Tape & Gavel, The Question Garden) show a polite "trial closed, sign in" notice.
3. ~~**The Question Garden README lacks the `Made with pollinations.ai` badge**~~ Fixed 2026-12-27: badge added in
   commit `d1609016` on `GekkeTovie/the-question-garden` before posting (the pre-review bot confirmed it).
4. **Two repo screenshots are tall full-page images**: `tape-and-gavel/docs/screenshots/desktop.jpg`
   (1280x3240) and `between-two-words/docs/screenshots/desktop.jpg` (1280x3544). The prepared submissions use the
   fresh 1280x720 live captures instead.
5. **Button Up repo name**: `GekkeTovie/miras-fitting-room` redirects to `GekkeTovie/button-up`; the live app
   and repo say "Button Up", so the submission uses that name and URL.

## What is needed to place them

- ~~Merlijn's go to post (nothing is posted yet).~~ Done 2026-12-27 15:29 UTC: the nine issues are posted
  (see the table above) and wait for a maintainer to add `APP-APPROVED`.
- Post as **GekkeTovie**, one issue per app on `pollinations/pollinations` with label `APP-SUBMISSION`.
  This can be done through the app-submission form, or by creating the issues through the GitHub API with
  the prepared body (as KinoProof #23646 and Sikkel aan de Vaart #24048 were parsed).
- For the Screenshot field: upload `submissions/live/<app>-landing.png`, or keep the raw GitHub URL in the
  issue body. The URLs point at this public work branch and work once this commit is pushed.
- Optional: Discord username is left empty (`_No response_`), like Sikkel aan de Vaart.

No AI attribution. Commits as GekkeTovie.
