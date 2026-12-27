/* Live end-to-end check in a clean browser (Playwright, fresh context per app).
   Visits the deployed app, walks the core flow as far as possible without sign-in,
   records HTTP status, time, console/page errors, failed requests, and saves screenshots. */
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = process.env.LIVE_OUT || dirname(fileURLToPath(import.meta.url));
const IMG = '/tmp/pw/img';
const report = { startedAt: new Date().toISOString(), apps: {} };

const APPS = [
  { key: 'button-up', quest: 23943, url: 'https://buttonup-app.vercel.app', flow: flowButtonUp },
  { key: 'tape-and-gavel', quest: 23942, url: 'https://tape-and-gavel.vercel.app', flow: flowTape },
  { key: 'the-question-garden', quest: 23941, url: 'https://the-question-garden.vercel.app', flow: flowGarden },
  { key: 'the-hearth-council', quest: 23940, url: 'https://the-hearth-council.vercel.app', flow: flowHearth },
  { key: 'brambles-parlour', quest: 23939, url: 'https://brambles-parlour.vercel.app', flow: flowBrambles },
  { key: 'the-prompt-office', quest: 23938, url: 'https://the-prompt-office.vercel.app', flow: flowOffice },
  { key: 'slow-brush', quest: 23937, url: 'https://slow-brush.vercel.app', flow: flowSlowBrush },
  { key: 'between-two-words', quest: 23936, url: 'https://between-two-words.vercel.app', flow: flowBetween },
  { key: 'the-rarity-room', quest: 23934, url: 'https://the-rarity-room.vercel.app', flow: flowRarity },
];

async function flowButtonUp(page, step, shot, r) {
  await page.locator('[data-testid="product-input"]').setInputFiles(`${IMG}/product.png`);
  await page.locator('[data-testid="shopper-input"]').setInputFiles(`${IMG}/me.png`);
  await page.waitForSelector('[data-testid="product"] .upload-preview img', { timeout: 8000 });
  await page.waitForSelector('[data-testid="shopper"] .upload-preview img', { timeout: 8000 });
  await page.locator('.fit-option', { hasText: 'Loose' }).click();
  await page.fill('[data-testid="notes-input"]', 'sleeves to the wrist');
  r.steps.push('two photos accepted, garment + fit chosen');
  await page.click('[data-testid="trial-btn"]');
  await page.waitForSelector('[data-testid="verdict-card"]', { timeout: 10000 });
  r.flowResult = (await page.locator('[data-testid="verdict-card"]').innerText()).slice(0, 400);
  step('free local note shown without sign-in');
  await page.locator('[data-testid="verdict-card"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('flow');
}

async function flowTape(page, step, shot, r) {
  const trial = page.getByRole('button', { name: 'Open court (trial)', exact: true });
  r.trialButton = (await trial.count()) === 1;
  if (!r.trialButton) {
    r.flowResult = 'No Open court (trial) button signed out';
    return;
  }
  await trial.click();
  await page.waitForFunction(
    () => Boolean(document.querySelector('.summary') || document.querySelector('.banner-error')),
    null,
    { timeout: 25000 },
  );
  r.notice = await page.locator('.banner-error').innerText().catch(() => '');
  if (await page.locator('.summary').count()) {
    r.docketCards = await page.locator('.docket-card').count();
    r.flowResult = (await page.locator('.summary').innerText()).slice(0, 400);
    step(`desk-check docket rendered (${r.docketCards} cards)`);
    await page.locator('.summary').scrollIntoViewIfNeeded();
  } else {
    r.flowResult = r.notice || 'no summary';
    step(`trial needs sign-in: "${r.notice.slice(0, 120)}"`);
    await page.locator('.banner-error').scrollIntoViewIfNeeded().catch(() => {});
  }
  await page.waitForTimeout(300);
  await shot('flow');
}

async function flowGarden(page, step, shot, r) {
  await page.getByRole('button', { name: 'Sow the seed Why do we get seasons?' }).click();
  await page.waitForSelector('.workspace', { timeout: 8000 });
  await page.getByLabel('Write your reply on a slip').fill('The sun is closer to us in summer.');
  await page.getByRole('button', { name: 'Hand it to Quill' }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="quill-card"]').length >= 2 || Boolean(document.querySelector('[data-testid="notice"]')),
    null,
    { timeout: 25000 },
  ).catch(() => {});
  r.quillCards = await page.locator('[data-testid="quill-card"]').count();
  r.notice = await page.locator('[data-testid="notice"]').innerText().catch(() => '');
  r.flowResult = r.quillCards >= 2
    ? (await page.locator('[data-testid="quill-card"]').last().innerText()).slice(0, 400)
    : r.notice || (await page.locator('body').innerText()).slice(-300);
  step(`seed sown, reply handed in; quill cards=${r.quillCards}, notice="${r.notice.slice(0, 100)}"`);
  await page.locator('.workspace').scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(300);
  await shot('flow');
}

