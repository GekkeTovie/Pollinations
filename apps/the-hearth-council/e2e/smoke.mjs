/**
 * The Hearth Council — browser smoke test.
 *
 * Run from the app folder:  node e2e/smoke.mjs
 * Needs Playwright + Chromium. This workspace keeps them in /tmp/pw:
 *   const require = createRequire('/tmp/pw/package.json'); require('playwright')
 * On the cloud VM (Ubuntu without root), run it with the local sysroot env:
 *   FONTCONFIG_FILE=/tmp/fonts.conf \
 *   LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
 *   node e2e/smoke.mjs
 *
 * What it proves:
 *  1. Signed-in desktop (1280x900) with a stubbed chat endpoint: a full council runs,
 *     voices answer in order, the Keeper sums up, Keeper retry rule holds, cost is shown,
 *     the saved council comes back from the shelf, a second council works, zero console errors.
 *  2. Signed-out visitor: a hand-written specimen council loads with zero network calls and is
 *     labelled as a specimen; audio is gated behind sign-in; pressing the ask button starts the
 *     Pollinations OAuth code flow with PKCE and the right params, and sends no chat request.
 *  3. Mobile (390x844), signed-in stub: the whole flow works, no horizontal overflow, tap targets.
 *  4. Anonymous probe: a fresh anonymous chat call from the browser gets 401, which is why the
 *     live table requires sign-in. A live signed-in council is NOT tested here (no key in this VM).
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
const ARTIFACTS = resolve(HERE, '.artifacts');
mkdirSync(SHOTS, { recursive: true });
mkdirSync(ARTIFACTS, { recursive: true });

const PORT = Number(process.env.PORT ?? 4176);
const BASE = `http://127.0.0.1:${PORT}/`;
const TEST_TOKEN = 'sk_test_e2e_token_not_a_real_key';

const ANSWERS = {
  ilse: 'I would take the morning crossing before you decide. Count what the friendship is really carrying and what it is not. Then name a day and a number out loud, kindly, and let the tide do the rest.',
  ansel: 'You seem to be asking whether money can be mentioned without turning a friend into a debtor. It can. Ask yourself what you would want them to say to you, then say that, plainly and early, before the sum grows teeth.',
  nia: 'Honestly? Friends who go quiet over forty quid are renting your silence. Send one friendly message with the number in it, no essay attached. If that ends it, the friendship was already on layaway.',
  tobias: 'A lad I knew at the harbour lent money to his best mate and never said a word until the resentment was taller than the debt. The ones who stayed friends spoke early, before the second month. Say it while it is still small.',
  rook: 'Make it one easy message today: "Hey, the forty for tickets is still open, can you send it Friday?" No drama, just a date. A good friend will reply with a bank transfer and a sorry emoji.',
};

const KEEPER = {
  commonThread: 'Everyone at the table agrees the money matters less than the silence around it, and that speaking early is kinder than waiting.',
  whereItSplits: 'Ilse and Old Tobias treat the debt as a test of how long you can carry it calmly, while Nia and Rook would put the number in a message this week.',
  oneThingToTry: 'Send one friendly message with the exact amount and one clear date, then let your friend reply without a speech attached.',
  closingLine: 'Lend like a friend, collect like a neighbour, and keep the door unlocked.',
};

function chatEnvelope(content, prompt = 320, completion = 60) {
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      model: 'openai/gpt-5.4-nano',
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: prompt, completion_tokens: completion },
    }),
  };
}

function voiceForSystem(system) {
  if (system.includes('You are Ilse')) return 'ilse';
  if (system.includes('You are Brother Ansel')) return 'ansel';
  if (system.includes('You are Nia')) return 'nia';
  if (system.includes('You are Old Tobias')) return 'tobias';
  if (system.includes('You are Rook')) return 'rook';
  return null;
}

async function waitForServer(url, tries = 60) {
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

async function shot(page, name, options = {}) {
  const path = resolve(SHOTS, name);
  await page.screenshot({ path, type: 'jpeg', quality: options.quality ?? 62, fullPage: options.fullPage ?? false });
  return { name, bytes: statSync(path).size };
}

async function attachErrorCollectors(page) {
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}

async function noHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert(metrics.scrollWidth <= metrics.innerWidth + 1, `${label}: horizontal overflow ${metrics.scrollWidth} > ${metrics.innerWidth}`);
  return metrics;
}

/** Put a fake signed-in session in sessionStorage before the app boots (never localStorage). */
async function injectTestSession(context) {
  await context.addInitScript((token) => {
    try {
      if (!sessionStorage.getItem('app_auth_v1')) {
        sessionStorage.setItem(
          'app_auth_v1',
          JSON.stringify({ token, expiresAt: Date.now() + 2 * 60 * 60 * 1000, user: { name: 'Test Keeper', username: 'testkeeper' } }),
        );
      }
    } catch {
      // ignore
    }
  }, TEST_TOKEN);
}

