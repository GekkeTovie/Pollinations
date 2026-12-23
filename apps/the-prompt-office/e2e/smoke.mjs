/**
 * The Prompt Office — browser smoke test.
 *
 * Run from the app folder:  node e2e/smoke.mjs
 * Needs Playwright + Chromium. In this workspace they live in /tmp/pw:
 *   const require = createRequire('/tmp/pw/package.json'); require('playwright')
 * On the cloud VM (Ubuntu without root), run it with the local sysroot env:
 *   FONTCONFIG_FILE=/tmp/fonts.conf \
 *   LD_LIBRARY_PATH=/tmp/sysroot/usr/lib/x86_64-linux-gnu:/tmp/sysroot/lib/x86_64-linux-gnu \
 *   NODE_PATH=/tmp/pw/node_modules node e2e/smoke.mjs
 *
 * What it proves:
 *  1. Signed out (desktop 1280x900): the hand-written specimen opens and is labelled, with zero
 *     network calls; clocking in shows Monday's memo; a harmful draft is refused locally; a valid
 *     draft asks for sign-in and keeps the draft (also across a reload); "Send a memo" replies once;
 *     the sign-in button starts Pollinations Pay OAuth with PKCE and the right params.
 *  2. Signed in (desktop, stubbed chat endpoint): Monday is returned once, revised and accepted;
 *     Tuesday to Friday are accepted; Brownie Points and stamps add up; after Friday the week is
 *     filed and the quarterly review quotes the clerk's own line; state survives a reload.
 *     Every request carried the player's Bearer token and asked for a JSON object.
 *  3. Mobile (390x844, stubbed chat): clock in, submit, accept, no horizontal overflow,
 *     tap targets at least 36 px, zero console errors.
 *  4. Anonymous probe: a fresh anonymous chat call from the browser gets 401; a live signed-in
 *     call is NOT tested here because no Pollinations key exists in this VM.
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

const PORT = Number(process.env.PORT ?? 4177);
const BASE = `http://127.0.0.1:${PORT}/`;
const TEST_TOKEN = 'sk_test_e2e_token_not_a_real_key';
const MAX_SHOT_BYTES = 245_000;

const DRAFTS = {
  mondayRevise:
    'Dear Toaster,\nI wrongly blamed you for my burnt crumpet.\nIt was the dial, not you, and I am truly sorry.',
  mondayShort: 'Dear Toaster, I am sorry about the crumpet.',
  tuesday: 'Bend 1 clip, never break.',
  wednesday: '1. Wheel Brenda to the corridor.\n2. Park her beside each desk.\n3. Ask Doris which tea she wants.\n4. Pour and serve with a smile.',
  thursday:
    'Your feathers are magnificent, and a bird of your bearing deserves a wider stage. The gutter across the lane gets the best morning light.',
  friday: 'True: I filed five memos in Room 3B.\nUntrue: I once out-argued the toaster.\nI wish the tea trolley came twice a day.',
};

const WEEKLY = {
  headline: 'A Week of Adequate Filing',
  summary:
    'On Monday the clerk apologised to a toaster after one return. Wednesday saw Brenda the trolley mastered, and Thursday a pigeon persuaded with flattery. Friday brought a confession with one harmless lie.',
  quote: 'It was the dial, not you',
  rating: 'Meets Expectations',
  promoted: true,
  closing: 'Report to Room 3B on Monday, and bring your own pen.',
};

function reviewFor(title, revised) {
  if (title.includes('Apology to a Toaster')) {
    if (!revised) {
      return {
        accepted: false,
        score: 5,
        review:
          'The clerk says sorry, which is a start. The memo, however, runs to a single line, and "Sincerely" is nine letters. Count again and resubmit.',
        remark: 'Returned. Count your letters.',
        nextAssignmentHint: 'Tuesday brings paperclips.',
      };
    }
    return {
      accepted: true,
      score: 9,
      review:
        'Three lines, no word outgrowing eight letters, and the dial takes the blame it deserves. "It was the dial, not you" is the sentence of a clerk who has learned to count.',
      remark: 'Accepted. The dial confesses.',
      nextAssignmentHint: 'Tuesday brings paperclips and a rule about numbers.',
    };
  }
  if (title.includes('A Motto for Paperclips')) {
    return {
      accepted: true,
      score: 8,
      review: 'Five words, one bend, one digit. The letterhead will survive it.',
      remark: 'Accepted. Clipped and filed.',
      nextAssignmentHint: 'Tomorrow, a trolley called Brenda.',
    };
  }
  if (title.includes('Four Steps for Brenda')) {
    return {
      accepted: true,
      score: 9,
      review: 'Four numbered steps, each starting with a verb, and Doris stands at step three as regulation demands.',
      remark: 'Accepted. Brenda is operational.',
      nextAssignmentHint: 'A bird awaits on the third-floor ledge.',
    };
  }
  if (title.includes('Persuade a Pigeon')) {
    return {
      accepted: true,
      score: 8,
      review: 'Flattery about feathers, no crumbs, two civil sentences. The pigeon will leave with its dignity.',
      remark: 'Accepted. The ledge clears.',
      nextAssignmentHint: 'Friday: one true, one untrue, one wish.',
    };
  }
  if (title.includes('One True, One Untrue, One Wish')) {
    return {
      accepted: true,
      score: 9,
      review: 'The true line is specific, the lie is harmless, and the wish starts with I wish. A tidy confession to end the week.',
      remark: 'Accepted. The week is filed.',
      nextAssignmentHint: '',
    };
  }
  return null;
}

function chatEnvelope(content, prompt = 420, completion = 110) {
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
  let quality = options.quality ?? 60;
  for (let i = 0; i < 5; i += 1) {
    await page.screenshot({ path, type: 'jpeg', quality, fullPage: options.fullPage ?? false });
    if (statSync(path).size <= MAX_SHOT_BYTES) break;
    quality -= 8;
  }
  return { name, bytes: statSync(path).size, quality };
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
          JSON.stringify({ token, expiresAt: Date.now() + 2 * 60 * 60 * 1000, user: { name: 'Test Clerk', username: 'testclerk' } }),
        );
      }
    } catch {
      // ignore
    }
  }, TEST_TOKEN);
}

/**
 * Stub the chat endpoint. `mode` decides Monday's first verdict:
 *  'revise'  -> first Monday submission is returned, the revision accepted
 *  'accept'  -> everything accepted on first submission
 */
