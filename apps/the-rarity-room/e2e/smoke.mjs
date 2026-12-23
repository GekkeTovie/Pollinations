/**
 * The Rarity Room — browser smoke test.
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
 *  1. Signed-out visitor (desktop 1280x900): the room loads, the sign-in button starts the
 *     Pollinations OAuth code flow with PKCE and the right params, and the hand-written specimen
 *     sitting plays all five cards to a 292/500 ledger with zero network calls and zero archive writes.
 *  2. Signed-in desktop with a stubbed chat endpoint: a full live night runs (valid, invalid,
 *     partial marks, a bad-JSON repair retry, cached panels, reload resume), the ledger shows
 *     292/500, 2 sashes, the share grid, the usage/cost line, the archive entry and the copy button.
 *  3. Mobile (390x844) signed-in stub: a full night runs without horizontal overflow or small tap targets.
 *  4. Anonymous probe: a fresh anonymous chat call from the browser is recorded in the report.
 *     A real signed-in night is NOT tested here (no Pollinations key exists in this VM).
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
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

const PORT = Number(process.env.PORT ?? 4178);
const BASE = `http://127.0.0.1:${PORT}/`;
const TEST_TOKEN = 'sk_test_rarity_room_0000000000000000';
const SHOT_LIMIT = 250 * 1024;

const deck = JSON.parse(readFileSync(resolve(ROOT, 'community/question-deck.json'), 'utf8'));
const now = new Date();
const todayKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
const dayNumber = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86_400_000);
const todaysSitting = deck.sittings[((dayNumber % deck.sittings.length) + deck.sittings.length) % deck.sittings.length];

const Q_ANSWERS = [
  { answer: 'carrot', validity: true, reason: 'Carrot is a vegetable and it sweetens a soup.', remark: 'Carrot. Sweet, orange and correct.' },
  { answer: 'a brick', validity: false, reason: 'A brick is not something you add to soup, I am afraid.', remark: 'A brick! Hearty, but no.' },
  { answer: 'gazpacho', validity: 'partial', reason: 'Gazpacho is right, though say plainly that it is served cold.', remark: 'Gazpacho. Chilled, Spanish and nearly there.' },
  { answer: 'dash', validity: true, reason: 'A dash is a small amount of liquid, so the answer stands.', remark: 'A dash. Small, exact and correct.' },
  { answer: 'a silver tureen', validity: true, reason: 'A tureen is a container used to serve soup.', remark: 'A silver tureen! Grand and entirely correct.' },
];

/** Panels handed out in order: one per valid card (card 1, 3, 4, 5). */
const PANELS = [
  // Card 1 ("carrot"): nothing like carrot -> 0 matches -> 100 points, rarest.
  [
    'onion', 'onion', 'onion', 'onion', 'onion', 'potato', 'potato', 'potato', 'potato', 'corn', 'corn', 'corn',
    'sweet potato', 'sweet potato', 'peas', 'peas', 'peas', 'pumpkin', 'pumpkin', 'parsnip', 'parsnip', 'beetroot',
    'turnip', 'leek',
  ],
  // Card 3 ("gazpacho"): 14 exact matches -> 14/24 -> 42 points, ordinary.
  [
    'gazpacho', 'gazpacho', 'gazpacho', 'gazpacho', 'gazpacho', 'gazpacho', 'gazpacho', 'gazpacho', 'gazpacho',
    'gazpacho', 'gazpacho', 'gazpacho', 'gazpacho', 'gazpacho', 'vichyssoise', 'vichyssoise', 'vichyssoise',
    'vichyssoise', 'soup', 'soup', 'soup', 'cold soup', 'cold soup', 'cold soup',
  ],
  // Card 4 ("dash"): no match -> 100 points, rarest.
  [
    'drop', 'drop', 'drop', 'drop', 'drop', 'drop', 'drop', 'drop', 'splash', 'splash', 'splash', 'splash', 'splash',
    'drip', 'drip', 'drip', 'drip', 'drip', 'spoonful', 'spoonful', 'spoonful', 'trickle', 'trickle', 'trickle',
  ],
  // Card 5 ("a silver tureen"): all 24 say "a tureen" -> 24 half matches -> 12/24 -> 50 points, uncommon.
  Array.from({ length: 24 }, () => 'a tureen'),
];
const EXPECTED_POINTS = [100, 0, 42, 100, 50];
const EXPECTED_TIERS = ['rarest', 'invalid', 'ordinary', 'rarest', 'uncommon'];
const EXPECTED_TOTAL = 292;
const EXPECTED_GRID = '◆×□◆○ 292/500';

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}