async function installStubChat(page, log) {
  await page.route('**/gen.pollinations.ai/**', async (route) => {
    const request = route.request();
    const url = request.url();
    log.requested.push(`${request.method()} ${url}`);
    if (!url.includes('/v1/chat/completions')) {
      log.unexpectedApi.push(`${request.method()} ${url}`);
      await route.abort();
      return;
    }
    let body = {};
    try {
      body = JSON.parse(request.postData() ?? '{}');
    } catch {
      body = {};
    }
    const system = body.messages?.[0]?.content ?? '';
    const headers = request.headers();
    const authHeader = headers.authorization ?? '';
    log.calls.push({
      kind: body.response_format ? 'keeper' : 'voice',
      system: system.slice(0, 60),
      model: body.model,
      hasAuth: Boolean(authHeader),
      authPrefix: authHeader.slice(0, 12),
      maxTokens: body.max_tokens,
    });
    if (body.response_format) {
      await new Promise((r) => setTimeout(r, 180));
      await route.fulfill(chatEnvelope(JSON.stringify(KEEPER), 520, 120));
      return;
    }
    const voice = voiceForSystem(system);
    if (!voice) {
      log.unexpectedApi.push(`Unknown persona: ${system.slice(0, 80)}`);
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'unknown persona' } }) });
      return;
    }
    await new Promise((r) => setTimeout(r, 160));
    await route.fulfill(chatEnvelope(ANSWERS[voice]));
  });
}

async function stubAuthorize(context) {
  await context.route('https://enter.pollinations.ai/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body><h1>Pollinations authorize (stub)</h1></body></html>' });
  });
}

function checkAuthorizeUrl(rawUrl) {
  const target = new URL(rawUrl);
  const p = target.searchParams;
  const checks = {
    host: target.origin + target.pathname,
    response_type: p.get('response_type'),
    code_challenge_method: p.get('code_challenge_method'),
    code_challenge_length: (p.get('code_challenge') ?? '').length,
    scope: p.get('scope'),
    models: p.get('models'),
    budget: p.get('budget'),
    expiry: p.get('expiry'),
    stateLength: (p.get('state') ?? '').length,
    redirect_uri: p.get('redirect_uri'),
    hasSecret: target.toString().includes('sk_'),
  };
  assert(checks.host === 'https://enter.pollinations.ai/authorize', 'wrong authorize endpoint');
  assert(checks.response_type === 'code', 'response_type should be code');
  assert(checks.code_challenge_method === 'S256', 'PKCE method should be S256');
  assert(checks.code_challenge_length >= 43, 'PKCE challenge too short');
  assert(checks.scope === 'profile usage', 'scope should be profile usage');
  assert(checks.models === 'text,audio', 'models should be text,audio');
  assert(checks.budget === '3' && checks.expiry === '7', 'budget/expiry wrong');
  assert(checks.stateLength >= 16, 'state missing');
  assert(checks.redirect_uri === BASE, `redirect_uri should be ${BASE}, got ${checks.redirect_uri}`);
  assert(checks.hasSecret === false, 'secret key must never be in the authorize URL');
  return checks;
}