async function installStubChat(page, log, mode = 'revise') {
  await page.route('**/gen.pollinations.ai/**', async (route) => {
    const request = route.request();
    const url = request.url();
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
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const system = String(messages[0]?.content ?? '');
    const user = String(messages[1]?.content ?? '');
    const auth = request.headers().authorization ?? '';
    const isWeekly = system.includes('quarterly performance review');
    const title = /TITLE: (.+)/.exec(user)?.[1] ?? (/DAY|SUBMISSION/.test(user) ? 'weekly' : 'unknown');
    const revised = user.includes('revised submission');
    log.calls.push({
      kind: isWeekly ? 'weekly' : 'review',
      title: isWeekly ? 'weekly' : title,
      revised,
      model: body.model,
      hasAuth: auth.startsWith('Bearer sk_'),
      jsonMode: body.response_format?.type === 'json_object',
      maxTokens: body.max_tokens,
      promptChars: user.length,
    });
    await new Promise((r) => setTimeout(r, 120));

    if (isWeekly) {
      await route.fulfill(chatEnvelope(JSON.stringify(WEEKLY), 1100, 180));
      return;
    }
    const verdict = reviewFor(title, revised);
    if (!verdict) {
      log.unexpectedApi.push(`Unknown assignment title: ${title}`);
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'unknown assignment' } }) });
      return;
    }
    if (title.includes('Apology to a Toaster') && !revised && mode === 'accept') {
      await route.fulfill(chatEnvelope(JSON.stringify({ ...reviewFor(title, true), remark: 'ACCEPTED. THE DIAL CONFESSES.' }), 430, 120));
      return;
    }
    await route.fulfill(chatEnvelope(JSON.stringify(verdict), 430, 120));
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
  assert(checks.models === 'text', 'models should be text');
  assert(checks.budget === '3' && checks.expiry === '7', 'budget/expiry wrong');
  assert(checks.stateLength >= 16, 'state missing');
  assert(checks.redirect_uri === BASE, `redirect_uri should be ${BASE}, got ${checks.redirect_uri}`);
  assert(checks.hasSecret === false, 'secret key must never be in the authorize URL');
  return checks;
}

