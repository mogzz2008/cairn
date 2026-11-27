// Renders presentation/deck.html to cairn-presentation.pdf (1920x1080 pages) and audits layout.
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';

const here = new URL('.', import.meta.url);
const out = fileURLToPath(new URL('../cairn-presentation.pdf', here));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--allow-file-access-from-files'] });
const page = await browser.newPage();
const errors = [];
page.on('requestfailed', (r) => errors.push(`failed ${r.url()}`));
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: 1920, height: 1080 });
await page.goto(new URL('deck.html', here).href, { waitUntil: 'networkidle0' });
await page.evaluate(() => document.fonts.ready);
const issues = await page.evaluate(() => {
  const bad = [];
  const fonts = [...document.fonts].filter((f) => f.status !== 'loaded').map((f) => f.family);
  if (fonts.length) bad.push(`fonts not loaded: ${fonts.join(', ')}`);
  document.querySelectorAll('.slide').forEach((s, i) => {
    const sr = s.getBoundingClientRect();
    if (s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1) bad.push(`slide ${i + 1}: content overflows slide`);
    s.querySelectorAll('*').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || el.closest('.stack')) return;
      if (r.right > sr.right + 1 || r.bottom > sr.bottom + 1 || r.left < sr.left - 1) bad.push(`slide ${i + 1}: ${el.tagName}.${el.className?.baseVal ?? el.className} outside slide`);
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') bad.push(`slide ${i + 1}: ${el.tagName} clipped`);
    });
    const body = [...s.children].filter((c) => !c.classList.contains('foot'));
    const foot = s.querySelector('.foot').getBoundingClientRect();
    body.forEach((c) => { const r = c.getBoundingClientRect(); if (r.bottom > foot.top - 8) bad.push(`slide ${i + 1}: ${c.className || c.tagName} runs into footer (${Math.round(r.bottom)} > ${Math.round(foot.top)})`); });
  });
  document.querySelectorAll('img').forEach((im) => { if (!im.complete || !im.naturalWidth) bad.push(`image missing ${im.src}`); });
  return bad;
});
await page.pdf({ path: out, width: '1920px', height: '1080px', printBackground: true, preferCSSPageSize: true });
await browser.close();
console.log([...errors, ...issues].join('\n') || 'layout audit: 0 issues');
console.log(`wrote ${out}`);
if (errors.length || issues.length) process.exit(1);
