// Records the live Keystone/Cairn app and writes demo.mp4:
// 1920x1080 (1280x720 CSS at 1.5x), 30 fps CFR, H.264 yuv420p, AAC 48 kHz stereo,
// a dedicated caption band under the app (captions never cover UI), solid opaque end card.
// Zero-order-hold frame timing only — never tblend, minterpolate, or fade-to-black.
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { startServer } from '../scripts/serve.mjs';
import { scenes, VOICE, RATE } from './scenes.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const W = `${ROOT}video/work`;
const FR = `${W}/frames`;
const OUT = process.argv[2] || `${ROOT}video/demo.mp4`;
const CAP_H = 72; // CSS px caption band (108 px in the 1080p output)
const TTS = '/workspace/tts-venv/bin/edge-tts';
const LEAD = 0.28;
const GAP = 0.18;
const TAIL = 0.45;
const FPS = 30;
const sh = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SPOKEN = [
  [/three D S/g, '3DS'], [/\bE U\b/g, 'EU'], [/P S D two/g, 'PSD2'], [/version 2\.14/g, 'v2.14'],
  [/thirty-two/g, '32'], [/two hundred seventy-two/g, '272'], [/fifteen hundred/g, '1,500'], [/Fourteen hundred/g, '1,400'],
  [/eighty-four percent/g, '84%'], [/one hundred percent/g, '100%'], [/Context Con/g, 'ContextCon'], [/Meko context search/g, 'Meko context_search'],
];
const written = (t) => SPOKEN.reduce((a, [re, w]) => a.replace(re, w), t);
// Caption cues: split on clause punctuation first, then balance long clauses by words,
// so a phrase is never broken mid-thought. Each cue ends at least CUE_GAP before the next.
const CUE_GAP = 0.08;
function splitBalanced(text, max) {
  const words = text.split(/\s+/);
  const n = Math.ceil(text.length / max);
  const target = text.length / n;
  const out = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && (next.length > max || (out.length < n - 1 && cur.length >= target))) { out.push(cur); cur = w; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}
function captionChunks(seg, max = 64) {
  const clauses = seg.text.split(/(?<=[.,:;!?])\s+/).map((c) => c.trim()).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const c of clauses) {
    const next = cur ? `${cur} ${c}` : c;
    if (next.length <= max && (!/[.!?]$/.test(cur) || cur.length < 12)) { cur = next; continue; }
    if (cur) lines.push(cur);
    cur = c;
  }
  if (cur) lines.push(cur);
  const final = lines.flatMap((l) => (l.length > max ? splitBalanced(l, max) : [l]));
  const total = final.reduce((x, l) => x + l.length, 0);
  let t = seg.at;
  const cues = final.map((l) => {
    const c = { start: +t.toFixed(3), text: written(l) };
    t += seg.d * (l.length / total);
    c.end = +t.toFixed(3);
    return c;
  });
  return cues;
}
export function auditCues(cues) {
  const bad = [];
  for (let i = 0; i + 1 < cues.length; i += 1) {
    if (cues[i].end > cues[i + 1].start - 0.05 + 1e-9) bad.push([cues[i], cues[i + 1]]);
  }
  return bad;
}
const clipDur = (f) => parseFloat(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));

mkdirSync(`${W}/a`, { recursive: true });
mkdirSync(`${W}/c`, { recursive: true });
rmSync(FR, { recursive: true, force: true });
mkdirSync(FR, { recursive: true });

