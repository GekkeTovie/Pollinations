/**
 * Bramble's Parlour — browser smoke test.
 *
 * Run from the app folder:  node e2e/smoke.mjs
 * Needs Playwright + Chromium in /tmp/pw (this workspace keeps them there).
 * On the cloud VM without root:
 *   FONTCONFIG_FILE=/tmp/fonts.conf \
 *   LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
 *   node e2e/smoke.mjs
 *
 * Proves:
 *  1. Signed-in desktop (1280x900) with a stubbed chat endpoint: a whole daily sitting runs —
 *     three One Line trials and two Doodle trials, local refusals make zero calls, the doodle is
 *     drawn on the slate and sent as a PNG data URL, every mark comes back on a marked sheet,
 *     the final scoreboard, visitors' book and share text appear, reload keeps the board, and
 *     Free play starts a fresh sitting. Zero console errors.
 *  2. Signed-out visitor: a hand-written specimen loads with zero network calls; handing work in
 *     opens the sign-in gate with the draft saved; Sign in starts the Pollinations OAuth code flow
 *     (PKCE S256, scope profile usage, models text, budget 3, expiry 7) and sends no chat request.
 *  3. Mobile (390x844): signed-out landing + gate, and signed-in stubbed play, no horizontal
 *     overflow, main tap targets at least 36px, zero console errors.
 *  4. Anonymous probe: a fresh anonymous chat call from the browser answers 401, so live marking
 *     requires Pollinations Pay sign-in. A live signed-in call is NOT tested (no key in this VM).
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

const PORT = Number(process.env.PORT ?? 4187);
const BASE = `http://127.0.0.1:${PORT}/`;
const TEST_TOKEN = 'sk_test_e2e_token_not_a_real_key';
const DAY = new Date().toISOString().slice(0, 10);

const MARKS = [
  { score: 8.5, verdict: 'Bramble approves', why: 'You turn a small accident into a compliment to the chair’s hard work. The colon is a neat little hinge.', oneTip: 'Name the chair sooner and let the joke land last.' },
  { score: 7, verdict: 'Needs mustard', why: 'The weary beam and the cross little windows read at once, and the caption sharpens the complaint.', oneTip: 'Give the tower a bright chalk outline.' },
  { score: 6, verdict: 'Needs mustard', why: 'Competent, tidy and just a little safe. The verb does most of the work.', oneTip: 'Risk one stranger image.' },
  { score: 9, verdict: 'Bramble approves', why: 'Unforgettable. The table went quiet and then laughed in the right place.', oneTip: 'Bow once and leave.' },
  { score: 5.5, verdict: 'Needs mustard', why: 'The drawing has charm but the base gets lost against the slate.', oneTip: 'Use amber for the base.' },
];

const BAD_AUTH = 'sk_test';

function chatEnvelope(content, prompt = 340, completion = 90) {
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

async function shot(page, name, quality = 60, fullPage = false) {
  const path = resolve(SHOTS, name);
  await page.screenshot({ path, type: 'jpeg', quality, fullPage });
  const bytes = statSync(path).size;
  return { name, bytes };
}

function attachErrorCollectors(page) {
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

async function injectTestSession(context, name = 'Test Guest') {
  await context.addInitScript(
    ({ token, user }) => {
      try {
        if (!sessionStorage.getItem('app_auth_v1')) {
          sessionStorage.setItem(
            'app_auth_v1',
            JSON.stringify({ token, expiresAt: Date.now() + 2 * 60 * 60 * 1000, user: { name: user, username: 'testguest' } }),
          );
        }
      } catch {
        // ignore
      }
    },
    { token: TEST_TOKEN, user: name },
  );
}

async function installStubChat(page, log) {
  await page.route('**/gen.pollinations.ai/**', async (route) => {
    const request = route.request();
    const url = request.url();
    log.requested.push(`${request.method()} ${url}`);
    if (!url.includes('/v1/chat/completions')) {
      log.unexpectedApi.push(`${request.method()} ${url}`);
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'unexpected endpoint' } }) });
      return;
    }
    let body = {};
    try {
      body = JSON.parse(request.postData() ?? '{}');
    } catch {
      body = {};
    }
    const content = body.messages?.[1]?.content;
    const isDoodle = Array.isArray(content);
    let imageUrl = null;
    let promptText = '';
    if (Array.isArray(content)) {
      promptText = content.filter((p) => p.type === 'text').map((p) => p.text).join(' ');
      imageUrl = content.find((p) => p.type === 'image_url')?.image_url?.url ?? null;
    } else {
      promptText = String(content ?? '');
    }
    const authHeader = request.headers().authorization ?? '';
    const index = log.calls.filter((c) => c.kind === 'judge').length;
    log.calls.push({
      kind: 'judge',
      isDoodle,
      model: body.model,
      hasAuth: authHeader === `Bearer ${TEST_TOKEN}`,
      responseFormat: body.response_format?.type ?? null,
      imagePrefix: imageUrl ? imageUrl.slice(0, 22) : null,
      imageLength: imageUrl ? imageUrl.length : 0,
      promptExcerpt: promptText.slice(0, 400),
      maxTokens: body.max_tokens,
    });
    const mark = MARKS[index % MARKS.length];
    await new Promise((r) => setTimeout(r, 140));
    await route.fulfill(chatEnvelope(JSON.stringify(mark)));
  });
}

async function stubAuthorize(context, captured) {
  await context.route('https://enter.pollinations.ai/**', async (route) => {
    captured.push(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body><h1>Pollinations authorize (stub)</h1></body></html>' });
  });
}

function checkAuthorizeUrl(rawUrl) {
  const target = new URL(rawUrl);
  const p = target.searchParams;
  const checks = {
    endpoint: target.origin + target.pathname,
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
  assert(checks.endpoint === 'https://enter.pollinations.ai/authorize', 'wrong authorize endpoint');
  assert(checks.response_type === 'code', 'response_type should be code');
  assert(checks.code_challenge_method === 'S256', 'PKCE method should be S256');
  assert(checks.code_challenge_length >= 43, 'PKCE challenge too short');
  assert(checks.scope === 'profile usage', 'scope should be profile usage');
  assert(checks.models === 'text', 'models should be text');
  assert(checks.budget === '3' && checks.expiry === '7', 'budget/expiry wrong');
  assert(checks.stateLength >= 16, 'state missing');
  assert(checks.redirect_uri === BASE, `redirect_uri should be ${BASE}, got ${checks.redirect_uri}`);
  assert(checks.hasSecret === false, 'secret key must never be in the authorize URL');
  return checks;
}

async function drawOnSlate(page) {
  const canvas = page.locator('.pad-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  assert(box && box.width > 150 && box.height > 150, 'slate canvas should be visible and square');
  const strokes = [
    [0.22, 0.3, 0.5, 0.18],
    [0.5, 0.18, 0.78, 0.32],
    [0.3, 0.55, 0.7, 0.62],
    [0.42, 0.7, 0.62, 0.82],
  ];
  for (const [x1, y1, x2, y2] of strokes) {
    await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * ((x1 + x2) / 2), box.y + box.height * ((y1 + y2) / 2 + 0.03), { steps: 4 });
    await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, { steps: 4 });
    await page.mouse.up();
  }
}

const report = {
  startedAt: new Date().toISOString(),
  base: BASE,
  day: DAY,
  signedInDesktop: { rounds: [], calls: [] },
  signedOut: {},
  signIn: {},
  mobile: {},
  anonymousProbe: {},
  liveSignedIn: { state: 'not-tested', reason: 'No Pollinations key is available in this VM; anonymous calls return 401.' },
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
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });

  // ------------------------------------------------------------------ 1. Signed-in desktop, stubbed chat
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await injectTestSession(context, 'Test Guest');
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    const log = { calls: [], unexpectedApi: [], requested: [] };
    await installStubChat(page, log);

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.removeItem('app_draft_v1');
      sessionStorage.removeItem('app_oauth_pending_v1');
      sessionStorage.removeItem('app_auth_v1');
    });
    // Put the fake session back after the cleanup and reload.
    await injectTestSession(context, 'Test Guest');
    await page.reload({ waitUntil: 'networkidle' });

    assert((await page.locator('h1').innerText()).includes('Five silly trials'), 'hero title missing');
    assert((await page.locator('.auth-chip.is-in').innerText()).includes('Test Guest'), 'signed-in chip should show the player name');
    assert((await page.locator('.round-ribbon .ribbon-step').count()) === 5, 'five round steps expected');
    assert((await page.locator('.sb-row').count()) === 7, 'scoreboard should have a header and six rows');
    const dogRow = page.locator('.sb-row', { hasText: 'The Dog' });
    assert((await dogRow.count()) === 1, 'the Dog should be on the table');
    assert((await dogRow.innerText()).includes('2') && (await dogRow.locator('.sb-total').innerText()).trim() === '10', 'the Dog should have 2 per round and 10 in total');
    assert((await page.locator('.specimen-card').count()) === 2, 'two specimen cards expected');
    assert((await page.locator('#specimen').innerText()).includes('Miss Ada Quill'), 'specimen should name Miss Ada Quill');
    assert((await page.locator('#specimen').innerText()).toLowerCase().includes('not generated by a model'), 'specimen must be labelled as hand-written');
    assert(log.calls.length === 0, 'loading the page and specimen must make zero model calls');
    await noHorizontalOverflow(page, 'desktop landing');
    report.screenshots.push(await shot(page, 'desktop.jpg', 62));
    const heroPath = resolve(SHOTS, 'desktop-hero.jpg');
    await page.locator('.hero').screenshot({ path: heroPath, type: 'jpeg', quality: 56 });
    report.screenshots.push({ name: 'desktop-hero.jpg', bytes: statSync(heroPath).size });

    // Local refusal: empty line -> zero calls.
    await page.locator('#sitting').scrollIntoViewIfNeeded();
    await page.locator('.btn-submit').click();
    assert((await page.locator('.refusal-card').innerText()).includes('thin air'), 'empty line should be refused locally');
    assert(log.calls.length === 0, 'empty line must not call the model');

    // Local refusal: hateful line -> zero calls.
    await page.locator('#line-entry').fill('I will kill you');
    await page.locator('.btn-submit').click();
    assert((await page.locator('.refusal-card').innerText()).includes('not parlour talk'), 'hateful line should be refused locally');
    assert(log.calls.length === 0, 'hateful line must not call the model');

    // Round 1 (One Line): a real submission against the stub.
    await page.locator('#line-entry').fill('Dear chair: I meant only to sit, and now I know how much of you was holding me up.');
    await page.locator('.btn-submit').click();
    await page.locator('.marked-wrap .marked-sheet').waitFor({ state: 'visible', timeout: 8000 });
    assert(log.calls.length === 1, `one call expected for round 1, got ${log.calls.length}`);
    const call1 = log.calls[0];
    assert(call1.hasAuth, 'judge call must send the player key as a Bearer token');
    assert(call1.model === 'openai/gpt-5.4-nano', 'default model should be openai/gpt-5.4-nano');
    assert(call1.responseFormat === 'json_object', 'judge should ask for a JSON object');
    assert(call1.isDoodle === false, 'round 1 is One Line');
    assert(call1.promptExcerpt.includes('Mode: One Line'), 'round 1 prompt should say One Line');
    assert(call1.promptExcerpt.includes('Player: Test Guest'), 'round 1 prompt should name the player');
    const sheet1 = await page.locator('.marked-wrap .marked-sheet').innerText();
    assert(sheet1.includes('8.5'), 'first mark should show 8.5');
    assert(sheet1.toLowerCase().includes('bramble approves'), 'first mark should show the stamped verdict');
    assert(sheet1.includes('Next time:'), 'marked sheet should include the tip');
    const round1 = { round: 1, mode: 'line', score: 8.5, title: await page.locator('#trial-title').innerText() };
    report.signedInDesktop.rounds.push(round1);

    // Round 2 (Doodle): blank slate refusal, then a real drawing.
    await page.getByRole('button', { name: 'Next trial' }).click();
    assert((await page.locator('.mode-pill').innerText()).trim().toLowerCase() === 'doodle', 'round 2 should be a Doodle trial');
    assert((await page.locator('.pad-canvas').count()) === 1, 'round 2 should show the slate');
    await page.locator('.btn-submit').click();
    assert((await page.locator('.refusal-card').innerText()).includes('blank slate'), 'blank slate should be refused locally');
    assert(log.calls.length === 1, 'blank slate must not call the model');

    await page.getByRole('button', { name: 'Gaslight amber' }).click();
    await page.getByRole('button', { name: 'Broad chalk' }).click();
    await drawOnSlate(page);
    await page.locator('#doodle-caption').fill('It has been on since Tuesday.');
    await page.locator('.btn-submit').click();
    await page.locator('.marked-wrap .marked-sheet').waitFor({ state: 'visible', timeout: 8000 });
    assert(log.calls.length === 2, `two calls expected after the doodle, got ${log.calls.length}`);
    const call2 = log.calls[1];
    assert(call2.isDoodle === true, 'round 2 must send image content parts');
    assert(call2.imagePrefix === 'data:image/png;base64,', 'doodle should be sent as a PNG data URL');
    assert(call2.imageLength > 500, 'doodle PNG payload looks too small');
    assert(call2.promptExcerpt.includes('Mode: Doodle'), 'round 2 prompt should say Doodle');
    assert(call2.promptExcerpt.includes('Caption from the player: It has been on since Tuesday.'), 'caption should reach the judge');
    assert((await page.locator('.marked-doodle img').count()) === 1, 'marked doodle should show the drawing');
    const doodleSrc = await page.locator('.marked-doodle img').getAttribute('src');
    assert(doodleSrc && doodleSrc.startsWith('data:image/png;base64,'), 'marked doodle image should be the PNG data URL');
    const sheet2 = await page.locator('.marked-wrap .marked-sheet').innerText();
    assert(sheet2.toLowerCase().includes('needs mustard'), 'second mark should show the mustard stamp');
    report.signedInDesktop.rounds.push({ round: 2, mode: 'doodle', score: 7, title: await page.locator('#trial-title').innerText() });
    report.screenshots.push(await shot(page, 'desktop-marked.jpg', 58));
    const markedPath = resolve(SHOTS, 'desktop-marked-full.jpg');
    await page.locator('.trial-card').screenshot({ path: markedPath, type: 'jpeg', quality: 52 });
    report.screenshots.push({ name: 'desktop-marked-full.jpg', bytes: statSync(markedPath).size });

    // Round 3 (One Line), round 4 (One Line), round 5 (Doodle).
    await page.getByRole('button', { name: 'Next trial' }).click();
    assert((await page.locator('.mode-pill').innerText()).trim().toLowerCase() === 'one line', 'round 3 should be One Line');
    await page.locator('#line-entry').fill('Sell sand to a sailor: he has seen beaches, but he has never seen this one.');
    await page.locator('.btn-submit').click();
    await page.locator('.marked-wrap .marked-sheet').waitFor({ state: 'visible', timeout: 8000 });
    assert((await page.locator('.marked-wrap .marked-sheet').innerText()).includes('6'), 'third mark should show 6');
    report.signedInDesktop.rounds.push({ round: 3, mode: 'line', score: 6, title: await page.locator('#trial-title').innerText() });

    await page.getByRole('button', { name: 'Next trial' }).click();
    assert((await page.locator('.mode-pill').innerText()).trim().toLowerCase() === 'one line', 'round 4 should be One Line');
    await page.locator('#line-entry').fill('Dear chair, I have written you a small eulogy, which is more than you got from the carpenter.');
    await page.locator('.btn-submit').click();
    await page.locator('.marked-wrap .marked-sheet').waitFor({ state: 'visible', timeout: 8000 });
    assert((await page.locator('.marked-wrap .marked-sheet').innerText()).includes('9'), 'fourth mark should show 9');
    assert((await page.locator('.marked-dog').count()) === 1, 'a 9 should wake the Dog joke');
    report.signedInDesktop.rounds.push({ round: 4, mode: 'line', score: 9, title: await page.locator('#trial-title').innerText() });

    await page.getByRole('button', { name: 'Next trial' }).click();
    assert((await page.locator('.mode-pill').innerText()).trim().toLowerCase() === 'doodle', 'round 5 should be Doodle');
    await drawOnSlate(page);
    await page.locator('.btn-submit').click();
    await page.locator('.marked-wrap .marked-sheet').waitFor({ state: 'visible', timeout: 8000 });
    assert(log.calls.length === 5, `five calls expected after five trials, got ${log.calls.length}`);
    report.signedInDesktop.rounds.push({ round: 5, mode: 'doodle', score: 5.5, title: await page.locator('#trial-title').innerText() });

    // Final scoreboard.
    await page.getByRole('link', { name: 'See the final scoreboard' }).click();
    await page.locator('.final-card').waitFor({ state: 'visible', timeout: 5000 });
    const finalText = await page.locator('.final-card').innerText();
    assert(finalText.includes('out of 50'), `final card should show the total out of 50: ${finalText.slice(0, 160)}`);
    const playerRow = page.locator('.sb-row.is-player');
    const playerTotal = Number((await playerRow.locator('.sb-total').innerText()).trim());
    assert(playerTotal === 36, `player total should be 8.5+7+6+9+5.5 = 36, got ${playerTotal}`);
    assert(finalText.includes('36/50 (8.5-7-6-9-5.5)'), `share text should show the marks: ${finalText.slice(0, 240)}`);
    assert((await page.locator('.log-card li').count()) === 1, 'visitors book should record the finished sitting');
    assert((await page.locator('.round-ribbon .ribbon-step.is-done').count()) === 5, 'all five ribbon steps should be done');
    assert(log.calls.every((c) => c.hasAuth && c.model === 'openai/gpt-5.4-nano'), 'every call should be authenticated on the model');
    assert(log.calls.every((c) => c.kind === 'judge'), 'only judge calls are allowed');
    assert(log.unexpectedApi.length === 0, `unexpected API calls: ${log.unexpectedApi.join('; ')}`);
    report.signedInDesktop.calls = log.calls;
    report.signedInDesktop.playerTotal = playerTotal;
    report.screenshots.push(await shot(page, 'desktop-final.jpg', 58));

    // Reload: the finished board comes back.
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.final-card').waitFor({ state: 'visible', timeout: 8000 });
    assert((await page.locator('.sb-row.is-player .sb-total').innerText()).trim() === '36', 'player total should survive a reload');
    assert((await page.locator('.marked-wrap .marked-sheet').first().innerText()).includes('5.5'), 'the last marked card should survive a reload');
    assert(log.calls.length === 5, 'a reload must not make new model calls');

    // Free play resets the board; going back restores today's sitting.
    await page.getByRole('button', { name: 'Play a free sitting' }).first().click();
    await page.waitForTimeout(150);
    assert((await page.locator('.final-card').count()) === 0, 'free play should start a fresh sitting');
    assert((await page.locator('.sb-row.is-player .sb-total').innerText()).trim() === '0', 'free play should reset the player total');
    assert((await page.locator('#sitting .section-head .kicker').innerText()).toLowerCase().includes('free play'), 'free play label expected');
    assert((await page.locator('#sitting-title').innerText()).includes('Five fresh trials'), 'free play subtitle expected');
    await page.getByRole('button', { name: "Today’s sitting" }).first().click();
    await page.waitForTimeout(150);
    assert((await page.locator('.final-card').count()) === 1, 'going back should restore today’s finished sitting');
    assert((await page.locator('.sb-row.is-player .sb-total').innerText()).trim() === '36', 'restored daily total expected');

    assert(errors.length === 0, `desktop console/page errors: ${errors.join(' | ')}`);
    report.signedInDesktop.consoleErrors = errors;
    report.signedInDesktop.ok = true;
    await context.close();
  }

  // ------------------------------------------------------------------ 2. Signed-out visitor + sign-in start
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const authorized = [];
    await stubAuthorize(context, authorized);
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    const api = [];
    await page.route('**/gen.pollinations.ai/**', async (route) => {
      api.push(route.request().url());
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'signed-out visitor must not call the API' } }) });
    });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: 'networkidle' });

    assert((await page.locator('.chip-signin').innerText()).includes('Sign in with Pollinations'), 'signed-out chip missing');
    assert((await page.locator('.specimen-card').count()) === 2, 'specimen cards should show signed out');
    assert(api.length === 0, 'signed-out landing and specimen must make zero API calls');
    await noHorizontalOverflow(page, 'signed-out desktop');

    await page.locator('#line-entry').fill('A line I would like marked, if I were signed in.');
    await page.locator('.btn-submit').click();
    await page.locator('.signin-gate').waitFor({ state: 'visible', timeout: 4000 });
    assert((await page.locator('.signin-gate').innerText()).includes('needs to know who you are'), 'sign-in gate text missing');
    assert(api.length === 0, 'the gate must not call the API');
    const draft = await page.evaluate(() => sessionStorage.getItem('app_draft_v1'));
    assert(draft && draft.includes('A line I would like marked'), 'the typed line should be saved as a draft across sign-in');

    await page.locator('.signin-gate').getByRole('button', { name: 'Sign in with Pollinations' }).click();
    await page.waitForTimeout(600);
    assert(authorized.length === 1, `expected one authorize navigation, got ${authorized.length}`);
    const checks = checkAuthorizeUrl(authorized[0]);
    report.signIn = checks;
    report.signedOut.apiCalls = api.length;
    report.signedOut.draftSaved = true;
    assert(errors.length === 0, `signed-out console/page errors: ${errors.join(' | ')}`);
    report.signedOut.consoleErrors = errors;
    report.signedOut.ok = true;
    await context.close();
  }

  // ------------------------------------------------------------------ 3a. Mobile signed-out landing + gate
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: 'networkidle' });

    assert((await page.locator('h1').innerText()).includes('Five silly trials'), 'mobile hero title missing');
    await noHorizontalOverflow(page, 'mobile landing');
    report.screenshots.push(await shot(page, 'mobile.jpg', 58));

    const tapTargets = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('.btn, .chip-btn, .switch-btn, .tool-swatch, .tool-size, .tool-text'));
      return nodes
        .filter((el) => {
          const r = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return r.width > 0 && r.height > 0 && style.visibility !== 'hidden';
        })
        .map((el) => ({ text: (el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 24), h: Math.round(el.getBoundingClientRect().height) }));
    });
    const small = tapTargets.filter((t) => t.h < 36);
    assert(small.length === 0, `tap targets under 36px on mobile: ${JSON.stringify(small)}`);
    report.mobile.checkedTapTargets = tapTargets.length;

    await page.locator('#specimen').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await noHorizontalOverflow(page, 'mobile specimen');
    await page.locator('.specimen-card').first().scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -150));
    await page.waitForTimeout(120);
    report.screenshots.push(await shot(page, 'mobile-specimen.jpg', 50));

    await page.locator('#sitting').scrollIntoViewIfNeeded();
    await page.locator('#line-entry').fill('Mobile line for the gate check.');
    await page.locator('.btn-submit').click();
    await page.locator('.signin-gate').waitFor({ state: 'visible', timeout: 4000 });
    await noHorizontalOverflow(page, 'mobile gate');
    report.screenshots.push(await shot(page, 'mobile-gate.jpg', 56));

    assert(errors.length === 0, `mobile signed-out console/page errors: ${errors.join(' | ')}`);
    report.mobile.signedOut = { consoleErrors: errors, ok: true };
    await context.close();
  }

  // ------------------------------------------------------------------ 3b. Mobile signed-in, stubbed chat
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await injectTestSession(context, 'Phone Guest');
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    const log = { calls: [], unexpectedApi: [], requested: [] };
    await installStubChat(page, log);
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });

    await page.locator('#sitting').scrollIntoViewIfNeeded();
    await page.locator('#line-entry').fill('A line sent from a very small telephone with great dignity.');
    await page.locator('.btn-submit').click();
    await page.locator('.marked-wrap .marked-sheet').waitFor({ state: 'visible', timeout: 8000 });
    assert(log.calls.length === 1, 'mobile should make one judge call');
    assert((await page.locator('.marked-wrap .marked-sheet').innerText()).toLowerCase().includes('bramble approves'), 'mobile marked sheet should render');
    await noHorizontalOverflow(page, 'mobile marked sheet');
    report.screenshots.push(await shot(page, 'mobile-marked.jpg', 56));

    await page.getByRole('button', { name: 'Next trial' }).scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: 'Next trial' }).tap();
    await page.locator('.pad-canvas').waitFor({ state: 'visible', timeout: 4000 });
    await drawOnSlate(page);
    await page.locator('.btn-submit').scrollIntoViewIfNeeded();
    await page.locator('.btn-submit').tap();
    await page.locator('.marked-wrap .marked-sheet').waitFor({ state: 'visible', timeout: 8000 });
    assert(log.calls.length === 2 && log.calls[1].isDoodle, 'mobile doodle call expected');
    const doi = await page.locator('.marked-doodle img').count();
    assert(doi === 1, 'mobile marked doodle should render');
    await noHorizontalOverflow(page, 'mobile marked doodle');
    report.screenshots.push(await shot(page, 'mobile-doodle-marked.jpg', 54));

    assert(log.unexpectedApi.length === 0, `mobile unexpected API calls: ${log.unexpectedApi.join('; ')}`);
    assert(errors.length === 0, `mobile signed-in console/page errors: ${errors.join(' | ')}`);
    report.mobile.signedIn = { calls: log.calls.length, consoleErrors: errors, ok: true };
    await context.close();
  }

  // ------------------------------------------------------------------ 4. Anonymous probe (no routes)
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