/** Tier badges show a glyph and a label; map the rendered text back to the tier name. */
function canonTier(text) {
  const t = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (t.includes('rarest')) return 'rarest';
  if (t.includes('uncommon')) return 'uncommon';
  if (t.includes('ordinary')) return 'ordinary';
  if (t.includes('invalid') || t.includes('not valid')) return 'invalid';
  if (t.includes('rare')) return 'rare';
  return t;
}

function chatEnvelope(content, prompt = 180, completion = 40) {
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

async function shot(page, name, options = {}) {
  const path = resolve(SHOTS, name);
  await page.screenshot({ path, type: 'jpeg', quality: options.quality ?? 62, fullPage: options.fullPage ?? false });
  const bytes = statSync(path).size;
  assert(bytes <= SHOT_LIMIT, `screenshot ${name} is ${bytes} bytes (limit ${SHOT_LIMIT})`);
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
          JSON.stringify({ token, expiresAt: Date.now() + 2 * 60 * 60 * 1000, user: { name: 'Test Guest', username: 'testguest' } }),
        );
      }
    } catch {
      // ignore
    }
  }, TEST_TOKEN);
}

/**
 * Stub the Pollinations chat endpoint. Marker or panel is told apart by the system prompt; the
 * marker is told apart by the player answer; panels are handed out in order. One deliberate bad
 * reply for the fifth card proves the JSON repair retry.
 */
async function installStubChat(page, log) {
  let panelIndex = 0;
  let violetAttempts = 0;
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
    const user = body.messages?.[1]?.content ?? '';
    const authHeader = request.headers().authorization ?? '';
    const isPanel = system.includes('crowd panel');
    const isMarker = system.includes('marker for The Rarity Room');
    if (!isPanel && !isMarker) {
      log.unexpectedApi.push(`Unknown prompt: ${system.slice(0, 60)}`);
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'unknown prompt' } }) });
      return;
    }
    const answerLine = /Player answer: (.*)\n/.exec(user);
    const answer = answerLine ? answerLine[1].trim() : '';
    log.calls.push({
      kind: isPanel ? 'panel' : 'marker',
      answer,
      model: body.model,
      hasAuth: Boolean(authHeader),
      authPrefix: authHeader.slice(0, 12),
      json: body.response_format?.type ?? null,
      maxTokens: body.max_tokens,
      temperature: body.temperature,
      system: system.slice(0, 70),
    });
    await new Promise((r) => setTimeout(r, 60));

    if (isPanel) {
      const panel = PANELS[panelIndex];
      panelIndex += 1;
      if (!panel) {
        log.unexpectedApi.push('Ran out of stubbed panels');
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'no panel left' } }) });
        return;
      }
      await route.fulfill(chatEnvelope(JSON.stringify({ answers: panel }), 140, 220));
      return;
    }

    const match = Q_ANSWERS.find((item) => item.answer.toLowerCase() === answer.toLowerCase());
    if (!match) {
      log.unexpectedApi.push(`Unexpected marker answer: ${answer}`);
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'unknown answer' } }) });
      return;
    }
    if (match.validity === true && answer.toLowerCase() === 'a silver tureen') {
      violetAttempts += 1;
      if (violetAttempts === 1) {
        // Broken JSON on purpose: chatJson must reject it and retry once.
        await route.fulfill(chatEnvelope('I am afraid I cannot answer in JSON today.', 150, 12));
        return;
      }
    }
    await route.fulfill(
      chatEnvelope(JSON.stringify({ valid: match.validity, reason: match.reason, remark: match.remark }), 210, 55),
    );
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
    state: p.get('state'),
    redirect_uri: p.get('redirect_uri'),
    hasSecret: target.toString().includes('sk_'),
  };
  assert(checks.host === 'https://enter.pollinations.ai/authorize', 'wrong authorize endpoint');
  assert(checks.response_type === 'code', 'response_type should be code');
  assert(checks.code_challenge_method === 'S256', 'PKCE method should be S256');
  assert(checks.code_challenge_length >= 43, 'PKCE challenge too short');
  assert(checks.scope === 'profile usage', 'scope should be profile usage');
  assert(checks.models === 'text', 'models should be text');
  assert(checks.budget === '3' && checks.expiry === '7', 'budget/expiry wrong');
  assert((checks.state ?? '').length >= 16, 'state missing');
  assert(checks.redirect_uri === BASE, `redirect_uri should be ${BASE}, got ${checks.redirect_uri}`);
  assert(checks.hasSecret === false, 'secret key must never be in the authorize URL');
  return checks;
}