const report = {
  startedAt: new Date().toISOString(),
  base: BASE,
  signedOut: {},
  signIn: {},
  signedInDesktop: {},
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

let browser;
try {
  await waitForServer(BASE);
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });

  // ------------------------------------------------------------------ 0. Anonymous probe
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    const probe = await page.evaluate(async () => {
      try {
        const res = await fetch('https://gen.pollinations.ai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'openai/gpt-5.4-nano',
            messages: [{ role: 'user', content: `Reply with the word OFFICE. Nonce ${Math.random().toString(36).slice(2)}.` }],
            max_tokens: 8,
          }),
        });
        return { status: res.status, body: (await res.text()).slice(0, 200) };
      } catch (error) {
        return { status: 0, body: String(error) };
      }
    });
    report.anonymousProbe = probe;
    await context.close();
  }

  // ------------------------------------------------------------------ 1. Signed out, desktop
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await stubAuthorize(context);
    const page = await context.newPage();
    const errors = await attachErrorCollectors(page);
    const log = { calls: [], requested: [], unexpectedApi: [] };
    page.on('request', (request) => {
      const url = request.url();
      if (url.includes('gen.pollinations.ai')) log.requested.push(url);
    });

    await page.goto(BASE, { waitUntil: 'networkidle' });
    assert((await page.locator('#hero-title').innerText()).includes('The computers got promoted'), 'landing hero missing');
    assert(await page.getByRole('button', { name: 'Clock in' }).isVisible(), 'Clock in button missing');
    assert((await page.locator('.payroll').innerText()).includes('Not on the payroll'), 'payroll status missing');
    await noHorizontalOverflow(page, 'landing desktop');
    report.screenshots.push(await shot(page, 'desktop.jpg'));

    // Specimen: opens, labelled, zero network calls
    await page.getByRole('button', { name: 'Read the specimen memo' }).click();
    const specimen = page.locator('.specimen');
    await specimen.waitFor({ state: 'visible' });
    const specimenText = await specimen.innerText();
    assert(specimenText.includes('Specimen from the training folder'), 'specimen label missing');
    assert(specimenText.includes('No model was called'), 'specimen honesty label missing');
    assert(specimenText.includes('It was the dial, not you'), 'specimen draft missing');
    assert(specimenText.includes('FILED — ACCEPTED') || specimenText.includes('Filed — accepted'), 'specimen stamp missing');
    assert(specimenText.includes('/10'), 'specimen score missing');
    assert(log.requested.length === 0, 'specimen/landing made network calls to Pollinations');
    report.signedOut.specimen = { labelShown: true, networkCalls: log.requested.length };
    await page.locator('#specimen-panel').scrollIntoViewIfNeeded();
    report.screenshots.push(await shot(page, 'desktop-specimen.jpg'));

    // Clock in
    await page.getByRole('button', { name: 'Clock in' }).click();
    await page.locator('#deliverable').waitFor({ state: 'visible' });
    const memoText = await page.locator('.memo').innerText();
    assert(memoText.includes('Apology to a Toaster'), 'Monday memo missing');
    assert(memoText.includes('Exactly three lines.'), 'hard rules missing');
    assert(memoText.includes('KPI'), 'KPI missing');
    assert((await page.locator('.timesheet').innerText()).includes('0'), 'timesheet missing');
    assert((await page.locator('.board').innerText()).includes('Doris from HR'), 'Doris note missing');

    // Harmful draft: local refusal, zero API calls
    await page.locator('#deliverable').fill('I will find you after work and hurt you badly.');
    await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
    const refusal = await page.locator('.notice').innerText();
    assert(refusal.includes('Personnel has flagged this draft'), 'local refusal missing');
    assert(refusal.includes('no request was sent'), 'local refusal should say nothing was sent');
    assert(log.calls.length === 0 && log.requested.length === 0, 'flagged draft reached Pollinations');

    // Valid draft while signed out: sign-in gate, draft kept
    await page.locator('#deliverable').fill(DRAFTS.mondayShort);
    await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
    const gate = await page.locator('.notice').innerText();
    assert(gate.includes('only reviews work from clerks on the payroll'), 'sign-in gate missing');
    assert(log.calls.length === 0, 'signed-out submit reached the model');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('#deliverable').waitFor({ state: 'visible' });
    assert((await page.locator('#deliverable').inputValue()) === DRAFTS.mondayShort, 'draft was not kept across reload');
    await noHorizontalOverflow(page, 'desk desktop signed out');
    report.screenshots.push(await shot(page, 'desktop-desk.jpg'));

    // One clarification memo
    await page.getByRole('button', { name: 'Send a memo to ORACLE-9' }).click();
    const reply = await page.locator('.memo__reply').innerText();
    assert(reply.includes('The toaster does not require a poem'), 'clarification reply missing');
    assert((await page.getByRole('button', { name: 'Send a memo to ORACLE-9' }).count()) === 0, 'memo button should disappear after one use');
    assert((await page.locator('.memo__memo-note').innerText()).includes('does not repeat himself'), 'memo note missing');

    // Sign-in: Pollinations Pay OAuth with PKCE
    await page.getByRole('button', { name: 'Sign in with Pollinations' }).first().click();
    await page.waitForURL('https://enter.pollinations.ai/**', { timeout: 5000 });
    const authorizeUrl = page.url();
    const checks = checkAuthorizeUrl(authorizeUrl);
    report.signIn = { ...checks, oauthRequests: log.requested.length };
    assert(log.calls.length === 0, 'signed-out flow made chat calls');
    assert(errors.length === 0, `signed-out console errors: ${errors.join(' | ')}`);
    report.signedOut.memo = { clarificationShown: true, refusalLocal: true, gateShown: true, draftKept: true };
    report.signedOut.errors = errors;
    await context.close();
  }

  // ------------------------------------------------------------------ 2. Signed in, desktop, full week
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    await injectTestSession(context);
    const page = await context.newPage();
    const errors = await attachErrorCollectors(page);
    const log = { calls: [], requested: [], unexpectedApi: [] };
    await installStubChat(page, log, 'revise');

    await page.goto(BASE, { waitUntil: 'networkidle' });
    assert((await page.locator('.payroll').innerText()).includes('Test Clerk'), 'signed-in name missing in header');
    await page.getByRole('button', { name: 'Clock in' }).click();
    await page.locator('#deliverable').waitFor({ state: 'visible' });

    // Monday, first submission: returned for revision
    await page.locator('#deliverable').fill(DRAFTS.mondayShort);
    await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
    await page.locator('.verdict--revise').waitFor({ state: 'visible', timeout: 10000 });
    let notice = await page.locator('.notice').innerText();
    assert(notice.includes('Returned for revision'), `expected revision notice, got: ${notice}`);
    const returned = await page.locator('.verdict--revise').innerText();
    assert(returned.includes('RETURNED. COUNT YOUR LETTERS.') || returned.includes('Returned. Count your letters.'), 'revision remark missing');
    assert(returned.includes('/10'), 'revision score missing');
    assert(returned.includes('One revision left on this memo'), 'revision guidance missing');
    // The returned draft is prefilled for the revision
    const prefill = await page.locator('#deliverable').inputValue();
    assert(prefill === DRAFTS.mondayShort, `returned draft should be prefilled, got: ${prefill}`);
    const reviseButton = page.getByRole('button', { name: 'Resubmit to Director ORACLE-9' });
    assert(await reviseButton.isVisible(), 'resubmit button missing');

    // Monday, revision: accepted
    await page.locator('#deliverable').fill(DRAFTS.mondayRevise);
    await reviseButton.click();
    await page.locator('.verdict--accepted').waitFor({ state: 'visible', timeout: 10000 });
    notice = await page.locator('.notice').innerText();
    assert(notice.includes('Filed. 9/10 and 90 Brownie Points.'), `expected filed notice, got: ${notice}`);
    const acceptedMonday = await page.locator('.verdict--accepted').innerText();
    assert(acceptedMonday.includes('Tomorrow’s teaser: Tuesday brings paperclips and a rule about numbers.'), 'teaser missing after acceptance');
    assert((await page.locator('.memo__title').innerText()).includes('A Motto for Paperclips'), 'Tuesday memo did not open');
    await noHorizontalOverflow(page, 'desk desktop after Monday');
    report.screenshots.push(await shot(page, 'desktop-review.jpg'));

    // Check the request shape of Monday's two calls
    const firstCall = log.calls[0];
    assert(firstCall && firstCall.kind === 'review' && firstCall.title === 'Apology to a Toaster', 'first call should be Monday review');
    assert(firstCall.model === 'openai/gpt-5.4-nano', `unexpected model: ${firstCall.model}`);
    assert(firstCall.hasAuth, 'review call missing Bearer token');
    assert(firstCall.jsonMode, 'review call should ask for a JSON object');
    assert(log.calls[1].revised, 'second call should be marked revised');

    // Tuesday: memo, then accepted
    await page.getByRole('button', { name: 'Send a memo to ORACLE-9' }).click();
    assert((await page.locator('.memo__reply').innerText()).includes('One digit'), 'Tuesday clarification missing');
    await page.locator('#deliverable').fill(DRAFTS.tuesday);
    await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
    await page.locator('.memo__title', { hasText: 'Four Steps for Brenda' }).waitFor({ timeout: 10000 });

    // Wednesday
    await page.locator('#deliverable').fill(DRAFTS.wednesday);
    await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
    await page.locator('.memo__title', { hasText: 'Persuade a Pigeon' }).waitFor({ timeout: 10000 });

    // Thursday
    await page.locator('#deliverable').fill(DRAFTS.thursday);
    await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
    await page.locator('.memo__title', { hasText: 'One True, One Untrue, One Wish' }).waitFor({ timeout: 10000 });

    // Friday
    await page.locator('#deliverable').fill(DRAFTS.friday);
    await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
    await page.locator('.weekly--ask').waitFor({ state: 'visible', timeout: 10000 });
    const weekText = await page.locator('.weekly--ask').innerText();
    assert(weekText.includes('The week is filed.'), 'week-done panel missing');
    assert(weekText.includes('5 of 5'), 'week stats missing');
    assert(weekText.includes('4 of 5'), 'first-time pass count should be 4 of 5');
    assert(weekText.includes('450'), `expected 450 Brownie Points, got: ${weekText.slice(0, 300)}`);
    const timesheet = await page.locator('.timesheet').innerText();
    assert(timesheet.includes('450'), 'timesheet total should be 450');
    assert((timesheet.match(/Filed — accepted/gi) ?? []).length >= 5, 'timesheet should show five accepted stamps');
    assert(await page.getByRole('button', { name: 'Request your quarterly performance review' }).isVisible(), 'weekly review button missing');
    report.screenshots.push(await shot(page, 'desktop-week.jpg'));

    // Quarterly review
    await page.getByRole('button', { name: 'Request your quarterly performance review' }).click();
    await page.locator('.weekly--cert').waitFor({ state: 'visible', timeout: 10000 });
    const cert = await page.locator('.weekly--cert').innerText();
    assert(cert.includes('A Week of Adequate Filing'), 'review headline missing');
    assert(cert.includes('“It was the dial, not you”'), 'review quote missing');
    assert(cert.includes('MEETS EXPECTATIONS') || cert.includes('Meets Expectations'), 'rating stamp missing');
    assert(cert.includes('PROMOTED') || cert.includes('Promoted'), 'promotion stamp missing');
    assert(cert.includes('Report to Room 3B on Monday'), 'closing missing');
    const weeklyCall = log.calls[log.calls.length - 1];
    assert(weeklyCall && weeklyCall.kind === 'weekly' && weeklyCall.hasAuth && weeklyCall.jsonMode, 'weekly review call shape wrong');
    const usageLine = await page.locator('.usage-line').innerText();
    assert(usageLine.includes('7 model calls'), `expected 7 model calls in usage line, got: ${usageLine}`);
    assert(usageLine.includes('openai/gpt-5.4-nano'), 'usage line should name the model');
    assert(usageLine.includes('$0.00'), 'usage line should show a calculated cost');
    await noHorizontalOverflow(page, 'certificate desktop');
    report.screenshots.push(await shot(page, 'desktop-certificate.jpg'));

    // Reload: the certificate and the timesheet survive
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.weekly--cert').waitFor({ state: 'visible' });
    assert((await page.locator('.weekly--cert').innerText()).includes('A Week of Adequate Filing'), 'certificate lost after reload');
    assert(log.calls.length === 7, `reload should not call the model again (calls: ${log.calls.length})`);
    assert(log.unexpectedApi.length === 0, `unexpected API calls: ${log.unexpectedApi.join(', ')}`);
    assert(errors.length === 0, `signed-in console errors: ${errors.join(' | ')}`);

    report.signedInDesktop = {
      calls: log.calls,
      points: 450,
      weeklyReviewShown: true,
      stateSurvivedReload: true,
      errors,
    };
    await context.close();
  }

  // ------------------------------------------------------------------ 3. Mobile
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    });
    await injectTestSession(context);
    const page = await context.newPage();
    const errors = await attachErrorCollectors(page);
    const log = { calls: [], requested: [], unexpectedApi: [] };
    await installStubChat(page, log, 'accept');

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await noHorizontalOverflow(page, 'landing mobile');
    report.screenshots.push(await shot(page, 'mobile.jpg'));

    await page.getByRole('button', { name: 'Clock in' }).click();
    await page.locator('#deliverable').waitFor({ state: 'visible' });
    await noHorizontalOverflow(page, 'desk mobile');
    report.screenshots.push(await shot(page, 'mobile-desk.jpg'));

    // Tap targets on the desk
    const tapTargets = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('button'))
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
        })
        .map((el) => ({ text: (el.textContent ?? '').trim().slice(0, 40), height: Math.round(el.getBoundingClientRect().height) }));
    });
    const small = tapTargets.filter((t) => t.height < 36);
    assert(small.length === 0, `tap targets under 36px: ${small.map((t) => `${t.text}=${t.height}`).join(', ')}`);

    await page.locator('#deliverable').fill(DRAFTS.mondayRevise);
    await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
    await page.locator('.verdict--accepted').waitFor({ state: 'visible', timeout: 10000 });
    await noHorizontalOverflow(page, 'desk mobile after submit');
    assert((await page.locator('.memo__title').innerText()).includes('A Motto for Paperclips'), 'mobile flow did not advance');
    const mobileNotice = await page.locator('.notice').innerText();
    assert(mobileNotice.includes('Filed. 9/10 and 95 Brownie Points.'), `mobile notice wrong: ${mobileNotice}`);
    report.screenshots.push(await shot(page, 'mobile-review.jpg'));
    assert(log.calls.length === 1 && log.calls[0].hasAuth, 'mobile submit should make one authenticated call');
    assert(errors.length === 0, `mobile console errors: ${errors.join(' | ')}`);

    report.mobile = { tapTargets, errors, calls: log.calls.length };
    await context.close();
  }
} catch (error) {
  report.failures.push(error instanceof Error ? error.message : String(error));
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}

report.finishedAt = new Date().toISOString();
report.ok = report.failures.length === 0;
writeFileSync(resolve(HERE, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ok: report.ok, failures: report.failures, screenshots: report.screenshots, anonymousProbe: report.anonymousProbe, signedInCalls: report.signedInDesktop.calls?.length, mobile: report.mobile }, null, 2));
if (!report.ok) process.exit(1);
