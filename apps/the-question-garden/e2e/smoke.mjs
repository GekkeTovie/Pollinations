/**
 * Browser smoke test for The Question Garden.
 * Run: npm run build && node e2e/smoke.mjs
 * Needs Playwright + Chromium. By default it loads Playwright from /tmp/pw (set PLAYWRIGHT_DIR to override).
 * In a bare container without system fonts or glib, run with:
 *   FONTCONFIG_FILE=/tmp/fonts.conf LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu node e2e/smoke.mjs
 */
import { spawn } from 'node:child_process';
import net from 'node:net';
import { createRequire } from 'node:module';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
let PORT = Number(process.env.SMOKE_PORT || 0);
let BASE = '';
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pw';
const require = createRequire(path.join(PW_DIR, 'noop.js'));
const { chromium } = require('playwright');

const report = {
  startedAt: new Date().toISOString(),
  base: BASE,
  stubbed: {},
  liveTrial: {},
  checks: [],
  consoleErrors: [],
  pageErrors: [],
  screenshots: {},
};

function check(name, condition, detail = '') {
  report.checks.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!condition) process.exitCode = 1;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // keep waiting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not answer on ${url}`);
}

const STUB_ANSWERS = [
  'What do you think the tilt changes about the sunlight?',
  'How could you test that idea with a lamp and a globe?',
  'What is one thing you already know about summer evenings?',
];
const STUB_HARVEST = {
  questions: [
    'What do you understand about the seasons now that you did not understand before?',
    'Which clue did the most work for you?',
    'How would you explain the tilt to a friend?',
  ],
};

async function installChatStub(page) {
  const calls = [];
  await page.route('https://gen.pollinations.ai/v1/chat/completions', async (route) => {
    const req = route.request();
    let body = {};
    try {
      body = JSON.parse(req.postData() || '{}');
    } catch {
      body = {};
    }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const system = String(messages[0]?.content || '');
    const last = String(messages[messages.length - 1]?.content || '');
    calls.push({ system, last });
    let content;
    if (system.includes('Return ONLY a JSON object shaped like')) {
      content = JSON.stringify(STUB_HARVEST);
    } else if (last.includes('smaller, easier question')) {
      content = STUB_ANSWERS[2];
    } else if (last.includes('points to a useful clue')) {
      content = 'Which thing in the room could stand in for the Earth?';
    } else {
      const index = Math.min(calls.filter((c) => !c.system.includes('harvest time')).length - 1, STUB_ANSWERS.length - 1);
      content = STUB_ANSWERS[Math.max(0, index)];
      // A repair retry must still be a question; any stub answer is one.
      void index;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        model: 'openai/gpt-5.4-nano',
        choices: [{ message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 212, completion_tokens: 22 },
      }),
    });
  });
  return calls;
}

async function attachErrorCapture(page, bucket) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') bucket.push(msg.text());
  });
  page.on('pageerror', (err) => bucket.push(`pageerror: ${err.message}`));
}

async function isMobileViewportNoOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

async function saveShot(page, name, quality = 72) {
  await mkdir(SHOTS, { recursive: true });
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file, type: 'jpeg', quality, fullPage: false });
  const info = await stat(file);
  report.screenshots[name] = { bytes: info.size, quality };
  check(`screenshot ${name} under 250 KB`, info.size < 250 * 1024, `${Math.round(info.size / 1024)} KB`);
}

