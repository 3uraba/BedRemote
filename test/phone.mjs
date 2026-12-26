// Drives the phone page in a hidden browser with a stand-in PC: node test/phone.mjs [screenshot folder]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createServer } from '../server.js';

const exe = process.env.TEST_BROWSER || 'C:/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe';
const out = process.argv[2], token = 't'.repeat(48), sent = [], cmds = [];
const server = createServer({ token, native: { send: m => sent.push(m), ask: async () => true } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await fn()) return true; return false; };
const show = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) process.exitCode = 1; };

const videos = [['aqz-KE-bpKQ', 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film', 'Blender', '10:35'], ['eRsGyueVLvQ', 'Sintel - Open Movie by Blender Foundation', 'Blender', '14:48'],
  ['R6MlUcmOul8', 'Tears of Steel - Blender VFX Open Movie', 'Blender', '12:14'], ['WhWc3b3KhnY', 'Spring - Blender Open Movie', 'Blender', '7:44'], ['TLkA0RELQ1g', '<img src=x onerror=window.bad=1> Elephants Dream', 'Blender', '10:54']]
  .map(([videoId, title, channel, length]) => ({ videoId, title, channel, length, info: '23M views · 12 years ago' }));
const state = { videoId: videos[0].videoId, title: videos[0].title, channel: 'Blender', live: false, time: 214, duration: 635, paused: false, volume: 60, muted: false, fullscreen: true, captions: false };
const ext = new WebSocket(`ws://127.0.0.1:${port}/ext`, { origin: 'chrome-extension://' + fs.readFileSync('extension-id.txt', 'utf8').trim() });
ext.on('message', d => {
  const m = JSON.parse(d); if (!m.cmd) return;
  cmds.push(m);
  ext.send(JSON.stringify({ id: m.id, result: m.cmd === 'list' ? { items: videos, next: 'N', loggedIn: true } : m.cmd === 'more' ? { items: [{ ...videos[1], videoId: 'YE7VzlLtp-4' }], next: null } : true }));
});
const beat = setInterval(() => ext.readyState === 1 && ext.send(JSON.stringify({ status: state })), 200);

const profile = path.resolve('.test-profile/phone');
const browser = spawn(exe, ['--headless=new', '--remote-debugging-port=9334', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank']);
try {
  let page;
  await until(async () => { try { page = (await (await fetch('http://127.0.0.1:9334/json')).json()).find(p => p.type === 'page'); return page; } catch {} }, 20000);
  const c = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => c.on('open', r));
  let k = 0; const w = new Map(); c.on('message', d => { const m = JSON.parse(d); w.get(m.id)?.(m.result ?? m); });
  const cdp = (method, params = {}) => new Promise(r => { w.set(++k, r); c.send(JSON.stringify({ id: k, method, params })); });
  const js = async e => (await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result?.value;
  const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  const touch = (type, ...points) => cdp('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const middle = async sel => { const [x, y] = await js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); return [x, y]; };
  const tap = async sel => { const p = await middle(sel); await touch('touchStart', p); await touch('touchEnd'); };
  const shot = async name => { if (!out) return; const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(r.data, 'base64')); };
  const did = (cmd, test = () => true) => until(() => cmds.some(m => m.cmd === cmd && test(m.args)));

  await size(390, 844); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/r/${token}/` });
  show('home list appears', await until(() => js(`document.querySelectorAll('.item').length===5`)));
  show('titles are shown as text, never run', !(await js('window.bad')) && await js(`document.body.innerText.includes('<img')`));
  await until(() => js(`[...document.images].slice(0,4).every(i=>i.complete)`)); await shot('home');
  await tap('.item:nth-child(2)'); show('tapping a video plays it', await did('play', a => a.videoId === videos[1].videoId));
  await tap('#play'); show('play button', await did('toggle'));
  await tap('[data-skip="10"]'); show('skip', await did('skip', a => a.by === 10));
  await tap('#full'); show('fullscreen', await did('fullscreen'));
  await tap('#volume'); show('volume', await did('volume', a => a.to > 40 && a.to < 60));
  await tap('#seek'); show('seek', await did('seek', a => a.to > 280 && a.to < 350));
  await js(`document.querySelector('#more').click()`); show('show more adds videos', await until(() => js(`document.querySelectorAll('.item').length===6 && !document.querySelector('#more')`)));
  await js(`q.value='cats & dogs'; search.requestSubmit()`); show('search', await did('list', a => a.kind === 'search' && a.q === 'cats & dogs'));
  await tap('[data-tab=pad]'); await until(() => js('!pad.hidden'));
  const [x, y] = await js(`(()=>{const r=surface.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  await touch('touchStart', [x, y]); for (let i = 1; i < 8; i++) { await touch('touchMove', [x + i * 8, y]); await sleep(16); } await shot('pad'); await touch('touchEnd');
  show('trackpad moves right', await until(() => sent.filter(m => m.op === 'move').reduce((a, m) => a + m.x, 0) > 50) && !sent.some(m => m.op === 'click'));
  await touch('touchStart', [x, y]); await touch('touchEnd'); show('trackpad tap clicks', await until(() => sent.some(m => m.op === 'click' && !m.right)));
  await touch('touchStart', [x, y], [x + 60, y]); for (let i = 1; i < 8; i++) { await touch('touchMove', [x, y + i * 8], [x + 60, y + i * 8]); await sleep(16); } await touch('touchEnd');
  show('two fingers scroll', await until(() => sent.some(m => m.op === 'scroll' && m.d > 0)));
  await js(`window.log=[];['touchstart','touchend','touchcancel','pointerdown','pointerup','click'].forEach(t=>addEventListener(t,e=>log.push(t+':'+(e.target.id||e.target.dataset?.tab)),true))`);
  await tap('[data-tab=home]'); show('home tab works after the trackpad', await until(() => js(`document.querySelectorAll('.item').length===5 && !document.querySelector('#list').hidden`), 3000), await js('log.join()'));
  const small = await js(`[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&(b.offsetWidth<48||b.offsetHeight<48)).map(b=>b.id||b.textContent).join()`);
  show('every button is at least 48 px', small === '', small);
  await size(360, 600); await sleep(300); await shot('small');
  show('fits a small phone', await js(`document.documentElement.scrollWidth<=360 && dock.getBoundingClientRect().bottom<=600 && document.querySelector('main').clientHeight>=150`), await js(`document.querySelector('main').clientHeight`));
  await size(390, 844); ext.close(); show('says when Brave is closed', await until(() => js(`title.textContent.includes('not connected')`))); await shot('offline');
} finally {
  clearInterval(beat); spawn('taskkill', ['/pid', String(browser.pid), '/t', '/f']);
  server.close(); await sleep(800);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  process.exit();
}
