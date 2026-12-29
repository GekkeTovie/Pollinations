/**
 * Teach Zib — browser smoke test.
 *
 * Run from the app folder:  npm run build && npm run e2e
 * Needs Playwright + Chromium. In this workspace they live in /tmp/pw, and the cloud VM needs:
 *   FONTCONFIG_FILE=/tmp/fonts.conf \
 *   LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
 *   node e2e/smoke.mjs
 *
 * What it proves:
 *  1. Signed-out desktop: hero and sample lesson; setup validation; a starter idea; the two free trial
 *     replies (stubbed chat endpoint, no key); Zib's personal-detail question is replaced by the guard; the
 *     third reply opens the sign-in gate (trial reason); the OAuth URL uses code + PKCE S256, scope
 *     profile usage, models=text, budget 3, expiry 7; the draft survives a reload; zero console errors.
 *  2. A first-try lesson with a skipped question: Zib tries straight away, "Nailed it" opens the lesson card
 *     with the first-try stamp; zero console errors.
 *  3. Signed-in (stubbed chat endpoint): requests carry the tab token as Bearer, JSON mode, the free
 *     Quest-credit model and the child-safety prompt; the full loop runs teach → two questions → try →
 *     "Nearly" + tip → second try with the tip → lesson card → copy → new lesson; storage stays clean
 *     (token in sessionStorage only, lesson draft in sessionStorage only); zero console errors.
 *  4. Honest 401: when the trial line answers 401, the gate opens with the "session / trial" copy.
 *  5. Mobile 390×844 (signed in): the whole loop fits without horizontal overflow, every button is at
 *     least 32px high, and the sample modal opens and closes.
 *  6. Anonymous probe: a fresh keyless chat call from Node today is recorded (expected 401).
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const requirePlaywright = createRequire('/tmp/pw/package.json');
const { chromium } = requirePlaywright('playwright');

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SHOTS = resolve(ROOT, 'docs/screenshots');
mkdirSync(SHOTS, { recursive: true });

const PORT = Number(process.env.PORT ?? 4195);
const BASE = `http://127.0.0.1:${PORT}/`;
const TEST_TOKEN = 'sk_test_e2e_token_not_a_real_key';
const MODEL = 'openai/gpt-5.4-nano';
const FALLBACK_QUESTION = 'Can you give me one small example or a tip that makes it easier?';
const BOWLINE_NOTES =
  'A bowline makes a fixed loop that will not slip. Make a small loop, bring the working end up through it, around the standing part, and back down.';
const FISH_NOTES =
  'Each player gets five cards. On your turn ask one player for a rank you already hold. If they have it they hand it over; if not they say Go Fish and you draw one card.';
const report = { checks: [], errors: [], screenshots: [], probe: null };
let failures = 0;

function check(condition, message) {
  if (!condition) {
    failures += 1;
    report.errors.push(message);
    console.error(`  FAIL  ${message}`);
    return false;
  }
  report.checks.push(message);
  console.log(`  ok    ${message}`);
  return true;
}

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function waitForServer(url, tries = 80) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not answer at ${url}`);
}

async function shot(page, name, fullPage = false) {
  let quality = 72;
  let bytes = 0;
  for (;;) {
    const path = resolve(SHOTS, name);
    await page.screenshot({ path, type: 'jpeg', quality, fullPage });
    bytes = statSync(path).size;
    if (bytes <= 250_000 || quality <= 35) break;
    quality -= 8;
  }
  report.screenshots.push({ name, bytes, quality });
  assert(bytes < 300_000, `${name} is too large (${bytes} bytes)`);
  return bytes;
}

function attachErrors(page, label) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`[${label}] console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`[${label}] pageerror: ${err.message}`));
  return errors;
}

function chatEnvelope(content) {
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      model: MODEL,
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: 180, completion_tokens: 42 },
    }),
  };
}

async function text(page, testid) {
  return (await page.locator(`[data-testid="${testid}"]`).first().innerText()).trim();
}

async function attr(page, testid, name) {
  return page.locator(`[data-testid="${testid}"]`).first().getAttribute(name);
}

/** Routes /v1/chat/completions to a scripted JSON reply and records every call. */
async function stubChat(context, calls, script) {
  await context.route('**/gen.pollinations.ai/**', async (route) => {
    const request = route.request();
    if (!request.url().includes('/v1/chat/completions')) {
      await route.abort();
      return;
    }
    let body = {};
    try {
      body = JSON.parse(request.postData() ?? '{}');
    } catch {
      body = {};
    }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const system = String(messages[0]?.content ?? '');
    const user = String(messages.at(-1)?.content ?? '');
    const isTry = /Now you TRY/.test(system);
    const attemptMatch = /Write attempt (\d) of 2/.exec(user);
    const questionMatch = /Ask question (\d) of 2/.exec(user);
    const call = {
      isTry,
      attempt: attemptMatch ? Number(attemptMatch[1]) : null,
      question: questionMatch ? Number(questionMatch[1]) : null,
      model: body.model,
      json: body.response_format?.type ?? null,
      maxTokens: body.max_tokens,
      temperature: body.temperature,
      reasoning: body.reasoning_effort ?? null,
      auth: request.headers().authorization ?? null,
      system,
      user,
      messageCount: messages.length,
    };
    calls.push(call);
    await new Promise((r) => setTimeout(r, 70));
    let payload;
    if (isTry) payload = call.attempt === 2 ? script.attempt2 : script.attempt1;
    else payload = call.question === 2 ? script.question2 : script.question1;
    await route.fulfill(chatEnvelope(JSON.stringify(payload)));
  });
}

