# App submission: The Rarity Room (quest #23934)

Prepared 2026-12-27. **Nothing posted yet.** Post only after Merlijn says go.

- **Title:** `[App Submission] The Rarity Room`
- **Repo on `pollinations/pollinations`:** create an issue with label `APP-SUBMISSION` (template `.github/ISSUE_TEMPLATE/app-submission.yml`)
- **Quest issue:** https://github.com/pollinations/pollinations/issues/23934 (open, label `QUEST`)
- **App description length:** 163/200 characters (limit 200)

## Form fields

| Field | Value |
| --- | --- |
| App Name | The Rarity Room |
| App Description | A midnight trivia game where the most ordinary right answer scores least. Pollinations text models check answers and simulate the 24-person panel; paid in credits. |
| App URL | https://the-rarity-room.vercel.app |
| GitHub Repository URL | https://github.com/GekkeTovie/the-rarity-room |
| Screenshot | `submissions/live/the-rarity-room-landing.png` (1280x720, 16:9) or the raw URL below |
| App Category | games |
| Platform | web |
| App Language | en |
| Discord Username | leave empty (`_No response_`) |
| Quest | #23934 |

The Screenshot field in the GitHub form is a file upload. Either upload
`submissions/live/the-rarity-room-landing.png` there, or put the raw URL in the issue body as
KinoProof (#23646) did. The pre-review accepts `raw.githubusercontent.com` URLs.

## Issue body (ready to use as-is)

### App Name

The Rarity Room

### App Description

A midnight trivia game where the most ordinary right answer scores least. Pollinations text models check answers and simulate the 24-person panel; paid in credits.

### App URL

https://the-rarity-room.vercel.app

### GitHub Repository URL

https://github.com/GekkeTovie/the-rarity-room

### Screenshot

![The Rarity Room live landing page](https://raw.githubusercontent.com/GekkeTovie/Pollinations/freebuff/a8d5c0ee74306d73dba6cb64/submissions/live/the-rarity-room-landing.png)

### App Category

games

### Platform

web

### App Language

en

### Discord Username

_No response_

### Quest

#23934

---

### Proof from the live app

Checked in a clean Chromium context (1280x720, no cookies, no storage, no sign-in) at **2026-12-27 15:22:27.150 UTC**.

- **Live URL:** https://the-rarity-room.vercel.app (HTTP 200, title "The Rarity Room")
- **Flow walked without Pollinations login:** Pressed "See the specimen sitting" and finished the whole specimen sitting with zero sign-in: five cards, "See how the panel voted" showed the 24-dot panel and verdicts (+100, +83, +67, +42, 0) and the final specimen ledger read 292/500 with 1 sash, marked as hand-written. Page loaded HTTP 200, zero console errors, zero failed requests.
- **Console errors / failed requests:** none
- **Screenshots:** [`submissions/live/the-rarity-room-landing.png`](live/the-rarity-room-landing.png) and [`submissions/live/the-rarity-room-flow.png`](live/the-rarity-room-flow.png)
- **Public repo:** https://github.com/GekkeTovie/the-rarity-room (public, branch `main`, README has the Made with pollinations.ai badge)

### Still missing or untested

A real signed-in night (answer validity check and model-generated 24-answer panel) was not run without an account.

General for all nine: a real signed-in Pollinations Pay run (OAuth consent, user pays from their own balance, live model answer) was not possible here and still needs one check with Merlijn's account.
