import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { timingSafeEqual, createHash, createHmac, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';

const here = path.dirname(fileURLToPath(import.meta.url));
const EXT_ORIGIN = 'chrome-extension://' + fs.readFileSync(path.join(here, 'extension-id.txt'), 'utf8').trim();
const PHONE_CMDS = new Set(['list', 'more', 'play', 'toggle', 'seek', 'skip', 'next', 'prev', 'volume', 'mute', 'captions', 'fullscreen', 'speed']);
const NO_BROWSER = 'The browser is not connected. Is it open on the PC?';

const KEYS = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, Left: 37, Up: 38, Right: 39, Down: 40 };
const COMBOS = { Copy: 67, Paste: 86, Undo: 90 }; // pressed with Ctrl

const plain = (a = '') => a.replace(/^::ffff:/, '');
export const isLoopback = a => plain(a) === '::1' || plain(a).startsWith('127.');
export function isPrivate(a) {
  if (isLoopback(a)) return true;
  const [x, y] = plain(a).split('.').map(Number);
  return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127);
}
const hash = s => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));
const isLocalHost = h => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h || '');

export function addresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const i of list)
      if (i.family === 'IPv4' && !i.internal && isPrivate(i.address) && !/vEthernet|VirtualBox|VMware|WSL/i.test(name))
        out.push({ name, address: i.address });
  return out;
}

// The live screen is only sent over Tailscale, which encrypts it, or to this PC itself.
export function canWatch(remote, local, interfaces = os.networkInterfaces()) {
  if (isLoopback(remote)) return true;
  const tail = a => { const [x, y] = plain(a).split('.').map(Number); return x === 100 && y >= 64 && y <= 127; };
  return tail(remote) && Object.entries(interfaces).some(([name, list]) => /tailscale/i.test(name) && list.some(i => i.address === plain(local)));
}

// Paired phones and settings. No secrets in here: a phone's key is worked out from its id and BEDREMOTE_TOKEN.
export const fileStore = file => ({
  load() { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } },
  save(s) { fs.writeFileSync(file + '.new', JSON.stringify(s, null, 1)); fs.renameSync(file + '.new', file); },
});
const DAY = 86400000, UNUSED = 90 * DAY, CODE_LIFE = 5 * 60000;

// The small note on the PC's screen: who is watching, or that a phone was paired.
function startNotice(mode, who, onStop = () => {}) {
  const proc = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'notice.ps1'), '-Mode', mode, '-Who', who], { windowsHide: true });
  let stopped = false;
  proc.stdout.on('data', d => /STOP/.test(d) && onStop(true));
  proc.stderr.on('data', d => console.error('notice:', String(d).trim()));
  proc.stdin.on('error', () => {}); proc.on('error', () => {});
  // If the note goes away by itself, nobody at the PC would know: stop watching too.
  proc.on('exit', () => { if (!stopped) onStop(false); });
  return { stop: () => { stopped = true; proc.kill(); } };
}

// One capture process per watching phone. It ends when the phone stops looking.
function startScreen(onFrame, onEnd) {
  const proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'screen.ps1')], { windowsHide: true });
  let parts = [], size = 0;
  proc.stdout.on('data', d => {
    parts.push(d); size += d.length;
    while (size >= 4) {
      if (parts[0].length < 4) parts = [Buffer.concat(parts)];
      const need = 4 + parts[0].readUInt32LE(0);
      if (size < need) break;
      const all = parts.length > 1 ? Buffer.concat(parts) : parts[0];
      onFrame(all.subarray(4, need));
      parts = all.length > need ? [all.subarray(need)] : []; size = all.length - need;
    }
  });
  proc.stderr.on('data', d => console.error('screen:', String(d).trim()));
  proc.stdin.on('error', () => {});
  proc.on('error', onEnd); proc.on('exit', onEnd);
  return { send: line => proc.stdin.write(line + '\n'), stop: () => proc.kill() };
}

