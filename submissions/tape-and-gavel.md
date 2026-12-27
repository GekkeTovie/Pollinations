# App submission: Tape & Gavel (quest #23942)

Prepared 2026-12-27. **Nothing posted yet.** Post only after Merlijn says go.

- **Title:** `[App Submission] Tape & Gavel`
- **Repo on `pollinations/pollinations`:** create an issue with label `APP-SUBMISSION` (template `.github/ISSUE_TEMPLATE/app-submission.yml`)
- **Quest issue:** https://github.com/pollinations/pollinations/issues/23942 (open, label `QUEST`)
- **App description length:** 165/200 characters (limit 200)

## Form fields

| Field | Value |
| --- | --- |
| App Name | Tape & Gavel |
| App Description | Paste or upload a clip and watch each factual claim stand trial. Pollinations transcribes, searches evidence and rules Supported or Disputed, paid from your credits. |
| App URL | https://tape-and-gavel.vercel.app |
| GitHub Repository URL | https://github.com/GekkeTovie/tape-and-gavel |
| Screenshot | `submissions/live/tape-and-gavel-landing.png` (1280x720, 16:9) or the raw URL below |
| App Category | video_audio |
| Platform | web |
| App Language | en |
| Discord Username | leave empty (`_No response_`) |
| Quest | #23942 |

The Screenshot field in the GitHub form is a file upload. Either upload
`submissions/live/tape-and-gavel-landing.png` there, or put the raw URL in the issue body as
KinoProof (#23646) did. The pre-review accepts `raw.githubusercontent.com` URLs.

## Issue body (ready to use as-is)

### App Name

Tape & Gavel

### App Description

Paste or upload a clip and watch each factual claim stand trial. Pollinations transcribes, searches evidence and rules Supported or Disputed, paid from your credits.

### App URL

https://tape-and-gavel.vercel.app

### GitHub Repository URL

https://github.com/GekkeTovie/tape-and-gavel

### Screenshot

![Tape & Gavel live landing page](https://raw.githubusercontent.com/GekkeTovie/Pollinations/freebuff/a8d5c0ee74306d73dba6cb64/submissions/live/tape-and-gavel-landing.png)

### App Category

video_audio

### Platform

web

### App Language

en

### Discord Username

_No response_

### Quest

#23942

---

### Proof from the live app

Checked in a clean Chromium context (1280x720, no cookies, no storage, no sign-in) at **2026-12-27 15:20:24.497 UTC**.

- **Live URL:** https://tape-and-gavel.vercel.app (HTTP 200, title "Tape & Gavel — every clip stands trial")
- **Flow walked without Pollinations login:** Pressed "Open court (trial)" with the built-in Lighthouse specimen. The app sent an anonymous request to `gen.pollinations.ai/v1/chat/completions`, got HTTP 401 ("A valid API key is required"), and showed the banner "The trial line is closed right now. Sign in with Pollinations to open court with live evidence; your transcript is kept." That 401 is the only console/network error; the page itself loaded HTTP 200 with zero page errors.
- **Console errors / failed requests:** console: Failed to load resource: the server responded with a status of 401 (); 401 https://gen.pollinations.ai/v1/chat/completions
- **Screenshots:** [`submissions/live/tape-and-gavel-landing.png`](live/tape-and-gavel-landing.png) and [`submissions/live/tape-and-gavel-flow.png`](live/tape-and-gavel-flow.png)
- **Public repo:** https://github.com/GekkeTovie/tape-and-gavel (public, branch `main`, README has the Made with pollinations.ai badge)

### Still missing or untested

The signed-out trial run could not finish because anonymous chat is refused by the API today, so the real claim extraction, Exa search, verdicts and transcription were not seen live. The repo screenshot `docs/screenshots/desktop.jpg` is a tall full-page image (1280x3240); use the 16:9 live capture below instead.

General for all nine: a real signed-in Pollinations Pay run (OAuth consent, user pays from their own balance, live model answer) was not possible here and still needs one check with Merlijn's account.