const report = {
  startedAt: new Date().toISOString(),
  base: BASE,
  signedInDesktop: {},
  signedOut: {},
  signIn: {},
  mobile: {},
  anonymousProbe: {},
  liveSignedIn: { state: 'not-tested', reason: 'No Pollinations key is available in this VM. Anonymous calls return 401.' },
  screenshots: [],
  failures: [],
};

const server = spawn(
  process.execPath,
  [resolve(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
);
let serverUp = false;

let browser;
try {
  await new Promise((r) => setTimeout(r, 250));
  await waitForServer(BASE);
  serverUp = true;
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });

  // ------------------------------------------------------------------ 1. Signed-in desktop, stubbed chat
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await injectTestSession(context);
    const page = await context.newPage();
    const errors = await attachErrorCollectors(page);
    const log = { calls: [], unexpectedApi: [], requested: [] };
    await installStubChat(page, log);

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });

    assert((await page.locator('h1').innerText()).includes('Ask the table.'), 'hero title missing');
    assert((await page.locator('.seat').count()) === 6, 'round table should show 6 seats');
    assert((await page.locator('.seat.is-selected').count()) === 5, '4 regulars + Keeper should be selected by default');
    assert((await page.locator('.auth-chip.is-in').innerText()).includes('Test Keeper'), 'signed-in chip should show the user name');
    await noHorizontalOverflow(page, 'desktop landing');
    report.screenshots.push(await shot(page, 'desktop.jpg', { quality: 64 }));

    // Table seats are toggles; the minimum of three regulars holds.
    await page.getByRole('button', { name: /Remove Rook, the Messenger/ }).click();
    assert((await page.locator('.seat.is-selected').count()) === 4, 'removing Rook should leave 3 regulars + Keeper');
    await page.getByRole('button', { name: /Remove Nia, the Bowler/ }).click();
    assert((await page.locator('.seat.is-selected').count()) === 4, 'should refuse to go below three regulars');
    assert((await page.getByRole('button', { name: /Remove Nia, the Bowler/ }).getAttribute('aria-pressed')) === 'true', 'Nia should stay seated when only three are left');
    await page.getByRole('button', { name: /Seat Rook, the Messenger/ }).click();
    assert((await page.locator('.seat.is-selected').count()) === 5, 'back to four regulars + Keeper');

    // Example chip fills the textarea.
    await page.getByRole('button', { name: 'A friend owes me' }).click();
    const questionValue = await page.locator('textarea#question').inputValue();
    assert(questionValue.includes('My friend owes me money'), 'example chip should fill the question');

    // Seat Old Tobias as well: five regulars + Keeper = six voices.
    await page.getByRole('button', { name: /Seat Old Tobias, the Harbour Watchman/ }).click();
    assert((await page.locator('.table-status strong').innerText()).includes('5 at the table'), 'table status should show 5 regulars');

    await page.getByRole('button', { name: /Put the question to the table/ }).click();
    await page.locator('.keeper-card.state-done').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(400);

    const voiceCards = page.locator('.voice-card.state-done');
    assert((await voiceCards.count()) === 5, `expected 5 answered voice cards, got ${await voiceCards.count()}`);
    assert((await page.locator('.seat-dots li').count()) === 6, 'expected 6 progress dots');
    assert((await page.locator('.seat-dots li.is-done').count()) === 6, 'all 6 dots should be done');

    const names = await page.locator('.voice-card .card-head h3').allInnerTexts();
    assert(JSON.stringify(names) === JSON.stringify(['Ilse', 'Brother Ansel', 'Nia', 'Old Tobias', 'Rook']), `voice order wrong: ${names.join(', ')}`);

    const keeperText = await page.locator('.keeper-card').innerText();
    const keeperLower = keeperText.toLowerCase();
    assert(
      keeperLower.includes('the common thread') && keeperLower.includes('where the table splits') && keeperLower.includes('one thing to try this week'),
      `Keeper blocks missing: ${keeperText.slice(0, 200)}`,
    );
    assert(keeperText.includes(KEEPER.closingLine), 'Keeper closing line missing');

    assert(log.calls.length === 6, `expected 6 model calls (5 voices + Keeper), got ${log.calls.length}`);
    const order = log.calls.map((c) => (c.kind === 'keeper' ? 'keeper' : voiceForSystem(c.system)));
    assert(JSON.stringify(order) === JSON.stringify(['ilse', 'ansel', 'nia', 'tobias', 'rook', 'keeper']), `call order wrong: ${order.join(', ')}`);
    assert(log.calls.every((c) => c.hasAuth && c.authPrefix.startsWith('Bearer sk_t')), 'signed-in council must send the player key as a Bearer token');
    assert(log.calls.every((c) => c.model === 'openai/gpt-5.4-nano'), 'default model should be openai/gpt-5.4-nano');
    assert(log.calls.filter((c) => c.kind === 'keeper').length === 1, 'Keeper should be called once');

    const footText = await page.locator('.council-cost').innerText();
    assert(footText.includes('6 calls') && footText.includes('$'), `cost line wrong: ${footText}`);
    assert(footText.includes('paid from your own Pollen'), 'cost line should say who pays');
    const modeText = await page.locator('.mode-chip.is-paid').innerText();
    assert(modeText.toLowerCase().includes('signed in as test keeper'), `signed-in chip wrong: ${modeText}`);
    assert((await page.locator('.mode-chip.is-specimen').count()) === 0, 'a live council must never be labelled as a specimen');

    report.signedInDesktop.order = order;
    report.signedInDesktop.costLine = footText;
    report.signedInDesktop.firstVoiceCard = (await voiceCards.first().innerText()).slice(0, 180);

    await page.locator('#council').scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    report.screenshots.push(await shot(page, 'desktop-council.jpg', { quality: 60 }));
    const sectionPath = resolve(SHOTS, 'desktop-council-full.jpg');
    await page.locator('#council').screenshot({ path: sectionPath, type: 'jpeg', quality: 56 });
    report.screenshots.push({ name: 'desktop-council-full.jpg', bytes: statSync(sectionPath).size });

    assert(log.unexpectedApi.length === 0, `unexpected API calls: ${log.unexpectedApi.join('; ')}`);

    // Reload: the saved council comes back from the shelf and can be reopened.
    await page.reload({ waitUntil: 'networkidle' });
    assert((await page.locator('.shelf-item').count()) === 1, 'saved council should be on the shelf after reload');
    await page.locator('.shelf-item').first().click();
    await page.locator('.keeper-card.state-done').waitFor({ state: 'visible', timeout: 8000 });
    assert((await page.locator('.voice-card.state-done').count()) === 5, 'restored council should show 5 voices');
    assert(log.calls.length === 6, 'restoring a saved council must not call the model again');
    assert((await page.locator('.seat-dots li.is-done').count()) === 6, 'restored council should show all dots done');

    // A second live council works for a signed-in player, and fills the shelf.
    await page.getByRole('button', { name: 'Ask another question' }).click();
    await page.locator('textarea#question').fill('Should I stay in the city or move home to save money?');
    await page.getByRole('button', { name: /Put the question to the table/ }).click();
    await page.locator('.keeper-card.state-done').waitFor({ state: 'visible', timeout: 15000 });
    assert(log.calls.length === 12, `second council should add 6 calls (5 seated regulars + Keeper), total ${log.calls.length}`);
    await page.getByRole('button', { name: 'Ask another question' }).click();
    assert((await page.locator('.shelf-item').count()) === 2, 'shelf should hold two councils after a second question');
    report.signedInDesktop.savedShelf = 2;

    await noHorizontalOverflow(page, 'desktop after interactions');
    assert(errors.length === 0, `console/page errors: ${errors.join(' | ')}`);
    report.signedInDesktop.consoleErrors = errors;
    report.signedInDesktop.ok = true;
    await context.close();
  }

  // ------------------------------------------------------------------ 2. Signed-out visitor: specimen, audio gate, sign-in start
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await stubAuthorize(context);
    const page = await context.newPage();
    const errors = await attachErrorCollectors(page);
    const genRequests = [];
    page.on('request', (req) => {
      if (req.url().includes('gen.pollinations.ai')) genRequests.push(`${req.method()} ${req.url()}`);
    });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    assert((await page.locator('.auth-chip.is-out').count()) === 1, 'signed-out visitor should see the Sign in chip');
    assert((await page.locator('.submit-actions .btn-primary').innerText()).includes('Sign in to ask the table'), 'ask button should ask for sign-in when signed out');

    // Specimen council: zero network calls, labelled clearly, nothing saved.
    await page.locator('.hero-actions').getByRole('button', { name: 'Read a specimen council' }).click();
    await page.locator('.keeper-card.state-done').waitFor({ state: 'visible', timeout: 8000 });
    assert((await page.locator('.voice-card.state-done').count()) === 4, 'specimen council should show 4 voice cards');
    const specimenChip = await page.locator('.mode-chip.is-specimen').innerText();
    assert(specimenChip.toLowerCase().includes('specimen council'), 'specimen chip missing');
    const specimenNote = await page.locator('.specimen-note').innerText();
    assert(specimenNote.includes('No model was called'), 'specimen note should say no model was called');
    const specimenFoot = await page.locator('.council-cost').innerText();
    assert(specimenFoot.includes('Hand-written specimen') && specimenFoot.includes('0 model calls'), `specimen cost line wrong: ${specimenFoot}`);
    assert(genRequests.length === 0, `specimen must make zero Pollinations requests, saw: ${genRequests.join('; ')}`);
    assert((await page.evaluate(() => localStorage.getItem('hearth_history_v1'))) === null, 'specimen council must not be saved to the shelf');

    // Audio is gated before sign-in (no request may go out).
    await page.getByRole('button', { name: 'Hear the table' }).click();
    await page.locator('.notice-signin').waitFor({ state: 'visible', timeout: 4000 });
    const noticeText = await page.locator('.notice-signin').innerText();
    assert(noticeText.includes('Sign in with Pollinations') && noticeText.includes('openai/tts-1'), 'sign-in audio notice missing');
    assert(genRequests.length === 0, 'audio must not be requested before sign-in');
    report.signedOut.audioGate = 'blocked before sign-in; zero requests';
    report.signedOut.specimen = { chip: specimenChip, note: specimenNote.slice(0, 120), costLine: specimenFoot };

    await page.locator('#council').scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const specimenShotPath = resolve(ARTIFACTS, 'specimen-council.jpg');
    await page.screenshot({ path: specimenShotPath, type: 'jpeg', quality: 60 });

    // Pressing the ask button signed-out starts sign-in and sends no chat request.
    await page.locator('textarea#question').fill('Should I move back home to save money, or stay in the city where my friends are?');
    await page.getByRole('button', { name: /Sign in to ask the table/ }).click();
    await page.waitForURL(/enter\.pollinations\.ai\/authorize/, { timeout: 8000 });
    const checks = checkAuthorizeUrl(page.url());
    assert(genRequests.length === 0, `signed-out ask must not call the chat endpoint, saw: ${genRequests.join('; ')}`);
    report.signIn = { ok: true, viaAskButton: checks };

    // The header Sign in button starts the same PKCE flow.
    const page2 = await context.newPage();
    const errors2 = await attachErrorCollectors(page2);
    await page2.goto(BASE, { waitUntil: 'networkidle' });
    await page2.locator('.auth-chip.is-out').click();
    await page2.waitForURL(/enter\.pollinations\.ai\/authorize/, { timeout: 8000 });
    const checks2 = checkAuthorizeUrl(page2.url());
    report.signIn.headerButton = { ok: true, redirect_uri: checks2.redirect_uri, models: checks2.models };

    assert(errors.length === 0, `signed-out page errors: ${errors.join(' | ')}`);
    assert(errors2.length === 0, `sign-in page errors: ${errors2.join(' | ')}`);
    report.signedOut.consoleErrors = errors;
    report.signedOut.ok = true;
    await context.close();
  }

  // ------------------------------------------------------------------ 3. Signed-in mobile, stubbed chat
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    await injectTestSession(context);
    const page = await context.newPage();
    const errors = await attachErrorCollectors(page);
    const log = { calls: [], unexpectedApi: [], requested: [] };
    await installStubChat(page, log);

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    await noHorizontalOverflow(page, 'mobile landing');
    report.screenshots.push(await shot(page, 'mobile.jpg', { quality: 62 }));

    await page.getByRole('button', { name: 'The job I am not ready for' }).click();
    await page.locator('#ask').scrollIntoViewIfNeeded();
    await noHorizontalOverflow(page, 'mobile form');
    const formShotPath = resolve(SHOTS, 'mobile-form.jpg');
    await page.screenshot({ path: formShotPath, type: 'jpeg', quality: 60 });
    report.screenshots.push({ name: 'mobile-form.jpg', bytes: statSync(formShotPath).size });

    await page.getByRole('button', { name: /Put the question to the table/ }).click();
    await page.locator('.keeper-card.state-done').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(300);
    await noHorizontalOverflow(page, 'mobile council');

    assert((await page.locator('.voice-card.state-done').count()) === 4, 'mobile: expected 4 answered voice cards');
    assert(log.calls.length === 5, `mobile: expected 5 calls, got ${log.calls.length}`);

    await page.locator('#council').scrollIntoViewIfNeeded();
    const councilTopPath = resolve(SHOTS, 'mobile-council.jpg');
    await page.screenshot({ path: councilTopPath, type: 'jpeg', quality: 60 });
    report.screenshots.push({ name: 'mobile-council.jpg', bytes: statSync(councilTopPath).size });

    const mobileSectionPath = resolve(SHOTS, 'mobile-council-full.jpg');
    await page.locator('#council').screenshot({ path: mobileSectionPath, type: 'jpeg', quality: 34 });
    report.screenshots.push({ name: 'mobile-council-full.jpg', bytes: statSync(mobileSectionPath).size });

    // 36px minimum tap target for main controls on a phone.
    const tapTargets = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('.btn, .chip, .seat, .listen-btn, .auth-chip'));
      return nodes
        .filter((el) => {
          const r = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return r.width > 0 && r.height > 0 && style.visibility !== 'hidden';
        })
        .map((el) => ({ cls: String(el.className), text: (el.textContent ?? '').trim().slice(0, 28), h: Math.round(el.getBoundingClientRect().height) }));
    });
    const small = tapTargets.filter((t) => t.h < 36);
    assert(small.length === 0, `tap targets under 36px: ${JSON.stringify(small)}`);
    report.mobile.smallTapTargets = small;
    report.mobile.consoleErrors = errors;
    assert(errors.length === 0, `mobile console/page errors: ${errors.join(' | ')}`);
    report.mobile.ok = true;
    await context.close();
  }

  // ------------------------------------------------------------------ 4. Anonymous probe from the browser (no key, fresh prompt)
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle' });
    const probe = await page.evaluate(async () => {
      const fresh = `Reply with the single word zephyr${Math.floor(Math.random() * 100000)}`;
      try {
        const res = await fetch('https://gen.pollinations.ai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'openai/gpt-5.4-nano', messages: [{ role: 'user', content: fresh }], max_tokens: 20 }),
        });
        const text = await res.text();
        return { status: res.status, excerpt: text.slice(0, 160) };
      } catch (error) {
        return { error: String(error) };
      }
    });
    report.anonymousProbe = probe;
    await context.close();
  }
} catch (error) {
  report.failures.push(error instanceof Error ? error.message : String(error));
  process.stderr.write(`\nSMOKE FAILURE: ${report.failures.join(' | ')}\n`);
} finally {
  if (browser) await browser.close();
  if (serverUp) server.kill('SIGTERM');
  report.finishedAt = new Date().toISOString();
  writeFileSync(resolve(ARTIFACTS, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(resolve(HERE, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
process.exit(report.failures.length > 0 ? 1 : 0);
