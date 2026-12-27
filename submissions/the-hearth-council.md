# App submission: The Hearth Council (quest #23940)

Prepared 2026-12-27. **Nothing posted yet.** Post only after Merlijn says go.

- **Title:** `[App Submission] The Hearth Council`
- **Repo on `pollinations/pollinations`:** create an issue with label `APP-SUBMISSION` (template `.github/ISSUE_TEMPLATE/app-submission.yml`)
- **Quest issue:** https://github.com/pollinations/pollinations/issues/23940 (open, label `QUEST`)
- **App description length:** 164/200 characters (limit 200)

## Form fields

| Field | Value |
| --- | --- |
| App Name | The Hearth Council |
| App Description | Ask one real-life question and six different voices answer by the fire. Pollinations runs each persona and optional speech, paid from your own Pollinations credits. |
| App URL | https://the-hearth-council.vercel.app |
| GitHub Repository URL | https://github.com/GekkeTovie/the-hearth-council |
| Screenshot | `submissions/live/the-hearth-council-landing.png` (1280x720, 16:9) or the raw URL below |
| App Category | chat |
| Platform | web |
| App Language | en |
| Discord Username | leave empty (`_No response_`) |
| Quest | #23940 |

The Screenshot field in the GitHub form is a file upload. Either upload
`submissions/live/the-hearth-council-landing.png` there, or put the raw URL in the issue body as
KinoProof (#23646) did. The pre-review accepts `raw.githubusercontent.com` URLs.

## Issue body (ready to use as-is)

### App Name

The Hearth Council

### App Description

Ask one real-life question and six different voices answer by the fire. Pollinations runs each persona and optional speech, paid from your own Pollinations credits.

### App URL

https://the-hearth-council.vercel.app

### GitHub Repository URL

https://github.com/GekkeTovie/the-hearth-council

### Screenshot

![The Hearth Council live landing page](https://raw.githubusercontent.com/GekkeTovie/Pollinations/freebuff/a8d5c0ee74306d73dba6cb64/submissions/live/the-hearth-council-landing.png)

### App Category

chat

### Platform

web

### App Language

en

### Discord Username

_No response_

### Quest

#23940

---

### Proof from the live app

Checked in a clean Chromium context (1280x720, no cookies, no storage, no sign-in) at **2026-12-27 15:20:30.040 UTC**.

- **Live URL:** https://the-hearth-council.vercel.app (HTTP 200, title "The Hearth Council")
- **Flow walked without Pollinations login:** Pressed "Read a specimen council" signed out. Four voice cards (Ilse, Brother Ansel, Nia, Rook) plus the Keeper rendered in full, marked as a hand-written specimen with zero model calls. Page loaded HTTP 200 with zero console errors and zero failed requests.
- **Console errors / failed requests:** none
- **Screenshots:** [`submissions/live/the-hearth-council-landing.png`](live/the-hearth-council-landing.png) and [`submissions/live/the-hearth-council-flow.png`](live/the-hearth-council-flow.png)
- **Public repo:** https://github.com/GekkeTovie/the-hearth-council (public, branch `main`, README has the Made with pollinations.ai badge)

### Still missing or untested

A live signed-in council (chat per voice + Keeper) and "Hear the table" audio (`openai/tts-1`) were not run without an account.

General for all nine: a real signed-in Pollinations Pay run (OAuth consent, user pays from their own balance, live model answer) was not possible here and still needs one check with Merlijn's account.
