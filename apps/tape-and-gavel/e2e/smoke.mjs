/**
 * Tape & Gavel browser smoke test.
 *
 * Runs the production build in a real Chromium (Playwright) at desktop and phone widths.
 * - Signed-in flow: Pollinations chat + Exa MCP are stubbed with realistic responses, so the
 *   evidence path, source whitelist, stamps and layout are exercised offline and deterministically.
 * - Signed-out flow: desk check with the chat stub only (no search call allowed).
 * - Sign-in button: real OAuth authorize URL with PKCE is captured and checked.
 * - Live trial: one real anonymous call to Pollinations is attempted and reported (not required to pass).
 *
 * Usage: NODE_PATH=/tmp/pw/node_modules node e2e/smoke.mjs
 */
import { spawn } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4182;
const BASE = `http://127.0.0.1:${PORT}`;
const shotsDir = resolve(root, 'docs/screenshots');
mkdirSync(shotsDir, { recursive: true });

const failures = [];
const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
  if (!condition) failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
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

async function saveJpeg(page, filename, options = {}) {
  const path = resolve(shotsDir, filename);
  for (const quality of [66, 58, 50, 42, 34, 28, 22]) {
    await page.screenshot({ path, type: 'jpeg', quality, fullPage: options.fullPage ?? true });
    if (statSync(path).size <= 250 * 1024) return statSync(path).size;
  }
  return statSync(path).size;
}

// ---------- Stub data ----------

const CLAIMS = [
  {
    claim: 'Honey found in ancient Egyptian tombs is still edible after more than three thousand years.',
    quote: 'Archaeologists have found pots of honey in ancient Egyptian tombs that are still edible after more than three thousand years',
    timestamp: '[00:16]',
    whyItMatters: 'A favourite saying about food that never spoils',
  },
  {
    claim: 'The Eiffel Tower can stand about fifteen centimetres taller on hot summer days.',
    quote: 'on hot summer days it can stand roughly fifteen centimetres taller than it does in winter',
    timestamp: '[00:34]',
    whyItMatters: 'A concrete number about thermal expansion',
  },
  {
    claim: 'Lightning never strikes the same place twice.',
    quote: 'lightning never strikes the same place twice. That is simply true',
    timestamp: '[00:52]',
    whyItMatters: 'A weather myth presented as fact',
  },
  {
    claim: 'The Great Wall of China is the only man-made object visible from space with the naked eye.',
    quote: 'It is the only man-made object that can be seen from space with the naked eye',
    timestamp: '[01:08]',
    whyItMatters: 'A famous space myth repeated as a landmark tip',
  },
];

const EVIDENCE = {
  honey: [{ title: 'Smithsonian Magazine — Is honey really eternal?', url: 'https://www.si.edu/honey', text: 'Sealed honey in Egyptian tombs has been found edible.' }],
  eiffel: [{ title: 'Britannica — Eiffel Tower', url: 'https://www.britannica.com/eiffel-tower', text: 'The iron tower expands in heat and can grow about 15 cm.' }],
  lightning: [{ title: 'National Weather Service — Lightning myths', url: 'https://www.weather.gov/lightning', text: 'Tall structures are struck many times every year.' }],
  wall: [
    { title: 'NASA — Great Wall of China from space', url: 'https://www.nasa.gov/great-wall', text: 'The wall is too narrow to be seen with the naked eye from orbit.' },
    { title: 'Decoy result that the Judge should not cite', url: 'https://www.example.org/decoy', text: 'Not used in the ruling.' },
  ],
};

const RULINGS = {
  honey: { verdict: 'Supported', confidence: 'high', reason: 'Sealed honey is famously long-lasting, and museum reports describe honey from Egyptian tombs that was still edible. The wording “more than three thousand years” fits those finds.', citedUrls: ['https://www.si.edu/honey', 'https://invented.example/hallucinated-link'] },
  eiffel: { verdict: 'Supported', confidence: 'medium', reason: 'The tower is made of iron, which expands in heat. Reference sources describe a growth of roughly fifteen centimetres on hot days, which matches the claim.', citedUrls: ['https://www.britannica.com/eiffel-tower/'] },
  lightning: { verdict: 'Unsupported', confidence: 'high', reason: 'This well-known saying is false. Tall buildings and strike towers are hit many times a year, and the weather service lists the claim among its lightning myths.', citedUrls: ['https://www.weather.gov/lightning'] },
  wall: { verdict: 'Misleading', confidence: 'high', reason: 'The Great Wall is long, but it is far too narrow to be seen with the naked eye from orbit. Astronauts have consistently said it cannot be picked out from space.', citedUrls: ['https://www.nasa.gov/great-wall', 'https://invented.example/not-returned'] },
};