function startNative() {
  let proc, n = 0;
  const waiting = new Map();
  const start = () => {
    proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'native.ps1')], { windowsHide: true });
    let buf = '';
    proc.stdout.on('data', d => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        try { const m = JSON.parse(buf.slice(0, i)); waiting.get(m.id)?.(m.ok); waiting.delete(m.id); } catch {}
      }
    });
    proc.stderr.on('data', d => console.error('native:', String(d).trim()));
    proc.stdin.on('error', () => {});
    proc.on('exit', () => { proc = null; });
  };
  start();
  return {
    send(m) { if (!proc) start(); proc.stdin.write(JSON.stringify(m) + '\n'); },
    ask(m) {
      const id = ++n;
      return new Promise(res => {
        waiting.set(id, res);
        setTimeout(() => { if (waiting.delete(id)) res(false); }, 5000);
        this.send({ ...m, id });
      });
    },
    stop() { proc?.kill(); },
  };
}

// `minute` is only ever changed by the tests.
export function createServer({ token, native = startNative(), screen = startScreen, notice = startNotice, store = fileStore(path.join(here, 'devices.json')), idle = 30 * 60000, port = 8787, minute = 60000 }) {
  if (!token || token.length < 20) throw new Error('BEDREMOTE_TOKEN is missing. Run setup.ps1 first.');
  let ext = null, n = 0;
  const phones = new Set(), pending = new Map(), codes = new Map();
  // `shared` is the single link every phone used before phones had their own. It is off for new installs.
  const state = { devices: [], shared: false, screen: true, tailscaleOnly: false, ...store.load() };
  const save = () => store.save(state);
  const keyFor = id => createHmac('sha256', token).update('phone ' + id).digest('hex');
  function phoneFor(key) {
    if (state.shared && same(key, token)) return { id: 'shared', name: 'Phone' };
    const [id, mac] = String(key).split('.'), d = state.devices.find(d => d.id === id);
    if (!d || !mac || !same(mac, keyFor(id))) return null;
    if (Date.now() - (d.seen || d.added) > UNUSED) { drop(x => x.id === id); return null; }
    return d;
  }
  function drop(test) {
    if (test({ id: 'shared' })) state.shared = false;
    state.devices = state.devices.filter(d => !test(d)); save();
    for (const p of phones) if (test(p.phone)) p.close(4001, 'removed');
  }
  function newCode() {
    for (const [c, end] of codes) if (end < Date.now()) codes.delete(c);
    const c = randomBytes(16).toString('hex'); codes.set(c, Date.now() + CODE_LIFE); return c;
  }
  function claim(code, agent = '') {
    const end = codes.get(code); codes.delete(code);
    if (!end || end < Date.now()) return null;
    const d = { id: randomBytes(8).toString('hex'), name: /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android phone' : 'Phone', added: Date.now(), seen: 0 };
    state.devices.push(d); save(); notice('paired', d.name);
    return `/r/${d.id}.${keyFor(d.id)}/`;
  }
  const online = id => [...phones].some(p => p.phone.id === id);
  const adminState = () => ({ ext: !!ext, screen: state.screen, tailscaleOnly: state.tailscaleOnly,
    devices: [...state.devices.map(d => ({ id: d.id, name: d.name, seen: d.seen, online: online(d.id) })), ...(state.shared ? [{ id: 'shared', name: 'Old shared link', seen: 0, online: online('shared') }] : [])] });
  function admin(action, b) {
    if (action === 'remove') drop(b.all === true ? () => true : d => d.id === b.id);
    if (action === 'remove' && b.all === true) codes.clear();
    if (action === 'set') {
      for (const k of ['screen', 'tailscaleOnly']) if (typeof b[k] === 'boolean') state[k] = b[k];
      save();
      for (const p of phones) { if (state.tailscaleOnly && !p.safe) p.close(4002, 'tailscale only'); else p.allow(); }
    }
    return adminState();
  }
  const entry = (from, local) => isPrivate(from) && (!state.tailscaleOnly || canWatch(from, local));
  const send = (ws, m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
  const toPhones = m => phones.forEach(p => send(p, m));
  const call = (cmd, args = {}) => new Promise(res => {
    if (!ext) return res({ error: NO_BROWSER });
    const id = ++n, done = m => { clearTimeout(timer); pending.delete(id); res(m); };
    const timer = setTimeout(done, 25000, { error: 'YouTube took too long to answer' });
    pending.set(id, done);
    send(ext, { id, cmd, args });
  });

  // Sleep timer. It runs here, so it still works when the phone locks or loses the Wi-Fi.
  let bed = null, last = null;
  const watchers = () => send(ext, { phones: phones.size || (bed ? 1 : 0) }); // keeps status coming
  const bedState = () => bed && { end: !bed.at, left: bed.at ? Math.max(0, bed.at - Date.now()) : null, then: bed.then };
  function setBed(b) {
    clearInterval(bed?.timer);
    if (bed?.base != null) call('fade', { to: bed.base });
    bed = b;
    if (b?.at) b.timer = setInterval(checkBed, minute / 60);
    toPhones({ sleep: bedState() }); watchers();
  }
  function startBed({ minutes, end, then }) {
    if (!['pause', 'screen', 'pc'].includes(then)) throw new Error('Unknown sleep setting');
    if (end) {
      if (!ext || !last?.videoId) throw new Error('Play a video first');
      if (last.live) throw new Error('A live video has no end. Pick a time instead.');
      return setBed({ at: null, then, id: last.videoId, near: false });
    }
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) throw new Error('Pick 1 to 240 minutes');
    setBed({ at: Date.now() + minutes * minute, then, base: null, faded: 0 });
  }
  function checkBed() {
    if (!bed) return;
    if (bed.at) {
      const left = bed.at - Date.now();
      if (left < -minute) return setBed(null); // the PC was asleep: don't stop tomorrow's video
      if (left <= 0) return bedtime();
      if (left > minute || !last?.videoId || Date.now() - bed.faded < minute / 12) return;
      bed.base ??= last.volume; bed.faded = Date.now();
      return call('fade', { to: Math.round(bed.base * Math.max(0.05, left / minute)) });
    }
    if (!last?.videoId || last.ad) return;
    if (last.videoId !== bed.id) { if (bed.near) return bedtime(); bed.id = last.videoId; }
    const left = last.duration ? (last.duration - last.time) / (last.rate || 1) : Infinity;
    bed.near = left < 8;
    if (left < 2.5) bedtime(); // before autoplay starts the next one
  }
  async function bedtime() {
    const { then, base, timer } = bed;
    clearInterval(timer); bed = null;
    toPhones({ sleep: null });
    await call('pause');
    if (base != null) await call('fade', { to: base }); // normal volume again in the morning
    watchers();
    if (then !== 'pause') native.send({ op: then === 'pc' ? 'suspend' : 'screenoff' });
  }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

  const server = http.createServer(async (req, res) => {
    const end = (code, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://i.ytimg.com; connect-src 'self' ws:; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" });
      res.end(body);
    };
    try {
      const from = req.socket.remoteAddress;
      if (!entry(from, req.socket.localAddress)) return end(403, 'BedRemote only accepts phones on your own network, or only Tailscale if that was turned on at the PC.');
      const url = new URL(req.url, 'http://x');
      const atPc = isLoopback(from) && isLocalHost(req.headers.host);
      if (url.pathname === '/pair.js') return atPc ? end(200, fs.readFileSync(path.join(here, 'public/pair.js')), types['.js']) : end(403, 'Not allowed');
      if (url.pathname.startsWith('/admin/')) {
        // Only this PC's own pairing page: other websites open in the browser fail the Origin check.
        if (!atPc || req.method !== 'POST' || req.headers.origin !== 'http://' + req.headers.host) return end(403, 'Not allowed');
        let body = ''; for await (const d of req) if ((body += d).length > 2000) return end(413, 'Too long');
        return end(200, JSON.stringify(admin(url.pathname.slice(7), parse(body))), 'application/json');
      }
      if (url.pathname === '/claim.js') return end(200, fs.readFileSync(path.join(here, 'public/claim.js')), types['.js']);
      const code = url.pathname.match(/^\/p\/([0-9a-f]{32})$/)?.[1];
      if (code) {
        if (req.method !== 'POST') return end(200, fs.readFileSync(path.join(here, 'public/claim.html')), types['.html']);
        const link = claim(code, req.headers['user-agent']);
        return link ? end(200, JSON.stringify({ url: link }), 'application/json') : end(410, 'Used or expired');
      }
      if (url.pathname === '/' || url.pathname === '/pair') {
        // The Host check stops a website from reading this page through DNS tricks.
        if (!isLoopback(from) || !isLocalHost(req.headers.host)) return end(403, 'Open this on the PC, at http://localhost:' + port + '/pair');
        const code = newCode(), pictures = await Promise.all(addresses().filter(a => !state.tailscaleOnly || /tailscale/i.test(a.name)).map(async a => {
          const svg = await QRCode.toString(`http://${a.address}:${port}/p/${code}`, { type: 'svg', margin: 2 });
          return `<figure>${svg}<figcaption>${a.name} (${a.address})</figcaption></figure>`;
        }));
        const html = fs.readFileSync(path.join(here, 'public/pair.html'), 'utf8')
          .replace('{{CODES}}', pictures.join('') || '<p>No Wi-Fi or Tailscale address found. Connect the PC and refresh.</p>')
          .replace('{{EXT}}', ext ? 'Browser extension connected' : 'Browser extension not connected yet').replace('{{OK}}', ext ? 'ok' : 'no');
        return end(200, html, types['.html']);
      }
      const m = url.pathname.match(/^\/r\/([^/]+)\/([\w.-]*)$/);
      if (!m || !phoneFor(m[1])) return end(404, 'Not found');
      const name = m[2] || 'index.html';
      const file = path.join(here, 'public', path.basename(name));
      if (/^(pair|claim)\./.test(name) || !fs.existsSync(file)) return end(404, 'Not found');
      end(200, fs.readFileSync(file), types[path.extname(file)]);
    } catch (e) { console.error(e); if (!res.headersSent) end(500, 'Error'); }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 << 20 });
  server.on('upgrade', (req, sock, head) => {
    const from = req.socket.remoteAddress;
    const isExt = req.url === '/ext' && isLoopback(from) && req.headers.origin === EXT_ORIGIN;
    const m = req.url.match(/^\/r\/([^/]+)\/ws$/);
    const phone = m && entry(from, req.socket.localAddress) && phoneFor(m[1]);
    if (!isExt && !phone) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return sock.destroy(); }
    wss.handleUpgrade(req, sock, head, ws => {
      ws.alive = true;
      ws.on('pong', () => { ws.alive = true; });
      ws.on('error', () => {});
      isExt ? onExt(ws) : onPhone(ws, phone, canWatch(from, req.socket.localAddress));
    });
  });
  const beat = setInterval(() => wss.clients.forEach(ws => {
    if (!ws.alive) return ws.terminate();
    ws.alive = false; ws.ping();
  }), 15000);

  const parse = d => { try { return JSON.parse(d) ?? {}; } catch { return {}; } };

  function onExt(ws) {
    ext?.close(); ext = ws;
    toPhones({ ext: true });
    watchers();
    ws.on('message', async d => {
      const m = parse(d);
      if (m.status !== undefined) { last = m.status; toPhones({ status: last }); if (bed && !bed.at) checkBed(); }
      else if (m.native === 'focus' || m.native === 'activate')
        send(ws, { nativeId: m.nativeId, ok: await native.ask({ op: m.native, title: String(m.title) }) });
      else if (m.id) pending.get(m.id)?.(m);
    });
    ws.on('close', () => { if (ext === ws) { ext = last = null; toPhones({ ext: false }); } });
  }

  function onPhone(ws, phone, safe) {
    Object.assign(ws, { phone, safe });
    if (phone.id !== 'shared') { phone.seen = Date.now(); save(); }
    let live = null, note = null, touched = Date.now(), idleTimer;
    const stopLive = why => { const l = live; live = null; clearInterval(idleTimer); note?.stop(); note = null; l?.stop(); if (l && why) send(ws, { screenOff: why }); };
    const mayWatch = () => safe && state.screen;
    ws.allow = () => { if (!mayWatch()) stopLive('pc'); send(ws, { safe, mayWatch: mayWatch() }); };
    function watch(m) {
      if (m.on === false) return stopLive();
      if (!mayWatch()) return;
      if (m.next) return live?.send('N'); // one still on its way after a stop must not start it again
      if (!live) {
        // Pressing Stop on the PC turns viewing off for every phone until it is allowed again on the pairing page.
        note = notice('view', phone.name, pressed => { if (pressed) return admin('set', { screen: false }); stopLive(); send(ws, { screenStopped: true }); });
        touched = Date.now(); idleTimer = setInterval(() => Date.now() - touched > idle && stopLive('idle'), Math.min(30000, idle / 4));
        const l = live = screen(frame => {
          if (live !== l || ws.readyState !== 1) return;
          // A pointer-only update is dropped on a slow link; the next one replaces it.
          if (frame.length > 4 + frame.readUInt32LE(0) || ws.bufferedAmount < 100000) ws.send(frame);
        }, () => { if (live === l) { stopLive(); send(ws, { screenStopped: true }); } });
      }
      const v = [m.x, m.y, m.w].map(Number);
      if (v.every(n => n >= 0 && n <= 1) && v[2] >= 0.05) live.send(`V ${v.map(n => n.toFixed(5)).join(' ')} ${Math.max(200, Math.min(1600, num(m.px, 1600)))}`);
    }
    phones.add(ws);
    send(ws, { ext: !!ext, sleep: bedState(), safe, mayWatch: mayWatch() });
    watchers();
    const num = (v, max) => Math.max(-max, Math.min(max, Math.round(Number(v) || 0)));
    let held = false;
    const hold = down => { if (held !== down) { held = down; native.send({ op: down ? 'down' : 'up' }); } };
    const handle = m => {
      if (m.op === 'down' || m.op === 'up') return hold(m.op === 'down');
      if (!m.next) touched = Date.now();
      if (m.op === 'screen') return watch(m);
      if (m.op === 'move') return native.send({ op: 'move', x: num(m.x, 2000), y: num(m.y, 2000) });
      if (m.op === 'scroll') return native.send({ op: 'scroll', d: num(m.d, 2400) });
      if (m.op === 'click') return native.send({ op: 'click', right: !!m.right });
      if (m.op === 'type') {
        // Control characters are dropped: Enter and Tab only ever come from their own buttons.
        const text = String(m.text ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 500), back = Math.max(0, num(m.back, 500));
        return (text || back) && native.send({ op: 'type', back, text });
      }
      if (m.op === 'key' && Object.hasOwn(COMBOS, m.key)) return native.send({ op: 'key', vk: COMBOS[m.key], ctrl: true });
      if (m.op === 'key') return Object.hasOwn(KEYS, m.key) && native.send({ op: 'key', vk: KEYS[m.key] });
      if (m.cmd === 'sleep') {
        try { m.args?.off ? setBed(null) : startBed(m.args ?? {}); return send(ws, { id: m.id, result: true }); }
        catch (e) { return send(ws, { id: m.id, error: e.message }); }
      }
      if (!PHONE_CMDS.has(m.cmd)) return;
      if (m.cmd === 'volume' && bed?.base != null) bed.base = num(m.args?.to, 100);
      call(m.cmd, m.args ?? {}).then(r => send(ws, { id: m.id, result: r.result, error: r.error }));
    };
    // A value that isn't what it should be can throw. One bad message must not stop the server.
    ws.on('message', d => { try { handle(parse(d)); } catch (e) { console.error('phone:', e.message); } });
    ws.on('close', () => { stopLive(); hold(false); /* never leave the button stuck down */ phones.delete(ws); watchers(); });
  }

  server.on('close', () => { clearInterval(beat); clearInterval(bed?.timer); native.stop?.(); });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.BEDREMOTE_PORT) || 8787;
  const s = createServer({ token: process.env.BEDREMOTE_TOKEN, port });
  s.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. BedRemote may already be running, or another program has it.` : e); process.exit(1); });
  s.listen(port, '0.0.0.0', () => console.log(`BedRemote is running. Pair a phone at http://localhost:${port}/pair`));
}