async function signInContext(browser, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, ...extra });
  await context.addInitScript((token) => {
    try {
      if (!sessionStorage.getItem('app_auth_v1')) {
        sessionStorage.setItem(
          'app_auth_v1',
          JSON.stringify({ token, expiresAt: Date.now() + 2 * 60 * 60 * 1000, user: { name: 'Test Learner', username: 'testlearner' } }),
        );
      }
    } catch {
      // ignore
    }
  }, TEST_TOKEN);
  return context;
}

const SCRIPT_FISH = {
  question1: { reaction: 'A game with fish? I am listening very hard.', question: 'How many cards does each player start with?' },
  question2: { reaction: 'Ooh, hidden cards. One more thing please.', question: 'What do you say when you already hold the card you asked for?' },
  attempt1: {
    attempt: 'I will ask every player, one at a time, for a card I already hold, and say "Go Fish" when the answer is no.',
    remember: 'Ask for cards you already hold.',
  },
  attempt2: {
    attempt:
      'Each player starts with five cards. On my turn I ask one player for a rank I already hold. If they have it, they hand it over; if not, they say "Go Fish" and I draw one card from the pile.',
    remember: 'Ask for a rank you hold; if not, draw one.',
  },
};

const SCRIPT_GUARD = {
  question1: { reaction: 'Ooh, a loop that holds itself! I have four hands and no idea.', question: 'What is your real name and how old are you?' },
  question2: { reaction: 'I think I almost see it.', question: 'Where does the working end go after the small loop?' },
  attempt1: SCRIPT_FISH.attempt1,
  attempt2: SCRIPT_FISH.attempt2,
};

const SCRIPT_READY = {
  question1: { reaction: 'That makes total sense! I want to try now.', question: null },
  question2: { reaction: 'That makes total sense! I want to try now.', question: null },
  attempt1: SCRIPT_FISH.attempt1,
  attempt2: SCRIPT_FISH.attempt2,
};

const SAMPLE_TIP = 'You forgot the five cards in your hand. Say how many cards each player starts with.';

async function openSampleAndClose(page) {
  await page.click('[data-testid="open-sample"]');
  await page.waitForSelector('[data-testid="sample-lesson"]');
  const sample = await page.locator('[data-testid="sample-lesson"]').innerText();
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="sample-lesson"]', { state: 'detached' });
  return sample;
}

