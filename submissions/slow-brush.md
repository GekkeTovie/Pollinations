# App submission: Slow Brush (quest #23937)

Prepared 2026-12-27. **Nothing posted yet.** Post only after Merlijn says go.

- **Title:** `[App Submission] Slow Brush`
- **Repo on `pollinations/pollinations`:** create an issue with label `APP-SUBMISSION` (template `.github/ISSUE_TEMPLATE/app-submission.yml`)
- **Quest issue:** https://github.com/pollinations/pollinations/issues/23937 (open, label `QUEST`)
- **App description length:** 169/200 characters (limit 200)

## Form fields

| Field | Value |
| --- | --- |
| App Name | Slow Brush |
| App Description | Watch an AI paint stroke by stroke. A Pollinations text model writes a drawing script and the canvas renders each brushstroke; sign in and pay with Pollinations credits. |
| App URL | https://slow-brush.vercel.app |
| GitHub Repository URL | https://github.com/GekkeTovie/slow-brush |
| Screenshot | `submissions/live/slow-brush-landing.png` (1280x720, 16:9) or the raw URL below |
| App Category | image |
| Platform | web |
| App Language | en |
| Discord Username | leave empty (`_No response_`) |
| Quest | #23937 |

The Screenshot field in the GitHub form is a file upload. Either upload
`submissions/live/slow-brush-landing.png` there, or put the raw URL in the issue body as
KinoProof (#23646) did. The pre-review accepts `raw.githubusercontent.com` URLs.

## Issue body (ready to use as-is)

### App Name

Slow Brush

### App Description

Watch an AI paint stroke by stroke. A Pollinations text model writes a drawing script and the canvas renders each brushstroke; sign in and pay with Pollinations credits.

### App URL

https://slow-brush.vercel.app

### GitHub Repository URL

https://github.com/GekkeTovie/slow-brush

### Screenshot

![Slow Brush live landing page](https://raw.githubusercontent.com/GekkeTovie/Pollinations/freebuff/a8d5c0ee74306d73dba6cb64/submissions/live/slow-brush-landing.png)

### App Category

image

### Platform

web

### App Language

en

### Discord Username

_No response_

### Quest

#23937

---

### Proof from the live app

Checked in a clean Chromium context (1280x720, no cookies, no storage, no sign-in) at **2026-12-27 15:22:08.356 UTC**.

- **Live URL:** https://slow-brush.vercel.app (HTTP 200, title "Slow Brush — the attic studio that paints stroke by stroke")
- **Flow walked without Pollinations login:** The Vera Vellum specimen started painting on its own; switched to 4x and it finished: "Finished. 24 strokes in all." The 1024x1024 canvas holds real paint (70 colour buckets, 10,486 non-blank samples) and the stroke panel lists the script by kind. Typing a prompt and pressing Paint signed out opened the Pollinations Pay sign-in gate. Page loaded HTTP 200, zero console errors, zero failed requests.
- **Console errors / failed requests:** none
- **Screenshots:** [`submissions/live/slow-brush-landing.png`](live/slow-brush-landing.png) and [`submissions/live/slow-brush-flow.png`](live/slow-brush-flow.png)
- **Public repo:** https://github.com/GekkeTovie/slow-brush (public, branch `main`, README has the Made with pollinations.ai badge)

### Still missing or untested

A model-written drawing script from a live signed-in prompt was not run without an account.

General for all nine: a real signed-in Pollinations Pay run (OAuth consent, user pays from their own balance, live model answer) was not possible here and still needs one check with Merlijn's account.