async function flowHearth(page, step, shot, r) {
  await page.locator('.hero-actions').getByRole('button', { name: 'Read a specimen council' }).click();
  await page.locator('.keeper-card.state-done').waitFor({ state: 'visible', timeout: 12000 });
  r.voiceCards = await page.locator('.voice-card.state-done').count();
  r.flowResult = (await page.locator('.keeper-card').innerText()).slice(0, 400);
  step(`specimen council rendered (${r.voiceCards} voices + Keeper)`);
  await page.locator('#council').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('flow');
}

async function flowBrambles(page, step, shot, r) {
  r.entryButtons = await page.locator('button, a.btn').allInnerTexts();
  const play = page.getByRole('button', { name: 'Play a free sitting' }).first();
  if ((await play.count()) > 0) await play.click().catch(() => {});
  await page.locator('#sitting').scrollIntoViewIfNeeded().catch(() => {});
  await page.locator('#line-entry').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('#line-entry').fill('Dear chair: I meant only to sit, and now I know how much of you was holding me up.');
  await page.locator('.btn-submit').click();
  await page.waitForFunction(
    () => Boolean(document.querySelector('.marked-wrap .marked-sheet') || document.querySelector('.refusal-card') || document.querySelector('.notice') || document.querySelector('.gate-card')),
    null,
    { timeout: 20000 },
  ).catch(() => {});
  r.marked = await page.locator('.marked-wrap .marked-sheet').count();
  r.refusal = await page.locator('.refusal-card').innerText().catch(() => '');
  r.notice = await page.locator('.notice').innerText().catch(() => '');
  r.gate = await page.locator('.gate-card').innerText().catch(() => '');
  r.flowResult = r.marked ? (await page.locator('.marked-wrap .marked-sheet').innerText()).slice(0, 400) : (r.refusal || r.gate || r.notice || 'no visible response');
  step(`line submitted signed out: marked=${r.marked}, refusal="${r.refusal.slice(0, 80)}", gate="${r.gate.slice(0, 120)}"`);
  await page.locator('.gate-card').scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(600);
  await shot('flow');
}

async function flowOffice(page, step, shot, r) {
  await page.getByRole('button', { name: 'Read the specimen memo' }).click();
  await page.locator('.specimen').waitFor({ state: 'visible', timeout: 8000 });
  r.specimen = (await page.locator('.specimen').innerText()).slice(0, 200);
  step('specimen memo opened');
  await page.locator('#specimen-panel').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot('flow');
  await page.getByRole('button', { name: 'Clock in' }).click();
  await page.locator('#deliverable').waitFor({ state: 'visible', timeout: 8000 });
  r.memo = (await page.locator('.memo').innerText()).slice(0, 200);
  await page.locator('#deliverable').fill('Dear Toaster,\nSorry for the crumbs and the heat.\nI will do better.');
  await page.getByRole('button', { name: 'Submit to Director ORACLE-9' }).click();
  await page.waitForFunction(() => Boolean(document.querySelector('.notice') || document.querySelector('.verdict--revise') || document.querySelector('.verdict--accepted')), null, { timeout: 15000 }).catch(() => {});
  r.notice = await page.locator('.notice').innerText().catch(() => '');
  r.flowResult = r.notice || 'no notice';
  step(`clocked in, draft submitted signed out: notice="${r.notice.slice(0, 140)}"`);
  await page.waitForTimeout(300);
}