function judgeClaim(user) {
  const match = user.match(/^CLAIM: (.+)$/m);
  return match ? match[1] : user;
}

function pickKey(text) {
  const lower = text.toLowerCase();
  if (lower.includes('lightning')) return 'lightning';
  if (lower.includes('great wall') || lower.includes('visible from space')) return 'wall';
  if (lower.includes('eiffel')) return 'eiffel';
  if (lower.includes('honey')) return 'honey';
  return 'honey';
}

function chatEnvelope(content) {
  return {
    id: 'chatcmpl-e2e',
    model: 'openai/gpt-5.4-nano',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 420, completion_tokens: 180 },
  };
}

async function installSignedInStubs(context, { allowSearch = true } = {}) {
  const state = { chatCalls: 0, searchCalls: 0 };
  await context.addInitScript(() => {
    try {
      sessionStorage.setItem(
        'app_auth_v1',
        JSON.stringify({ token: 'sk_e2e_demo', expiresAt: Date.now() + 3600_000, user: { name: 'Court Tester' } }),
      );
    } catch {
      // ignore
    }
  });
  await context.route('https://gen.pollinations.ai/**', async (route) => {
    const request = route.request();
    const url = request.url();
    if (url.includes('/mcp/exa')) {
      state.searchCalls += 1;
      if (!allowSearch) return route.abort();
      const body = request.postDataJSON();
      const query = String(body?.params?.arguments?.query ?? '');
      const hits = EVIDENCE[pickKey(query)] ?? [];
      const payload = {
        jsonrpc: '2.0',
        id: body?.id ?? 1,
        result: { content: [{ type: 'text', text: JSON.stringify({ results: hits }) }] },
      };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    }
    if (url.includes('/v1/chat/completions')) {
      state.chatCalls += 1;
      const body = request.postDataJSON();
      const system = String(body?.messages?.[0]?.content ?? '');
      const user = String(body?.messages?.[1]?.content ?? '');
      let content;
      if (system.includes('Clerk Wren')) {
        content = JSON.stringify({ claims: CLAIMS });
      } else {
        content = JSON.stringify(RULINGS[pickKey(judgeClaim(user))]);
      }
      // Small delay so the progress state is visible.
      await new Promise((r) => setTimeout(r, 250));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chatEnvelope(content)) });
    }
    return route.continue();
  });
  return state;
}

// ---------- Checks ----------

