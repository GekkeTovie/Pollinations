# App submission: Between Two Words (quest #23936)

Prepared 2026-12-27. **Nothing posted yet.** Post only after Merlijn says go.

- **Title:** `[App Submission] Between Two Words`
- **Repo on `pollinations/pollinations`:** create an issue with label `APP-SUBMISSION` (template `.github/ISSUE_TEMPLATE/app-submission.yml`)
- **Quest issue:** https://github.com/pollinations/pollinations/issues/23936 (open, label `QUEST`)
- **App description length:** 164/200 characters (limit 200)

## Form fields

| Field | Value |
| --- | --- |
| App Name | Between Two Words |
| App Description | A daily word game played with embeddings: find the word between two anchors, then dig for a buried word. Pollinations embeddings score every guess; paid in credits. |
| App URL | https://between-two-words.vercel.app |
| GitHub Repository URL | https://github.com/GekkeTovie/between-two-words |
| Screenshot | `submissions/live/between-two-words-landing.png` (1280x720, 16:9) or the raw URL below |
| App Category | games |
| Platform | web |
| App Language | en |
| Discord Username | leave empty (`_No response_`) |
| Quest | #23936 |

The Screenshot field in the GitHub form is a file upload. Either upload
`submissions/live/between-two-words-landing.png` there, or put the raw URL in the issue body as
KinoProof (#23646) did. The pre-review accepts `raw.githubusercontent.com` URLs.

## Issue body (ready to use as-is)

### App Name

Between Two Words

### App Description

A daily word game played with embeddings: find the word between two anchors, then dig for a buried word. Pollinations embeddings score every guess; paid in credits.

### App URL

https://between-two-words.vercel.app

### GitHub Repository URL

https://github.com/GekkeTovie/between-two-words

### Screenshot

![Between Two Words live landing page](https://raw.githubusercontent.com/GekkeTovie/Pollinations/freebuff/a8d5c0ee74306d73dba6cb64/submissions/live/between-two-words-landing.png)

### App Category

games

### Platform

web

### App Language

en

### Discord Username

_No response_

### Quest

#23936

---

### Proof from the live app

Checked in a clean Chromium context (1280x720, no cookies, no storage, no sign-in) at **2026-12-27 15:22:25.051 UTC**.

- **Live URL:** https://between-two-words.vercel.app (HTTP 200, title "Between Two Words — a daily map game played with embeddings")
- **Flow walked without Pollinations login:** Signed-out landing rendered today's map for 2026-12-27: hero, two Sign in buttons, the sheet with 3 bridges and the sealed buried word (4 rows), 3 rule cards and the worked-example map. Page loaded HTTP 200, zero console errors, zero failed requests.
- **Console errors / failed requests:** none
- **Screenshots:** [`submissions/live/between-two-words-landing.png`](live/between-two-words-landing.png) and [`submissions/live/between-two-words-flow.png`](live/between-two-words-flow.png)
- **Public repo:** https://github.com/GekkeTovie/between-two-words (public, branch `main`, README has the Made with pollinations.ai badge)

### Still missing or untested

Playing needs Pollinations sign-in because embeddings need a key, so no bridge or buried-word guess was scored live. The repo screenshot `docs/screenshots/desktop.jpg` is a tall full-page image (1280x3544); use the 16:9 live capture below instead.

General for all nine: a real signed-in Pollinations Pay run (OAuth consent, user pays from their own balance, live model answer) was not possible here and still needs one check with Merlijn's account.
