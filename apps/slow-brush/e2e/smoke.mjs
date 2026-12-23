/**
 * Slow Brush — browser smoke test.
 *
 * Run from the app folder:  npm run build && npm run e2e
 * Needs Playwright + Chromium. In this workspace they live in /tmp/pw, and the cloud VM needs:
 *   FONTCONFIG_FILE=/tmp/fonts.conf \
 *   LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
 *   node e2e/smoke.mjs
 *
 * What it proves:
 *  1. Signed-out desktop (1280x900): the studio opens on a free specimen that paints itself stroke by
 *     stroke; the canvas is non-blank at the end; the stroke panel lists the script; zero console errors.
 *  2. Sign-in gate + OAuth: pressing Paint signed-out opens the gate; the sign-in button navigates to
 *     enter.pollinations.ai/authorize with code + PKCE S256, the right scope/models and no secret.
 *  3. Signed-in live path (stubbed chat endpoint): the request carries the tab token, the free model and
 *     JSON mode; the stub script is validated, painted, shown in the stroke panel and hung on the wall;
 *     scrubbing the timeline pauses, resuming finishes; zero console errors.
 *  4. Mobile (390x844): specimen paints to the end, no horizontal overflow, zero console errors.
 *  5. Honest probe: a fresh anonymous chat call from Node today is recorded (expected 401), which is why
 *     live sittings require sign-in. A real signed-in sitting is NOT tested here (no key in this VM).
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, statSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const requirePlaywright = createRequire('/tmp/pw/package.json');
const { chromium } = requirePlaywright('playwright');

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SHOTS = resolve(ROOT, 'docs/screenshots');
mkdirSync(SHOTS, { recursive: true });

const PORT = Number(process.env.PORT ?? 4191);
const BASE = `http://127.0.0.1:${PORT}/`;
const TEST_TOKEN = 'sk_test_e2e_token_not_a_real_key';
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
  let quality = 70;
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

const STUB_SCRIPT = {
  title: 'The last tram at night',
  painter: 'pip',
  strokes: [
    { kind: 'wash', color: 'navy', x: 0, y: 0, w: 100, h: 62, opacity: 0.4 },
    { kind: 'ellipse', color: 'mustard', cx: 79, cy: 17, rx: 7, ry: 7, fill: true, width: 0.5 },
    { kind: 'polygon', color: 'tomato', points: [[20, 50], [62, 50], [66, 58], [64, 69], [18, 69], [16, 58]], fill: true, width: 0.6 },
    { kind: 'line', color: 'ink', x1: 6, y1: 78, x2: 96, y2: 75, width: 1.3 },
    { kind: 'dot', color: 'mustard', x: 62, y: 58, r: 3 },
    { kind: 'seal', color: 'tomato', x: 87, y: 88, size: 7, label: 'PP' },
  ],
};

function chatEnvelope(content) {
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      model: 'openai/gpt-5.4-nano',
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: 420, completion_tokens: 180 },
    }),
  };
}

async function canvasStats(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="easel-canvas"]');
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colours = new Set();
    let dark = 0;
    let warm = 0;
    for (let i = 0; i < data.length; i += 4 * 97) {
      colours.add(`${data[i] >> 3},${data[i + 1] >> 3},${data[i + 2] >> 3}`);
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (r < 90 && g < 80 && b < 80) dark += 1;
      if (r > 120 && g > 60 && r > b + 40) warm += 1;
    }
    return { width: canvas.width, height: canvas.height, colours: colours.size, darkSamples: dark, warmSamples: warm };
  });
}

async function waitStatus(page, wanted, timeout = 20000) {
  await page.waitForFunction(
    (value) => {
      const el = document.querySelector('[data-testid="status"]');
      return el && el.getAttribute('data-status') === value;
    },
    wanted,
    { timeout },
  );
}

async function main() {
  try {
    unlinkSync(resolve(ROOT, 'e2e/.smoke-started'));
  } catch {
    // ignore
  }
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

    // ---------------------------------------------------------------- 1. signed-out desktop
    console.log('\n1. Signed-out desktop (1280x900) — specimen paints itself');
    const guestContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await guestContext.route('https://enter.pollinations.ai/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body><h1>Pollinations authorize (stub)</h1></body></html>' }),
    );
    const guest = await guestContext.newPage();
    const guestErrors = attachErrors(guest, 'desktop guest');
    await guest.goto(BASE, { waitUntil: 'domcontentloaded' });
    await guest.waitForSelector('[data-testid="easel-canvas"]');
    await guest.waitForFunction(() => document.fonts && document.fonts.status === 'loaded').catch(() => {});
    await waitStatus(guest, 'painting', 5000);
    check(true, 'studio opens and the Vera specimen starts painting by itself');
    check((await guest.locator('[data-testid="source-badge"]').first().innerText()).includes('Specimen'), 'specimen is labelled as a specimen');
    await guest.click('[data-testid="speed-4x"]');
    await waitStatus(guest, 'done', 15000);
    check(true, 'specimen finishes at 4x');
    const statusDone = await guest.locator('[data-testid="status"]').innerText();
    check(/Finished/.test(statusDone) && /24 strokes in all/.test(statusDone), `status reports the finish (${statusDone.trim()})`);
    const stats = await canvasStats(guest);
    check(stats && stats.width === 1024 && stats.colours > 40 && stats.darkSamples > 10 && stats.warmSamples > 5, `canvas has real paint (${stats ? `${stats.colours} colour buckets, ${stats.darkSamples} ink samples, ${stats.warmSamples} warm samples` : 'no canvas'})`);
    const panelText = await guest.locator('[data-testid="stroke-panel"]').innerText();
    check(/24\s+strokes/i.test(panelText) && /wash/i.test(panelText) && /seal/i.test(panelText) && /line/i.test(panelText), 'stroke panel lists the script by kind');
    check((await guest.locator('[data-testid="wall-item"]').count()) === 0, 'studio wall is empty before any live painting');
    await guest.evaluate(() => window.scrollTo(0, 0));
    await guest.waitForTimeout(150);
    await shot(guest, 'desktop.jpg');

    // ---------------------------------------------------------------- 2. sign-in gate + OAuth
    console.log('\n2. Sign-in gate and OAuth URL (signed-out)');
    await guest.fill('[data-testid="prompt-input"]', 'a lighthouse at dawn');
    await guest.click('[data-testid="paint-button"]');
    await guest.waitForSelector('[data-testid="signin-gate"]');
    check(true, 'pressing Paint signed-out opens the sign-in gate');
    const gateText = await guest.locator('[data-testid="signin-gate"]').innerText();
    check(/Pollinations Pay/.test(gateText) && /own Pollen balance/.test(gateText), 'gate explains Pollinations Pay and the player’s own balance');
    check((await guest.locator('[data-testid="paint-error"]').count()) === 0, 'no request is made without a key');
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

    // ---------------------------------------------------------------- 3. signed-in live path (stubbed)
    console.log('\n3. Signed-in live path with a stubbed chat endpoint (desktop)');
    const liveContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await liveContext.addInitScript((token) => {
      try {
        if (!sessionStorage.getItem('app_auth_v1')) {
          sessionStorage.setItem(
            'app_auth_v1',
            JSON.stringify({ token, expiresAt: Date.now() + 2 * 60 * 60 * 1000, user: { name: 'Test Painter', username: 'testpainter' } }),
          );
        }
      } catch {
        // ignore
      }
    }, TEST_TOKEN);
    const liveLog = { calls: [] };
    await liveContext.route('**/gen.pollinations.ai/**', async (route) => {
      const request = route.request();
      const url = request.url();
      if (!url.includes('/v1/chat/completions')) {
        await route.abort();
        return;
      }
      let body = {};
      try {
        body = JSON.parse(request.postData() ?? '{}');
      } catch {
        body = {};
      }
      liveLog.calls.push({
        model: body.model,
        hasAuth: (request.headers().authorization ?? '').startsWith(`Bearer ${TEST_TOKEN}`),
        jsonMode: Boolean(body.response_format),
        system: String(body.messages?.[0]?.content ?? '').slice(0, 80),
        user: String(body.messages?.[1]?.content ?? '').slice(0, 140),
        maxTokens: body.max_tokens,
      });
      await new Promise((r) => setTimeout(r, 120));
      await route.fulfill(chatEnvelope(JSON.stringify(STUB_SCRIPT)));
    });
    const live = await liveContext.newPage();
    const liveErrors = attachErrors(live, 'desktop live');
    await live.goto(BASE, { waitUntil: 'domcontentloaded' });
    await live.waitForSelector('[data-testid="auth-chip"]');
    check((await live.locator('[data-testid="auth-chip"]').innerText()).includes('Test Painter'), 'signed-in chip shows the session user from sessionStorage');
    const sessionTokenWhere = await live.evaluate(() => ({
      session: Boolean(sessionStorage.getItem('app_auth_v1')),
      local: Boolean(localStorage.getItem('app_auth_v1')),
    }));
    check(sessionTokenWhere.session && !sessionTokenWhere.local, 'token lives in sessionStorage only, never localStorage');
    await live.click('[data-testid="speed-4x"]');
    await waitStatus(live, 'done', 15000);
    await live.fill('[data-testid="prompt-input"]', 'the last tram');
    await live.click('[data-testid="painter-pip"]');
    await live.click('[data-testid="paint-button"]');
    await live.waitForFunction(() => document.querySelectorAll('[data-testid="status"]').length === 1 && document.querySelector('[data-testid="status"]').getAttribute('data-status') === 'painting', null, { timeout: 10000 });
    check(liveLog.calls.length === 1, `one model call was made (${liveLog.calls.length})`);
    const call = liveLog.calls[0] ?? {};
    check(call.model === 'openai/gpt-5.4-nano', `request model is the free text model (${call.model})`);
    check(call.hasAuth, 'request carries the tab token as a Bearer header');
    check(call.jsonMode, 'request asks for JSON object output');
    check(/Pip Poster/.test(call.system), 'system prompt is Pip Poster’s persona');
    check(/the last tram/.test(call.user), 'user message carries the prompt and seed');
    await waitStatus(live, 'done', 20000);
    check(true, 'stubbed script is validated and painted to the end');
    await live.waitForFunction(() => document.querySelector('[data-testid="painting-title"]')?.textContent?.includes('The last tram at night'), null, { timeout: 5000 });
    check(true, 'painting title comes from the model script');
    check((await live.locator('[data-testid="source-badge"]').innerText()).includes('Live sitting'), 'source badge says Live sitting');
    const livePanel = await live.locator('[data-testid="stroke-panel"]').innerText();
    check(/6\s+strokes/i.test(livePanel), `stroke panel counts the validated strokes (${livePanel.replace(/\s+/g, ' ').slice(0, 80)})`);
    await live.waitForFunction(() => document.querySelectorAll('[data-testid="wall-item"]').length === 1, null, { timeout: 5000 });
    check(true, 'finished live painting is hung on the studio wall');
    const liveStats = await canvasStats(live);
    check(liveStats && liveStats.darkSamples > 5 && liveStats.warmSamples > 5, 'live canvas shows ink and warm paint');
    await live.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    await live.evaluate(() => window.scrollTo(0, 0));
    await live.waitForTimeout(150);
    await shot(live, 'desktop-live.jpg');
    // scrub timeline to 40% and check it pauses, then resume to the end
    await live.evaluate(() => {
      const input = document.querySelector('[data-testid="timeline"]');
      const max = Number(input.max);
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, String(Math.round(max * 0.4)));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitStatus(live, 'paused', 4000);
    const scrubText = await live.locator('[data-testid="status"]').innerText();
    check(/Paused/.test(scrubText) && /Stroke \d+ of 6/.test(scrubText), `timeline scrub pauses and reports the stroke (${scrubText.trim()})`);
    await live.click('[data-testid="play-pause"]');
    await waitStatus(live, 'done', 10000);
    check((await live.locator('[data-testid="wall-item"]').count()) === 1, 'resuming and finishing does not duplicate the wall entry');
    await liveContext.close();
    check(liveErrors.length === 0, `desktop live console errors: ${liveErrors.length}${liveErrors.length ? ` (${liveErrors.join(' | ')})` : ''}`);

    // ---------------------------------------------------------------- 4. mobile
    console.log('\n4. Mobile (390x844) — Moss specimen');
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    const mobile = await mobileContext.newPage();
    const mobileErrors = attachErrors(mobile, 'mobile');
    await mobile.goto(BASE, { waitUntil: 'domcontentloaded' });
    await mobile.waitForSelector('[data-testid="specimen-moss-pears"]');
    await mobile.click('[data-testid="specimen-moss-pears"]');
    await mobile.click('[data-testid="speed-4x"]');
    await waitStatus(mobile, 'done', 20000);
    check(true, 'Moss specimen paints to the end on mobile');
    const mobileStatus = await mobile.locator('[data-testid="status"]').innerText();
    check(/Finished/.test(mobileStatus) && /41 strokes in all/.test(mobileStatus), `mobile finish reports the stroke count (${mobileStatus.trim()})`);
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
    const mobileStats = await canvasStats(mobile);
    check(mobileStats && mobileStats.colours > 40, 'mobile canvas has real paint');
    await mobile.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    await mobile.evaluate(() => window.scrollTo(0, 0));
    await mobile.waitForTimeout(150);
    await shot(mobile, 'mobile.jpg');
    await mobile.evaluate(() => window.scrollTo(0, 640));
    await mobile.waitForTimeout(150);
    await shot(mobile, 'mobile-studio.jpg');
    await mobileContext.close();
    check(mobileErrors.length === 0, `mobile console errors: ${mobileErrors.length}${mobileErrors.length ? ` (${mobileErrors.join(' | ')})` : ''}`);

    // ---------------------------------------------------------------- 5. honest anonymous probe
    console.log('\n5. Anonymous probe (record only)');
    try {
      const res = await fetch('https://gen.pollinations.ai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'openai/gpt-5.4-nano', messages: [{ role: 'user', content: `Reply with one word. ${Date.now()}` }], max_tokens: 8 }),
      });
      const text = await res.text();
      report.probe = { status: res.status, bodyStart: text.slice(0, 140) };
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
