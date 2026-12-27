# App submission: Button Up (quest #23943)

Prepared 2026-12-27. **Nothing posted yet.** Post only after Merlijn says go.

- **Title:** `[App Submission] Button Up`
- **Repo on `pollinations/pollinations`:** create an issue with label `APP-SUBMISSION` (template `.github/ISSUE_TEMPLATE/app-submission.yml`)
- **Quest issue:** https://github.com/pollinations/pollinations/issues/23943 (open, label `QUEST`)
- **App description length:** 164/200 characters (limit 200)

## Form fields

| Field | Value |
| --- | --- |
| App Name | Button Up |
| App Description | Try clothes on your own photo: Pollinations edits a product photo and your selfie, then writes an honest fit note. Sign in with Pollinations Pay; uses your credits. |
| App URL | https://buttonup-app.vercel.app |
| GitHub Repository URL | https://github.com/GekkeTovie/button-up |
| Screenshot | `submissions/live/button-up-landing.png` (1280x720, 16:9) or the raw URL below |
| App Category | image |
| Platform | web |
| App Language | en |
| Discord Username | leave empty (`_No response_`) |
| Quest | #23943 |

The Screenshot field in the GitHub form is a file upload. Either upload
`submissions/live/button-up-landing.png` there, or put the raw URL in the issue body as
KinoProof (#23646) did. The pre-review accepts `raw.githubusercontent.com` URLs.

## Issue body (ready to use as-is)

### App Name

Button Up

### App Description

Try clothes on your own photo: Pollinations edits a product photo and your selfie, then writes an honest fit note. Sign in with Pollinations Pay; uses your credits.

### App URL

https://buttonup-app.vercel.app

### GitHub Repository URL

https://github.com/GekkeTovie/button-up

### Screenshot

![Button Up live landing page](https://raw.githubusercontent.com/GekkeTovie/Pollinations/freebuff/a8d5c0ee74306d73dba6cb64/submissions/live/button-up-landing.png)

### App Category

image

### Platform

web

### App Language

en

### Discord Username

_No response_

### Quest

#23943

---

### Proof from the live app

Checked in a clean Chromium context (1280x720, no cookies, no storage, no sign-in) at **2026-12-27 15:20:22.052 UTC**.

- **Live URL:** https://buttonup-app.vercel.app (HTTP 200, title "Button Up — try it on before you buy")
- **Flow walked without Pollinations login:** Uploaded a product photo and a selfie (96x96 test PNGs), picked the jacket and the Loose fit, wrote a note and pressed the free trial button. The local shop-counter note appeared ("TRIAL NOTE", jacket / loose fit, fit score and tip promised only after sign-in). No sign-in needed for this note; zero console errors.
- **Console errors / failed requests:** none
- **Screenshots:** [`submissions/live/button-up-landing.png`](live/button-up-landing.png) and [`submissions/live/button-up-flow.png`](live/button-up-flow.png)
- **Public repo:** https://github.com/GekkeTovie/button-up (public, branch `main`, README has the Made with pollinations.ai badge)

### Still missing or untested

Live image edit (`/v1/images/edits`, `microsoft/mai-image-2.7-flash`) and verdict after Pollinations sign-in were not run (no account here). The Chrome extension was not loaded on a real shopping page. Note: the GitHub repo was renamed from `miras-fitting-room` to `button-up` (old URL redirects).

General for all nine: a real signed-in Pollinations Pay run (OAuth consent, user pays from their own balance, live model answer) was not possible here and still needs one check with Merlijn's account.
