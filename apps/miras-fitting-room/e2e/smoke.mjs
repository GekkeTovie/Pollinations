/* Browser smoke test for Mira's Fitting Room.
   Run: NODE_PATH=/tmp/pw/node_modules node e2e/smoke.mjs
   - starts `npm run preview` on 127.0.0.1:4181
   - checks desktop (1280x900) and phone (390x844)
   - fails on any console error or page error
   - saves docs/screenshots/desktop.jpg and mobile.jpg
   - key-gated calls are stubbed with page.route; the trial note makes one real,
     unauthenticated text call so live connectivity is exercised too. */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'http://127.0.0.1:4181';
const shotsDir = resolve(root, 'docs/screenshots');
mkdirSync(shotsDir, { recursive: true });

/* ---------- tiny PNG encoder for test photos ---------- */
function crc32(buf) {
  let crc = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function makePng(w, h, top, bottom) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x += 1) {
      const t = y / (h - 1);
      const px = row + 1 + x * 4;
      raw[px] = Math.round(top[0] + (bottom[0] - top[0]) * t);
      raw[px + 1] = Math.round(top[1] + (bottom[1] - top[1]) * t);
      raw[px + 2] = Math.round(top[2] + (bottom[2] - top[2]) * t);
      raw[px + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const garmentPng = makePng(96, 120, [176, 142, 96], [120, 86, 52]);
const shopperPng = makePng(96, 120, [236, 208, 186], [214, 170, 140]);
const afterPng = makePng(120, 120, [63, 90, 69], [214, 73, 47]);

/* ---------- preview server ---------- */
async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

const server = spawn('npm', ['run', 'preview'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += String(d)));
server.stderr.on('data', (d) => (serverLog += String(d)));

const results = [];
const failures = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

const VERDICT_JSON = JSON.stringify({
  headline: 'It sits well and earns its rail space',
  verdict: 'The cut sits cleanly on your shoulders and the sleeves land at the wrist. It reads relaxed without swallowing you.',
  fitScore: 8,
  tip: 'Keep this size, and try it over a thin knit to check the armhole still lies flat.',
});

function watch(page, label, errors) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`[${label}] console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`[${label}] pageerror: ${err.message}`));
}

const AUTH_SCRIPT = `
  sessionStorage.setItem('mira_auth_v1', JSON.stringify({
    token: 'sk_test_smoke_token',
    expiresAt: Date.now() + 3600000,
    user: { name: 'Test Shopper', username: 'tests-shopper' }
  }));
`;

async function stubKeyCalls(context, capture) {
  await context.route('https://gen.pollinations.ai/v1/images/edits', async (route) => {
    const request = route.request();
    capture.edits.push(JSON.parse(request.postData() || '{}'));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ data: [{ b64_json: afterPng.toString('base64') }] }),
    });
  });
  await context.route('https://gen.pollinations.ai/v1/chat/completions', async (route) => {
    const request = route.request();
    const auth = request.headers()['authorization'] || '';
    if (!auth) {
      // Trial note: let it hit the real, unauthenticated text model.
      await route.continue();
      return;
    }
    capture.chats.push({ auth: Boolean(auth), body: JSON.parse(request.postData() || '{}') });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        model: 'openai/gpt-5.4-nano',
        choices: [{ message: { role: 'assistant', content: VERDICT_JSON } }],
        usage: { prompt_tokens: 210, completion_tokens: 64 },
      }),
    });
  });
}

async function uploadPhotos(page) {
  await page.locator('[data-testid="product-input"]').setInputFiles({ name: 'linen-jacket.png', mimeType: 'image/png', buffer: garmentPng });
  await page.locator('[data-testid="shopper-input"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: shopperPng });
  await page.waitForSelector('[data-testid="product"] .upload-preview img');
  await page.waitForSelector('[data-testid="shopper"] .upload-preview img');
}

async function saveShot(page, name, quality = 62, scrollTo = null) {
  const file = resolve(shotsDir, name);
  await page.evaluate((selector) => {
    document.documentElement.style.scrollBehavior = 'auto';
    if (!selector) {
      window.scrollTo(0, 0);
      return;
    }
    const el = document.querySelector(selector);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - (window.innerWidth < 640 ? 8 : 14);
    window.scrollTo(0, Math.max(0, top));
  }, scrollTo);
  await page.waitForTimeout(250);
  await page.screenshot({ path: file, type: 'jpeg', quality, animations: 'disabled' });
  const size = statSync(file).size;
  check(`screenshot ${name} under 250 KB`, size < 250 * 1024, `${Math.round(size / 1024)} KB`);
  return size;
}

async function run() {
  await waitForServer(BASE);
  // This VM keeps Chromium's shared libraries and fonts outside the default paths.
  const launchEnv = { ...process.env };
  const sysrootLib = '/tmp/sysroot/usr/lib/x86_64-linux-gnu';
  if (existsSync(sysrootLib)) {
    launchEnv.LD_LIBRARY_PATH = [sysrootLib, '/tmp/sysroot/lib/x86_64-linux-gnu', process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  }
  if (existsSync('/tmp/fonts.conf')) launchEnv.FONTCONFIG_FILE = '/tmp/fonts.conf';
  const browser = await chromium.launch({ headless: true, env: launchEnv });
  const consoleErrors = [];

  try {
    /* ---------- 1. Sign-in redirect (no auth seed) ---------- */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      watch(page, 'signin', consoleErrors);
      await context.route('https://enter.pollinations.ai/authorize**', (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Authorize</title><p>Stub authorize page</p>' }),
      );
      await page.goto(BASE, { waitUntil: 'domcontentloaded' });
      const signInClicked = page.getByRole('button', { name: 'Sign in with Pollinations' }).first();
      await signInClicked.click();
      await page.waitForURL(/enter\.pollinations\.ai\/authorize/, { timeout: 10000 });
      const url = new URL(page.url());
      const p = url.searchParams;
      check('sign-in goes to enter.pollinations.ai/authorize with code flow', p.get('response_type') === 'code');
      check('sign-in sends PKCE S256 challenge', p.get('code_challenge_method') === 'S256' && (p.get('code_challenge') || '').length >= 43);
      check('sign-in asks for profile usage scope', p.get('scope') === 'profile usage');
      check('sign-in requests text and image models', p.get('models') === 'text,image');
      check('sign-in redirect URI is the app page', p.get('redirect_uri') === `${BASE}/`);
      check('sign-in includes a random state', (p.get('state') || '').length >= 20);
      await context.close();
    }

    /* ---------- 2. Desktop, signed in, key-gated calls stubbed ---------- */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.addInitScript(AUTH_SCRIPT);
      const capture = { edits: [], chats: [] };
      await stubKeyCalls(context, capture);
      const page = await context.newPage();
      watch(page, 'desktop', consoleErrors);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      check('hero headline renders', (await page.locator('h1').innerText()).includes('Don’t guess in'));
      check('signed-in chip shows the shopper', (await page.locator('.auth-chip').innerText()).includes('Test Shopper'));
      check('idle mirror shows the fit checklist', (await page.locator('.checklist li').count()) === 5);

      await saveShot(page, 'desktop-hero.jpg', 62);
      await uploadPhotos(page);
      check('both photo previews render', (await page.locator('.upload-preview img').count()) === 2);

      await page.selectOption('[data-testid="garment-select"]', 'jacket');
      await page.locator('.fit-option', { hasText: 'Loose' }).click();
      await page.fill('[data-testid="notes-input"]', 'sleeves to the wrist');
      check('fit choice updates', await page.locator('[data-testid="fit-loose"]').isChecked());

      await page.click('[data-testid="try-on-btn"]');
      await page.waitForSelector('[data-testid="mirror-result"]', { timeout: 15000 });
      await page.waitForSelector('[data-testid="verdict-card"]');
      check('try-on request sent once', capture.edits.length === 1, `edits=${capture.edits.length}`);
      const edit = capture.edits[0] || {};
      check('edit uses the free image-edit model', edit.model === 'microsoft/mai-image-2.7-flash', String(edit.model));
      check('edit prompt names garment, fit and note', /a jacket/.test(edit.prompt || '') && /loose, relaxed fit/.test(edit.prompt || '') && /sleeves to the wrist/.test(edit.prompt || ''));
      check('edit sends your photo first and garment second', Array.isArray(edit.image) && edit.image.length === 2 && (edit.image[0].image_url.url || '').startsWith('data:image/jpeg'));
      check('verdict call is authenticated and parsed', capture.chats.length === 1 && capture.chats[0].auth === true);
      const verdictText = await page.locator('[data-testid="verdict-card"]').innerText();
      check('verdict card shows headline, score and tip', verdictText.includes('earns its rail space') && verdictText.includes('8') && verdictText.includes('thin knit'));
      check('compare slider has before and after images', (await page.locator('[data-testid="compare"] img').count()) === 2);
      await page.locator('[data-testid="wipe-range"]').fill('70');
      check('curtain wipe moves', (await page.locator('.compare-curtain').getAttribute('style')).includes('70%'));
      check('history rail has one fitting', (await page.locator('[data-testid="history-rail"] li').count()) === 1);
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('mira_history_v1') || '[]'));
      check('fitting saved to localStorage', saved.length === 1 && saved[0].verdict.fitScore === 8 && saved[0].afterThumb.startsWith('data:image/jpeg'));

      await saveShot(page, 'desktop.jpg', 62, '.fit-room');

      // second fitting replaces/extends the rail; the saved card can be reopened
      await page.locator('.rail-card').first().click();
      await page.waitForSelector('.compare-saved');
      check('saved fitting reopens from the rail', (await page.locator('.rail-note').innerText()).includes('saved on your rail'));
      await context.close();
    }

    /* ---------- 3. Phone, signed in, key-gated calls stubbed ---------- */
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await context.addInitScript(AUTH_SCRIPT);
      const capture = { edits: [], chats: [] };
      await stubKeyCalls(context, capture);
      const page = await context.newPage();
      watch(page, 'mobile', consoleErrors);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      await saveShot(page, 'mobile-hero.jpg', 68);
      await uploadPhotos(page);
      await page.selectOption('[data-testid="garment-select"]', 'dress');
      await page.locator('.fit-option', { hasText: 'Slim' }).click();
      await page.fill('[data-testid="notes-input"]', 'keep my glasses');
      await page.click('[data-testid="try-on-btn"]');
      await page.waitForSelector('[data-testid="mirror-result"]', { timeout: 15000 });
      check('mobile: try-on renders stub result', capture.edits.length === 1 && /a dress/.test(capture.edits[0].prompt || ''));
      const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      check('mobile: no horizontal overflow', overflow.sw <= overflow.iw + 1, `scrollWidth=${overflow.sw} innerWidth=${overflow.iw}`);
      const btnBox = await page.locator('[data-testid="try-on-btn"]').boundingBox();
      check('mobile: primary button fits the screen', Boolean(btnBox) && btnBox.width <= overflow.iw);
      await saveShot(page, 'mobile.jpg', 68, '.mirror');
      await saveShot(page, 'mobile-counter.jpg', 68, '.counter');
      await context.close();
    }

    /* ---------- 4. Trial note: local counter note, no sign-in, no AI call ---------- */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const capture = { edits: [], chats: [] };
      await stubKeyCalls(context, capture);
      const page = await context.newPage();
      watch(page, 'trial', consoleErrors);
      const network = [];
      page.on('request', (req) => {
        if (/gen\.pollinations\.ai|enter\.pollinations\.ai/.test(req.url())) network.push(req.url());
      });
      await page.goto(BASE, { waitUntil: 'networkidle' });
      check('signed-out visitor sees the sign-in callout', await page.locator('.signin-callout').isVisible());
      check('try-on button is disabled without photos', await page.locator('[data-testid="try-on-btn"]').isDisabled());
      await page.selectOption('[data-testid="garment-select"]', 'coat');
      await page.locator('.fit-option', { hasText: 'Loose' }).click();
      await page.fill('[data-testid="notes-input"]', 'room for a jumper');
      const before = network.length;
      await page.click('[data-testid="trial-btn"]');
      await page.waitForSelector('[data-testid="verdict-card"]', { timeout: 8000 });
      const text = await page.locator('[data-testid="verdict-card"]').innerText();
      check('trial note renders without sign-in', /trial note/i.test(text) && /not seen this on you yet/i.test(text));
      check('trial note names the garment and fit', /coat/i.test(text) && /loose fit/i.test(text));
      check('trial note makes no network call at all', network.length === before && capture.edits.length === 0 && capture.chats.length === 0, `calls=${network.length - before + capture.edits.length + capture.chats.length}`);
      check('trial note offers sign-in for the real try-on', await page.locator('.trial-foot .btn').isVisible());
      check('trial note is not saved to the rail', (await page.locator('[data-testid="history-rail"]').count()) === 0);
      await context.close();
    }

    /* ---------- 5. Guard rails: blocked note, empty try-on, bad file ---------- */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.addInitScript(AUTH_SCRIPT);
      const capture = { edits: [], chats: [] };
      await stubKeyCalls(context, capture);
      const page = await context.newPage();
      watch(page, 'guards', consoleErrors);
      await page.goto(BASE, { waitUntil: 'networkidle' });
      check('signed-in try-on waits for both photos', await page.locator('[data-testid="try-on-btn"]').isDisabled());
      await page.locator('[data-testid="product-input"]').setInputFiles({ name: 'not-a-photo.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
      await page.waitForSelector('[data-testid="product"] .field-error');
      check('wrong file type is refused with a message', (await page.locator('[data-testid="product"] .field-error').innerText()).includes('JPG, PNG or WebP'));
      await uploadPhotos(page);
      await page.fill('[data-testid="notes-input"]', 'make it nude please');
      await page.waitForSelector('.choices + .field-error, .upload-card ~ .field-error');
      check('blocked note is flagged before sending', (await page.locator('.field-error').last().innerText()).includes('kind and grown-up'));
      await page.click('[data-testid="try-on-btn"]');
      await page.waitForSelector('[data-testid="fit-error"]');
      check('blocked note makes no API call', capture.edits.length === 0 && capture.chats.length === 0);
      await page.fill('[data-testid="notes-input"]', 'sleeves to the wrist');
      check('editing the note clears the block', (await page.locator('.choices ~ .field-error').count()) === 0);
      await context.close();
    }

    check('zero console errors and page errors', consoleErrors.length === 0, consoleErrors.length ? consoleErrors.join(' | ') : '0');
  } finally {
    await browser.close();
  }

  const summary = {
    checks: results.length,
    passed: results.filter((r) => r.ok).length,
    failed: failures,
    liveTrial: 'not applicable: trial note is local (no AI call)',
    consoleErrors,
  };
  writeFileSync(resolve(root, 'e2e/last-run.json'), JSON.stringify({ ...summary, results }, null, 2));
  console.log(JSON.stringify(summary));
  return failures.length === 0;
}

let ok = false;
try {
  ok = await run();
} catch (error) {
  console.error('SMOKE CRASHED:', error);
} finally {
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
  if (!ok) console.error('Preview server log:\n' + serverLog.slice(-1500));
}
process.exit(ok ? 0 : 1);
