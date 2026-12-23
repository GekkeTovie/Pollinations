/**
 * Between Two Words browser smoke test.
 *
 * Runs the production build in a real Chromium (Playwright) at desktop and phone widths.
 * - Signed out: landing, rules, worked example, the sealed sheet and the real OAuth authorize URL (PKCE).
 * - Signed in: a full day played against a deterministic /v1/embeddings stub (no key exists in this VM),
 *   checking scores, labels, temperatures, final tally, share grid, stats, persistence and caching.
 * - Live probes: the OAuth discovery document and the keyless embeddings response are reported as INFO.
 *
 * Usage: NODE_PATH=/tmp/pw/node_modules node e2e/smoke.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import net from 'node:net';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const shotsDir = resolve(root, 'docs/screenshots');
mkdirSync(shotsDir, { recursive: true });

const deck = JSON.parse(readFileSync(resolve(root, 'community/puzzle-deck.json'), 'utf8'));
const now = new Date();
const dateKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
const epochMs = Date.UTC(2026, 0, 1);
const offset = Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - epochMs) / 86_400_000);
const day = deck.days[((offset % deck.days.length) + deck.days.length) % deck.days.length];
const b1 = day.bridges[0];
const b2 = day.bridges[1];
const b3 = day.bridges[2];
const secret = day.buried.word;

const failures = [];
const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
  if (!condition) failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function freePort() {
  return new Promise((resolvePromise, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolvePromise(port));
    });
  });
}

function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolvePromise, reject) => {
    const tick = async () => {
      try {
        const response = await fetch(url);
        if (response.ok) return resolvePromise();
      } catch {
        // not up yet
      }
      if (Date.now() - started > timeoutMs) return reject(new Error(`Preview server did not start at ${url}`));
      setTimeout(tick, 250);
    };
    tick();
  });
}

async function saveJpeg(page, filename, { fullPage = true } = {}) {
  const path = resolve(shotsDir, filename);
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const quality of [66, 58, 50, 42, 34, 28, 22]) {
    await page.screenshot({ path, type: 'jpeg', quality, fullPage });
    if (statSync(path).size <= 250 * 1024) return statSync(path).size;
  }
  return statSync(path).size;
}

// ---------- Deterministic embeddings stub ----------

const DIM = 40;
const OTHER_DIM = 12;
const wordDims = new Map();
day.bridges.forEach((bridge, index) => {
  wordDims.set(bridge.left, index * 2);
  wordDims.set(bridge.right, index * 2 + 1);
});
const SECRET_DIM = 6;
wordDims.set(secret, SECRET_DIM);

function unit(dim) {
  const v = new Array(DIM).fill(0);
  v[dim] = 1;
  return v;
}

function normalize(v) {
  const len = Math.hypot(...v);
  return len ? v.map((x) => x / len) : v;
}

function hashDim(word) {
  let hash = 7;
  for (let i = 0; i < word.length; i += 1) hash = (hash * 31 + word.charCodeAt(i)) % 9973;
  return 20 + (hash % 15);
}

function createStub() {
  const state = { round: 0, calls: [], unexpected: [] };
  const vectorFor = (word) => {
    if (wordDims.has(word)) return unit(wordDims.get(word));
    if (state.round >= 3) {
      // Buried-word round: the sealed word sits on SECRET_DIM.
      const secretVec = unit(SECRET_DIM);
      const otherVec = unit(OTHER_DIM);
      const blend = (cos) => {
        const s = Math.sqrt(Math.max(0, 1 - cos * cos));
        return normalize(secretVec.map((value, i) => value * cos + otherVec[i] * s));
      };
      if (word.startsWith('warm')) return blend(0.66);
      if (word.startsWith('hot')) return blend(0.76);
      if (word.startsWith('blaze')) return blend(0.9);
      if (word.startsWith('far')) return blend(0.1);
      return unit(hashDim(word));
    }
    const bridge = day.bridges[Math.min(state.round, 2)];
    const leftDim = wordDims.get(bridge.left);
    const rightDim = wordDims.get(bridge.right);
    const left = unit(leftDim);
    const right = unit(rightDim);
    const combo = (a, b) => normalize(left.map((value, i) => value * a + right[i] * b));
    if (word.startsWith('ridge')) return combo(1, 1);
    if (word.startsWith('cool')) return combo(1, 0.32);
    if (word.startsWith('bank')) return combo(8, 1);
    if (word.startsWith('side')) return combo(1, 8);
    return unit(hashDim(word));
  };
  const handler = async (route) => {
    const request = route.request();
    const url = request.url();
    if (!url.endsWith('/v1/embeddings')) {
      state.unexpected.push(url);
      return route.abort();
    }
    let body = {};
    try {
      body = request.postDataJSON();
    } catch {
      body = {};
    }
    const input = Array.isArray(body.input) ? body.input : [String(body.input ?? '')];
    state.calls.push({
      input,
      model: body.model,
      authorization: request.headers()['authorization'] ?? '',
    });
    const data = input.map((word, index) => ({ object: 'embedding', index, embedding: vectorFor(word) }));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ object: 'list', model: body.model, data }),
    });
  };
  return { state, handler };
}

// ---------- Helpers ----------

async function submitGuess(page, text) {
  const input = page.locator('.guess-input');
  await input.fill(text);
  await page.getByRole('button', { name: /Place on the map|Dig here/ }).click();
}

async function waitForTriesText(page, text) {
  await page.locator('.pips-label', { hasText: text }).first().waitFor({ timeout: 15000 });
}

function attachErrorCapture(page, bucket) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') bucket.console.push(msg.text());
  });
  page.on('pageerror', (error) => bucket.page.push(String(error)));
}

async function overflowCheck(page, label, checkFn) {
  const result = await page.evaluate(() => {
    const vw = window.innerWidth;
    const offenders = [];
    const nodes = document.querySelectorAll('main *, footer *, header *');
    for (const el of nodes) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.right <= vw + 1 && rect.left >= -1) continue;
      // Elements inside a deliberate horizontal scroller (e.g. a code block or share grid) may extend.
      let parent = el.parentElement;
      let inScroller = false;
      while (parent && parent !== document.body && parent !== document.documentElement) {
        if (parent.classList.contains('app')) break;
        const style = getComputedStyle(parent);
        if (['auto', 'scroll'].includes(style.overflowX)) {
          inScroller = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (inScroller) continue;
      const name = el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : '');
      offenders.push(`${name} (left ${Math.round(rect.left)}, right ${Math.round(rect.right)})`);
    }
    return { overflow: document.documentElement.scrollWidth - vw, offenders: [...new Set(offenders)].slice(0, 8) };
  });
  checkFn(
    `[${label}] no horizontal overflow`,
    result.overflow <= 1 && result.offenders.length === 0,
    `scroll diff=${result.overflow}${result.offenders.length ? ` offenders=${result.offenders.join(', ')}` : ''}`,
  );
}

// ---------- Signed-out: landing, door, worked example, OAuth ----------

async function runSignedOut(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const stub = createStub();
  await context.route('https://gen.pollinations.ai/**', stub.handler);
  const errors = { console: [], page: [] };
  let authUrl = null;
  await context.route('https://enter.pollinations.ai/**', async (route) => {
    authUrl = route.request().url();
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Pollinations consent (captured by smoke test)</body></html>' });
  });
  const page = await context.newPage();
  attachErrorCapture(page, errors);
  await page.goto(base, { waitUntil: 'networkidle' });

  check('[desktop signed-out] hero title is shown', (await page.locator('h1').first().textContent()).includes('Find the word that sits'));
  check('[desktop signed-out] sign-in buttons are present', (await page.getByRole('button', { name: 'Sign in with Pollinations' }).count()) === 2);
  check('[desktop signed-out] map room door heading is shown', (await page.locator('#enter-title').textContent()).includes("Sign in to read today’s map"));
  const listed = await page.locator('.sheet-list li').allTextContents();
  check('[desktop signed-out] today’s sheet lists 3 bridges + sealed buried word', listed.length === 4 && listed[3].includes('sealed envelope'), listed.join(' | '));
  check('[desktop signed-out] first bridge anchors are shown', listed[0].includes(b1.left) && listed[0].includes(b1.right));
  check('[desktop signed-out] worked example is labelled as not today’s scores', (await page.locator('.example-note').textContent()).includes('not today'));
  check('[desktop signed-out] worked example shows the hand-drawn bridge', (await page.locator('.example-chart .map-svg').count()) === 1);
  check('[desktop signed-out] buried example chart is present', (await page.locator('.buried-example-chart .map-svg').count()) === 1);
  check('[desktop signed-out] three rule cards are shown', (await page.locator('.rule-card').count()) === 3);
  check('[desktop signed-out] no embeddings call is made before sign-in', stub.state.calls.length === 0, `calls=${stub.state.calls.length}`);
  await overflowCheck(page, 'desktop signed-out', check);
  await saveJpeg(page, 'desktop-landing.jpg');

  // Real OAuth authorize URL with PKCE params, captured at the network boundary.
  await page.locator('.session').getByRole('button', { name: 'Sign in with Pollinations' }).click();
  await page.waitForURL(/enter\.pollinations\.ai/, { timeout: 10000 }).catch(() => {});
  check('[oauth] sign-in navigates to enter.pollinations.ai/authorize', Boolean(authUrl) && authUrl.startsWith('https://enter.pollinations.ai/authorize?'), authUrl ?? 'no url');
  if (authUrl) {
    const params = new URL(authUrl).searchParams;
    check('[oauth] response_type=code and PKCE S256', params.get('response_type') === 'code' && params.get('code_challenge_method') === 'S256' && (params.get('code_challenge') ?? '').length >= 40);
    check('[oauth] state is present', (params.get('state') ?? '').length > 10);
    check('[oauth] scope requests profile + usage', params.get('scope') === 'profile usage');
    check('[oauth] models request text + embedding', params.get('models') === 'text,embedding');
    check('[oauth] redirect_uri is this origin', params.get('redirect_uri') === `${base}/`, params.get('redirect_uri') ?? '');
    check('[oauth] budget and expiry are set', params.get('budget') === '3' && params.get('expiry') === '7');
    check('[oauth] no secret key in the authorize URL', !authUrl.includes('sk_'));
    // The pending PKCE verifier and state are kept in sessionStorage for the callback.
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    const pending = await page.evaluate(() => JSON.parse(sessionStorage.getItem('btw_oauth_pending_v1') ?? 'null'));
    check('[oauth] pending verifier and state match the authorize request', Boolean(pending) && pending.state === params.get('state') && typeof pending.verifier === 'string' && pending.verifier.length >= 40, pending ? `verifier length ${pending.verifier?.length}` : 'no pending record');
  }
  check('[desktop signed-out] zero console errors', errors.console.length === 0, errors.console.join(' | '));
  check('[desktop signed-out] zero page errors', errors.page.length === 0, errors.page.join(' | '));
  await context.close();
}

async function runSignedOutMobile(browser, base) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const errors = { console: [], page: [] };
  await context.route('https://gen.pollinations.ai/**', async (route) => route.abort());
  const page = await context.newPage();
  attachErrorCapture(page, errors);
  await page.goto(base, { waitUntil: 'networkidle' });
  check('[mobile signed-out] hero title is shown', (await page.locator('h1').first().textContent()).includes('Find the word that sits'));
  check('[mobile signed-out] door is shown', (await page.locator('#enter-title').count()) === 1);
  await overflowCheck(page, 'mobile signed-out', check);
  await saveJpeg(page, 'mobile-landing.jpg');
  const smallTargets = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('button, .brand, .text-link')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.height < 32) bad.push(`${el.textContent?.trim().slice(0, 24)} (${Math.round(rect.height)}px)`);
    }
    return bad;
  });
  check('[mobile signed-out] tap targets are at least 32px high', smallTargets.length === 0, smallTargets.join(', '));
  check('[mobile signed-out] zero console errors', errors.console.length === 0, errors.console.join(' | '));
  check('[mobile signed-out] zero page errors', errors.page.length === 0, errors.page.join(' | '));
  await context.close();
}

// ---------- Signed-in: a full day against the embeddings stub ----------

async function signedInContext(browser, base, viewport) {
  const context = await browser.newContext({ viewport });
  const stub = createStub();
  await context.route('https://gen.pollinations.ai/**', stub.handler);
  await context.addInitScript(() => {
    try {
      sessionStorage.setItem('btw_auth_v1', JSON.stringify({ token: 'sk_test_smoke_token', expiresAt: Date.now() + 3_600_000, user: { name: 'Smoke Tester' } }));
    } catch {
      // ignore
    }
  });
  return { context, stub };
}

async function playDay(page, base, stub, label, { mobile = false } = {}) {
  const errors = { console: [], page: [] };
  attachErrorCapture(page, errors);
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.locator('.round').waitFor({ timeout: 15000 });
  await page.locator('.map-loading').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});

  // First call: the day's seven words in one batch, with the player's own token.
  const first = stub.state.calls[0];
  check(`[${label}] first embeddings call batches the day's seven words`, Boolean(first) && first.input.length === 7, first ? first.input.join(',') : 'no call');
  check(`[${label}] batch order matches the deck`, Boolean(first) && first.input.join(',') === [b1.left, b1.right, b2.left, b2.right, b3.left, b3.right, secret].join(','));
  check(`[${label}] request uses openai/text-embedding-3-small and the player's bearer token`, Boolean(first) && first.model === 'openai/text-embedding-3-small' && first.authorization === 'Bearer sk_test_smoke_token', `model=${first?.model} auth=${first?.authorization}`);
  check(`[${label}] session name is shown in the masthead`, (await page.locator('.session-who').textContent()).includes('Smoke Tester'));

  // --- Bridge 1 ---
  check(`[${label}] board opens on Bridge 1 of 3`, (await page.locator('#board-title').textContent()).includes('Bridge 1 of 3'));
  check(`[${label}] anchors are printed in the question`, (await page.locator('.round-question').textContent()).includes(b1.left) && (await page.locator('.round-question').textContent()).includes(b1.right));
  check(`[${label}] step ribbon marks Bridge one as current`, (await page.locator('.step-current .step-label').textContent()) === 'Bridge one');
  check(`[${label}] five tries are shown for the bridge`, (await page.locator('.pips-label').textContent()).includes('5 of 5 tries left'));

  // Anchor word: free, no request, no try used.
  const callsBefore = stub.state.calls.length;
  await submitGuess(page, b1.left);
  await page.locator('.notice').waitFor({ timeout: 5000 });
  check(`[${label}] anchor word is a free guess with a notice`, (await page.locator('.notice').textContent()).includes('as an anchor'));
  check(`[${label}] anchor guess uses no try and no request`, (await page.locator('.pips-label').textContent()).includes('5 of 5 tries left') && stub.state.calls.length === callsBefore);

  // Invalid input: local message, no request.
  await submitGuess(page, 'a');
  await page.locator('.notice', { hasText: 'at least two letters' }).waitFor({ timeout: 5000 });
  check(`[${label}] one-letter input is refused locally`, stub.state.calls.length === callsBefore);

  // Perfect bridge guess.
  stub.state.round = 0;
  await submitGuess(page, 'ridgeone');
  await page.locator('.result-card').waitFor({ timeout: 15000 });
  const bridge1Text = await page.locator('.result-card').textContent();
  check(`[${label}] bridge 1 is crossed with 100 in one try`, bridge1Text.includes('Bridge crossed') && bridge1Text.includes('100 / 100') && bridge1Text.includes('1 try'), bridge1Text);
  const guessRow1 = await page.locator('.guess').first().textContent();
  check(`[${label}] bridge 1 guess row shows the word, score and label`, guessRow1.includes('ridgeone') && guessRow1.includes('100') && guessRow1.includes('On the ridge'));
  check(`[${label}] only the new guess word was requested for bridge 1`, stub.state.calls.length === callsBefore + 1 && stub.state.calls[callsBefore].input.join(',') === 'ridgeone', stub.state.calls[callsBefore]?.input.join(','));
  await page.getByRole('button', { name: 'Next: bridge 2 of 3' }).click();

  // --- Bridge 2: one-sided guess first, then crossing ---
  stub.state.round = 1;
  check(`[${label}] advances to Bridge 2 of 3`, (await page.locator('#board-title').textContent()).includes('Bridge 2 of 3'));
  await submitGuess(page, 'banktwo');
  await page.locator('.guess').first().waitFor({ timeout: 15000 });
  const bankRow = await page.locator('.guess').first().textContent();
  check(`[${label}] a word that hugs one anchor scores 0 and reads Off the path`, bankRow.includes('banktwo') && bankRow.includes('0') && bankRow.includes('Off the path'), bankRow);
  check(`[${label}] one try is used after the weak guess`, (await page.locator('.pips-label').textContent()).includes('4 of 5 tries left'));
  await overflowCheck(page, `${label} bridge round`, check);
  if (label === 'desktop') await saveJpeg(page, 'desktop-play.jpg');
  if (label === 'mobile') await saveJpeg(page, 'mobile-play.jpg');

  // Duplicate is free.
  const callsBeforeDup = stub.state.calls.length;
  await submitGuess(page, 'banktwo');
  await page.locator('.notice', { hasText: 'already on the map' }).waitFor({ timeout: 5000 });
  check(`[${label}] a repeated guess is free and makes no request`, stub.state.calls.length === callsBeforeDup && (await page.locator('.pips-label').textContent()).includes('4 of 5 tries left'));
  check(`[${label}] chart draws every bridge pin`, (await page.locator('.round-chart .map-svg circle').count()) >= 4);

  await submitGuess(page, 'ridgetwo');
  await page.locator('.result-card').waitFor({ timeout: 15000 });
  const bridge2Text = await page.locator('.result-card').textContent();
  check(`[${label}] bridge 2 is crossed with 100 in two tries`, bridge2Text.includes('Bridge crossed') && bridge2Text.includes('100 / 100') && bridge2Text.includes('2 tries'), bridge2Text);
  await page.getByRole('button', { name: 'Next: bridge 3 of 3' }).click();

  // --- Bridge 3: a partial pin, then four weak tries close the bridge ---
  stub.state.round = 2;
  await submitGuess(page, 'coolthree');
  await page.locator('.guess').first().waitFor({ timeout: 15000 });
  const coolRow = await page.locator('.guess').first().textContent();
  check(`[${label}] a partial bridge word scores 30 and reads Cool`, coolRow.includes('coolthree') && coolRow.includes('30') && coolRow.includes('Cool'), coolRow);
  for (const word of ['bankthreea', 'bankthreeb', 'bankthreec', 'bankthreed']) {
    await submitGuess(page, word);
    await page.waitForFunction((count) => document.querySelectorAll('.guess').length === count, 0, { timeout: 15000 }).catch(() => {});
    await page.locator(`.guess:has-text("${word}")`).waitFor({ timeout: 15000 });
  }
  await page.locator('.result-card').waitFor({ timeout: 15000 });
  const bridge3Text = await page.locator('.result-card').textContent();
  check(`[${label}] bridge 3 closes after five tries with best 30`, bridge3Text.includes('Bridge closed') && bridge3Text.includes('30 / 100'), bridge3Text);
  check(`[${label}] bridge 3 uses all five tries`, (await page.locator('.pips-label').textContent()).includes('0 of 5 tries left') && (await page.locator('.guess').count()) === 5);
  await page.getByRole('button', { name: 'Dig for the buried word' }).click();

  // --- Buried word ---
  stub.state.round = 3;
  check(`[${label}] advances to the buried word round`, (await page.locator('#board-title').textContent()).includes('The buried word'));
  check(`[${label}] buried chart shows the ring map`, (await page.locator('.round-chart .map-svg').count()) === 1 && (await page.locator('.round-chart .map-svg .chart-ring-legend').count()) === 1);
  check(`[${label}] sealed word is not printed while open`, !(await page.locator('#board').textContent()).includes(secret));

  await submitGuess(page, 'far');
  await page.locator('.temp-glacial').waitFor({ timeout: 15000 });
  const farRow = await page.locator('.guess').first().textContent();
  check(`[${label}] a far guess reads Glacial at 10`, farRow.includes('far') && farRow.includes('Glacial') && farRow.includes('10'), farRow);
  check(`[${label}] first dig is marked closest yet`, farRow.includes('closest yet'));

  await submitGuess(page, 'warm');
  await page.locator('.temp-warm').waitFor({ timeout: 15000 });
  const warmRow = await page.locator('.guess').first().textContent();
  check(`[${label}] a warm guess reads Warm at 66`, warmRow.includes('warm') && warmRow.includes('Warm') && warmRow.includes('66'), warmRow);
  check(`[${label}] warm guess becomes rank 1 and closest yet`, warmRow.includes('closest yet'));
  const rows = await page.locator('.guess').allTextContents();
  check(`[${label}] earlier dig is re-ranked to 2 of 2`, rows[1].includes('far') && rows[1].includes('rank 2 of 2'), rows.join(' | '));

  // A blazing guess (not the sealed word) must still not solve.
  await submitGuess(page, 'blaze');
  await page.locator('.temp-blazing').waitFor({ timeout: 15000 });
  check(`[${label}] blazing guess does not solve the round`, (await page.locator('.result-card').count()) === 0 && (await page.locator('.pips-label').textContent()).includes('4 of 7 shovels left'));

  await submitGuess(page, secret);
  await page.locator('.result-card').waitFor({ timeout: 15000 });
  const buriedText = await page.locator('.result-card').textContent();
  check(`[${label}] finding the sealed word scores 60 in 4 digs`, buriedText.includes('Found it') && buriedText.includes(secret) && buriedText.includes('4 digs') && buriedText.includes('60 points'), buriedText);
  check(`[${label}] sealed word is revealed on the chart after solving`, (await page.locator('.round-chart .map-svg').textContent()).includes(secret));
  await overflowCheck(page, `${label} buried round`, check);
  await page.getByRole('button', { name: 'Unroll the final map' }).click();

  // --- Final map ---
  await page.locator('.final-map').waitFor({ timeout: 10000 });
  const finalHead = await page.locator('.final-map .eyebrow').textContent();
  check(`[${label}] final map is dated and numbered`, finalHead.includes(dateKey) && finalHead.includes(`Day ${day.index}`), finalHead);
  const finalScoreText = (await page.locator('.final-score').textContent()).replace(/\s+/g, ' ').trim();
  check(`[${label}] total is 290 / 400 (100 + 100 + 30 + 60)`, finalScoreText.startsWith('290') && finalScoreText.includes('/ 400'), finalScoreText);
  const tallyRows = await page.locator('.tally tbody tr').allTextContents();
  check(`[${label}] tally lists four legs with results`, tallyRows.length === 4 && tallyRows[0].includes('Crossed') && tallyRows[2].includes('Closed') && tallyRows[3].includes('Found'), tallyRows.join(' | '));
  check(`[${label}] tally shows the buried word points`, tallyRows[3].includes('60'));
  const shareGrid = await page.locator('.share-grid').textContent();
  const expectedGrid = [
    `Between Two Words · ${dateKey}`,
    'Bridge 1 🟫⬜⬜⬜⬜ 100 ✓',
    'Bridge 2 🟫🟫⬜⬜⬜ 100 ✓',
    'Bridge 3 🟫🟫🟫🟫🟫 30',
    'Buried   🟦🟦🟦🟦⬜⬜⬜ 60 ✓',
    'Map total: 290 / 400',
  ].join('\n');
  check(`[${label}] share grid has tries, marks and no answers`, shareGrid.trim() === expectedGrid, JSON.stringify(shareGrid));
  check(`[${label}] share grid hides the answers`, !shareGrid.includes(secret) && !shareGrid.includes('ridgeone') && !shareGrid.includes('coolthree'));

  const statNums = await page.locator('.stat-num').allTextContents();
  check(`[${label}] stats record 1 map, best 290, streak 1`, statNums[0] === '1' && statNums[1] === '290' && statNums[2] === '290' && statNums[3] === '1', statNums.join(', '));

  await page.getByRole('button', { name: 'Copy result' }).click();
  await page.locator('.share-actions .btn', { hasText: 'Copied to clipboard' }).waitFor({ timeout: 5000 }).catch(() => {});
  const copyLabel = await page.locator('.share-actions .btn').textContent();
  let clipboard = '';
  try {
    clipboard = await page.evaluate(() => navigator.clipboard.readText());
  } catch {
    clipboard = '';
  }
  check(`[${label}] copy result button reports success`, copyLabel.includes('Copied to clipboard'), copyLabel);
  if (clipboard) check(`[${label}] clipboard holds the share grid`, clipboard.trim() === expectedGrid, JSON.stringify(clipboard));

  await overflowCheck(page, `${label} final map`, check);
  await saveJpeg(page, label === 'desktop' ? 'desktop.jpg' : 'mobile.jpg');

  return { errors, callsAtEnd: stub.state.calls.length };
}

async function runSignedInDesktop(browser, base) {
  const { context, stub } = await signedInContext(browser, base, { width: 1280, height: 900 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await context.newPage();
  const { errors, callsAtEnd } = await playDay(page, base, stub, 'desktop');

  // Persistence: a reload shows the finished map without extra calls and without double-counting stats.
  const stored = await page.evaluate(() => ({
    day: JSON.parse(localStorage.getItem('btw_day_v1') ?? 'null'),
    stats: JSON.parse(localStorage.getItem('btw_stats_v1') ?? 'null'),
    vectors: Object.keys(JSON.parse(localStorage.getItem('btw_vectors_v1') ?? '{}')),
  }));
  check('[desktop] saved day is marked done and stats recorded once', stored.day?.phase === 'done' && stored.day?.statsRecorded === true && stored.stats?.played === 1, `phase=${stored.day?.phase} stats=${stored.stats?.played}`);
  check('[desktop] vectors cache holds the day words and guesses', stored.vectors.length >= 12 && stored.vectors.every((key) => key.startsWith('openai/text-embedding-3-small::')), `${stored.vectors.length} cached`);
  check('[desktop] no unexpected Pollinations endpoint was called', stub.state.unexpected.length === 0, stub.state.unexpected.join(', '));
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('.final-map').waitFor({ timeout: 10000 });
  const statNumsAfter = await page.locator('.stat-num').allTextContents();
  check('[desktop] reload restores the final map', (await page.locator('.final-score').textContent()).includes('290'));
  check('[desktop] reload makes no new embeddings call', stub.state.calls.length === callsAtEnd, `before=${callsAtEnd} after=${stub.state.calls.length}`);
  check('[desktop] reload does not double-count the day', statNumsAfter[0] === '1' && statNumsAfter[3] === '1', statNumsAfter.join(', '));
  await overflowCheck(page, 'desktop final map after reload', check);
  check('[desktop] zero console errors', errors.console.length === 0, errors.console.join(' | '));
  check('[desktop] zero page errors', errors.page.length === 0, errors.page.join(' | '));
  await context.close();
}

async function runSignedInMobile(browser, base) {
  const { context, stub } = await signedInContext(browser, base, { width: 390, height: 844 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await context.newPage();
  const { errors } = await playDay(page, base, stub, 'mobile', { mobile: true });
  const smallTargets = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('button')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.height < 32) bad.push(`${el.textContent?.trim().slice(0, 24)} (${Math.round(rect.height)}px)`);
    }
    return bad;
  });
  check('[mobile] buttons are at least 32px high', smallTargets.length === 0, smallTargets.join(', '));
  check('[mobile] zero console errors', errors.console.length === 0, errors.console.join(' | '));
  check('[mobile] zero page errors', errors.page.length === 0, errors.page.join(' | '));
  await context.close();
}

// ---------- Live probes (informational) ----------

async function runLiveProbes() {
  const probes = {};
  try {
    const response = await fetch('https://enter.pollinations.ai/.well-known/oauth-authorization-server', { signal: AbortSignal.timeout(15000) });
    const body = await response.json().catch(() => ({}));
    probes.oauthDiscovery = { status: response.status, authorizationEndpoint: body.authorization_endpoint ?? null, tokenEndpoint: body.token_endpoint ?? null };
  } catch (error) {
    probes.oauthDiscovery = { error: String(error) };
  }
  try {
    const response = await fetch('https://gen.pollinations.ai/v1/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openai/text-embedding-3-small', input: ['ferry'] }),
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let message = '';
    try {
      const parsed = JSON.parse(text);
      message = parsed?.error?.message ?? '';
    } catch {
      message = text.slice(0, 120);
    }
    probes.keylessEmbeddings = { status: response.status, message: message.slice(0, 160) };
  } catch (error) {
    probes.keylessEmbeddings = { error: String(error) };
  }
  console.log(`INFO  oauth discovery: ${JSON.stringify(probes.oauthDiscovery)}`);
  console.log(`INFO  keyless embeddings probe: ${JSON.stringify(probes.keylessEmbeddings)}`);
  return probes;
}

async function main() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(resolve(root, 'node_modules/.bin/vite'), ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--bypass-lock'], {
    cwd: root,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (chunk) => (serverLog += chunk));
  server.stderr.on('data', (chunk) => (serverLog += chunk));
  let browser;
  let liveProbes = {};
  try {
    await waitForServer(base);
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });
    console.log(`Today: ${dateKey}, Day ${day.index} — ${b1.left}/${b1.right}, ${b2.left}/${b2.right}, ${b3.left}/${b3.right}, buried "${secret}"`);
    await runSignedOut(browser, base);
    await runSignedOutMobile(browser, base);
    await runSignedInDesktop(browser, base);
    await runSignedInMobile(browser, base);
    liveProbes = await runLiveProbes();
  } catch (error) {
    console.error('E2E ERROR', error);
    failures.push(`e2e crashed: ${error instanceof Error ? error.message : String(error)}`);
    console.error(serverLog.slice(-1500));
  } finally {
    await browser?.close();
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      server.kill('SIGTERM');
    }
  }
  const passed = checks.filter((c) => c.ok).length;
  console.log(`\n${passed}/${checks.length} checks passed.`);
  writeFileSync(
    resolve(root, 'e2e/report.json'),
    JSON.stringify({ dateKey, dayIndex: day.index, when: new Date().toISOString(), passed, total: checks.length, failures, checks, liveProbes }, null, 2) + '\n',
  );
  if (failures.length > 0) {
    console.error('FAILURES:\n' + failures.join('\n'));
    process.exit(1);
  }
}

await main();