async function runSignedInFlow(browser, label, viewport, shotName) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const stubs = await installSignedInStubs(context);
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto(BASE, { waitUntil: 'networkidle' });
  check(`[${label}] title shows Tape & Gavel`, (await page.title()).includes('Tape & Gavel'));
  check(`[${label}] specimen is loaded on first visit`, (await page.locator('#transcript').inputValue()).includes('Good evening from the harbour studio'));
  await page.screenshot({ path: resolve(shotsDir, `_${label}-top.jpg`), type: 'jpeg', quality: 60 });

  await page.getByRole('button', { name: 'Open court', exact: true }).click();
  await page.waitForSelector('.summary', { timeout: 20000 });
  await page.waitForFunction(() => document.querySelectorAll('.docket-card:not(.docket-pending)').length === 4, null, { timeout: 20000 });

  const cards = page.locator('.docket-card:not(.docket-pending)');
  check(`[${label}] four counts are heard`, (await cards.count()) === 4);
  check(`[${label}] stamps are the five-verdict set`, (await cards.locator('.stamp').allTextContents()).join('|') === 'Supported|Supported|Unsupported|Misleading', (await cards.locator('.stamp').allTextContents()).join('|'));
  check(`[${label}] summary line is shown`, (await page.locator('.summary-headline').textContent()).includes('The court finds 2 supported, 1 misleading, 1 unsupported'));
  check(`[${label}] no desk-check banner in evidence mode`, (await page.locator('.desk-banner').count()) === 0);
  check(`[${label}] evidence tags render for all four counts`, (await cards.locator('.evidence-tags').count()) === 4);
  const allLinks = await cards.locator('.evidence-tags a').evaluateAll((els) => els.map((el) => el.getAttribute('href')));
  check(`[${label}] whitelist drops invented URLs`, !allLinks.some((href) => href.includes('invented.example')), allLinks.join(', '));
  check(`[${label}] cited real sources are shown`, allLinks.includes('https://www.si.edu/honey') && allLinks.includes('https://www.nasa.gov/great-wall'));
  check(`[${label}] uncited decoy result is not shown`, !allLinks.includes('https://www.example.org/decoy'));
  check(`[${label}] record links point at transcript lines`, (await cards.first().locator('.record-link').getAttribute('href')) === '#line-2');
  check(`[${label}] transcript keeps six lines`, (await page.locator('.record-line').count()) === 6);
  check(`[${label}] progress completed and reports usage`, (await page.locator('.progress-done').textContent()).includes('Court is adjourned'));
  check(`[${label}] stub calls: 5 chat + 4 searches`, stubs.chatCalls === 5 && stubs.searchCalls === 4, `chat=${stubs.chatCalls} search=${stubs.searchCalls}`);
  const overflow = await page.evaluate(() => {
    const vw = window.innerWidth;
    const offenders = [];
    for (const el of document.querySelectorAll('body *')) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.right > vw + 1) {
        offenders.push(`${el.tagName.toLowerCase()}.${String(el.className || '').split(' ').slice(0, 2).join('.')} right=${Math.round(rect.right)} w=${Math.round(rect.width)}`);
      }
    }
    return { scrollWidth: document.documentElement.scrollWidth, vw, offenders: offenders.slice(0, 8) };
  });
  check(`[${label}] no horizontal overflow`, overflow.scrollWidth <= overflow.vw + 1, overflow.scrollWidth > overflow.vw + 1 ? overflow.offenders.join(' ; ') : '');

  // Record link deep-links to the transcript line.
  await page.locator('.record-link').first().click();
  check(`[${label}] record link targets a real transcript line`, (await page.locator('.record-line:target').count()) === 1);

  // Reset scroll to the top of the docket for the evidence screenshot.
  await page.evaluate(() => document.getElementById('docket')?.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(150);
  const fullSize = await saveJpeg(page, shotName, { fullPage: true });
  check(`[${label}] ${shotName} saved under 250 KB`, fullSize <= 250 * 1024, `${Math.round(fullSize / 1024)} KB`);
  const viewSize = await saveJpeg(page, shotName.replace('.jpg', '-docket.jpg'), { fullPage: false });
  console.log(`INFO  [${label}] viewport screenshot ${Math.round(viewSize / 1024)} KB`);

  check(`[${label}] zero console errors`, consoleErrors.length === 0, consoleErrors.join(' | '));
  check(`[${label}] zero page errors`, pageErrors.length === 0, pageErrors.join(' | '));
  await context.close();
}

async function runDeskCheckFlow(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const state = { chatCalls: 0, searchCalls: 0 };
  await context.route('https://gen.pollinations.ai/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/mcp/exa')) {
      state.searchCalls += 1;
      return route.abort();
    }
    state.chatCalls += 1;
    const body = route.request().postDataJSON();
    const system = String(body?.messages?.[0]?.content ?? '');
    const user = String(body?.messages?.[1]?.content ?? '');
    const key = pickKey(judgeClaim(user));
    const content = system.includes('Clerk Wren')
      ? JSON.stringify({ claims: CLAIMS.slice(0, 2) })
      : JSON.stringify({ verdict: RULINGS[key].verdict, confidence: 'high', reason: RULINGS[key].reason, citedUrls: ['https://www.si.edu/honey'] });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(chatEnvelope(content)) });
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  check('[desk] signed-out visitor sees gallery + desk check', (await page.locator('.session-mode').first().textContent()).includes('Desk check'));
  check('[desk] button reads Open court (trial)', (await page.getByRole('button', { name: 'Open court (trial)' }).count()) === 1);
  await page.getByRole('button', { name: 'Open court (trial)' }).click();
  await page.waitForSelector('.summary', { timeout: 15000 });
  check('[desk] desk-check banner is shown', (await page.locator('.desk-banner').count()) === 1);
  check('[desk] desk cards carry the desk note', (await page.locator('.desk-note').count()) === 2);
  check('[desk] no evidence links in desk check', (await page.locator('.evidence-tags a').count()) === 0);
  check('[desk] Judge confidence is capped at medium', (await page.locator('.confidence-word').allTextContents()).every((w) => w !== 'high'));
  check('[desk] no search request is made without sign-in', state.searchCalls === 0, `search=${state.searchCalls}`);
  check('[desk] zero console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
  await page.screenshot({ path: resolve(shotsDir, '_desk.jpg'), type: 'jpeg', quality: 55, fullPage: false });
  await context.close();
}

