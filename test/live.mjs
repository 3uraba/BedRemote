// Live check against real YouTube: node test/live.mjs. Opens Brave with a throwaway profile, never yours.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createServer } from '../server.js';

const exe = process.env.TEST_BROWSER || 'C:/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe';
const token = randomBytes(24).toString('hex');
const server = createServer({ token, port: 8787 });
await new Promise(r => server.listen(8787, '127.0.0.1', r));
const profile = path.resolve('.test-profile');
fs.rmSync(profile, { recursive: true, force: true });
const browser = spawn(exe, [`--user-data-dir=${profile}`, `--load-extension=${path.resolve('extension')}`, '--no-first-run', '--no-default-browser-check', '--window-size=1200,800', 'https://www.youtube.com/']);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ws = new WebSocket(`ws://127.0.0.1:8787/r/${token}/ws`);
let status = null, ext = false, n = 0; const wait = new Map();
ws.on('message', d => { const m = JSON.parse(d); if ('ext' in m) ext = m.ext; if ('status' in m) status = m.status; if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } });
const cmd = (cmd, args) => new Promise(r => { const id = ++n; wait.set(id, r); ws.send(JSON.stringify({ id, cmd, args })); });
const t0 = Date.now();
const show = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, `${((Date.now() - t0) / 1000).toFixed(1)}s`, extra); if (!ok) process.exitCode = 1; };
// Waits for a condition instead of a fixed pause, so a pass is quick.
const until = async (fn, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (fn()) return true; return false; };
const step = async (name, run, ok) => { const r = await run(); show(name, await until(() => status && ok(status)), r?.error || (r?.result?.inPage !== undefined ? 'inPage=' + r.result.inPage : '')); };
try {
  show('extension connects', await until(() => ext, 30000));
  const s = await cmd('list', { kind: 'search', q: 'big buck bunny' });
  const items = s.result?.items || [];
  show('search', items.length > 5, s.error || `${items.length} items`);
  const m = s.result?.next ? await cmd('more', { kind: 'search', next: s.result.next }) : { error: 'no token' };
  show('load more', m.result?.items.length > 5, m.error);
  const [a, b] = items.filter(i => /^\d+:\d\d$/.test(i.length) && parseInt(i.length) >= 5).map(i => i.videoId);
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
  await step('next', () => cmd('next'), s => s.videoId && s.videoId !== b);
  await sleep(2500); // let YouTube record the page change
  await step('previous', () => cmd('prev'), s => s.videoId === b);
} finally {
  spawn('taskkill', ['/pid', String(browser.pid), '/t', '/f']);
  ws.close(); server.close(); await sleep(1500);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  process.exit();
}
