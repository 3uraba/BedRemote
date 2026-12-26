// Live check against real YouTube: node test/live.mjs. Opens Brave with a throwaway profile, never yours.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createServer } from '../server.js';

const exe = process.env.TEST_BROWSER || 'C:/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe';
// Its own port and copy of the extension, so a running BedRemote and your own browser are left alone.
const PORT = 8799;
const token = randomBytes(24).toString('hex');
const server = createServer({ token, store: { load: () => ({ shared: true }), save() {} }, notice: () => ({ stop() {} }), port: PORT, minute: 6000 });
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const profile = path.resolve('.test-profile');
fs.rmSync(profile, { recursive: true, force: true });
const copy = path.resolve('.test-profile/extension');
fs.cpSync('extension', copy, { recursive: true });
const bg = path.join(copy, 'background.js');
fs.writeFileSync(bg, fs.readFileSync(bg, 'utf8').replace(':8787/', `:${PORT}/`));
const browser = spawn(exe, [`--user-data-dir=${profile}`, `--load-extension=${copy}`, '--no-first-run', '--no-default-browser-check', '--window-size=1200,800', '--remote-debugging-port=9335', 'https://www.youtube.com/']);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/r/${token}/ws`);
let status = null, ext = false, n = 0; const wait = new Map();
ws.on('message', d => { const m = JSON.parse(d); if ('ext' in m) ext = m.ext; if ('status' in m) status = m.status; if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } });
const cmd = (cmd, args) => new Promise(r => { const id = ++n; wait.set(id, r); ws.send(JSON.stringify({ id, cmd, args })); });
const t0 = Date.now();
const show = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, `${((Date.now() - t0) / 1000).toFixed(1)}s`, extra); if (!ok) process.exitCode = 1; };
// Waits for a condition instead of a fixed pause, so a pass is quick.
const until = async (fn, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (fn()) return true; return false; };
const step = async (name, run, ok) => { const r = await run(); const good = await until(() => status && ok(status)); show(name, good, (r?.error || '') + (good ? '' : ' ' + JSON.stringify(status))); };
try {
  show('extension connects', await until(() => ext, 30000));
  const s = await cmd('list', { kind: 'search', q: 'big buck bunny' });
  const items = s.result?.items || [];
  show('search', items.length > 5, s.error || `${items.length} items`);
  const m = s.result?.next ? await cmd('more', { kind: 'search', next: s.result.next }) : { error: 'no token' };
  show('load more', m.result?.items.length > 5, m.error);
  const [a, b] = ['aqz-KE-bpKQ', 'YE7VzlLtp-4']; // Blender films, which carry no adverts
  // A new profile gets YouTube's cookie notice, which blocks playback. Check the phone is told, then decline it.
  await cmd('play', { videoId: a });
  const target = (await (await fetch('http://127.0.0.1:9335/json')).json()).find(p => p.type === 'page' && p.url.includes('youtube.com'));
  const c = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => c.on('open', r));
  const js = expression => new Promise(r => { c.once('message', d => r(JSON.parse(d).result?.result?.value)); c.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, expression } })); });
  const REJECT = `[...document.querySelectorAll('ytd-consent-bump-v2-lightbox button')].find(b=>/^reject all$/i.test(b.innerText.trim())&&b.offsetHeight)`;
  let asked = false; for (let i = 0; i < 40 && !asked; i++) { asked = await js(`!!${REJECT}`); if (!asked) await sleep(200); }
  if (asked) {
    const r = await cmd('play', { videoId: a }); show('says when the cookie notice is in the way', /cookies/.test(r.error), r.error);
    await js(`${REJECT}.click()`); await sleep(2500);
  } else console.log('SKIP no cookie notice this time');
  c.close();
  await step('play with sound', () => cmd('play', { videoId: a }), s => s.videoId === a && !s.paused && !s.muted);
  await step('fullscreen on', () => cmd('fullscreen'), s => s.fullscreen);
  await step('new video stays fullscreen', () => cmd('play', { videoId: b }), s => s.videoId === b && s.fullscreen && !s.paused && !s.muted);
  await step('seek', () => cmd('seek', { to: 100 }), s => s.time >= 100 && s.time < 110);
  await step('skip back', () => cmd('skip', { by: -30 }), s => s.time > 65 && s.time < 85);
  await step('volume', () => cmd('volume', { to: 35 }), s => s.volume === 35);
  await step('mute', () => cmd('mute'), s => s.muted);
  await step('unmute', () => cmd('mute'), s => !s.muted);
  await step('pause', () => cmd('toggle'), s => s.paused);
  await step('resume', () => cmd('toggle'), s => !s.paused);
  await step('fullscreen off', () => cmd('fullscreen'), s => !s.fullscreen);
  await step('speed', () => cmd('speed', { to: 1.5 }), s => s.rate === 1.5);
  await cmd('speed', { to: 1 });
  const up = await cmd('list', { kind: 'upnext' });
  show('up next', up.result?.items.length > 5, up.error || `${up.result?.items.length} items`);
  const upMore = up.result?.next ? await cmd('more', { kind: 'upnext', next: up.result.next }) : { error: 'no token' };
  show('more up next', upMore.result?.items.length > 5, upMore.error);
  let quiet = 100; const watch = setInterval(() => { if (status) quiet = Math.min(quiet, status.volume); }, 50);
  await step('sleep timer pauses', async () => { const r = await cmd('sleep', { minutes: 1, then: 'pause' }); await sleep(5000); return r; }, s => s.paused);
  clearInterval(watch); show('it faded first', quiet < 25, 'down to ' + quiet);
  show('volume is back', await until(() => status?.volume === 35));
  await cmd('toggle'); await until(() => status && !status.paused);
  await cmd('sleep', { end: true, then: 'pause' });
  await step('sleep at the end of this video', () => cmd('seek', { to: Math.floor(status.duration) - 7 }), s => s.paused && s.videoId === b && s.duration - s.time < 4);
  await step('next', () => cmd('next'), s => s.videoId && s.videoId !== b);
  await sleep(2500); // let YouTube record the page change
  await step('previous', () => cmd('prev'), s => s.videoId === b);
} finally {
  spawn('taskkill', ['/pid', String(browser.pid), '/t', '/f']);
  ws.close(); server.close(); await sleep(1500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  process.exit();
}