const report = {
  startedAt: new Date().toISOString(),
  base: BASE,
  dateKey: todayKey,
  todaySitting: { number: ((dayNumber % deck.sittings.length) + deck.sittings.length) % deck.sittings.length + 1, id: todaysSitting.id, title: todaysSitting.title },
  signedOut: {},
  specimen: {},
  signedInDesktop: {},
  mobile: {},
  anonymousProbe: {},
  liveSignedIn: { state: 'not-tested', reason: 'No Pollinations key exists in this VM. Anonymous calls return 401; live model replies are stubbed.' },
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

  // ------------------------------------------------------------------ 1. Signed-out visitor + OAuth + specimen
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await stubAuthorize(context);
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    const api = [];
    page.on('request', (request) => {
      if (request.url().includes('gen.pollinations.ai')) api.push(request.url());
    });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: 'networkidle' });

    const h1 = await page.locator('h1').innerText();
    assert(h1.includes('Five open questions') && h1.includes('rarest right answer takes the sash'), 'hero title missing');
    assert((await page.locator('.header-right').innerText()).includes('Sign in with Pollinations'), 'header should offer sign-in');
    assert((await page.locator('.tonights-title').innerText()).trim() === todaysSitting.title, 'tonight card should show UTC sitting title');
    assert((await page.locator('.tonights-card').innerText()).toLowerCase().includes(`no. ${report.todaySitting.number} of ${deck.sittings.length}`), 'tonight card should show sitting number');
    assert((await page.locator('.sealed-seal').count()) === 5, 'tonight card should show 5 seals');
    assert((await page.locator('.cast-card').count()) === 4, 'cast should show 4 members');
    await noHorizontalOverflow(page, 'desktop landing');
    report.screenshots.push(await shot(page, 'desktop.jpg', { quality: 64 }));

    // Primary call to action without a session starts Pollinations Pay sign-in with PKCE.
    await page.getByRole('button', { name: 'Take a seat — sign in with Pollinations' }).click();
    await page.waitForURL(/enter\.pollinations\.ai\/authorize/, { timeout: 8000 });
    const authorize = checkAuthorizeUrl(page.url());
    // sessionStorage belongs to the app origin, so step back to read the pending PKCE record.
    await page.goBack({ waitUntil: 'domcontentloaded' });
    const pending = await page.evaluate(() => JSON.parse(sessionStorage.getItem('app_oauth_pending_v1') ?? 'null'));
    assert(pending && (pending.verifier ?? '').length >= 43, 'PKCE verifier should be kept in sessionStorage');
    assert(pending.state === authorize.state, 'pending state should match the authorize URL state');
    assert(pending.redirectUri === BASE, 'pending redirect URI wrong');
    assert(api.length === 0, `no Pollinations API call should be made before sign-in, got ${api.length}`);
    report.signedOut.authorize = authorize;
    report.signedOut.pendingVerifierLength = pending.verifier.length;

    // Back to the room (fresh load, still signed out) and play the hand-written specimen.
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'See the specimen sitting' }).click();
    await page.locator('.specimen-banner').waitFor({ state: 'visible' });
    assert((await page.locator('.specimen-banner').innerText()).toLowerCase().includes('makes no model calls'), 'specimen banner should say no calls are made');
    assert((await page.locator('.question-prompt').innerText()).trim() === 'Name something you would find in a Victorian pocket.', 'specimen card 1 prompt wrong');

    const specimenTiers = [];
    const specimenPoints = [];
    for (let i = 0; i < 5; i += 1) {
      assert((await page.locator('.card-kicker').innerText()).toLowerCase().includes(`card ${i + 1} of 5`), `specimen card ${i + 1} kicker wrong`);
      await page.getByRole('button', { name: 'See how the panel voted' }).click();
      await page.locator('.verdict-card').waitFor({ state: 'visible' });
      assert((await page.locator('.ink-stamp').count()) === 1, `specimen card ${i + 1}: stamp missing`);
      const pointsText = await page.locator('.score-value').innerText();
      specimenPoints.push(Number(pointsText.replace('+', '')));
      specimenTiers.push(canonTier(await page.locator('.verdict-score .tier-badge').innerText()));
      if (i === 0) {
        assert((await page.locator('.panel-dot').count()) === 24, 'specimen card 1: expected 24 dots');
        assert((await page.locator('.panel-dot.dot-none').count()) === 24, 'specimen card 1: a pressed violet should match no panellist');
        await page.locator('.verdict-card').scrollIntoViewIfNeeded();
        report.screenshots.push(await shot(page, 'desktop-specimen.jpg', { quality: 60 }));
      }
      if (i === 2) {
        assert((await page.locator('.panel-dot.dot-half').count()) === 16, 'specimen card 3: expected 16 half dots');
      }
      if (i === 3) {
        assert((await page.locator('.panel-dot.dot-full').count()) === 14, 'specimen card 4: expected 14 full dots');
      }
      if (i === 4) {
        assert((await page.locator('.panel-empty-note').count()) === 1, 'specimen card 5: invalid card should not poll the panel');
        assert((await page.locator('.ink-stamp').innerText()).trim().toLowerCase() === 'not valid', 'specimen card 5 stamp should be Not valid');
      }
      await page.getByRole('button', { name: i === 4 ? 'Finish the specimen' : 'Next card' }).click();
    }
    assert(JSON.stringify(specimenTiers) === JSON.stringify(['rarest', 'rare', 'uncommon', 'ordinary', 'invalid']), `specimen tiers wrong: ${specimenTiers.join(', ')}`);
    assert(JSON.stringify(specimenPoints) === JSON.stringify([100, 83, 67, 42, 0]), `specimen points wrong: ${specimenPoints.join(', ')}`);

    const finalText = await page.locator('.final-card').innerText();
    assert((await page.locator('.final-score-value').innerText()).trim() === '292', 'specimen total should be 292');
    assert(finalText.toLowerCase().includes('specimen ledger'), 'specimen final should say it is a specimen ledger');
    assert(finalText.toLowerCase().includes('1 sash'), 'specimen final should show 1 sash');
    assert((await page.locator('.share-grid').innerText()).includes('◆◇○□× 292/500'), 'specimen share grid wrong');
    assert(finalText.includes('makes no model calls and costs nothing'), 'specimen final should state no calls and no cost');
    const archiveAfterSpecimen = await page.evaluate(() => localStorage.getItem('rarity_archive_v1'));
    assert(archiveAfterSpecimen === null, 'specimen sitting must never be saved to the archive');
    assert(api.length === 0, `specimen sitting must make zero Pollinations calls, got ${api.length}: ${api.join(' ')}`);
    await noHorizontalOverflow(page, 'desktop specimen ledger');
    await page.evaluate(() => window.scrollTo(0, 0));
    report.screenshots.push(await shot(page, 'desktop-specimen-ledger.jpg', { quality: 58 }));

    report.specimen = { tiers: specimenTiers, points: specimenPoints, total: 292, apiCalls: api.length, archiveWrites: 0 };
    report.signedOut.consoleErrors = errors;
    assert(errors.length === 0, `signed-out console/page errors: ${errors.join(' | ')}`);
    report.signedOut.ok = true;
    await context.close();
  }

  // ------------------------------------------------------------------ 2. Signed-in desktop, stubbed chat, full night
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await stubAuthorize(context);
    await injectTestSession(context);
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    const log = { calls: [], unexpectedApi: [], requested: [] };
    await installStubChat(page, log);

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.removeItem('app_draft_v1');
      sessionStorage.removeItem('app_oauth_pending_v1');
    });
    await page.reload({ waitUntil: 'networkidle' });

    assert((await page.locator('.header-right').innerText()).includes('Test Guest'), 'header should show the signed-in name');
    assert((await page.locator('.tonights-status').innerText()).includes('Signed in as Test Guest'), 'tonight card should confirm sign-in');
    assert((await page.locator('.sealed-seal').count()) === 5, 'tonight card should show 5 seals');

    // Start the live night.
    await page.getByRole('button', { name: "Take a seat at tonight's table" }).click();
    await page.locator('.question-card').waitFor({ state: 'visible' });
    assert((await page.locator('.card-kicker').innerText()).toLowerCase().includes('card 1 of 5'), 'live card 1 kicker wrong');
    assert((await page.locator('.question-prompt').innerText()).trim() === todaysSitting.questions[0].prompt, 'live card 1 should be today\'s first question');
    await noHorizontalOverflow(page, 'desktop sitting');
    report.screenshots.push(await shot(page, 'desktop-sitting.jpg', { quality: 62 }));

    // Local screen: empty and one-letter answers are refused with zero calls.
    await page.getByRole('button', { name: 'Hand it to Madame Odile' }).click();
    assert((await page.locator('#answer-error').innerText()).includes('Write an answer'), 'empty answer should be refused locally');
    await page.locator('#answer-input').fill('a');
    await page.getByRole('button', { name: 'Hand it to Madame Odile' }).click();
    assert((await page.locator('#answer-error').innerText()).includes('too short'), 'one-letter answer should be refused locally');
    assert(log.calls.length === 0, 'local refusals must make zero model calls');

    // Card 1: valid, rarest.
    await page.locator('#answer-input').fill(Q_ANSWERS[0].answer);
    await page.getByRole('button', { name: 'Hand it to Madame Odile' }).click();
    await page.locator('.verdict-card').waitFor({ state: 'visible', timeout: 15000 });
    assert((await page.locator('.ink-stamp').innerText()).trim().toLowerCase() === 'correct', 'card 1 stamp should be Correct');
    assert((await page.locator('.verdict-answer').innerText()).includes('carrot'), 'card 1 answer missing');
    assert((await page.locator('.verdict-remark').innerText()).includes('Sweet, orange and correct'), 'card 1 remark missing');
    assert((await page.locator('.score-value').innerText()).trim() === '+100', 'card 1 should score +100');
    assert(canonTier(await page.locator('.verdict-score .tier-badge').innerText()) === 'rarest', 'card 1 should be rarest');
    assert((await page.locator('.verdict-score .score-line').innerText()).includes('sash is yours'), 'card 1 sash line missing');
    assert((await page.locator('.panel-dot').count()) === 24, 'card 1 should show 24 panel dots');
    assert((await page.locator('.panel-dot.dot-none').count()) === 24, 'card 1 should have 0 matching panellists');
    assert((await page.locator('.panel-count').innerText()).includes('0 of 24 said the same'), 'card 1 panel count wrong');
    assert((await page.locator('.ribbon-done').count()) === 1, 'ribbon should show card 1 done');
    assert((await page.locator('.ribbon-done .ribbon-label').innerText()).toLowerCase().includes('+100 pts'), 'ribbon should show +100 pts');
    assert(log.calls.length === 2, `card 1 should make 2 calls (marker + panel), got ${log.calls.length}`);
    assert(log.calls.every((c) => c.hasAuth && c.authPrefix.startsWith('Bearer sk_t')), 'calls must send the player key as a Bearer token');
    assert(log.calls.every((c) => c.model === 'openai/gpt-5.4-nano' && c.json === 'json_object'), 'calls must use gpt-5.4-nano in JSON mode');
    await page.locator('.verdict-card').scrollIntoViewIfNeeded();
    report.screenshots.push(await shot(page, 'desktop-verdict.jpg', { quality: 62 }));

    // Next card, then reload: the night resumes at card 2 and card 1 stays marked with no new calls.
    await page.getByRole('button', { name: 'Next card' }).click();
    assert((await page.locator('.card-kicker').innerText()).toLowerCase().includes('card 2 of 5'), 'should move to card 2');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.question-card').waitFor({ state: 'visible' });
    assert((await page.locator('.card-kicker').innerText()).toLowerCase().includes('card 2 of 5'), 'reload should resume at card 2');
    assert((await page.locator('.ribbon-done').count()) === 1, 'reload should keep card 1 marked');
    assert(log.calls.length === 2, 'reload must not repeat model calls');

    // Card 2: invalid -> 0 points, no panel call, 1 call only.
    await page.locator('#answer-input').fill(Q_ANSWERS[1].answer);
    await page.getByRole('button', { name: 'Hand it to Madame Odile' }).click();
    await page.locator('.verdict-card').waitFor({ state: 'visible', timeout: 15000 });
    assert((await page.locator('.ink-stamp').innerText()).trim().toLowerCase() === 'not valid', 'card 2 stamp should be Not valid');
    assert((await page.locator('.score-value').innerText()).trim() === '+0', 'card 2 should score +0');
    assert(canonTier(await page.locator('.verdict-score .tier-badge').innerText()) === 'invalid', 'card 2 should be invalid');
    assert((await page.locator('.panel-empty-note').count()) === 1, 'invalid card should not poll the panel');
    assert((await page.locator('.panel-dot').count()) === 0, 'invalid card should show no dots');
    assert(log.calls.length === 3, `card 2 should make 1 call (no panel), total 3, got ${log.calls.length}`);
    await page.getByRole('button', { name: 'Next card' }).click();

    // Card 3: partial mark, ordinary answer -> 42.
    await page.locator('#answer-input').fill(Q_ANSWERS[2].answer);
    await page.getByRole('button', { name: 'Hand it to Madame Odile' }).click();
    await page.locator('.verdict-card').waitFor({ state: 'visible', timeout: 15000 });
    assert((await page.locator('.ink-stamp').innerText()).trim().toLowerCase() === 'half right', 'card 3 stamp should be Half right');
    assert((await page.locator('.score-value').innerText()).trim() === '+42', 'card 3 should score +42');
    assert(canonTier(await page.locator('.verdict-score .tier-badge').innerText()) === 'ordinary', 'card 3 should be ordinary');
    assert((await page.locator('.panel-dot.dot-full').count()) === 14, 'card 3 should show 14 full dots');
    assert((await page.locator('.panel-count').innerText()).includes('14 of 24 said the same'), 'card 3 panel count wrong');
    assert(log.calls.length === 5, `card 3 should make 2 calls, total 5, got ${log.calls.length}`);
    await page.getByRole('button', { name: 'Next card' }).click();

    // Card 4: valid, rarest -> 100.
    await page.locator('#answer-input').fill(Q_ANSWERS[3].answer);
    await page.getByRole('button', { name: 'Hand it to Madame Odile' }).click();
    await page.locator('.verdict-card').waitFor({ state: 'visible', timeout: 15000 });
    assert((await page.locator('.score-value').innerText()).trim() === '+100', 'card 4 should score +100');
    assert(canonTier(await page.locator('.verdict-score .tier-badge').innerText()) === 'rarest', 'card 4 should be rarest');
    assert(log.calls.length === 7, `card 4 should make 2 calls, total 7, got ${log.calls.length}`);
    await page.getByRole('button', { name: 'Next card' }).click();

    // Card 5: first marker reply is broken JSON, chatJson retries once; uncommon -> 50.
    await page.locator('#answer-input').fill(Q_ANSWERS[4].answer);
    await page.getByRole('button', { name: 'Hand it to Madame Odile' }).click();
    await page.locator('.verdict-card').waitFor({ state: 'visible', timeout: 15000 });
    assert((await page.locator('.ink-stamp').innerText()).trim().toLowerCase() === 'correct', 'card 5 stamp should be Correct');
    assert((await page.locator('.score-value').innerText()).trim() === '+50', 'card 5 should score +50');
    assert(canonTier(await page.locator('.verdict-score .tier-badge').innerText()) === 'uncommon', 'card 5 should be uncommon');
    assert((await page.locator('.panel-dot.dot-half').count()) === 24, 'card 5 should show 24 half dots');
    const card5Markers = log.calls.filter((c) => c.kind === 'marker' && c.answer === 'a silver tureen');
    assert(card5Markers.length === 2, `card 5 marker should be tried twice (bad JSON then good), got ${card5Markers.length}`);
    assert(log.calls.length === 10, `card 5 should make 3 calls (2 marker + 1 panel), total 10, got ${log.calls.length}`);
    assert(log.calls.filter((c) => c.kind === 'panel').length === 4, 'expected 4 panel calls in total (cached on the invalid card)');
    assert(log.unexpectedApi.length === 0, `unexpected API calls: ${log.unexpectedApi.join('; ')}`);

    // Finish the night.
    await page.getByRole('button', { name: 'Finish the night' }).click();
    await page.locator('.final-card').waitFor({ state: 'visible' });
    assert((await page.locator('.final-score-value').innerText()).trim() === String(EXPECTED_TOTAL), 'final total should be 292');
    const finalText = await page.locator('.final-card').innerText();
    assert(finalText.toLowerCase().includes('2 sashes'), 'final should show 2 sashes');
    assert((await page.locator('.final-row').count()) === 5, 'final ledger should list 5 cards');
    assert((await page.locator('.final-squares').innerText()).replace(/\s+/g, '') === '◆×□◆○', 'final squares wrong');
    assert((await page.locator('.share-grid').innerText()).includes(EXPECTED_GRID), 'live share grid wrong');
    assert(finalText.includes('10 model calls'), `usage line should state 10 calls: ${finalText.slice(-400)}`);
    assert(finalText.includes('openai/gpt-5.4-nano') && finalText.includes('$0.00'), 'usage line should show model and cost');
    const rowPoints = await page.locator('.final-row-points').allInnerTexts();
    assert(JSON.stringify(rowPoints.map((t) => Number(t.replace('+', '')))) === JSON.stringify(EXPECTED_POINTS), `final row points wrong: ${rowPoints.join(', ')}`);
    const rowBadges = await page.locator('.final-row .tier-badge').allInnerTexts();
    assert(JSON.stringify(rowBadges.map(canonTier)) === JSON.stringify(EXPECTED_TIERS), `final row tiers wrong: ${rowBadges.join(', ')}`);

    // Copy the share card.
    await page.getByRole('button', { name: 'Copy share card' }).click();
    await page.waitForFunction(() => document.querySelector('.share-head .btn')?.textContent?.includes('Copied to clipboard'));
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert(clip.includes(EXPECTED_GRID) && clip.includes('The Rarity Room'), 'clipboard should hold the share card');

    // Archive entry saved; live draft cleared.
    const stored = await page.evaluate(() => ({
      archive: JSON.parse(localStorage.getItem('rarity_archive_v1') ?? '[]'),
      draftKey: localStorage.getItem(`rarity_sitting_v1:${new Date().toISOString().slice(0, 10)}`),
    }));
    assert(stored.archive.length === 1 && stored.archive[0].total === EXPECTED_TOTAL && stored.archive[0].dateKey === todayKey, 'archive entry wrong');
    assert(stored.archive[0].grid.includes(EXPECTED_GRID), 'archive grid wrong');
    assert(stored.draftKey === null, 'finished sitting draft should be cleared');

    await noHorizontalOverflow(page, 'desktop final ledger');
    await page.evaluate(() => window.scrollTo(0, 0));
    report.screenshots.push(await shot(page, 'desktop-final.jpg', { quality: 60 }));

    // Back to the room: fresh CTA, archive on the landing page.
    await page.getByRole('button', { name: 'Back to the room', exact: true }).click();
    await page.locator('.hero').waitFor({ state: 'visible' });
    assert((await page.getByRole('button', { name: "Take a seat at tonight's table" }).count()) === 1, 'hero should offer a fresh seat after finishing');
    assert((await page.locator('.archive-section .archive-row').count()) === 1, 'landing should list the finished night');
    assert((await page.locator('.archive-section').innerText()).includes('292'), 'archive row should show the total');

    report.signedInDesktop = {
      calls: log.calls.map((c) => ({ kind: c.kind, answer: c.answer, model: c.model, json: c.json })),
      totalPoints: EXPECTED_TOTAL,
      tiers: EXPECTED_TIERS,
      grid: EXPECTED_GRID,
      clipboard: clip.split('\n')[0],
      archiveEntry: { dateKey: stored.archive[0].dateKey, title: stored.archive[0].title, total: stored.archive[0].total },
      consoleErrors: errors,
    };
    assert(errors.length === 0, `signed-in desktop console/page errors: ${errors.join(' | ')}`);
    report.signedInDesktop.ok = true;
    await context.close();
  }

  // ------------------------------------------------------------------ 3. Mobile 390x844, signed-in stub, full night
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await injectTestSession(context);
    const page = await context.newPage();
    const errors = attachErrorCollectors(page);
    const log = { calls: [], unexpectedApi: [], requested: [] };
    await installStubChat(page, log);

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });

    await noHorizontalOverflow(page, 'mobile landing');
    report.screenshots.push(await shot(page, 'mobile.jpg', { quality: 60 }));

    const primary = page.locator('.hero-actions .btn-primary');
    assert((await primary.innerText()).includes("Take a seat at tonight's table"), 'mobile hero CTA wrong');
    await primary.click();
    await page.locator('.question-card').waitFor({ state: 'visible' });
    await noHorizontalOverflow(page, 'mobile card 1');

    for (let i = 0; i < 5; i += 1) {
      assert((await page.locator('.card-kicker').innerText()).toLowerCase().includes(`card ${i + 1} of 5`), `mobile card ${i + 1} kicker wrong`);
      await page.locator('#answer-input').fill(Q_ANSWERS[i].answer);
      await page.getByRole('button', { name: 'Hand it to Madame Odile' }).click();
      await page.locator('.verdict-card').waitFor({ state: 'visible', timeout: 15000 });
      assert((await page.locator('.score-value').innerText()).trim() === `+${EXPECTED_POINTS[i]}`, `mobile card ${i + 1} points wrong`);
      assert(canonTier(await page.locator('.verdict-score .tier-badge').innerText()) === EXPECTED_TIERS[i], `mobile card ${i + 1} tier wrong`);
      await noHorizontalOverflow(page, `mobile verdict ${i + 1}`);
      if (i === 0) {
        await page.locator('.verdict-card').scrollIntoViewIfNeeded();
        report.screenshots.push(await shot(page, 'mobile-verdict.jpg', { quality: 60 }));
      }
      await page.getByRole('button', { name: i === 4 ? 'Finish the night' : 'Next card' }).click();
    }

    await page.locator('.final-card').waitFor({ state: 'visible' });
    await noHorizontalOverflow(page, 'mobile final ledger');
    assert((await page.locator('.final-score-value').innerText()).trim() === String(EXPECTED_TOTAL), 'mobile final total wrong');
    assert((await page.locator('.share-grid').innerText()).includes(EXPECTED_GRID), 'mobile share grid wrong');
    assert((await page.locator('.archive-row').count()) === 1, 'mobile final should show the archive row');
    await page.evaluate(() => window.scrollTo(0, 0));
    report.screenshots.push(await shot(page, 'mobile-final.jpg', { quality: 60 }));

    const tapTargets = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('.btn'));
      return nodes
        .filter((el) => {
          const r = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return r.width > 0 && r.height > 0 && style.visibility !== 'hidden';
        })
        .map((el) => ({ text: (el.textContent ?? '').trim().slice(0, 26), h: Math.round(el.getBoundingClientRect().height) }));
    });
    const small = tapTargets.filter((t) => t.h < 36);
    assert(small.length === 0, `tap targets under 36px: ${JSON.stringify(small)}`);
    assert(log.calls.length === 10, `mobile night should make 10 calls, got ${log.calls.length}`);
    assert(log.unexpectedApi.length === 0, `mobile unexpected API calls: ${log.unexpectedApi.join('; ')}`);
    report.mobile = { totalPoints: EXPECTED_TOTAL, calls: log.calls.length, smallTapTargets: small, consoleErrors: errors };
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
