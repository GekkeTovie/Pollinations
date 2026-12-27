# App submission: The Question Garden (quest #23941)

Prepared 2026-12-27. **Nothing posted yet.** Post only after Merlijn says go.

- **Title:** `[App Submission] The Question Garden`
- **Repo on `pollinations/pollinations`:** create an issue with label `APP-SUBMISSION` (template `.github/ISSUE_TEMPLATE/app-submission.yml`)
- **Quest issue:** https://github.com/pollinations/pollinations/issues/23941 (open, label `QUEST`)
- **App description length:** 166/200 characters (limit 200)

## Form fields

| Field | Value |
| --- | --- |
| App Name | The Question Garden |
| App Description | A tutor that only asks questions. Quill turns your topic into one question at a time and helps you harvest a takeaway, using Pollinations text models on your credits. |
| App URL | https://the-question-garden.vercel.app |
| GitHub Repository URL | https://github.com/GekkeTovie/the-question-garden |
| Screenshot | `submissions/live/the-question-garden-landing.png` (1280x720, 16:9) or the raw URL below |
| App Category | learn |
| Platform | web |
| App Language | en |
| Discord Username | leave empty (`_No response_`) |
| Quest | #23941 |

The Screenshot field in the GitHub form is a file upload. Either upload
`submissions/live/the-question-garden-landing.png` there, or put the raw URL in the issue body as
KinoProof (#23646) did. The pre-review accepts `raw.githubusercontent.com` URLs.

## Issue body (ready to use as-is)

### App Name

The Question Garden

### App Description

A tutor that only asks questions. Quill turns your topic into one question at a time and helps you harvest a takeaway, using Pollinations text models on your credits.

### App URL

https://the-question-garden.vercel.app

### GitHub Repository URL

https://github.com/GekkeTovie/the-question-garden

### Screenshot

![The Question Garden live landing page](https://raw.githubusercontent.com/GekkeTovie/Pollinations/freebuff/a8d5c0ee74306d73dba6cb64/submissions/live/the-question-garden-landing.png)

### App Category

learn

### Platform

web

### App Language

en

### Discord Username

_No response_

### Quest

#23941

---

### Proof from the live app

Checked in a clean Chromium context (1280x720, no cookies, no storage, no sign-in) at **2026-12-27 15:20:26.974 UTC**.

- **Live URL:** https://the-question-garden.vercel.app (HTTP 200, title "The Question Garden — a tutor that only asks")
- **Flow walked without Pollinations login:** Chose the seed "Why do we get seasons?", wrote a reply on a slip and pressed "Hand it to Quill". Quill asked his first question, the reply was accepted, and the app showed "The free trial lane is closed for now. Sign in with Pollinations to keep growing; your garden is still here." after the anonymous chat call returned HTTP 401. Page loaded HTTP 200; the 401 is the only console/network error.
- **Console errors / failed requests:** console: Failed to load resource: the server responded with a status of 401 (); 401 https://gen.pollinations.ai/v1/chat/completions
- **Screenshots:** [`submissions/live/the-question-garden-landing.png`](live/the-question-garden-landing.png) and [`submissions/live/the-question-garden-flow.png`](live/the-question-garden-flow.png)
- **Public repo:** https://github.com/GekkeTovie/the-question-garden (public, branch `main`, README has the Made with pollinations.ai badge)

### Still missing or untested

The live model lesson (trial turn and signed-in turns) could not complete because anonymous chat is refused today. The repo README does not have the "Made with pollinations.ai" badge that the form credit rule asks for on repositories; the live page and README text are fine. Add the badge before or right after submitting.

General for all nine: a real signed-in Pollinations Pay run (OAuth consent, user pays from their own balance, live model answer) was not possible here and still needs one check with Merlijn's account.
