// Drives the phone page in a hidden browser with a stand-in PC: node test/phone.mjs [screenshot folder]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { createServer } from '../server.js';

const exe = process.env.TEST_BROWSER || 'C:/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe';
const debug = Number(process.env.DEBUG_PORT) || 9334, out = process.argv[2], token = 't'.repeat(48), sent = [], cmds = [];
let frames = null; const screenLog = []; // stands in for screen.ps1
const server = createServer({ token, store: { load: () => ({ shared: true }), save() {} }, notice: () => ({ stop() {} }), screen: onFrame => { frames = onFrame; screenLog.push('start'); return { send: l => screenLog.push(l), stop: () => { frames = null; screenLog.push('stop'); } }; }, native: { send: m => sent.push(m), ask: async () => true } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await fn()) return true; return false; };
const show = (name, ok, extra = '') => { console.log(ok ? 'PASS' : 'FAIL', name, extra); if (!ok) process.exitCode = 1; };

const videos = [['aqz-KE-bpKQ', 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film', 'Blender', '10:35'], ['eRsGyueVLvQ', 'Sintel - Open Movie by Blender Foundation', 'Blender', '14:48'],
  ['R6MlUcmOul8', 'Tears of Steel - Blender VFX Open Movie', 'Blender', '12:14'], ['WhWc3b3KhnY', 'Spring - Blender Open Movie', 'Blender', '7:44'], ['TLkA0RELQ1g', '<img src=x onerror=window.bad=1> Elephants Dream', 'Blender', '10:54']]
  .map(([videoId, title, channel, length]) => ({ videoId, title, channel, length, info: '23M views · 12 years ago' }));
const state = { videoId: videos[0].videoId, title: videos[0].title, channel: 'Blender', live: false, time: 214, duration: 635, paused: false, volume: 60, muted: false, fullscreen: true, captions: false, rate: 1 };
const ext = new WebSocket(`ws://127.0.0.1:${port}/ext`, { origin: 'chrome-extension://' + fs.readFileSync('extension-id.txt', 'utf8').trim() });
ext.on('message', d => {
  const m = JSON.parse(d); if (!m.cmd) return;
  cmds.push(m);
  ext.send(JSON.stringify({ id: m.id, result: m.cmd === 'list' ? { items: videos, next: 'N', loggedIn: true } : m.cmd === 'more' ? { items: [{ ...videos[1], videoId: 'YE7VzlLtp-4' }], next: null } : true }));
});
const beat = setInterval(() => ext.readyState === 1 && ext.send(JSON.stringify({ status: state })), 200);

const profile = path.resolve('.test-profile-phone' + debug);
const browser = spawn(exe, ['--headless=new', `--remote-debugging-port=${debug}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank']);
try {
  let page;
  await until(async () => { try { page = (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).find(p => p.type === 'page'); return page; } catch {} }, 20000);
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
  show('home list appears', await until(() => js(`document.querySelectorAll('.card').length===5`)));
  show('Subs is gone', await js(`!document.body.innerText.includes('Subs')`));
  show('titles are shown as text, never run', !(await js('window.bad')) && await js(`document.body.innerText.includes('<img')`));
  await until(() => js(`[...document.images].filter(i=>i.src).slice(0,3).every(i=>i.complete&&i.naturalWidth>120)`)); await shot('home');
  const small = () => js(`[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&(b.offsetWidth<48||b.offsetHeight<48)).map(b=>b.id||b.textContent).join()`);
  await tap('.card:nth-child(1)'); show('tapping a video plays it', await did('play', a => a.videoId === videos[0].videoId));
  const open = () => js(`document.querySelector('#player').classList.contains('open')`);
  show('the player opens', await until(open)); await sleep(500); await shot('player');
  await tap('#play'); show('play button', await did('toggle'));
  await tap('[data-skip="10"]'); show('skip', await did('skip', a => a.by === 10));
  await tap('#full'); show('fullscreen', await did('fullscreen'));
  await tap('#cc'); show('captions', await did('captions'));
  await tap('#speed'); show('speed steps up', await did('speed', a => a.to === 1.25));
  await tap('#sleep'); await until(() => js(`document.querySelector('#bed').open`)); await sleep(200); await tap('[data-then=screen]'); await sleep(100); await shot('sleep');
  show('every sleep button is at least 48 px', !(await small()), await small());
  await tap('[data-min="30"]'); show('sleep timer counts down', await until(() => js(`/^(30:00|29:5\\d)$/.test(document.querySelector('#sleepLeft').textContent) && !document.querySelector('#bed').open`)));
  await sleep(300); await shot('player-on');
  await tap('#sleep'); await sleep(200); await tap('#bedOff'); show('sleep timer turns off', await until(() => js(`document.querySelector('#sleepLeft').textContent===''`)));
  await tap('#volume'); show('volume', await did('volume', a => a.to > 40 && a.to < 60));
  await tap('#seek'); show('seek', await did('seek', a => a.to > 280 && a.to < 350));
  await js('history.back()'); show('the back gesture closes the player', await until(async () => !(await open()))); await sleep(400);
  await tap('#open'); show('the player bar opens it again', await until(open)); await sleep(400);
  const [ax, ay] = await middle('#art');
  await touch('touchStart', [ax, ay]); for (let i = 1; i < 9; i++) { await touch('touchMove', [ax, ay + i * 20]); await sleep(16); } await touch('touchEnd');
  show('swiping down closes it', await until(async () => !(await open()))); await sleep(400);
  await js(`document.querySelector('#more').click()`); show('show more adds videos', await until(() => js(`document.querySelectorAll('.card').length===6 && !document.querySelector('#more')`)));
  await js(`document.querySelector('#q').value='cats & dogs'; document.querySelector('#search').requestSubmit()`); show('search', await did('list', a => a.kind === 'search' && a.q === 'cats & dogs'));
  await tap('[data-tab=upnext]'); show('up next', await did('list', a => a.kind === 'upnext'));
  await tap('[data-tab=history]'); show('history', await did('list', a => a.kind === 'history'));

  await tap('[data-tab=mouse]'); await until(() => js(`!document.querySelector('#mouse').hidden`));
  let pc = ''; const typing = () => { pc = ''; for (const m of sent) if (m.op === 'type') pc = Array.from(pc).slice(0, Array.from(pc).length - m.back).join('') + m.text; return pc; };
  await tap('#type'); await cdp('Input.insertText', { text: 'helo wrld' });
  show('typing reaches the PC', await until(() => typing() === 'helo wrld'), typing());
  await js(`{const t=document.querySelector('#type');t.value='hello world 🎬';t.dispatchEvent(new Event('input'))}`);
  show('autocorrect is followed', await until(() => typing() === 'hello world 🎬'), typing());
  await tap('[data-key=Backspace]'); show('backspace', await until(() => typing() === 'hello world '), typing());
  show('keys keep the keyboard open', await js(`document.activeElement.id==='type'`));
  await size(390, 480); await sleep(200); await shot('typing'); await size(390, 844);
  await tap('[data-key=Enter]'); show('enter', await until(async () => sent.some(m => m.op === 'key' && m.vk === 13) && await js(`document.querySelector('#type').value===''`)));
  await js('document.activeElement.blur()'); await sleep(200); await shot('mouse');
  show('the mouse screen starts simple', await js(`document.querySelector('#extraKeys').hidden && document.querySelector('#mini').hidden`));
  await tap('#moreKeys'); show('more keys open', await until(() => js(`!document.querySelector('#extraKeys').hidden`))); await sleep(200);
  show('every mouse screen button is at least 48 px', !(await small()), await small());
  await shot('mouse-more');
  const [x, y] = await middle('#surface');
  await touch('touchStart', [x, y]); for (let i = 1; i < 8; i++) { await touch('touchMove', [x + i * 8, y]); await sleep(16); } await touch('touchEnd');
  show('trackpad moves right', await until(() => sent.filter(m => m.op === 'move').reduce((a, m) => a + m.x, 0) > 50) && !sent.some(m => m.op === 'click'));
  await touch('touchStart', [x, y]); await touch('touchEnd'); show('trackpad tap clicks', await until(() => sent.some(m => m.op === 'click' && !m.right)));
  const from = sent.length, ops = () => sent.slice(from).map(m => m.op).filter((o, i, a) => o !== a[i - 1]).join();
  await touch('touchStart', [x, y]); await sleep(500); await shot('drag');
  for (let i = 1; i < 8; i++) { await touch('touchMove', [x + i * 8, y]); await sleep(16); } await touch('touchEnd');
  show('holding, then sliding, drags', await until(() => ops() === 'down,move,up'), ops());
  await sleep(200); await tap('#right'); show('right-click button', await until(() => sent.some(m => m.op === 'click' && m.right)));
  await tap('[data-key=Copy]'); show('copy button', await until(() => sent.some(m => m.vk === 67 && m.ctrl)));
  const presses = vk => sent.filter(m => m.op === 'key' && m.vk === vk).length, before = presses(8);
  await touch('touchStart', await middle('[data-key=Backspace]')); await sleep(900); await touch('touchEnd'); await sleep(100);
  const held = presses(8) - before; await sleep(250);
  show('holding backspace repeats, then stops', held >= 5 && presses(8) - before === held, held + ' presses');
  await tap('[data-key=Backspace]'); await sleep(150); show('a tap is still one press', presses(8) - before === held + 1);
  await touch('touchStart', [x, y], [x + 60, y]); for (let i = 1; i < 8; i++) { await touch('touchMove', [x, y + i * 8], [x + 60, y + i * 8]); await sleep(16); } await touch('touchEnd');
  show('two fingers scroll', await until(() => sent.some(m => m.op === 'scroll' && m.d > 0)));
  await sleep(200); await tap('#moreKeys'); show('more keys close', await until(() => js(`document.querySelector('#extraKeys').hidden`)));

  // Live screen, with a picture of this page standing in for the PC's screen.
  await tap('#watch'); show('the live screen starts', await until(() => frames && screenLog.some(l => /^V 0\.0+ 0\.0+ 1\.0+ \d+$/.test(l))));
  await size(1280, 800); const still = Buffer.from((await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 60 })).data, 'base64'); await size(390, 844); await sleep(300);
  const give = (h, jpg = Buffer.alloc(0)) => { const b = Buffer.from(JSON.stringify(h)), n = Buffer.alloc(4); n.writeUInt32LE(b.length); frames(Buffer.concat([n, b, jpg])); };
  const asks = () => screenLog.filter(l => l === 'N').length, seen = asks();
  give({ cx: 0.5, cy: 0.5, x: 0, y: 0, w: 1, W: 1280, H: 800 }, still);
  show('a picture appears and the next is asked for', await until(async () => asks() > seen && await js(`document.querySelector('#viewNote').hidden`)));
  await sleep(200); await shot('live');
  const spot = async (fx, fy) => { const [x, y, w, h, turned] = await js(`(()=>{const r=document.querySelector('#pic').getBoundingClientRect();return [r.x,r.y,r.width,r.height,document.querySelector('#view').classList.contains('turned')]})()`); return turned ? [x + w * (1 - fy), y + h * fx] : [x + w * fx, y + h * fy]; };
  const lens = () => (screenLog.filter(l => l[0] === 'V').at(-1) || '').split(' ').slice(1).map(Number), big = () => js(`document.querySelector('#view').classList.contains('big')`);
  const quiet = sent.length, area = () => js(`(()=>{const r=document.querySelector('#pic').getBoundingClientRect();return Math.round(r.width*r.height)})()`), before1 = await area();
  await touch('touchStart', await spot(0.25, 0.75)); await touch('touchEnd');
  show('tapping the picture makes it larger', await until(big) && await area() > before1 * 2, `${before1} to ${await area()} px`); await sleep(300); await shot('live-big');
  show('the larger picture fits the phone', await js(`(()=>{const r=document.querySelector('#pic').getBoundingClientRect();return r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1})()`));
  const pinch = async () => { for (const d of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) { await touch(d ? 'touchMove' : 'touchStart', await spot(0.2 - d * 0.01, 0.75), await spot(0.3 + d * 0.01, 0.75)); await sleep(16); } await touch('touchEnd'); };
  await pinch(); show('pinching the larger one zooms where the fingers are', await until(() => Math.abs(lens()[2] - 1 / 3) < 0.05 && Math.abs(lens()[0] + lens()[2] * 0.25 - 0.25) < 0.04 && Math.abs(lens()[1] + lens()[2] * 0.75 - 0.75) < 0.04), lens().join());
  await sleep(300); await touch('touchStart', await spot(0.5, 0.5)); await touch('touchEnd'); show('tapping again makes it small', await until(async () => !(await big()))); await sleep(400);
  await touch('touchStart', await spot(0.5, 0.5)); await touch('touchEnd'); await until(big); await js('history.back()'); show('the back gesture does too', await until(async () => !(await big())) && await js(`!document.querySelector('#mouse').hidden`)); await sleep(400);
  show('the picture never touches the PC mouse', sent.length === quiet, JSON.stringify(sent.slice(quiet)));
  await touch('touchStart', await middle('#surface')); for (let i = 1; i < 5; i++) { const [mx, my] = await middle('#surface'); await touch('touchMove', [mx + i * 6, my]); await sleep(16); }
  give({ cx: 0.9, cy: 0.5 }); show('the zoomed view follows the pointer', await until(() => lens()[0] > 0.5), lens().join()); await touch('touchEnd');
  await sleep(200); await shot('live-zoom');
  // Slide everything below the picture down, in portrait.
  await tap('#watch'); await tap('#watch'); await until(() => frames); await sleep(100); give({ cx: 0.95, cy: 0.5, x: 0, y: 0, w: 1, W: 1280, H: 800 }, still); await sleep(200);
  const box = sel => js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {t:r.top,b:r.bottom,w:r.width,h:r.height}})()`);
  const slide = async by => { const [bx, by0] = await middle('#slide'); await touch('touchStart', [bx, by0]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [bx, by0 + by * i / 10]); await sleep(16); } await touch('touchEnd'); await sleep(250); };
  await js('look(0,0,1)'); await sleep(200); const still0 = sent.length, low = await box('#pic'); await shot('slide-0');
  await slide(120); const mid = await box('#pic'); show('sliding the bar down makes the picture taller', Math.abs(mid.h - low.h - 120) < 3 && mid.w >= low.w - 1, `${low.h} to ${mid.h}`);
  await slide(600); const tallest = await box('#pic'), fits = async bottom => { const p = await box('#surface'), t = await box('#type'), k = await box('#keys'), v = await box('#pic'); return p.h >= 119 && p.b <= bottom && t.t >= v.b && k.b <= p.t; };
  show('it stops with the keys and trackpad still in view', tallest.h > low.h * 1.8 && await fits(844 - 56), `${low.h} to ${tallest.h}`); await shot('slide-1');
  const seenPart = await js(`JSON.stringify([lens.w*pic.dataset.ar/lens.h, pic.clientWidth/pic.clientHeight, lens.h, lens.x, lens.x+lens.w])`), [shape, frame, vh, l, r] = JSON.parse(seenPart);
  show('the picture is not stretched, and grows evenly from the middle', Math.abs(shape - frame) < 0.01 && vh > 0.99 && Math.abs(l + r - 1) < 0.01, seenPart);
  { const [px, py] = await middle('#surface'); await touch('touchStart', [px, py]); for (let i = 1; i < 5; i++) { await touch('touchMove', [px + i * 6, py]); await sleep(16); } give({ cx: 0.95, cy: 0.5 }); }
  show('moving the mouse brings the pointer into view', await until(() => js(`lens.x+lens.w>0.95`))); await touch('touchEnd'); sent.length = still0; await sleep(300); const aimed = await js('lens.x');
  await size(390, 480); await js(`document.querySelector('#type').focus()`); await sleep(300); show('with the phone keyboard open everything still fits', await fits(480) && (await box('#pic')).h > 100, (await box('#pic')).h); await shot('slide-typing');
  await js(`document.activeElement.blur()`); await size(390, 844); await sleep(300); show('and it grows back', Math.abs((await box('#pic')).h - tallest.h) < 2 && Math.abs(await js('lens.x') - aimed) < 0.01);
  await touch('touchStart', await spot(0.5, 0.5)); await touch('touchEnd'); await until(big); await sleep(200); show('tapping still fills the phone with the whole screen', await js(`lens.w>0.99&&lens.h>0.99`)); await js('history.back()'); await sleep(400);
  await tap('#slide'); await sleep(200); show('tapping the bar puts it back', Math.abs((await box('#pic')).h - low.h) < 2 && await js(`lens.w===1`));
  await tap('#moreKeys'); await sleep(200); const presses0 = sent.length; await touch('touchStart', await spot(0.5, 0.5)); await touch('touchEnd'); await until(big); await sleep(300);
  await touch('touchStart', await middle('[data-key=Undo]')); await touch('touchEnd'); await until(async () => !(await big())); await sleep(400);
  show('closing the large picture presses nothing underneath', sent.length === presses0 && !(await big()), JSON.stringify(sent.slice(presses0))); await tap('#moreKeys'); await sleep(200);
  await tap('#slide'); await sleep(200); show('and tapping again makes it tall', Math.abs((await box('#pic')).h - tallest.h) < 2); await slide(-600); show('sliding up puts it back too', Math.abs((await box('#pic')).h - low.h) < 2);
  show('sliding never touches the PC mouse', !sent.slice(still0).some(m => m.op !== 'screen'), JSON.stringify(sent.slice(still0)).slice(0, 200));
  give({ blocked: true }); show('says when Windows hides the screen', await until(() => js(`/locked/.test(document.querySelector('#viewNote').innerText)&&!document.querySelector('#viewNote').hidden`)));
  show('every live screen button is at least 48 px', !(await small()), await small());
  await tap('[data-tab=home]'); show('it stops on other screens', await until(() => screenLog.at(-1) === 'stop'), screenLog.slice(-4).join(' | '));
  await tap('[data-tab=mouse]'); show('and comes back', await until(() => screenLog.at(-1) !== 'stop' && frames));
  await tap('#watch'); show('it turns off', await until(async () => screenLog.at(-1) === 'stop' && await js(`document.querySelector('#view').hidden`)));
  await sleep(300);
  await tap('[data-tab=home]'); show('home works after the trackpad', await until(() => js(`document.querySelectorAll('.card').length===5 && !document.querySelector('#scroll').hidden`)));
  show('an unencrypted connection would say so', await js(`(()=>{const real=ws.onmessage;real({data:JSON.stringify({safe:false,mayWatch:false})});const p=document.querySelector('#type').placeholder;real({data:JSON.stringify({safe:true,mayWatch:true})});return /not encrypted/.test(p)&&!/not encrypted/.test(document.querySelector('#type').placeholder)})()`));
  await size(360, 600); await tap('#open'); await until(open); await sleep(400); await shot('small');
  show('icon buttons all have names', await js(`[...document.querySelectorAll('button')].every(b=>b.textContent.trim()||b.getAttribute('aria-label'))`));
  show('player fits a small phone', await js(`(()=>{const p=document.querySelector('#player');return document.querySelector('#close').getBoundingClientRect().top>=0&&document.querySelector('.extras').getBoundingClientRect().bottom<=600&&document.documentElement.scrollWidth<=360&&document.querySelector('#art').offsetHeight>=100})()`));
  show('every player button is at least 48 px', !(await small()), await small());
  await size(390, 844); ext.close(); clearInterval(beat);
  show('says when Brave is closed', await until(async () => !(await open()) && await js(`document.querySelector('#toast').classList.contains('show')`)));
} finally {
  clearInterval(beat); spawn('taskkill', ['/pid', String(browser.pid), '/t', '/f']);
  server.close(); await sleep(800);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 });
  process.exit();
}
