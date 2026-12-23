# Quest #23271 — Site header: put the visible counts inside the Discord and GitHub accessible names

- Branch: `quest/23271-header-badge-labels` (commit `c6d7f97`) off `GekkeTovie/pollinations-fixes` `main` (`0cfe19b`).
- Scope: `pollinations.ai` (homepage site header, shown on `/`, `/apps`, `/community`, `/play`).
- Status: implemented, tested and verified locally. Nothing pushed, no PR opened.

## The problem

The site header shows two live community badges at desktop widths (and the same counts again in
the mobile drawer):

| Badge | Visible text (what the eye reads) | Accessible name before |
| --- | --- | --- |
| Discord pill | `1.1K online` | `Join the Discord (1,158 users online now)` |
| GitHub pill | `5.3K` | `Star us on GitHub (5,395 stars)` |
| Drawer Discord link | `Discord` + `1.1K online` | `Discord: 1,158 users online now` |

The accessible names used the full numbers (`1,158`, `5,395`) while the visible text is the compact
`formatCount` form (`1.1K`, `5.3K`). That breaks WCAG 2.5.3 **Label in Name**: a speech-input user who
reads "join the Discord 1.1K online" cannot activate the link, because the words they see are not in
its accessible name. It also shows up as the only axe-core violation on the homepage and `/apps`:

```
== https://pollinations.ai/ 1440x900 light | violations: 1
- [serious] label-content-name-mismatch: Elements must have their visible text as part of their accessible name (2 nodes)
     .pl-1 > .polli\:bg-social-discord... | Text inside the element is not included in the accessible name
     .polli\:border-social-github-border  | Text inside the element is not included in the accessible name
```

With the mobile drawer open at 390 px, the same rule flags the drawer's Discord link.

## Why this is a focused change no open PR covers

- All 22 open PRs for #23271 (including our own #23649–#23651) were checked by their diffs. None touches
  `pollinations.ai/src/ui/site/SiteHeader.tsx`. #23771 touches `SiteFooter.tsx` (footer link targets),
  #23926 touches `ui/apps/cards.tsx` (app-row marks), #23867 touches `routes/community.tsx`. The site
  header social badges are untouched.
- It is one theme in one file: make the social badge names match their visible labels. No visual change,
  no new component, no `packages/ui` change, so no version bump is needed.
- Keyboard use and contrast are unchanged: the only markup change is the label text and one literal space
  between the drawer label and its count chip so the visible text is not glued together
  (`Discord1.1K online` → `Discord 1.1K online`).

## What changed

`pollinations.ai/src/ui/site/SiteHeader.tsx`

- New exported pure builders (used by the badges and by the unit tests):
  - `githubStarsLabel(stars)` → `Star us on GitHub: <compact> stars` (e.g. `Star us on GitHub: 5.3K stars`)
  - `discordOnlineLabel(online)` → `Join the Discord: <compact> online now`
  - `discordDrawerLabel(online)` → `Discord: <compact> online now` (or `Discord` when unknown)
- The visible count now comes first, outside parentheses. (Note: axe-core 4.14 strips parentheticals
  from accessible names before checking the label, so `(5.3K stars)` still failed; `: 5.3K stars`
  passes.) The `title` tooltip keeps the exact total (`5,395 stars`, `1,158 users online now`).
- Drawer: the Discord link uses `discordDrawerLabel`; a literal space between the label span and the
  count chip keeps the visible text word-separated in the accessibility tree.

`pollinations.ai/src/ui/site/SiteHeader.test.tsx`

- Mocked community hooks can now supply counts; added `renderToStaticMarkup` checks of the real header
  markup and unit tests for the three label builders (compact counts 5.3K / 1.1K, short counts
  850 / 999, unknown count `null`).

## Before / after evidence

Accessible name vs visible text (live before → branch after):