async function flowSlowBrush(page, step, shot, r) {
  await page.waitForSelector('[data-testid="easel-canvas"]', { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="status"]')?.getAttribute('data-status') === 'painting', null, { timeout: 12000 }).catch(() => {});
  await page.click('[data-testid="speed-4x"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="status"]')?.getAttribute('data-status') === 'done', null, { timeout: 25000 });
  r.status = await page.locator('[data-testid="status"]').innerText();
  r.canvas = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="easel-canvas"]');
    if (!c) return null;
    const g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    let nonBlank = 0;
    for (let i = 0; i < d.length; i += 400) {
      if (d[i + 3] > 10 && d[i] + d[i + 1] + d[i + 2] > 40) nonBlank += 1;
      seen.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4));
    }
    return { width: c.width, height: c.height, colourBuckets: seen.size, nonBlankSamples: nonBlank };
  });
  r.strokePanel = (await page.locator('[data-testid="stroke-panel"]').innerText().catch(() => '')).slice(0, 200);
  step(`specimen painted to done: "${r.status}", canvas ${JSON.stringify(r.canvas)}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await shot('flow');
  await page.fill('[data-testid="prompt-input"]', 'a lighthouse at dawn');
  await page.click('[data-testid="paint-button"]');
  await page.waitForSelector('[data-testid="signin-gate"]', { timeout: 8000 });
  r.gate = (await page.locator('[data-testid="signin-gate"]').innerText()).slice(0, 200);
  step('Paint signed out opens the sign-in gate');
}

async function flowBetween(page, step, shot, r) {
  r.signInButtons = await page.getByRole('button', { name: 'Sign in with Pollinations' }).count();
  r.sheetItems = await page.locator('.sheet-list li').allInnerTexts();
  r.ruleCards = await page.locator('.rule-card').count();
  r.exampleCharts = await page.locator('.example-chart .map-svg').count();
  r.flowResult = `signed out: ${r.signInButtons} sign-in buttons, ${r.sheetItems.length} sheet rows, ${r.ruleCards} rule cards, ${r.exampleCharts} worked-example map`;
  step(r.flowResult);
  await page.locator('.example-chart').first().scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(300);
  await shot('flow');
}

async function flowRarity(page, step, shot, r) {
  await page.getByRole('button', { name: 'See the specimen sitting' }).click();
  const points = [];
  for (let i = 0; i < 5; i += 1) {
    await page.locator('.question-card').waitFor({ state: 'visible', timeout: 10000 });
    await page.getByRole('button', { name: 'See how the panel voted' }).click();
    await page.locator('.verdict-card').waitFor({ state: 'visible', timeout: 10000 });
    points.push((await page.locator('.score-value').innerText()).trim());
    if (i === 0) {
      r.panelDots = await page.locator('.panel-dot').count();
      await page.locator('.verdict-card').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await shot('flow');
    }
    await page.getByRole('button', { name: i === 4 ? 'Finish the specimen' : 'Next card' }).click();
  }
  await page.locator('.final-card').waitFor({ state: 'visible', timeout: 10000 });
  r.points = points;
  r.finalScore = (await page.locator('.final-score-value').innerText().catch(() => '')).trim();
  r.flowResult = (await page.locator('.final-card').innerText()).slice(0, 400);
  step(`specimen sitting finished: points ${points.join('+')}, total ${r.finalScore}`);
}

const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });

for (const app of APPS) {
  const r = { quest: app.quest, url: app.url, checkedAt: new Date().toISOString(), steps: [], errors: [], failedRequests: [], screenshots: [] };
  report.apps[app.key] = r;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') r.errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => r.errors.push('pageerror: ' + e.message));
  page.on('response', (res) => { if (res.status() >= 400) r.failedRequests.push(`${res.status()} ${res.url()}`); });
  const shot = async (name, opts = {}) => {
    const file = resolve(OUT, `${app.key}-${name}.png`);
    await page.screenshot({ path: file, ...opts });
    r.screenshots.push(`submissions/live/${app.key}-${name}.png`);
  };
  const step = (msg) => { r.steps.push(msg); console.log(`[${app.key}] ${msg}`); };
  try {
    const res = await page.goto(app.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    r.httpStatus = res ? res.status() : null;
    r.finalUrl = page.url();
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    await page.waitForTimeout(800);
    r.title = await page.title();
    r.h1 = await page.locator('h1').first().innerText().catch(() => '');
    r.bodyChars = (await page.locator('body').innerText()).length;
    step(`loaded HTTP ${r.httpStatus}, title "${r.title}"`);
    await shot('landing');
    await app.flow(page, step, shot, r);
  } catch (e) {
    r.blocked = String(e).slice(0, 400);
    step('STOPPED: ' + r.blocked.split('\n')[0]);
    await shot('stop').catch(() => {});
  }
  r.finishedAt = new Date().toISOString();
  await ctx.close();
  writeFileSync(resolve(OUT, 'report.json'), JSON.stringify(report, null, 2));
}
await browser.close();
report.finishedAt = new Date().toISOString();
writeFileSync(resolve(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log('DONE');