async function runOAuthCheck(browser) {
  const context = await browser.newContext({ viewport: { width: 1024, height: 800 } });
  const page = await context.newPage();
  let authUrl = null;
  await context.route('https://enter.pollinations.ai/**', async (route) => {
    authUrl = route.request().url();
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Pollinations consent (captured by test)</body></html>' });
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Sign in with Pollinations' }).click();
  await page.waitForURL(/enter\.pollinations\.ai/, { timeout: 10000 }).catch(() => {});
  check('[oauth] sign-in navigates to enter.pollinations.ai/authorize', Boolean(authUrl) && authUrl.startsWith('https://enter.pollinations.ai/authorize?'), authUrl ?? 'no url');
  if (authUrl) {
    const params = new URL(authUrl).searchParams;
    check('[oauth] response_type=code + PKCE S256', params.get('response_type') === 'code' && params.get('code_challenge_method') === 'S256' && (params.get('code_challenge') ?? '').length > 20);
    check('[oauth] state is present', (params.get('state') ?? '').length > 10);
    check('[oauth] scope requests profile + usage', params.get('scope') === 'profile usage');
    check('[oauth] models request text + audio', params.get('models') === 'text,audio');
    check('[oauth] redirect_uri is this origin', params.get('redirect_uri') === `${BASE}/`);
    check('[oauth] budget and expiry are set', params.get('budget') === '3' && params.get('expiry') === '7');
  }
  await context.close();
}

async function runLiveTrial(browser) {
  const context = await browser.newContext({ viewport: { width: 1024, height: 800 } });
  const page = await context.newPage();
  let status = null;
  page.on('response', (response) => {
    if (response.url().includes('/v1/chat/completions')) status = response.status();
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open court (trial)' }).click();
  await page.waitForFunction(
    () => Boolean(document.querySelector('.progress-done, .banner-error')),
    null,
    { timeout: 60000 },
  ).catch(() => {});
  const done = await page.locator('.progress-done').count();
  const errorText = (await page.locator('.banner-error').count()) ? (await page.locator('.banner-error span').first().textContent()) : '';
  const live = done > 0;
  console.log(`INFO  live anonymous trial: ${live ? 'answered' : 'not answered'} (HTTP ${status ?? 'no response'})${errorText ? ` — UI says: ${errorText}` : ''}`);
  writeFileSync(resolve(shotsDir, '_live-trial.txt'), `live=${live}\nhttp=${status}\nerror=${errorText}\n`);
  return { live, status, errorText };
}

async function main() {
  const server = spawn('npm', ['run', 'preview', '--', '--port', String(PORT), '--strictPort'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (chunk) => (serverLog += chunk));
  server.stderr.on('data', (chunk) => (serverLog += chunk));
  let browser;
  try {
    await waitForServer(BASE);
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });
    await runOAuthCheck(browser);
    await runDeskCheckFlow(browser);
    await runSignedInFlow(browser, 'desktop', { width: 1280, height: 900 }, 'desktop.jpg');
    await runSignedInFlow(browser, 'mobile', { width: 390, height: 844 }, 'mobile.jpg');
    await runLiveTrial(browser);
  } catch (error) {
    console.error('E2E ERROR', error);
    failures.push(`e2e crashed: ${error instanceof Error ? error.message : String(error)}`);
    console.error(serverLog.slice(-1500));
  } finally {
    await browser?.close();
    server.kill('SIGTERM');
  }
  console.log(`\n${checks.filter((c) => c.ok).length}/${checks.length} checks passed.`);
  if (failures.length > 0) {
    console.error('FAILURES:\n' + failures.join('\n'));
    process.exit(1);
  }
}

await main();
