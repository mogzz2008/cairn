import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { startServer } from './serve.mjs';

const PORT = Number(process.env.QA_PORT) || 4179;
const URL0 = `http://127.0.0.1:${PORT}/`;
const shots = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  — ${info}` : ''}`);
};

await mkdir(shots, { recursive: true });
const srv = await startServer(PORT);
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
});

const errors = [];
const ignored = /favicon\.ico$/;

async function attach(page) {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (req) => {
    const u = req.url();
    if (u.startsWith(URL0) && !ignored.test(u)) errors.push(`requestfailed: ${u} ${req.failure()?.errorText || ''}`);
  });
}

async function ready(page) {
  await page.waitForFunction(() => window.__cairn && window.__cairn.ready, { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);
}

async function shot(page, name) {
  await page.evaluate(() => {
    document.activeElement?.blur?.();
    window.getSelection()?.removeAllRanges();
  });
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: `${shots}${name}.png`, type: 'png' });
}

async function noClip(page, name) {
  const clipped = await page.evaluate(() => {
    const bad = [];
    const walk = document.querySelectorAll('h1, h2, h3, p, button, label, span, li, em, strong');
    for (const el of walk) {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
      if (st.webkitLineClamp && st.webkitLineClamp !== 'none') continue;
      if (el.scrollWidth > el.clientWidth + 2 && st.overflow === 'hidden' && !st.textOverflow) {
        bad.push(el.outerHTML.slice(0, 120));
      }
    }
    return bad.slice(0, 5);
  });
  check(`${name}: no unexpected text clipping`, clipped.length === 0, clipped[0] || '');
}

async function noGhostShadows(page, name) {
  const doubled = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('*')) {
      const sh = getComputedStyle(el).textShadow;
      if (sh && sh !== 'none') {
        const parts = sh.split(/,(?![^(]*\))/);
        if (parts.length > 1) bad.push(`${el.tagName}:${sh}`);
      }
    }
    return bad;
  });
  check(`${name}: no doubled text shadows`, doubled.length === 0, doubled[0] || '');
}

const viewports = [
  { name: 'desktop', width: 1280, height: 720, deviceScaleFactor: 2 },
  { name: 'tablet', width: 768, height: 1024, deviceScaleFactor: 2 },
  { name: 'mobile', width: 390, height: 844, deviceScaleFactor: 2 },
];

try {
  const page = await browser.newPage();
  await attach(page);

  for (const vp of viewports) {
    errors.length = 0;
    await page.setViewport(vp);
    await page.goto(URL0, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await ready(page);
    await page.evaluate(() => window.__cairn.setState({ muted: true }));
    check(`${vp.name}: app booted`, await page.evaluate(() => window.__cairn.ready));
    check(`${vp.name}: brand is Cairn`, await page.$eval('[data-qa="brand"]', (e) => /Cairn/.test(e.textContent)));
    await noClip(page, `${vp.name} home`);
    await noGhostShadows(page, `${vp.name} home`);
    await shot(page, `01-home-${vp.name}`);
  }

  await page.setViewport(viewports[0]);
  await page.goto(URL0, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await ready(page);
  await page.evaluate(() => window.__cairn.reset());
  await page.evaluate(() => window.__cairn.setState({ muted: true }));

  await page.click('[data-qa="hint-eu"]');
  await page.waitForFunction(() => document.querySelector('[data-qa="buckets"]') && !document.querySelector('[data-qa="buckets"]').hidden);
  const hint = await page.$eval('[data-qa="agent-hint"]', (e) => e.textContent);
  check('EU search surfaces the 3DS memory', /3DS|v2\.14|PSD2|SCA/i.test(hint), hint);
  check('token meter shows a real slice', await page.$eval('[data-bind="sentTokens"]', (e) => Number(e.textContent.replace(/,/g, '')) > 0));
  await shot(page, '02-eu-search-desktop');
  await noClip(page, 'EU search');

  await page.evaluate(() => window.__cairn.selectTicket('RB-4488'));
  await page.evaluate(() => window.__cairn.runSelected({ autoApprove: true, ticketId: 'RB-4488' }));
  await page.waitForFunction(() => document.querySelector('[data-qa="trace-card"]'));
  const trace = await page.$eval('[data-qa="trace-card"]', (e) => e.textContent);
  check('repeat 3DS ticket writes a reuse trace', /reused|v2\.14|3DS/i.test(trace), trace.slice(0, 160));
  await shot(page, '03-trace-reuse-desktop');

  await page.evaluate(() => window.__cairn.selectTicket('RB-4490'));
  await page.evaluate(() => window.__cairn.runSelected({ autoApprove: false, ticketId: 'RB-4490' }));
  await page.evaluate(() => window.__cairn.setTab('learnings'));
  await page.waitForSelector('[data-qa="pending-learning"]');
  check('Klarna gap becomes a pending learning', await page.$eval('[data-qa="pending-learning"]', (e) => /klarna/i.test(e.textContent)));
  await shot(page, '04-klarna-learning-desktop');

  await page.click('[data-qa="approve"]');
  await new Promise((r) => setTimeout(r, 300));
  const after = await page.$eval('[data-qa="agent-hint"]', (e) => e.textContent);
  check('Jules approval promotes the Klarna runbook', /approved|promoted|klarna/i.test(after), after);
  await shot(page, '05-approved-desktop');

  await page.evaluate(() => window.__cairn.setTab('metrics'));
  const metrics = await page.$eval('[data-qa="panel-body"]', (e) => e.textContent);
  check('metrics show first-time vs repeat and token savings', /First-time steps/i.test(metrics) && /Vs stuffing/i.test(metrics));
  await shot(page, '06-metrics-desktop');

  await page.setViewport(viewports[2]);
  await page.goto(URL0, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await ready(page);
  await page.evaluate(() => window.__cairn.setState({ muted: true }));
  await page.click('[data-qa="hint-klarna"]');
  await page.waitForFunction(() => document.querySelector('[data-qa="buckets"]') && !document.querySelector('[data-qa="buckets"]').hidden);
  await noClip(page, 'mobile klarna');
  await shot(page, '07-klarna-mobile');

  const bootErrors = errors.filter((e) => !/favicon/.test(e));
  check('zero console, page, or network errors', bootErrors.length === 0, bootErrors.join(' | '));
} finally {
  await browser.close();
  srv.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exit(1);