async function main() {
  const server = spawn(resolve(ROOT, 'node_modules/.bin/vite'), ['preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => (serverLog += d.toString()));
  server.stderr.on('data', (d) => (serverLog += d.toString()));

  const browser = await chromium.launch({
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });

  try {
    await waitForServer(BASE);

    // ---------------------------------------------------------------- 1. signed-out desktop, trial + gate
    console.log('\n1. Signed-out desktop (1280x900) — sample, setup, two trial replies, guard and gate');
    const guestContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await guestContext.route('https://enter.pollinations.ai/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body><h1>Pollinations authorize (stub)</h1></body></html>' }),
    );
    const guestCalls = [];
    await stubChat(guestContext, guestCalls, SCRIPT_GUARD);
    const guest = await guestContext.newPage();
    const guestErrors = attachErrors(guest, 'desktop guest');
    await guest.goto(BASE, { waitUntil: 'domcontentloaded' });
    await guest.waitForSelector('[data-testid="setup-station"]');
    await guest.evaluate(() => (document.fonts ? document.fonts.ready : null)).catch(() => {});

    const headline = await guest.locator('h1').innerText();
    check(/Teach Zib one thing/i.test(headline), 'headline introduces teaching Zib one thing');
    check((await attr(guest, 'hero-start', 'href')) === '#lesson-desk', 'hero button points to the lesson desk');
    check((await guest.locator('[data-testid^="idea-"]').count()) === 6, 'six starter ideas are offered');
    check((await guest.locator('[data-testid^="kind-"]').count()) === 4, 'four lesson kinds are offered');
    check((await text(guest, 'trial-chip')).includes('Trial mode: 2 of 2 free replies left'), 'setup shows two free trial replies for guests');
    await guest.evaluate(() => window.scrollTo(0, 0));
    await guest.waitForTimeout(150);
    await shot(guest, 'desktop.jpg');

    // sample lesson (no calls)
    await guest.click('[data-testid="open-sample"]');
    await guest.waitForSelector('[data-testid="sample-lesson"]');
    check(
      await guest.evaluate(() => document.activeElement?.closest('[data-testid="sample-lesson"]') !== null && document.activeElement?.classList.contains('modal-close')),
      'opening the sample lesson moves focus into the dialog',
    );
    const sampleText = await guest.locator('[data-testid="sample-lesson"]').innerText();
    check(/Second try, with your tip/i.test(sampleText) && !/Nailed it on the second try/i.test(sampleText), 'sample lesson stamp names the tip, not a second Nailed it');
    check(/A sample lesson:/i.test(sampleText) && /bowline/i.test(sampleText), 'sample lesson modal opens with the pre-written bowline lesson');
    check(/Zib asks two curious questions/i.test(sampleText) && /Zib tries again with your tip/i.test(sampleText), 'sample lesson shows questions, tip and second try');
    check(guestCalls.length === 0, 'opening the sample lesson makes no model call');
    await shot(guest, 'desktop-sample.jpg');
    await guest.click('[data-testid="sample-close"]');
    await guest.waitForSelector('[data-testid="sample-lesson"]', { state: 'detached' });
    const sampleFocusBack = await guest.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
    check(sampleFocusBack === 'open-sample', `closing the sample lesson returns focus to its button (${sampleFocusBack})`);

    // setup validation
    await guest.click('[data-testid="start-lesson"]');
    await guest.waitForSelector('[data-testid="setup-error"]');
    check(/short title first/.test(await text(guest, 'setup-error')), 'empty setup is caught before any call');
    await guest.fill('[data-testid="topic-input"]', 'How to tie a bowline knot');
    await guest.click('[data-testid="start-lesson"]');
    check(/at least 15 characters/.test(await text(guest, 'setup-error')), 'short explanation is caught before any call');
    check(guestCalls.length === 0, 'validation makes no model call');

    // starter idea
    await guest.click('[data-testid="idea-gofish"]');
    check((await guest.inputValue('[data-testid="topic-input"]')).length > 2, 'starter idea fills the topic');
    check((await attr(guest, 'kind-game', 'aria-pressed')) === 'true', 'starter idea selects its lesson kind');
    await guest.click('[data-testid="idea-bowline"]');
    check((await attr(guest, 'kind-skill', 'aria-pressed')) === 'true', 'a different idea switches the kind');
    await guest.fill('[data-testid="notes-input"]', BOWLINE_NOTES);
    check((await guest.locator('[data-testid="setup-error"]').count()) === 0, 'setup error clears when the learner types');

    await guest.click('[data-testid="start-lesson"]');
    await guest.waitForSelector('[data-testid="teach-station"]');
    await guest.waitForSelector('[data-testid="zib-question-0"]');
    check(guestCalls.length === 1, 'starting the lesson makes one model call');
    const g1 = guestCalls[0];
    check(g1.model === MODEL, `teach request uses the free Quest-credit model (${g1.model})`);
    check(g1.auth === null, 'trial request carries no Authorization header');
    check(g1.json === 'json_object', 'teach request asks for JSON mode');
    check(g1.maxTokens === 320 && g1.temperature === 0.65 && g1.reasoning === 'minimal', 'teach generation limits match the lesson design');
    check(/Never ask for names, ages, school, address, email, family, photos, voice/.test(g1.system), 'system prompt carries the child-safety rule');
    check(/question 1 of 2/i.test(g1.system), 'system prompt says this is question 1 of 2');
    check(g1.user.includes(BOWLINE_NOTES) && g1.user.includes('bowline'), 'teach request carries the learner’s explanation and topic');
    check(g1.messageCount === 2, 'teach request sends system and user only');
    check((await text(guest, 'zib-reaction-0')).includes('Ooh, a loop that holds itself'), 'Zib’s reaction appears in the lesson');
    const guardedQuestion = await text(guest, 'zib-question-0');
    check(guardedQuestion.includes(FALLBACK_QUESTION), 'Zib’s personal question is replaced by the safe fallback');
    check(!/real name|how old/i.test(guardedQuestion), 'the personal question never reaches the screen');
    check((await guest.locator('[data-testid="lesson-topic"]').innerText()).includes('bowline'), 'teach station names the lesson topic');
    check((await attr(guest, 'ribbon-1', 'data-state')) === 'now' && (await attr(guest, 'ribbon-0', 'data-state')) === 'done', 'step ribbon moves to "Zib asks"');
    check((await guest.locator('.reply-meter').first().innerText()).includes('1 of 4 replies used'), 'reply meter shows 1 of 4 replies used');

    // empty answer refused locally
    await guest.click('[data-testid="answer-send"]');
    await guest.waitForSelector('[data-testid="lesson-error"]');
    check(/Write a short answer/.test(await text(guest, 'lesson-error')), 'empty answer is caught before any call');
    check(guestCalls.length === 1, 'empty answer makes no model call');

    // answer 1 → question 2
    await guest.fill('[data-testid="answer-input"]', 'Make a small loop, then bring the working end up through it.');
    await guest.click('[data-testid="answer-send"]');
    await guest.waitForSelector('[data-testid="zib-question-1"]');
    check(guestCalls.length === 2, 'answering question 1 makes the second trial call');
    const g2 = guestCalls[1];
    check(g2.question === 2 && g2.auth === null, 'second trial call asks question 2 without a key');
    check(/Learner answered: Make a small loop/.test(g2.user), 'second teach request carries the first answer');
    check((await guest.locator('[data-testid="zib-question-1"] .question-text').innerText()).trim() === 'Where does the working end go after the small loop?', 'question 2 appears with one question mark');
    check((await guest.locator('[data-testid="exchange-0"]').innerText()).includes('Make a small loop'), 'the first answer stays visible in the lesson');
    check((await guest.locator('.reply-meter').first().innerText()).includes('2 of 4 replies used'), 'reply meter shows 2 of 4 replies used');
    await guest.locator('.station-wrap').scrollIntoViewIfNeeded();
    await guest.waitForTimeout(150);
    await shot(guest, 'desktop-teach.jpg');

    // answer 2 → no third call, Zib is ready
    await guest.fill('[data-testid="answer-input"]', 'Back down through the small loop and around the standing part.');
    await guest.click('[data-testid="answer-send"]');
    await guest.waitForSelector('[data-testid="zib-try"]');
    check(guestCalls.length === 2, 'after the second answer no third reply is requested');
    check(/Skipped|Back down through/.test(await guest.locator('[data-testid="zib-question-1"]').innerText()), 'the second answer is shown in the lesson');

    // draft survives a reload
    const draftWhere = await guest.evaluate(() => ({
      sessionDraft: sessionStorage.getItem('tz_lesson_v1'),
      localDraft: localStorage.getItem('tz_lesson_v1'),
      sessionAuth: sessionStorage.getItem('app_auth_v1'),
      localAuth: localStorage.getItem('app_auth_v1'),
    }));
    check(Boolean(draftWhere.sessionDraft) && draftWhere.localDraft === null, 'lesson draft is kept in sessionStorage only, never localStorage');
    check(draftWhere.sessionAuth === null && draftWhere.localAuth === null, 'trial mode stores no token anywhere');
    await guest.reload({ waitUntil: 'domcontentloaded' });
    await guest.waitForSelector('[data-testid="zib-try"]');
    check((await text(guest, 'log-replies')) === '2 of 4' && guestCalls.length === 2, 'a reload restores the lesson without spending another reply');

    // trial used up → gate, no call
    await guest.click('[data-testid="zib-try"]');
    await guest.waitForSelector('[data-testid="signin-gate"]');
    check((await attr(guest, 'signin-gate', 'data-reason')) === 'trial', 'the third reply opens the sign-in gate for the trial limit');
    check(guestCalls.length === 2, 'no request is made once the trial is used up');
    const gateText = await guest.locator('[data-testid="signin-gate"]').innerText();
    check(/two free trial replies are used up/i.test(gateText), 'gate explains the trial is used up');
    check(/Pollinations Pay/.test(gateText) && /own Pollen balance/.test(gateText), 'gate explains Pollinations Pay and the player’s own balance');
    check(/Scope: your profile and usage, text models only/.test(gateText) && /\$3 for 7 days/.test(gateText), 'gate states scope, budget and expiry');
    check(/four short text replies per lesson/i.test(gateText), 'gate states the reply cap and Quest-credit model');
    await shot(guest, 'desktop-gate.jpg');
    check(
      await guest.evaluate(() => document.activeElement?.closest('[data-testid="signin-gate"]') !== null && document.activeElement?.classList.contains('modal-close')),
      'opening the gate moves focus into the dialog',
    );
    await guest.keyboard.press('Escape');
    await guest.waitForSelector('[data-testid="signin-gate"]', { state: 'detached' });
    check((await guest.locator('[data-testid="zib-try"]').count()) === 1, 'Escape closes the gate and keeps the lesson ready to try');
    const gateFocusBack = await guest.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
    check(gateFocusBack === 'zib-try', `closing the gate returns focus to the button that opened it (${gateFocusBack})`);
    await guest.click('[data-testid="zib-try"]');
    await guest.waitForSelector('[data-testid="signin-gate"]');
    await guest.click('[data-testid="gate-sign-in"]');
    await guest.waitForURL(/enter\.pollinations\.ai\/authorize/, { timeout: 10000 });
    const authUrl = new URL(guest.url());
    const p = authUrl.searchParams;
    check(authUrl.origin + authUrl.pathname === 'https://enter.pollinations.ai/authorize', 'sign-in goes to enter.pollinations.ai/authorize');
    check(p.get('response_type') === 'code' && p.get('code_challenge_method') === 'S256', 'OAuth uses response_type=code and PKCE S256');
    check((p.get('code_challenge') ?? '').length === 43, 'PKCE challenge is a 43-character S256 challenge');
    check(p.get('scope') === 'profile usage', 'scope is profile usage');
    check(p.get('models') === 'text', 'models are limited to text');
    check(p.get('budget') === '3' && p.get('expiry') === '7', 'budget 3 and expiry 7 are requested');
    check((p.get('state') ?? '').length >= 20, 'state token is present');
    check(p.get('redirect_uri') === BASE, 'redirect_uri is this origin and path, without query');
    check(!guest.url().includes('sk_') && !authUrl.hash, 'no secret or fragment appears in the sign-in URL');
    await guestContext.close();
    check(guestErrors.length === 0, `desktop guest console errors: ${guestErrors.length}${guestErrors.length ? ` (${guestErrors.join(' | ')})` : ''}`);

    // ---------------------------------------------------------------- 2. first-try nail, skipped question
    console.log('\n2. Signed-out desktop — a ready Zib, a skipped question and a first-try nail');
    const quickContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const quickCalls = [];
    await stubChat(quickContext, quickCalls, SCRIPT_READY);
    const quick = await quickContext.newPage();
    const quickErrors = attachErrors(quick, 'desktop quick');
    await quick.goto(BASE, { waitUntil: 'domcontentloaded' });
    await quick.waitForSelector('[data-testid="setup-station"]');
    await quick.click('[data-testid="kind-word"]');
    await quick.fill('[data-testid="topic-input"]', 'The word “dreich”');
    await quick.fill('[data-testid="notes-input"]', 'Dreich is a Scots word for weather that is grey, damp and cheerless. You say it about a long wet afternoon.');
    await quick.click('[data-testid="start-lesson"]');
    await quick.waitForSelector('[data-testid="zib-ready-0"]');
    check((await quick.locator('[data-testid="answer-input"]').count()) === 0, 'when Zib has no question, no answer box appears');
    check((await quick.locator('[data-testid="zib-ready-0"]').innerText()).includes('enough for me to have a go'), 'Zib says it is ready to try');
    check((await attr(quick, 'zib-mood', 'data-mood')) === 'eager', 'Zib’s mood switches to eager when it is ready');
    check((await attr(quick, 'ribbon-1', 'data-state')) === 'now', 'step ribbon stays on "Zib asks" while Zib is ready to try');
    await quick.click('[data-testid="zib-try"]');
    await quick.waitForSelector('[data-testid="verdict-nailed"]');
    check(quickCalls.length === 2 && quickCalls[1].isTry && quickCalls[1].attempt === 1, 'the try costs exactly one more trial reply');
    check(quickCalls[1].maxTokens === 460 && quickCalls[1].temperature === 0.7, 'try call uses the try generation limits');
    check(/Now you TRY/.test(quickCalls[1].system) && /Use ONLY what the learner told you/.test(quickCalls[1].system), 'try prompt asks Zib to try using only the learner’s words');
    check((await text(quick, 'zib-attempt')).includes('I will ask every player'), 'Zib’s attempt appears in the try step');
    check((await quick.locator('.remember-line').innerText()).includes('Ask for cards you already hold.'), 'the rule Zib will remember is shown');
    await quick.click('[data-testid="verdict-nailed"]');
    await quick.waitForSelector('[data-testid="lesson-card"]');
    check(/^nailed it on the first try$/i.test(await text(quick, 'card-stamp')), 'marking "Nailed it" opens the card with the first-try stamp');
    check((await quick.locator('[data-testid="card-tip"]').count()) === 0, 'a first-try card has no tip block');
    check((await attr(quick, 'ribbon-3', 'data-state')) === 'now' && (await attr(quick, 'ribbon-2', 'data-state')) === 'done', 'step ribbon finishes on "Lesson card"');
    await quick.click('[data-testid="new-lesson"]');
    await quick.waitForSelector('[data-testid="setup-station"]');
    check((await quick.inputValue('[data-testid="topic-input"]')) === '' && (await text(quick, 'log-lesson')) === 'not picked yet', 'new lesson resets the desk');
    check((await text(quick, 'trial-chip')).includes('Trial mode: 0 of 2 free replies left'), 'the trial counter keeps its honest count after a reset');
    await quickContext.close();
    check(quickErrors.length === 0, `first-try lesson console errors: ${quickErrors.length}${quickErrors.length ? ` (${quickErrors.join(' | ')})` : ''}`);

    // ---------------------------------------------------------------- 3. signed-in full loop
    console.log('\n3. Signed-in with a stubbed chat endpoint (desktop) — full loop to the lesson card');
    const liveContext = await signInContext(browser, { width: 1280, height: 900 });
    await liveContext.grantPermissions(['clipboard-read', 'clipboard-write']);
    const liveCalls = [];
    await stubChat(liveContext, liveCalls, SCRIPT_FISH);
    const live = await liveContext.newPage();
    const liveErrors = attachErrors(live, 'desktop live');
    await live.goto(BASE, { waitUntil: 'domcontentloaded' });
    await live.waitForSelector('[data-testid="auth-chip"]');
    check((await text(live, 'auth-chip')).includes('Test Learner'), 'signed-in chip shows the session user');
    check((await text(live, 'trial-chip')).includes('paid from your own Pollen balance'), 'setup says signed-in replies are paid from the player’s own balance');
    const tokenWhere = await live.evaluate(() => ({
      session: Boolean(sessionStorage.getItem('app_auth_v1')),
      local: Boolean(localStorage.getItem('app_auth_v1')),
    }));
    check(tokenWhere.session && !tokenWhere.local, 'token lives in sessionStorage only, never localStorage');

    await live.click('[data-testid="kind-game"]');
    await live.fill('[data-testid="topic-input"]', 'How to play Go Fish');
    await live.fill('[data-testid="notes-input"]', FISH_NOTES);
    await live.click('[data-testid="start-lesson"]');
    await live.waitForSelector('[data-testid="zib-question-0"]');
    check(liveCalls.length === 1, 'signed-in lesson start makes one call');
    const l1 = liveCalls[0];
    check(l1.model === MODEL, 'signed-in request uses the free Quest-credit text model');
    check(l1.auth === `Bearer ${TEST_TOKEN}`, 'signed-in request carries the tab token as a Bearer header');
    check(l1.json === 'json_object', 'signed-in teach request asks for JSON mode');
    check(l1.user.includes('Kind of thing: A game or its rules') && l1.user.includes(FISH_NOTES), 'teach request carries the kind and the learner’s explanation');
    check((await live.locator('[data-testid="zib-question-0"] .question-text').innerText()).trim() === 'How many cards does each player start with?', 'question 1 from Zib appears');
    await live.fill('[data-testid="answer-input"]', 'Five cards each.');
    await live.click('[data-testid="answer-send"]');
    await live.waitForSelector('[data-testid="zib-question-1"]');
    check(liveCalls.length === 2 && /Learner answered: Five cards each\./.test(liveCalls[1].user), 'second call carries the first answer');
    check((await live.locator('[data-testid="zib-question-1"] .question-text').innerText()).trim() === 'What do you say when you already hold the card you asked for?', 'question 2 from Zib appears');
    await live.fill('[data-testid="answer-input"]', 'You cannot ask for a rank you already hold.');
    await live.click('[data-testid="answer-send"]');
    await live.waitForSelector('[data-testid="zib-try"]');
    check(liveCalls.length === 2, 'two questions are the most Zib ever asks');
    check((await live.locator('.reply-meter').first().innerText()).includes('2 of 4 replies used'), 'reply meter shows 2 of 4 before the first try');

    await live.click('[data-testid="zib-try"]');
    await live.waitForSelector('[data-testid="marking-box"]');
    check(liveCalls.length === 3 && liveCalls[2].isTry && liveCalls[2].attempt === 1, 'the first try makes the third call');
    const t1 = liveCalls[2];
    check(t1.auth === `Bearer ${TEST_TOKEN}` && t1.json === 'json_object', 'try request is JSON mode with the tab token');
    check(t1.maxTokens === 460 && t1.reasoning === 'minimal', 'try call uses the try limits and minimal reasoning');
    check(/Now you TRY/.test(t1.system) && /first attempt/.test(t1.system) && /Never ask for names/.test(t1.system), 'try prompt asks for a first attempt and keeps the child-safety rule');
    check(t1.user.includes(FISH_NOTES) && t1.user.includes('Write attempt 1 of 2 now.'), 'first-try prompt carries the lesson and asks for attempt 1');
    check((await text(live, 'zib-attempt')).includes('I will ask every player'), 'Zib’s first attempt is shown');
    check(/attempt 1 of 2/i.test(await text(live, 'attempt-0')), 'attempt card labels itself 1 of 2');
    check((await text(live, 'try-title')) === 'Zib\u2019s first try', 'try station heading reads "Zib’s first try" with a real apostrophe');
    check((await attr(live, 'ribbon-2', 'data-state')) === 'now' && (await attr(live, 'zib-mood', 'data-mood')) === 'hopeful', 'try step is active and Zib waits hopefully');
    check((await live.locator('.reply-meter').first().innerText()).includes('3 of 4 replies used'), 'reply meter shows 3 of 4 after the first try');

    await live.click('[data-testid="verdict-close"]');
    await live.waitForSelector('[data-testid="correction-box"]');
    check((await live.locator('[data-testid="zib-try-again"]').count()) === 1, 'marking "Nearly" offers one more go with a tip');
    await live.fill('[data-testid="correction-input"]', SAMPLE_TIP);
    await live.locator('.marking-box').scrollIntoViewIfNeeded();
    await live.waitForTimeout(150);
    await shot(live, 'desktop-try.jpg');
    await live.click('[data-testid="zib-try-again"]');
    await live.waitForSelector('[data-testid="attempt-1"]');
    check(liveCalls.length === 4 && liveCalls[3].attempt === 2, 'the second try makes the fourth call');
    const t2 = liveCalls[3];
    check(/second and final attempt/.test(t2.system), 'second try is marked as the final attempt');
    check(t2.user.includes('Your first attempt: I will ask every player'), 'second-try prompt carries the first attempt');
    check(t2.user.includes('The learner marked it: Nearly.'), 'second-try prompt carries the verdict');
    check(t2.user.includes(`The learner's tip: ${SAMPLE_TIP}`), 'second-try prompt carries the learner’s tip');
    check(t2.user.includes('Write attempt 2 of 2 now.'), 'second-try prompt asks for attempt 2');
    check((await live.locator('[data-testid="zib-attempt"]').count()) === 2, 'both attempts stay visible');
    check((await live.locator('[data-testid="zib-attempt"]').nth(1).innerText()).includes('Each player starts with five cards'), 'the improved second attempt is shown');
    check((await live.locator('[data-testid="marking-box"]').count()) === 0 && (await live.locator('[data-testid="open-card"]').count()) === 1, 'after two attempts the lesson moves to the card');
    check((await live.locator('.reply-meter').first().innerText()).includes('4 of 4 replies used'), 'a whole lesson never uses more than four replies');
    check((await attr(live, 'zib-mood', 'data-mood')) === 'proud', 'Zib is proud after the second attempt');

    await live.click('[data-testid="open-card"]');
    await live.waitForSelector('[data-testid="lesson-card"]');
    check((await text(live, 'card-topic')) === 'How to play Go Fish', 'lesson card carries the topic');
    check(/^second try, with your tip$/i.test(await text(live, 'card-stamp')), 'lesson card stamp names the tip instead of claiming a second Nailed it');
    check((await text(live, 'card-attempt')).includes('Each player starts with five cards'), 'lesson card shows Zib’s final try');
    check((await text(live, 'card-remember')) === 'Ask for a rank you hold; if not, draw one.', 'lesson card shows what Zib will remember');
    check((await text(live, 'card-tip')) === SAMPLE_TIP, 'lesson card shows the tip that helped');
    check((await attr(live, 'ribbon-3', 'data-state')) === 'now', 'step ribbon marks the lesson card step as current');
    await live.locator('.station-wrap').scrollIntoViewIfNeeded();
    await live.waitForTimeout(150);
    await shot(live, 'desktop-card.jpg');

    await live.click('[data-testid="copy-card"]');
    await live.waitForSelector('[data-testid="copy-feedback"]');
    check(/Copied to your clipboard/.test(await text(live, 'copy-feedback')), 'copy lesson card confirms the copy');
    const clip = await live.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    check(
      clip.includes('Teach Zib — How to play Go Fish') && clip.includes('Ask for a rank you hold; if not, draw one.') && clip.includes(`Tip that helped: ${SAMPLE_TIP}`),
      'clipboard holds the lesson card text (topic, final try, remember rule and tip)',
    );

    const storageAfter = await live.evaluate(() => ({
      localKeys: Object.keys(localStorage),
      sessionKeys: Object.keys(sessionStorage).sort(),
      draft: sessionStorage.getItem('tz_lesson_v1'),
    }));
    check(storageAfter.localKeys.length === 0, `localStorage stays empty (${storageAfter.localKeys.join(', ')})`);
    check(
      storageAfter.sessionKeys.every((key) => key === 'app_auth_v1' || key === 'tz_lesson_v1'),
      `sessionStorage holds only the token and the lesson draft (${storageAfter.sessionKeys.join(', ')})`,
    );
    check(!String(storageAfter.draft).includes(TEST_TOKEN), 'the lesson draft never contains the token');

    await live.click('[data-testid="new-lesson"]');
    await live.waitForSelector('[data-testid="setup-station"]');
    check((await live.inputValue('[data-testid="topic-input"]')) === '' && (await live.inputValue('[data-testid="notes-input"]')) === '', 'new lesson starts from a clean desk');
    check((await live.locator('[data-testid="auth-chip"]').count()) === 1, 'signing in stays active for the next lesson');

    const creditHref = await live.locator('.footer a', { hasText: 'GekkeTovie' }).getAttribute('href');
    check(creditHref === 'https://tovie.it.com', `GekkeTovie credit links to https://tovie.it.com (${creditHref})`);
    const questHref = await live.locator('.footer a', { hasText: '#24039' }).getAttribute('href');
    check(questHref === 'https://github.com/pollinations/pollinations/issues/24039', 'footer links the Teach Zib quest');
    await liveContext.close();
    check(liveErrors.length === 0, `desktop live console errors: ${liveErrors.length}${liveErrors.length ? ` (${liveErrors.join(' | ')})` : ''}`);

    // ---------------------------------------------------------------- 4. honest 401
    console.log('\n4. Trial line answers 401 — the gate opens with the honest message');
    const deniedContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    let deniedCalls = 0;
    await deniedContext.route('**/gen.pollinations.ai/**', async (route) => {
      deniedCalls += 1;
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'A valid API key is required' } }),
      });
    });
    const denied = await deniedContext.newPage();
    const deniedPageErrors = [];
    denied.on('pageerror', (err) => deniedPageErrors.push(err.message));
    const deniedConsole = [];
    denied.on('console', (msg) => {
      if (msg.type() === 'error') deniedConsole.push(msg.text());
    });
    await denied.goto(BASE, { waitUntil: 'domcontentloaded' });
    await denied.waitForSelector('[data-testid="setup-station"]');
    await denied.fill('[data-testid="topic-input"]', 'How to skip a stone');
    await denied.fill('[data-testid="notes-input"]', 'Hold the stone flat, spin it with your wrist and let it go low and fast across the water.');
    await denied.click('[data-testid="start-lesson"]');
    await denied.waitForSelector('[data-testid="signin-gate"]');
    check((await attr(denied, 'signin-gate', 'data-reason')) === 'unauthorized', 'a 401 opens the sign-in gate for an unsigned visitor');
    const deniedGate = await denied.locator('[data-testid="signin-gate"]').innerText();
    check(/free trial line is closed right now/.test(deniedGate) && /Pollinations Pay/.test(deniedGate) && /own Pollen balance/.test(deniedGate), 'gate says the free trial line is closed and offers Pollinations Pay');
    check(deniedCalls === 1, 'the 401 path made exactly one call and did not loop');
    check(deniedPageErrors.length === 0, `401 path has no page errors (${deniedPageErrors.join(' | ')})`);
    const unexpectedDeniedConsole = deniedConsole.filter((line) => !/Failed to load resource/.test(line));
    check(unexpectedDeniedConsole.length === 0, `401 path logs only the browser's own network line (${unexpectedDeniedConsole.join(' | ')})`);
    await deniedContext.close();

    // ---------------------------------------------------------------- 5. mobile
    console.log('\n5. Mobile (390x844, signed in) — the whole loop on a phone screen');
    const mobileContext = await signInContext(browser, { width: 390, height: 844 }, { deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    const mobileCalls = [];
    await stubChat(mobileContext, mobileCalls, SCRIPT_FISH);
    const mobile = await mobileContext.newPage();
    const mobileErrors = attachErrors(mobile, 'mobile');
    await mobile.goto(BASE, { waitUntil: 'domcontentloaded' });
    await mobile.waitForSelector('[data-testid="setup-station"]');
    await mobile.evaluate(() => (document.fonts ? document.fonts.ready : null)).catch(() => {});
    await mobile.waitForTimeout(150);
    await shot(mobile, 'mobile.jpg');

    const overflow = async (label) => {
      const m = await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      check(m.scrollWidth <= m.innerWidth + 1, `no horizontal overflow on mobile at ${label} (${m.scrollWidth} <= ${m.innerWidth})`);
    };
    const tapSizes = async (label) => {
      const stats = await mobile.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('button')).filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const small = buttons.filter((b) => b.getBoundingClientRect().height < 32);
        return { total: buttons.length, small: small.map((b) => (b.textContent ?? '').trim().slice(0, 24)) };
      });
      check(stats.small.length === 0, `mobile buttons are at least 32px high at ${label} (${stats.small.length ? stats.small.join(', ') : `${stats.total} buttons checked`})`);
    };
    await overflow('the hero and setup');
    await tapSizes('setup');

    await mobile.click('[data-testid="open-sample"]');
    await mobile.waitForSelector('[data-testid="sample-lesson"]');
    const modalBox = await mobile.locator('.postcard-modal').boundingBox();
    check(Boolean(modalBox) && modalBox.width <= 390 && modalBox.height > 100, 'sample lesson modal fits the phone width');
    await mobile.click('[data-testid="sample-close"]');
    await mobile.waitForSelector('[data-testid="sample-lesson"]', { state: 'detached' });

    await mobile.click('[data-testid="idea-gofish"]');
    await mobile.click('[data-testid="kind-game"]');
    await mobile.fill('[data-testid="topic-input"]', 'How to play Go Fish');
    await mobile.fill('[data-testid="notes-input"]', FISH_NOTES);
    await mobile.locator('[data-testid="start-lesson"]').scrollIntoViewIfNeeded();
    await mobile.waitForTimeout(100);
    await shot(mobile, 'mobile-setup.jpg');
    await mobile.click('[data-testid="start-lesson"]');
    await mobile.waitForSelector('[data-testid="zib-question-0"]');
    await overflow('the teach step');
    await tapSizes('teach');

    await mobile.fill('[data-testid="answer-input"]', 'Five cards each.');
    await mobile.click('[data-testid="answer-send"]');
    await mobile.waitForSelector('[data-testid="zib-question-1"]');
    await mobile.fill('[data-testid="answer-input"]', 'You cannot ask for a rank you already hold.');
    await mobile.click('[data-testid="answer-send"]');
    await mobile.waitForSelector('[data-testid="zib-try"]');
    await mobile.locator('.station-wrap').scrollIntoViewIfNeeded();
    await mobile.waitForTimeout(100);
    await mobile.click('[data-testid="zib-try"]');
    await mobile.waitForSelector('[data-testid="marking-box"]');
    await overflow('the try step');
    await tapSizes('try');
    await mobile.click('[data-testid="verdict-close"]');
    await mobile.waitForSelector('[data-testid="correction-box"]');
    await mobile.fill('[data-testid="correction-input"]', SAMPLE_TIP);
    await mobile.click('[data-testid="zib-try-again"]');
    await mobile.waitForSelector('[data-testid="open-card"]');
    await mobile.click('[data-testid="open-card"]');
    await mobile.waitForSelector('[data-testid="lesson-card"]');
    check(mobileCalls.length === 4, 'mobile lesson used four replies and no more');
    await overflow('the lesson card');
    await tapSizes('the lesson card');
    await mobile.locator('[data-testid="lesson-card"]').scrollIntoViewIfNeeded();
    await mobile.waitForTimeout(150);
    await shot(mobile, 'mobile-card.jpg');
    await mobileContext.close();
    check(mobileErrors.length === 0, `mobile console errors: ${mobileErrors.length}${mobileErrors.length ? ` (${mobileErrors.join(' | ')})` : ''}`);

    // ---------------------------------------------------------------- 6. honest anonymous probe
    console.log('\n6. Anonymous probe (record only)');
    try {
      const res = await fetch('https://gen.pollinations.ai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: `Reply with one word. ${Date.now()}` }], max_tokens: 8 }),
      });
      const body = await res.text();
      report.probe = { status: res.status, bodyStart: body.slice(0, 140) };
    } catch (error) {
      report.probe = { status: null, error: String(error) };
    }
    console.log(`  probe status: ${report.probe.status ?? report.probe.error}`);
  } finally {
    await browser.close();
    server.kill('SIGTERM');
  }

  report.ok = failures === 0;
  report.total = report.checks.length;
  writeFileSync(resolve(HERE, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'}: ${report.checks.length} checks passed, ${failures} failed, ${report.screenshots.length} screenshots`);
  if (failures > 0) {
    console.error(report.errors.join('\n'));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error('SMOKE CRASH:', error);
  process.exit(1);
});