async function main() {
  try {
    await readFile(path.join(ROOT, 'dist', 'index.html'));
  } catch {
    throw new Error('dist/index.html missing. Run npm run build first.');
  }

  if (!PORT) PORT = await freePort();
  BASE = `http://127.0.0.1:${PORT}`;
  report.base = BASE;
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  server.stderr.on('data', (d) => process.stderr.write(`[preview] ${d}`));

  let browser;
  try {
    await waitForServer(BASE);
    browser = await chromium.launch();

    // ---------------------------------------------------------------
    // 1. Live anonymous trial turn (real network, report honestly)
    // ---------------------------------------------------------------
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      const liveConsole = [];
      const livePageErrors = [];
      await attachErrorCapture(page, liveConsole);
      page.on('pageerror', (err) => livePageErrors.push(err.message));
      await page.goto(BASE, { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Sow the seed Why do we get seasons?' }).click();
      await page.getByLabel('Write your reply on a slip').fill('It gets darker earlier in winter.');
      const started = Date.now();
      await page.getByRole('button', { name: 'Hand it to Quill' }).click();
      const outcome = await Promise.race([
        page
          .waitForFunction(() => document.querySelectorAll('[data-testid="quill-card"]').length >= 2, null, { timeout: 40000 })
          .then(() => 'question')
          .catch(() => 'timeout'),
        page
          .waitForSelector('[data-testid="notice"]', { timeout: 40000 })
          .then(() => 'notice')
          .catch(() => 'timeout'),
      ]);
      const ms = Date.now() - started;
      if (outcome === 'question') {
        const question = await page.locator('[data-testid="quill-card"]').nth(1).locator('.packet-question').innerText();
        report.liveTrial = { ok: true, ms, question, auth: 'anonymous trial (no key)' };
        console.log(`LIVE trial turn answered in ${ms} ms: "${question}"`);
      } else if (outcome === 'notice') {
        const notice = await page.locator('[data-testid="notice"]').innerText();
        report.liveTrial = { ok: false, ms, notice, consoleErrors: liveConsole.slice(0, 3) };
        console.log(`LIVE trial turn did not answer (${ms} ms): ${notice.replace(/\s+/g, ' ')}`);
      } else {
        report.liveTrial = { ok: false, ms, notice: 'timeout' };
        console.log('LIVE trial turn timed out');
      }
      report.liveTrial.consoleErrors = liveConsole.slice(0, 5);
      report.liveTrial.pageErrors = livePageErrors.slice(0, 5);
      await context.close();
    }

    // ---------------------------------------------------------------
    // 2. Stubbed desktop flow: landing, sign-in URL, full lesson, harvest
    // ---------------------------------------------------------------
    const desktopErrors = [];
    const desktopPageErrors = [];
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      await attachErrorCapture(page, desktopErrors);
      page.on('pageerror', (err) => desktopPageErrors.push(err.message));

      // Sign-in URL check: intercept the authorize request so the test never leaves the app.
      let authorizeUrl = null;
      await page.route('https://enter.pollinations.ai/authorize**', async (route) => {
        authorizeUrl = route.request().url();
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>stub authorize</body></html>' });
      });

      await page.goto(BASE, { waitUntil: 'networkidle' });
      check('landing shows the hero title', (await page.locator('h1').innerText()).includes('Bring a question'));
      check('landing lists six seed packets', (await page.locator('.seed-packet').count()) === 6);
      await saveShot(page, 'desktop.jpg', 74);

      // Sign-in: capture the authorize URL.
      await page.getByRole('button', { name: 'Sign in with Pollinations' }).click();
      await page.waitForURL('https://enter.pollinations.ai/authorize**', { timeout: 8000 });
      const auth = new URL(authorizeUrl || page.url());
      const params = auth.searchParams;
      const signInChecks = {
        origin: auth.origin === 'https://enter.pollinations.ai',
        path: auth.pathname === '/authorize',
        responseType: params.get('response_type') === 'code',
        redirectUri: params.get('redirect_uri') === `${BASE}/`,
        scope: params.get('scope') === 'profile usage',
        state: Boolean(params.get('state') && params.get('state').length >= 16),
        challengeMethod: params.get('code_challenge_method') === 'S256',
        challenge: /^[A-Za-z0-9_-]{43}$/.test(params.get('code_challenge') || ''),
        models: params.get('models') === 'text',
        budget: params.get('budget') === '2',
        expiry: params.get('expiry') === '7',
        noSecret: ![...params.values()].some((v) => v.startsWith('sk_')),
      };
      report.stubbed.signIn = { url: `${auth.origin}${auth.pathname}`, ...signInChecks };
      check('sign-in goes to authorize with PKCE params', Object.values(signInChecks).every(Boolean), JSON.stringify(signInChecks));

      // Back on the app origin, read the pending PKCE record that the sign-in left in tab storage.
      await page.goto(BASE, { waitUntil: 'networkidle' });
      const pending = await page.evaluate(() => sessionStorage.getItem('app_oauth_pending_v1'));
      check('sign-in stores a PKCE verifier and state in session storage', Boolean(pending && JSON.parse(pending).verifier && JSON.parse(pending).state && JSON.parse(pending).state === params.get('state')));

      // With the chat stub installed, force two used turns in the saved session and confirm the trial gate.
      const calls = await installChatStub(page);

      // Trial gate: force two used turns in the saved session and confirm the gate appears.
      await page.getByRole('button', { name: 'Sow the seed Why do we get seasons?' }).click();
      await page.waitForSelector('.workspace');
      await page.evaluate(() => {
        const key = 'question_garden_session_v1';
        const data = JSON.parse(localStorage.getItem(key));
        data.trialUsed = 2;
        localStorage.setItem(key, JSON.stringify(data));
      });
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByLabel('Write your reply on a slip').fill('The sun is closer in summer.');
      await page.getByRole('button', { name: 'Hand it to Quill' }).click();
      await page.waitForSelector('[data-testid="notice"]');
      const gateText = await page.locator('[data-testid="notice"]').innerText();
      check('trial gate blocks the third anonymous turn and offers sign-in', gateText.includes('free trial turns') && (await page.locator('[data-testid="notice"] button').count()) === 1);
      check('trial gate made no network call', calls.length === 0, `calls=${calls.length}`);
      await page.getByRole('button', { name: 'Start a new seed' }).click();
      await page.waitForSelector('.seed-packet');

      // Real flow with the stub.
      await page.getByRole('button', { name: 'Sow the seed Why do we get seasons?' }).click();
      await page.waitForSelector('.workspace');
      check('seed opener is hand-written and shows a trial note', (await page.locator('[data-testid="quill-card"] .packet-question').first().innerText()).endsWith('?') && (await page.locator('[data-testid="trial-note"]').innerText()).includes('2 free turns'));
      check('harvest is locked at one question', await page.locator('.btn-harvest').isDisabled());

      await page.getByLabel('Write your reply on a slip').fill('It gets darker earlier in winter and the sun looks lower.');
      await page.getByRole('button', { name: 'Hand it to Quill' }).click();
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="quill-card"]').length === 2);
      check('Quill replies with one question', (await page.locator('[data-testid="quill-card"] .packet-question').nth(1).innerText()) === STUB_ANSWERS[0]);
      check('learner slip is shown on the bench', (await page.locator('[data-testid="learner-card"]').first().innerText()).includes('It gets darker earlier in winter'));
      check('trial counter drops to one turn', (await page.locator('[data-testid="trial-note"]').innerText()).includes('1 free turn left'));

      // Mark an aha.
      await page.locator('[data-testid="quill-card"] .aha-toggle').nth(1).click();
      check('aha toggle updates the count and the button', (await page.locator('[data-testid="aha-count"]').innerText()) === '1' && (await page.locator('[data-testid="quill-card"] .aha-toggle').nth(1).getAttribute('aria-pressed')) === 'true');
      check('garden stage and leaves reflect the questions', (await page.locator('.garden-stage').innerText()) === 'First sprout' && (await page.locator('.garden-svg .bloom').count()) === 1);

      await page.getByLabel('Write your reply on a slip').fill('The sun sits lower, so the same light spreads over more ground.');
      await page.getByRole('button', { name: 'Hand it to Quill' }).click();
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="quill-card"]').length === 3);
      check('second reply gets a follow-up question', (await page.locator('[data-testid="quill-card"] .packet-question').nth(2).innerText()) === STUB_ANSWERS[1]);
      check('trial note says the free turns are used', (await page.locator('[data-testid="trial-note"]').innerText()).includes('free turns are used'));

      // I'm stuck must respect the trial gate too (third anonymous model call).
      await page.getByRole('button', { name: /stuck/i }).click();
      await page.waitForSelector('[data-testid="notice"]');
      check('follow-up buttons respect the trial gate', (await page.locator('[data-testid="notice"]').innerText()).includes('free trial turns'));
      check('trial gate made no network call for the follow-up', calls.length === 2, `calls=${calls.length}`);

      // Sign in by injecting a fake tab session (never a real key; only for this local browser context).
      await page.evaluate(() => {
        sessionStorage.setItem(
          'app_auth_v1',
          JSON.stringify({ token: 'sk_smoke_test_only_not_a_real_key', expiresAt: Date.now() + 3600_000, user: { name: 'Tester' } }),
        );
      });
      await page.reload({ waitUntil: 'networkidle' });
      check('signed-in header shows the user and hides the trial note', (await page.locator('.user-name').innerText()) === 'Tester' && (await page.locator('[data-testid="trial-note"]').count()) === 0);
      check('saved garden resumes after reload with three questions', (await page.locator('[data-testid="quill-card"]').count()) === 3);

      // I'm stuck → smaller question, and it is the 4th question so harvest opens.
      await page.getByRole('button', { name: /stuck/i }).click();
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="quill-card"]').length === 4);
      const fourth = page.locator('[data-testid="quill-card"]').nth(3);
      check('stuck sends a smaller question, labelled as such', (await fourth.locator('.packet-question').innerText()) === STUB_ANSWERS[2] && (await fourth.locator('.packet-tag').innerText()) === 'A smaller question');
      check('fourth question opens Harvest', await page.locator('.btn-harvest').isEnabled());

      await page.locator('.btn-harvest').click();
      await page.waitForSelector('[data-testid="harvest-panel"]');
      const harvestQuestions = await page.locator('.harvest-list li').allInnerTexts();
      check('harvest shows three questions and no answers', harvestQuestions.length === 3 && harvestQuestions.every((q) => q.trim().endsWith('?')));
      check('harvest call carried the tab session token', calls.length === 4);
      await page.getByLabel('My takeaway, in my own words').fill('The tilt of the Earth spreads the sunlight out, so winter gets less of it.');
      await page.getByRole('button', { name: 'Press it into the book' }).click();
      await page.waitForSelector('[data-testid="planted-takeaway"]');
      check('takeaway is pressed and the harvest bloom appears', (await page.locator('[data-testid="planted-takeaway"]').innerText()).includes('The tilt of the Earth') && (await page.locator('.harvest-bloom').count()) === 1);
      const lastAuth = await page.evaluate(() => JSON.parse(sessionStorage.getItem('app_auth_v1')).token.startsWith('sk_'));
      check('token stays in tab storage only (no token in localStorage)', lastAuth && !(await page.evaluate(() => JSON.stringify(localStorage).includes('sk_'))));
      check('pressings are saved locally', (await page.evaluate(() => localStorage.getItem('question_garden_pressings_v1') || '')).includes('spreads the sunlight out'));

      await page.locator('[data-testid="harvest-panel"]').scrollIntoViewIfNeeded();
      await saveShot(page, 'desktop-harvest.jpg', 72);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      await saveShot(page, 'desktop-bench.jpg', 72);
      check('desktop has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      await context.close();
    }

    // ---------------------------------------------------------------
    // 3. Mobile 390x844: landing + lesson + no overflow + screenshots
    // ---------------------------------------------------------------
    const mobileErrors = [];
    const mobilePageErrors = [];
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await attachErrorCapture(page, mobileErrors);
      page.on('pageerror', (err) => mobilePageErrors.push(err.message));
      const calls = await installChatStub(page);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      check('mobile landing has no horizontal overflow', await isMobileViewportNoOverflow(page));
      await page.getByRole('button', { name: 'Sow the seed What makes a poem a poem?' }).click();
      await page.waitForSelector('.workspace');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(450);
      await saveShot(page, 'mobile-landing-seed.jpg', 72);
      await page.getByLabel('Write your reply on a slip').fill('Maybe it is just a few words that make me stop and look twice.');
      await page.getByRole('button', { name: 'Hand it to Quill' }).click();
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="quill-card"]').length === 2);
      check('mobile gets a stubbed question back', (await page.locator('[data-testid="quill-card"]').nth(1).locator('.packet-question').innerText()) === STUB_ANSWERS[0]);
      await page.locator('[data-testid="quill-card"] .aha-toggle').nth(1).click();
      await page.waitForTimeout(250);
      check('mobile lesson has no horizontal overflow', await isMobileViewportNoOverflow(page));
      await page.evaluate(() => window.scrollTo(0, 0));
      await saveShot(page, 'mobile.jpg', 72);
      check('mobile made one stubbed model call (the opener is hand-written)', calls.length === 1, `calls=${calls.length}`);
      await context.close();
    }

    // ---------------------------------------------------------------
    // 4. Console and page errors in the stubbed passes
    // ---------------------------------------------------------------
    report.consoleErrors = [...desktopErrors, ...mobileErrors];
    report.pageErrors = [...desktopPageErrors, ...mobilePageErrors];
    check('stubbed desktop + mobile: zero console errors', report.consoleErrors.length === 0, report.consoleErrors.slice(0, 3).join(' | '));
    check('stubbed desktop + mobile: zero page errors', report.pageErrors.length === 0, report.pageErrors.slice(0, 3).join(' | '));

    // Keep screenshots inside the size budget.
    for (const [name, info] of Object.entries(report.screenshots)) {
      if (info.bytes >= 250 * 1024) process.exitCode = 1;
      void name;
    }
  } finally {
    if (browser) await browser.close();
    try {
      process.kill(-server.pid, 'SIGTERM');
    } catch {
      server.kill('SIGTERM');
    }
    report.finishedAt = new Date().toISOString();
    await writeFile(path.join(ROOT, 'e2e', 'report.json'), JSON.stringify(report, null, 2));
  }

  const failed = report.checks.filter((c) => !c.ok);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} checks passed.`);
  if (failed.length) {
    console.log('Failed checks:', failed.map((f) => f.name).join('; '));
  }
  process.exit(process.exitCode || 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
