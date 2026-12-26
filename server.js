import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { timingSafeEqual, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';

const here = path.dirname(fileURLToPath(import.meta.url));
const EXT_ORIGIN = 'chrome-extension://' + fs.readFileSync(path.join(here, 'extension-id.txt'), 'utf8').trim();
const PHONE_CMDS = new Set(['list', 'more', 'play', 'toggle', 'seek', 'skip', 'next', 'prev', 'volume', 'mute', 'captions', 'fullscreen']);

const KEYS = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, Left: 37, Up: 38, Right: 39, Down: 40 };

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

export function createServer({ token, native = startNative(), port = 8787 }) {
  if (!token || token.length < 20) throw new Error('BEDREMOTE_TOKEN is missing. Run setup.ps1 first.');
  let ext = null, n = 0;
  const phones = new Set(), pending = new Map();
  const send = (ws, m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
  const toPhones = m => phones.forEach(p => send(p, m));
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

  const server = http.createServer(async (req, res) => {
    const end = (code, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
      res.end(body);
    };
    try {
      const from = req.socket.remoteAddress;
      if (!isPrivate(from)) return end(403, 'Not allowed');
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/' || url.pathname === '/pair') {
        // The Host check stops a website from reading this page through DNS tricks.
        if (!isLoopback(from) || !isLocalHost(req.headers.host)) return end(403, 'Open this on the PC, at http://localhost:' + port + '/pair');
        const codes = await Promise.all(addresses().map(async a => {
          const svg = await QRCode.toString(`http://${a.address}:${port}/r/${token}/`, { type: 'svg', margin: 2 });
          return `<figure>${svg}<figcaption>${a.name} (${a.address})</figcaption></figure>`;
        }));
        const html = fs.readFileSync(path.join(here, 'public/pair.html'), 'utf8')
          .replace('{{CODES}}', codes.join('') || '<p>No Wi-Fi or Tailscale address found. Connect the PC and refresh.</p>')
          .replace('{{EXT}}', ext ? 'Brave extension connected' : 'Brave extension not connected yet').replace('{{OK}}', ext ? 'ok' : 'no');
        return end(200, html, types['.html']);
      }
      const m = url.pathname.match(/^\/r\/([^/]+)\/([\w.-]*)$/);
      if (!m || !same(m[1], token)) return end(404, 'Not found');
      const name = m[2] || 'index.html';
      const file = path.join(here, 'public', path.basename(name));
      if (name === 'pair.html' || !fs.existsSync(file)) return end(404, 'Not found');
      end(200, fs.readFileSync(file), types[path.extname(file)]);
    } catch (e) { console.error(e); if (!res.headersSent) end(500, 'Error'); }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 << 20 });
  server.on('upgrade', (req, sock, head) => {
    const from = req.socket.remoteAddress;
    const isExt = req.url === '/ext' && isLoopback(from) && req.headers.origin === EXT_ORIGIN;
    const m = req.url.match(/^\/r\/([^/]+)\/ws$/);
    const isPhone = !!m && isPrivate(from) && same(m[1], token);
    if (!isExt && !isPhone) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return sock.destroy(); }
    wss.handleUpgrade(req, sock, head, ws => {
      ws.alive = true;
      ws.on('pong', () => { ws.alive = true; });
      ws.on('error', () => {});
      (isExt ? onExt : onPhone)(ws);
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
    send(ws, { phones: phones.size });
    ws.on('message', async d => {
      const m = parse(d);
      if (m.status !== undefined) toPhones({ status: m.status });
      else if (m.native === 'focus' || m.native === 'activate')
        send(ws, { nativeId: m.nativeId, ok: await native.ask({ op: m.native, title: String(m.title) }) });
      else if (m.id) { const p = pending.get(m.id); pending.delete(m.id); if (p) { clearTimeout(p.timer); send(p.ws, { id: p.id, result: m.result, error: m.error }); } }
    });
    ws.on('close', () => { if (ext === ws) { ext = null; toPhones({ ext: false }); } });
  }

  function onPhone(ws) {
    phones.add(ws);
    send(ws, { ext: !!ext });
    send(ext, { phones: phones.size });
    const num = (v, max) => Math.max(-max, Math.min(max, Math.round(Number(v) || 0)));
    ws.on('message', d => {
      const m = parse(d);
      if (m.op === 'move') return native.send({ op: 'move', x: num(m.x, 2000), y: num(m.y, 2000) });
      if (m.op === 'scroll') return native.send({ op: 'scroll', d: num(m.d, 2400) });
      if (m.op === 'click') return native.send({ op: 'click', right: !!m.right });
      if (m.op === 'type') {
        // Control characters are dropped: Enter and Tab only ever come from their own buttons.
        const text = String(m.text ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 500), back = Math.max(0, num(m.back, 500));
        return (text || back) && native.send({ op: 'type', back, text });
      }
      if (m.op === 'key') return Object.hasOwn(KEYS, m.key) && native.send({ op: 'key', vk: KEYS[m.key] });
      if (!PHONE_CMDS.has(m.cmd)) return;
      if (!ext) return send(ws, { id: m.id, error: 'Brave is not connected. Is it open on the PC?' });
      const id = ++n;
      const timer = setTimeout(() => { if (pending.delete(id)) send(ws, { id: m.id, error: 'YouTube took too long to answer' }); }, 25000);
      pending.set(id, { ws, id: m.id, timer });
      send(ext, { id, cmd: m.cmd, args: m.args ?? {} });
    });
    ws.on('close', () => { phones.delete(ws); send(ext, { phones: phones.size }); });
  }

  server.on('close', () => { clearInterval(beat); native.stop?.(); });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.BEDREMOTE_PORT) || 8787;
  const s = createServer({ token: process.env.BEDREMOTE_TOKEN, port });
  s.on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'BedRemote is already running.' : e); process.exit(1); });
  s.listen(port, '0.0.0.0', () => console.log(`BedRemote is running. Pair a phone at http://localhost:${port}/pair`));
}