```text
BEFORE (live https://pollinations.ai)
Join the Discord (1,158 users online now)   | visible: 1.1K online
Star us on GitHub (5,395 stars)             | visible: 5.3K
Discord: 1,158 users online now             | visible: Discord1.1K online

AFTER (local branch build)
Join the Discord: 1.1K online now           | visible: 1.1K online
Star us on GitHub: 5.3K stars               | visible: 5.3K
Discord: 1.1K online now                    | visible: Discord 1.1K online
```

axe-core 4.14.1 (`label-content-name-mismatch`, desktop 1440×900 and phone 390×844, light + dark):

| Page / state | Live before | Branch after |
| --- | --- | --- |
| Home, 1440×900 light | 1 violation, 2 nodes (Discord + GitHub pills) | 0 |
| Home, 1440×900 dark | 1 violation, 2 nodes | 0 |
| Home, 390×844 light | 0 | 0 |
| Home, 390×844 dark | 0 | 0 |
| Home, 390×844 light, drawer open | 1 violation, 1 node (drawer Discord link) | 0 |
| `/apps`, 1440×900 light | 1 violation, 2 nodes (header) | 0 |

Full axe output is in `evidence/axe-before-live.txt` and `evidence/axe-after-local.txt`; the hover/title
and accessibility-tree values are in `evidence/header-probe-*.json` and
`evidence/drawer-open-before-after.txt`.

Screenshots (`screenshots/`, JPEG): `before-home-{desktop,phone}-{light,dark}.jpg` from the live site,
`after-home-{desktop,phone}-{light,dark}.jpg` from the branch build, plus
`before-phone-drawer-open.jpg` / `after-phone-drawer-open.jpg`. The design is intentionally unchanged;
the only difference is in the accessibility tree, which the screenshots cannot show and the JSON/axe
evidence above does.

## Checks run

| Check | Command | Result |
| --- | --- | --- |
| Unit tests (changed file) | `npx vitest run src/ui/site/SiteHeader.test.tsx` in `pollinations.ai` | 5/5 pass |
| Unit tests (package) | `npx vitest run` in `pollinations.ai` | 24 files, 284/284 pass |
| Typecheck | `npx tsc --noEmit` in `pollinations.ai` (after `npm run build:ui`) | exit 0 |
| UI build | `npm run build:ui` in `pollinations.ai` | exit 0 |
| Biome | `npx @biomejs/biome@2.5.15 check` on the two files | clean, no fixes |
| Browser | Playwright Chromium on the local `vite` dev build, 1440×900 + 390×844, light + dark | 0 axe `label-content-name-mismatch` violations; no horizontal overflow change |

Logs are in `evidence/tsc-after.txt`, `evidence/vitest-after.txt`, `evidence/buildui.log`.

Notes on the local run:

- Getting the site test environment up on a bare clone needed the workspace install steps:
  `npm ci` in `pollinations.ai`, `npm ci` in `packages/sdk`, then `npm run build:ui`
  (`packages/ui` gets its peer/deps from the site's `node_modules` in this environment).
- The local dev server logs two 403s from `api.europe-west2.gcp.tinybird.co` (`app_directory_public`,
  `app_top_weekly`). They are Tinybird rejecting the localhost origin and happen on untouched pages too;
  they are not related to this change.

## Upstream drift

Upstream `main` (2026-12-23) has unrelated changes in `SiteHeader.tsx` (touch-target classes on the
drawer social icon links, `aria-label` on the two `<nav>` elements, taller drawer links). None of them
touch `GitHubStarsButton`, `DiscordLiveButton`, `MenuUtilities`' aria-label prop, or the label builder
insertion point, so the patch should rebase cleanly onto upstream `main`. `SiteHeader.test.tsx` is
identical on upstream `main`.

## Not verified / left open

- Not tested on a deployed Cloudflare preview (only the local Vite build); no push or PR was made.
- The visual output is unchanged by design, so there is no visible before/after difference to review.
- Pre-existing, out-of-scope label mismatches remain on `/community` (vote card link) and `/play`
  (model button, typical-run info button) — same rule, different components; this PR does not touch
  them.