for (const s of scenes) {
  let t = LEAD;
  const parts = [];
  for (const [i, seg] of s.segs.entries()) {
    const hash = createHash('sha1').update(`${VOICE}${RATE}${seg.text}`).digest('hex').slice(0, 10);
    const mp3 = `${W}/a/${s.id}-${i}-${hash}.mp3`;
    if (!existsSync(mp3)) sh(TTS, ['--voice', VOICE, `--rate=${RATE}`, '--text', seg.text, '--write-media', mp3]);
    seg.mp3 = mp3;
    seg.d = clipDur(mp3);
    seg.at = t;
    parts.push(seg);
    t += seg.d + GAP;
  }
  s.total = +(t - GAP + TAIL).toFixed(3);
  if (s.extra) s.total = +(s.total + s.extra).toFixed(3);
  const inputs = parts.flatMap((p) => ['-i', p.mp3]);
  const filt = parts.map((p, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(p.at * 1000)}|${Math.round(p.at * 1000)}[a${i}]`).join(';')
    + `;${parts.map((_, i) => `[a${i}]`).join('')}amix=inputs=${parts.length}:normalize=0,apad,atrim=0:${s.total}[out]`;
  s.wav = `${W}/a/${s.id}.wav`;
  sh('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', filt, '-map', '[out]', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', s.wav]);
}
const total = scenes.reduce((a, s) => a + s.total, 0);
console.log(scenes.map((s) => `${s.id}:${s.total.toFixed(1)}s`).join('  '), `TOTAL ${total.toFixed(1)}s`);
if (total < 135 || total > 180) {
  console.error(`Demo video must be 2:15–3:00 (135–180s); narration is ${total.toFixed(1)}s.`);
  process.exit(1);
}
{
  let off = 0;
  const all = [];
  for (const sc of scenes) {
    const cues = sc.segs.flatMap((seg) => captionChunks(seg));
    for (let i = 0; i < cues.length; i += 1) {
      const nextStart = i + 1 < cues.length ? cues[i + 1].start : sc.total;
      cues[i].end = +Math.min(cues[i].end, nextStart - CUE_GAP).toFixed(3);
    }
    for (const c of cues) all.push({ start: +(c.start + off).toFixed(3), end: +(c.end + off).toFixed(3), text: c.text });
    off += sc.total;
  }
  const bad = auditCues(all);
  if (bad.length) { console.error('Caption overlap', bad); process.exit(1); }
  const long = all.filter((c) => c.text.length > 72);
  if (long.length) { console.error('Caption too long', long); process.exit(1); }
  const ts = (x) => { const ms = Math.round(x * 1000); const h = Math.floor(ms / 3600000); const m = Math.floor(ms / 60000) % 60; const sec = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  writeFileSync(`${ROOT}video/captions.srt`, all.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n'));
  writeFileSync(`${W}/cues.json`, JSON.stringify(all, null, 1));
  console.log(`captions: ${all.length} cues, 0 overlaps, min gap ${Math.min(...all.slice(1).map((c, i) => c.start - all[i].end)).toFixed(3)}s`);
}
if (process.env.ONLY_AUDIO) process.exit(0);

const server = await startServer(0);
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--force-color-profile=srgb', '--hide-scrollbars', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1.5 });
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 20000 });
await page.waitForFunction(() => window.__cairn && window.__cairn.ready, { timeout: 20000 });
await page.evaluate(() => document.fonts.ready);
await page.evaluate(() => window.__cairn.setState({ muted: true }));

await page.addStyleTag({ content: `html,body{height:${720 - CAP_H}px !important;overflow:hidden}
#capbar{position:fixed;left:0;right:0;bottom:0;height:${CAP_H}px;z-index:10000;display:flex;align-items:center;justify-content:center;background:#0c1014;border-top:1px solid rgba(157,190,122,.35);padding:0 40px;box-sizing:border-box}
#capbar span{font:500 23px/1.25 'Source Sans 3',sans-serif;color:#f4efe6;text-align:center;letter-spacing:.005em;text-shadow:none}
.toast{bottom:${CAP_H + 64}px !important}
#vc{position:fixed;left:0;top:0;width:26px;height:26px;z-index:9999;pointer-events:none;transform:translate(-100px,-100px);transition:none}
#vc svg{filter:drop-shadow(0 3px 6px rgba(0,0,0,.65))} #vc.down svg{transform:scale(.82);transform-origin:4px 4px;transition:transform .08s}
.vc-ring{position:fixed;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #c5e09a;z-index:9998;pointer-events:none;animation:vcr .5s ease-out forwards}
@keyframes vcr{from{transform:scale(.3);opacity:.9}to{transform:scale(1.4);opacity:0}}
#endcard{position:fixed;left:0;right:0;top:0;bottom:${CAP_H}px;z-index:9000;display:grid;place-items:center;background-color:#0c1014;background-image:radial-gradient(900px 560px at 50% 36%, rgba(157,190,122,.22), #0c1014 64%);animation:ecIn .6s cubic-bezier(.16,1,.3,1) both;text-align:center;color:#ece6db}
#endcard h1{font:600 96px/1 Fraunces,serif;letter-spacing:-.03em;margin:0;color:#f4efe6}
#endcard p{font:400 24px/1.4 Fraunces,serif;color:#b7c0c9;margin:18px auto 0;max-width:28ch}
#endcard small{display:block;margin-top:26px;font:650 13px "Source Sans 3",sans-serif;color:#9dbe7a;letter-spacing:.14em;text-transform:uppercase}
@keyframes ecIn{from{opacity:0;transform:scale(1.04)}to{opacity:1;transform:none}}
#endcard.solid{animation:none !important;opacity:1 !important;transform:none !important}` });

await page.evaluate(() => {
  const c = document.createElement('div');
  c.id = 'vc';
  c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M3 2l7 19 2.6-7.6L20 11z" fill="#f4efe6" stroke="#0c1014" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.appendChild(c);
  const bar = document.createElement('div');
  bar.id = 'capbar';
  bar.innerHTML = '<span></span>';
  document.body.appendChild(bar);
  window.__cap = (t) => { bar.firstChild.textContent = t; };
  addEventListener('mousemove', (e) => { c.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`; }, { capture: true });
  addEventListener('mousedown', (e) => {
    c.classList.add('down');
    const r = document.createElement('div');
    r.className = 'vc-ring';
    r.style.left = `${e.clientX}px`;
    r.style.top = `${e.clientY}px`;
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 600);
  }, { capture: true });
  addEventListener('mouseup', () => c.classList.remove('down'), { capture: true });
});

let mouse = { x: 900, y: 360 };
await page.mouse.move(mouse.x, mouse.y);
const center = async (sel) => page.$eval(sel, (n) => {
  const r = n.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});

const h = {
  wait: sleep,
  eval: (fn, ...args) => page.evaluate(fn, ...args),
  reset: async () => {
    await page.evaluate(() => window.__cairn.reset());
    await page.evaluate(() => window.__cairn.setState({ muted: true }));
  },
  move: async (sel, ox = 0, oy = 0, ms = 600) => {
    const p = await center(sel);
    const x = p.x + ox;
    const y = p.y + oy;
    await page.mouse.move(x, y, { steps: Math.max(8, Math.round(ms / 20)) });
    mouse = { x, y };
    await sleep(80);
  },
  click: async (sel) => {
    await h.move(sel, 0, 0, 400);
    await page.mouse.down();
    await sleep(80);
    await page.mouse.up();
    await sleep(80);
  },
  endCard: async () => {
    await page.evaluate(() => {
      const vc = document.getElementById('vc');
      if (vc) vc.style.display = 'none';
      const d = document.createElement('div');
      d.id = 'endcard';
      d.innerHTML = '<div><h1>Cairn</h1><p>If one agent fixed it yesterday, every agent knows it today.</p><small>ContextCon 2027 · Never Solve It Twice · Mohammad Hoque</small></div>';
      document.body.appendChild(d);
    });
    await sleep(700);
    await page.evaluate(() => {
      const d = document.getElementById('endcard');
      if (d) d.classList.add('solid');
    });
  },
};

const cdp = await page.createCDPSession();
const frames = [];
let pending = Promise.resolve();
cdp.on('Page.screencastFrame', (f) => {
  const n = frames.length;
  const file = `${FR}/${String(n).padStart(6, '0')}.jpg`;
  frames.push({ ts: f.metadata.timestamp, file });
  writeFileSync(file, Buffer.from(f.data, 'base64'));
  pending = cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
await sleep(400);

for (const s of scenes) {
  await page.evaluate(() => { window.getSelection()?.removeAllRanges(); document.activeElement?.blur(); });
  s.start = Date.now() / 1000;
  let chain = Promise.resolve();
  const cues = s.segs.flatMap((seg) => captionChunks(seg));
  for (let i = 0; i < cues.length; i += 1) {
    const nextStart = i + 1 < cues.length ? cues[i + 1].start : s.total;
    cues[i].end = +Math.min(cues[i].end, nextStart - CUE_GAP).toFixed(3);
  }
  s.cues = cues;
  // One in-page scheduler per scene: show/clear run on the page clock, never out of order.
  await page.evaluate((list) => {
    for (const c of list) {
      setTimeout(() => window.__cap(c.text), c.start * 1000);
      setTimeout(() => window.__cap(''), c.end * 1000);
    }
  }, cues);
  const timers = s.segs.map((seg) => {
    chain = Promise.all([sleep(seg.at * 1000), chain]).then(() => seg.act(h)).catch((e) => errors.push(`${s.id}: ${e.message}`));
    return chain;
  });
  await sleep(s.total * 1000);
  await Promise.all(timers);
  console.log(`recorded ${s.id} (${s.total.toFixed(1)}s), frames so far ${frames.length}`);
}
const endTs = Date.now() / 1000;
await sleep(300);
await cdp.send('Page.stopScreencast');
await pending;
await browser.close();
server.close();
if (errors.length) {
  console.error('ERRORS during recording:', errors);
  process.exit(1);
}
console.log(`captured ${frames.length} frames over ${(endTs - scenes[0].start).toFixed(1)}s`);

const clips = [];
const dt = 1 / FPS;
for (const s of scenes) {
  const a = s.start;
  const b = s.start + s.total;
  let idx = 0;
  while (idx + 1 < frames.length && frames[idx + 1].ts <= a) idx += 1;
  const held = [];
  for (let t = a; t < b - 1e-6; t += dt) {
    while (idx + 1 < frames.length && frames[idx + 1].ts <= t) idx += 1;
    held.push(frames[Math.min(idx, frames.length - 1)].file);
  }
  if (!held.length) held.push(frames[Math.max(0, frames.length - 1)].file);
  if (s.id === 'end') {
    // Hold the final solid card (caption already cleared) to the last frame.
    const lastEnd = s.cues?.length ? s.cues[s.cues.length - 1].end : 0.9;
    const freezeAt = Math.min(held.length - 1, Math.round((lastEnd + 0.15) * FPS));
    const still = held[freezeAt];
    for (let i = freezeAt; i < held.length; i += 1) held[i] = still;
  }
  const list = [];
  for (const file of held) list.push(`file '${file}'\nduration ${dt.toFixed(6)}`);
  list.push(`file '${held[held.length - 1]}'`);
  const lf = `${W}/c/${s.id}.txt`;
  writeFileSync(lf, list.join('\n'));
  const clip = `${W}/c/${s.id}.mp4`;
    const vf = 'scale=1920:1080:flags=lanczos:in_range=pc:out_range=tv,setsar=1,format=yuv420p';
  sh('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', lf,
    '-i', s.wav,
    '-vf', vf,
    '-t', s.total.toFixed(3),
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17',
    '-r', String(FPS), '-fps_mode', 'cfr', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-g', String(FPS * 2),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    clip,
  ]);
  clips.push(clip);
  console.log(`clip ${s.id}: ${clipDur(clip).toFixed(2)}s`);
}

const inputs = clips.flatMap((c) => ['-i', c]);
const dur = (Math.floor(total * FPS) / FPS).toFixed(4);
const fc = `${clips.map((_, i) => `[${i}:v:0][${i}:a:0]`).join('')}concat=n=${clips.length}:v=1:a=1[v0][a0];[v0]format=yuv420p,tpad=stop_mode=clone:stop_duration=2,trim=duration=${dur},setpts=PTS-STARTPTS[v];[a0]loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,apad,atrim=0:${dur},asetpts=PTS-STARTPTS[a]`;
sh('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', fc, '-map', '[v]', '-map', '[a]',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
  '-r', String(FPS), '-fps_mode', 'cfr', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-g', String(FPS * 2), '-profile:v', 'high',
  '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
  '-t', dur, '-movflags', '+faststart', OUT]);
writeFileSync(`${W}/timeline.json`, JSON.stringify(scenes.map((s, i) => ({
  id: s.id,
  start: +scenes.slice(0, i).reduce((x, y) => x + y.total, 0).toFixed(2),
  dur: s.total,
  segs: s.segs.map((g) => ({ at: +g.at.toFixed(2), text: g.text })),
})), null, 1));
console.log(`done ${OUT} ${clipDur(OUT).toFixed(2)}s`);
