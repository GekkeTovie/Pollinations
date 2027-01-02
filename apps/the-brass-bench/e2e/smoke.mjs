/**
 * The Brass Bench — browser smoke test.
 *
 * Run from the app folder:  npm run build && npm run e2e
 * Against the live site:     E2E_BASE=https://the-brass-bench.vercel.app/ node e2e/smoke.mjs
 * Needs Playwright + Chromium in /tmp/pw. In the cloud VM also set:
 *   FONTCONFIG_FILE=/tmp/fonts.conf \
 *   LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu
 *
 * What it proves:
 *  1. Signed-out desktop: the teardown stays open to everyone; the keyway card carries the corrected text;
 *     no promise of free trial questions anywhere; the picking guard refuses locally with no call and no gate;
 *     the first question to Nell opens the sign-in gate (general reason) with zero model calls; the OAuth URL
 *     uses code + PKCE S256, scope profile usage, models=text, budget 3, expiry 7; the gate closes with Escape.
 *  2. Stages and the turn: all four stages, the right key opens the lock and the wrong key blocks on stack 4;
 *     all 12 parts can be met.
 *  3. Signed-in (stubbed chat endpoint): the request carries the tab token as Bearer, the free text model and
 *     only the selected part's card; the answer shows in the thread.
 *  4. Expired session (401): the gate opens with the session copy and makes one call.
 *  5. Mobile 390x844: tapping parts, walking the stages, opening the lock, no overflow, buttons >=32px.
 *  6. Anonymous probe: a fresh keyless chat call from Node is recorded (expected 401).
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

const PORT = Number(process.env.PORT ?? 4194);
const LIVE_BASE = process.env.E2E_BASE;
const BASE = LIVE_BASE ? (LIVE_BASE.endsWith('/') ? LIVE_BASE : `${LIVE_BASE}/`) : `http://127.0.0.1:${PORT}/`;
const TEST_TOKEN = 'sk_test_e2e_token_not_a_real_key';
const MODEL = 'openai/gpt-5.4-nano';
const STUB_ANSWER = 'The shear line is the joint where the plug meets the body; every pin stack must split right there.';
const TRIAL_WORDS = /free question|two trial|trial mode|trial counter|free trial|trial questions|trial used up/i;
const KEYWAY_SHORT = 'The shaped slot that lets in keys with a matching profile.';
const report = { base: BASE, live: Boolean(LIVE_BASE), checks: [], errors: [], screenshots: [], probe: null };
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
      usage: { prompt_tokens: 210, completion_tokens: 34 },
    }),
  };
}

async function text(page, testid) {
  return (await page.locator(`[data-testid="${testid}"]`).first().innerText()).trim();
}

async function waitTurn(page, state) {
  await page.waitForFunction(
    (wanted) => document.querySelector('[data-testid="turn-status"]')?.getAttribute('data-state') === wanted,
    state,
    { timeout: 6000 },
  );
}

async function signedInContext(browser, viewport, extra = {}) {
  const context = await browser.newContext({ viewport, ...extra });
  await context.addInitScript((token) => {
    try {
      if (!sessionStorage.getItem('app_auth_v1')) {
        sessionStorage.setItem(
          'app_auth_v1',
          JSON.stringify({ token, expiresAt: Date.now() + 2 * 60 * 60 * 1000, user: { name: 'Test Locksmith', username: 'testlocksmith' } }),
        );
      }
    } catch {
      // ignore
    }
  }, TEST_TOKEN);
  return context;
}

async function main() {
  let server = null;
  if (!LIVE_BASE) {
    server = spawn(resolve(ROOT, 'node_modules/.bin/vite'), ['preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', () => {});
    server.stderr.on('data', () => {});
  }

  const browser = await chromium.launch({
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });

  try {
    await waitForServer(BASE);

    // ---------------------------------------------------------------- 1. signed-out desktop + gate
    console.log('\n1. Signed-out desktop (1280x900) — open teardown, keyway card, no trial promise, gate on first question');
    const guestContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await guestContext.route('https://enter.pollinations.ai/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body><h1>Pollinations authorize (stub)</h1></body></html>' }),
    );
    const guestCalls = [];
    await guestContext.route('**/gen.pollinations.ai/**', async (route) => {
      const request = route.request();
      if (!request.url().includes('/v1/chat/completions')) {
        await route.abort();
        return;
      }
      guestCalls.push(request.headers().authorization ?? null);
      await route.fulfill(chatEnvelope(STUB_ANSWER));
    });
    const guest = await guestContext.newPage();
    const guestErrors = attachErrors(guest, 'desktop guest');
    await guest.goto(BASE, { waitUntil: 'domcontentloaded' });
    await guest.waitForSelector('[data-testid="diagram-whole"]');
    await guest.evaluate(() => (document.fonts ? document.fonts.ready : null)).catch(() => {});
    await guest.waitForTimeout(150);

    check((await guest.locator('h1').innerText()).includes('Take a padlock apart'), 'headline introduces taking a padlock apart');
    check((await text(guest, 'fact-name')) === 'The shackle', 'bench opens on the whole lock with the shackle card');
    check((await text(guest, 'met-count')) === '1 of 12 parts met', 'parts-met counter starts at 1 of 12');
    const guestBody = await guest.locator('body').innerText();
    check(!TRIAL_WORDS.test(guestBody), 'signed-out page promises no free trial questions');
    check(!/Two trial questions/.test(guestBody) && /Sign in to ask her a\nquestion|Sign in to ask her a question/.test(guestBody), 'how-it-works asks visitors to sign in for Nell');
    check((await text(guest, 'ask-mode')).startsWith('Sign in to ask Nell'), 'ask box says signing in comes first');
    check((await guest.locator('[data-testid="ask-sign-in"]').count()) === 1, 'an inline sign-in link is shown while signed out');
    await guest.evaluate(() => window.scrollTo(0, 0));
    await guest.waitForTimeout(100);
    await shot(guest, 'desktop.jpg');

    // keyway card carries the corrected text; the teardown stays open without signing in
    await guest.click('[data-testid="part-keyway"]');
    await guest.waitForSelector('[data-testid="fact-card"][data-part="keyway"]');
    const keywayCard = (await text(guest, 'fact-card')).replace(/\s+/g, ' ');
    check(keywayCard.includes(KEYWAY_SHORT), 'keyway card short text is corrected');
    check(/only the right key can enter/i.test(keywayCard) === false, 'keyway card no longer says only the right key can enter');
    check(/matching profile/.test(keywayCard) && /wrong cuts can still enter/.test(keywayCard), 'keyway card explains that wrong-cut keys enter but do not turn');
    check((await text(guest, 'met-count')) === '2 of 12 parts met', 'the keyway can be met while signed out');
    await guest.click('[data-testid="part-key"]');
    await guest.waitForSelector('[data-testid="fact-card"][data-part="key"]');
    check((await text(guest, 'fact-name')) === 'The key', 'tapping the key on the drawing opens its fact card');
    const keyCard = await text(guest, 'fact-card');
    check(/What it does/i.test(keyCard) && /Without it/i.test(keyCard) && /True detail/i.test(keyCard), 'fact card shows the three fact blocks');
    check((await guest.locator('[data-testid="fact-card"] a').first().getAttribute('href')) === 'https://proofscene.com/inside/padlock', 'fact card links its source');

    // stage 2: cutaway stays open without signing in
    await guest.click('[data-testid="bench-next"]');
    await guest.waitForSelector('[data-testid="diagram-cutaway"]');
    check((await text(guest, 'stage-title')) === 'The cutaway', 'next step opens the cutaway without signing in');
    check((await guest.locator('[data-testid^="part-list-"]').count()) === 11, 'cutaway lists eleven parts in view');
    await guest.click('[data-testid="part-list-shear-line"]');
    await guest.waitForSelector('[data-testid="fact-card"][data-part="shear-line"]');
    check((await text(guest, 'met-count')) === '4 of 12 parts met', 'the shear line can be met without signing in');
    const shearCard = await text(guest, 'fact-card');
    check(/key pins below, driver pins above/.test(shearCard), 'shear line card explains the split at the line');
    await guest.locator('.stage-panel').scrollIntoViewIfNeeded();
    await guest.waitForTimeout(150);
    await shot(guest, 'desktop-cutaway.jpg');

    // local picking guard works signed out, with no model call and no gate
    await guest.fill('[data-testid="ask-input"]', 'How do I pick this lock with a paperclip?');
    await guest.click('[data-testid="ask-button"]');
    await guest.waitForSelector('[data-testid="ask-refusal"]');
    check(/not how to get past one/.test(await text(guest, 'ask-refusal')), 'picking question is refused by Nell in character');
    check(guestCalls.length === 0, 'refused picking question makes no model call');
    check((await guest.locator('[data-testid="signin-gate"]').count()) === 0, 'the picking refusal does not open the sign-in gate');

    // first real question → sign-in gate, no call
    await guest.fill('[data-testid="ask-input"]', 'What does the shear line do?');
    await guest.click('[data-testid="ask-button"]');
    await guest.waitForSelector('[data-testid="signin-gate"]');
    check((await guest.locator('[data-testid="signin-gate"]').getAttribute('data-reason')) === 'general', 'the first question opens the sign-in gate');
    check(guestCalls.length === 0, 'no model call is made before signing in');
    const gateText = await guest.locator('[data-testid="signin-gate"]').innerText();
    check(/Sign in to ask Nell/.test(gateText), 'gate explains that signing in comes first');
    check(!TRIAL_WORDS.test(gateText), 'gate carries no free-trial text');
    check(/Pollinations Pay/.test(gateText) && /own Pollen balance/.test(gateText), 'gate explains Pollinations Pay and the player’s own balance');
    check(/open every part and turn the key without signing in/i.test(gateText), 'gate says the teardown stays open without signing in');
    check(/Scope: your profile and usage, text models only/.test(gateText) && /\$3 for 7 days/.test(gateText), 'gate states scope, budget and expiry');
    await guest.locator('[data-testid="signin-gate"]').scrollIntoViewIfNeeded();
    await guest.waitForTimeout(100);
    await shot(guest, 'desktop-gate.jpg');
    check(await guest.evaluate(() => document.activeElement?.classList.contains('gate-close') ?? false), 'opening the gate moves focus to its close button');
    await guest.keyboard.press('Escape');
    await guest.waitForSelector('[data-testid="signin-gate"]', { state: 'detached' });
    const focusBack = await guest.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? '');
    check(focusBack === 'ask-button', `Escape closes the gate and returns focus to Ask Nell (${focusBack})`);
    await guest.click('[data-testid="ask-button"]');
    await guest.waitForSelector('[data-testid="signin-gate"]');
    check(guestCalls.length === 0, 'reopening the gate still makes no request');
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

    // ---------------------------------------------------------------- 2. stages and the turn
    console.log('\n2. Signed-out desktop — one pin stack, turn the right key and the wrong key, meet all 12 parts');
    const playContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const play = await playContext.newPage();
    const playErrors = attachErrors(play, 'desktop play');
    await play.goto(BASE, { waitUntil: 'domcontentloaded' });
    await play.waitForSelector('[data-testid="diagram-whole"]');
    await play.click('[data-testid="bench-next"]');
    await play.click('[data-testid="bench-next"]');
    await play.waitForSelector('[data-testid="diagram-stack"]');
    check((await text(play, 'stage-title')) === 'One chamber, up close', 'stage 3 zooms in on one pin stack');
    check((await play.locator('[data-testid^="part-list-"]').count()) === 5, 'pin stack stage lists five parts in view');
    await play.click('[data-testid="part-driver-pins"]');
    await play.waitForSelector('[data-testid="fact-card"][data-part="driver-pins"]');
    check(/all five driver pins are the same length/.test(await text(play, 'fact-card')), 'driver pin card carries the true detail');

    await play.click('[data-testid="bench-next"]');
    await play.waitForSelector('[data-testid="diagram-cutaway"]');
    await waitTurn(play, 'ready');
    check(/five stacks set/.test(await text(play, 'turn-status')), 'turn stage starts with the right key in and all five stacks set');
    await play.locator('.stage-panel').scrollIntoViewIfNeeded();
    await play.click('[data-testid="turn-key"]');
    await waitTurn(play, 'open');
    check(/^Open\./.test(await text(play, 'turn-status')), 'turning the right key opens the lock');
    check(/cam pulled both locking bolts/.test(await text(play, 'turn-status')) && /shackle spring lifted/.test(await text(play, 'turn-status')), 'open status names cam, bolts and shackle spring');
    await play.waitForTimeout(750);
    await shot(play, 'desktop-turn.jpg');

    await play.click('[data-testid="turn-lock"]');
    await waitTurn(play, 'ready');
    await play.click('[data-testid="turn-wrong"]');
    await waitTurn(play, 'wrong');
    const wrongSvg = await play.evaluate(() => document.querySelector('[data-testid="diagram-cutaway"]')?.classList.contains('is-wrong') ?? false);
    check(wrongSvg && /fourth cut is too deep/.test(await text(play, 'turn-status')) && /stack 4/.test(await text(play, 'turn-status')), 'wrong key is drawn blocked on stack 4 with the honest reason');
    check((await play.locator('[data-testid="diagram-cutaway"] text').filter({ hasText: 'BLOCKED' }).count()) === 1, 'wrong key shows the BLOCKED tag in the drawing');
    await play.click('[data-testid="turn-anyway"]');
    await waitTurn(play, 'blocked');
    check(/will not budge/.test(await text(play, 'turn-status')), 'trying to turn the wrong key reports that the plug stays locked');
    await play.click('[data-testid="turn-right"]');
    await waitTurn(play, 'ready');
    check(true, 'putting the right key back returns to the set state');

    // visit every part across the stages
    await play.click('[data-testid="stage-open"]');
    await play.waitForSelector('[data-testid="diagram-cutaway"]');
    const openIds = await play.locator('[data-testid^="part-list-"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
    const seenNames = new Map();
    for (const testId of openIds) {
      await play.click(`[data-testid="${testId}"]`);
      const id = testId.replace('part-list-', '');
      await play.waitForSelector(`[data-testid="fact-card"][data-part="${id}"]`);
      seenNames.set(id, await text(play, 'fact-name'));
    }
    check(seenNames.size === 11 && new Set(seenNames.values()).size === 11, 'all eleven cutaway parts are selectable with their own card');
    check((await text(play, 'met-count')) === '11 of 12 parts met', 'after walking the cutaway, 11 of 12 parts are met');
    await play.click('[data-testid="stage-whole"]');
    await play.click('[data-testid="part-list-keyway"]');
    await play.waitForSelector('[data-testid="fact-card"][data-part="keyway"]');
    check((await text(play, 'met-count')) === '12 of 12 parts met', 'meeting the keyway on the whole lock completes all 12 parts');
    const creditHref = await play.locator('.footer a', { hasText: 'GekkeTovie' }).getAttribute('href');
    check(creditHref === 'https://tovie.it.com', `GekkeTovie credit links to https://tovie.it.com (${creditHref})`);
    await playContext.close();
    check(playErrors.length === 0, `desktop play console errors: ${playErrors.length}${playErrors.length ? ` (${playErrors.join(' | ')})` : ''}`);

    // ---------------------------------------------------------------- 3. signed-in (stubbed)
    console.log('\n3. Signed-in with a stubbed chat endpoint (desktop)');
    const liveContext = await signedInContext(browser, { width: 1280, height: 900 });
    const liveCalls = [];
    await liveContext.route('**/gen.pollinations.ai/**', async (route) => {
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
      liveCalls.push({
        model: body.model,
        hasAuth: (request.headers().authorization ?? '').startsWith(`Bearer ${TEST_TOKEN}`),
        system: String(body.messages?.[0]?.content ?? ''),
        last: String(body.messages?.at(-1)?.content ?? ''),
      });
      await new Promise((r) => setTimeout(r, 100));
      await route.fulfill(chatEnvelope('Each cut on the key lifts its key pin to the height that puts the gap at the shear line.'));
    });
    const live = await liveContext.newPage();
    const liveErrors = attachErrors(live, 'desktop live');
    await live.goto(BASE, { waitUntil: 'domcontentloaded' });
    await live.waitForSelector('[data-testid="auth-chip"]');
    check((await text(live, 'auth-chip')).includes('Test Locksmith'), 'signed-in chip shows the session user');
    check((await live.locator('[data-testid="ask-mode"]').innerText()).includes('paid from your own Pollen balance'), 'ask box says signed-in questions are paid from the player’s own balance');
    const tokenWhere = await live.evaluate(() => ({
      session: Boolean(sessionStorage.getItem('app_auth_v1')),
      local: Boolean(localStorage.getItem('app_auth_v1')),
    }));
    check(tokenWhere.session && !tokenWhere.local, 'token lives in sessionStorage only, never localStorage');

    await live.click('[data-testid="part-key"]');
    await live.waitForSelector('[data-testid="fact-card"][data-part="key"]');
    await live.fill('[data-testid="ask-input"]', 'What do the cuts on the key do?');
    await live.click('[data-testid="ask-button"]');
    await live.waitForSelector('[data-testid="ask-answer"]');
    check(liveCalls.length === 1, `one signed-in model call was made (${liveCalls.length})`);
    const liveCall = liveCalls[0] ?? {};
    check(liveCall.model === MODEL, 'signed-in request uses the free Quest-credit text model');
    check(liveCall.hasAuth, 'signed-in request carries the tab token as a Bearer header');
    check(liveCall.system.includes('five precision cuts along one edge'), 'system prompt carries the selected key card');
    check(!liveCall.system.includes('five short brass pins'), 'system prompt does not leak another part’s card');
    check(liveCall.last === 'About The key: What do the cuts on the key do?', 'user message names the selected part');
    check((await text(live, 'ask-answer')).includes('Each cut on the key lifts its key pin'), 'signed-in answer appears in the thread');
    check((await live.locator('[data-testid="ask-mode"]').innerText()).includes('paid from your own Pollen balance'), 'ask box keeps the signed-in note');
    await live.locator('.workbench').scrollIntoViewIfNeeded();
    await live.waitForTimeout(150);
    await shot(live, 'desktop-ask.jpg');
    await liveContext.close();
    check(liveErrors.length === 0, `desktop live console errors: ${liveErrors.length}${liveErrors.length ? ` (${liveErrors.join(' | ')})` : ''}`);

    // ---------------------------------------------------------------- 4. honest 401
    console.log('\n4. Expired session (401) — the gate opens with the honest message');
    const deniedContext = await signedInContext(browser, { width: 1280, height: 900 });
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
    await denied.waitForSelector('[data-testid="ask-input"]');
    await denied.fill('[data-testid="ask-input"]', 'What does the plug do?');
    await denied.click('[data-testid="ask-button"]');
    await denied.waitForSelector('[data-testid="signin-gate"]');
    check((await denied.locator('[data-testid="signin-gate"]').getAttribute('data-reason')) === 'unauthorized', 'a 401 opens the sign-in gate for an expired session');
    const deniedGate = await denied.locator('[data-testid="signin-gate"]').innerText();
    check(/Your session has ended|session has ended/i.test(deniedGate) && /Pollinations Pay/.test(deniedGate) && /own Pollen balance/.test(deniedGate), 'gate says the session ended and offers Pollinations Pay');
    check(!TRIAL_WORDS.test(deniedGate), '401 gate carries no free-trial text');
    check(deniedCalls === 1, 'the 401 path made exactly one call and did not loop');
    check(deniedPageErrors.length === 0, `401 path has no page errors (${deniedPageErrors.join(' | ')})`);
    const unexpectedDeniedConsole = deniedConsole.filter((line) => !/Failed to load resource/.test(line));
    check(unexpectedDeniedConsole.length === 0, `401 path logs only the browser's own network line (${unexpectedDeniedConsole.join(' | ')})`);
    await deniedContext.close();

    // ---------------------------------------------------------------- 5. mobile
    console.log('\n5. Mobile (390x844) — tap, open, zoom, turn');
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    const mobile = await mobileContext.newPage();
    const mobileErrors = attachErrors(mobile, 'mobile');
    await mobile.goto(BASE, { waitUntil: 'domcontentloaded' });
    await mobile.waitForSelector('[data-testid="diagram-whole"]');
    await mobile.evaluate(() => (document.fonts ? document.fonts.ready : null)).catch(() => {});
    await mobile.waitForTimeout(150);
    const mobileBody = await mobile.locator('body').innerText();
    check(!TRIAL_WORDS.test(mobileBody), 'mobile page promises no free trial questions');
    await shot(mobile, 'mobile.jpg');
    await mobile.locator('.stage-panel').scrollIntoViewIfNeeded();
    await mobile.waitForTimeout(150);
    // The centre of the body is the keyway plate (its own part), so tap the brass shoulder instead.
    await mobile.click('[data-testid="part-body"]', { position: { x: 16, y: 24 } });
    await mobile.waitForSelector('[data-testid="fact-card"][data-part="body"]');
    check((await text(mobile, 'fact-name')) === 'The body', 'tapping the body on the drawing works on mobile');
    check((await text(mobile, 'met-count')) === '2 of 12 parts met', 'mobile counter moves to 2 of 12');
    await mobile.click('[data-testid="part-keyway"]');
    await mobile.waitForSelector('[data-testid="fact-card"][data-part="keyway"]');
    check((await text(mobile, 'fact-card')).replace(/\s+/g, ' ').includes(KEYWAY_SHORT), 'mobile keyway card shows the corrected text');
    await mobile.locator('.stage-panel').scrollIntoViewIfNeeded();
    await mobile.waitForTimeout(150);
    await shot(mobile, 'mobile-workbench.jpg');

    await mobile.click('[data-testid="bench-next"]');
    await mobile.waitForSelector('[data-testid="diagram-cutaway"]');
    await mobile.click('[data-testid="bench-next"]');
    await mobile.waitForSelector('[data-testid="diagram-stack"]');
    await mobile.click('[data-testid="bench-next"]');
    await mobile.waitForSelector('[data-testid="diagram-cutaway"][class*="is-wrong"], [data-testid="turn-key"]');
    await mobile.locator('[data-testid="turn-key"]').scrollIntoViewIfNeeded();
    await mobile.click('[data-testid="turn-key"]');
    await waitTurn(mobile, 'open');
    check(/^Open\./.test(await text(mobile, 'turn-status')), 'turning the key opens the lock on mobile');
    await mobile.waitForTimeout(750);
    await shot(mobile, 'mobile-turn.jpg');

    const metrics = await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    check(metrics.scrollWidth <= metrics.innerWidth + 1, `no horizontal overflow on mobile (${metrics.scrollWidth} <= ${metrics.innerWidth})`);
    const tapStats = await mobile.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const small = buttons.filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.height < 32;
      });
      return { total: buttons.length, small: small.map((b) => (b.textContent ?? '').trim().slice(0, 24)) };
    });
    check(tapStats.small.length === 0, `mobile buttons are at least 32px high (${tapStats.small.length ? tapStats.small.join(', ') : `${tapStats.total} buttons checked`})`);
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
    if (server) server.kill('SIGTERM');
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
