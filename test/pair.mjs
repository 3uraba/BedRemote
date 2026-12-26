// Pairs a pretend phone through the real pages in a hidden browser: node test/pair.mjs [screenshot folder]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import QRCode from 'qrcode';
import { createServer } from '../server.js';
const exe = process.env.TEST_BROWSER || 'C:/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe';
let link, saved = {}; const real = QRCode.toString; QRCode.toString = (x, o) => { link = x; return real.call(QRCode, x, o); };
const server = createServer({ token: 'p'.repeat(48), native: { send() {}, ask: async () => true }, notice: () => ({ stop() {} }), store: { load: () => saved, save: s => saved = s } });
await new Promise(r => server.listen(0, '127.0.0.1', r)); const port = server.address().port, base = `http://localhost:${port}`;
const sleep = ms => new Promise(r => setTimeout(r, ms)), until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) if (await f()) return true; return false; };
const show = (n, ok, x = '') => { console.log(ok ? 'PASS' : 'FAIL', n, x); if (!ok) process.exitCode = 1; };
const profile = path.resolve('.test-profile-pair'), browser = spawn(exe, ['--headless=new', '--remote-debugging-port=9336', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank']);
const problems = [];
async function open(url, phone) {
  const t = await (await fetch('http://127.0.0.1:9336/json/new?about:blank', { method: 'PUT' })).json(), c = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => c.on('open', r));
  let k = 0; const w = new Map(); c.on('message', d => { const m = JSON.parse(d); if (m.method === 'Log.entryAdded' && /Content Security|Refused/.test(m.params.entry.text)) problems.push(m.params.entry.text); w.get(m.id)?.(m.result); });
  const cdp = (method, params = {}) => new Promise(r => { w.set(++k, r); c.send(JSON.stringify({ id: k, method, params })); });
  await cdp('Log.enable'); if (phone) { await cdp('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)' }); await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); }
  await cdp('Page.navigate', { url });
  return { js: async e => (await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result?.value, shot: async n => process.argv[2] && fs.writeFileSync(path.join(process.argv[2], n + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64')) };
}
try {
  await until(async () => { try { return (await fetch('http://127.0.0.1:9336/json')).ok; } catch {} }, 20000);
  const pc = await open(base + '/pair'); show('the pairing page shows codes and settings', await until(() => pc.js(`!!document.querySelector('figure svg') && document.querySelector('#screen').checked && /None yet/.test(document.querySelector('#phones').textContent)`)));
  const first = link, phone = await open(`http://127.0.0.1:${port}` + new URL(link).pathname, true);
  show('scanning opens the remote', await until(() => phone.js(`/^\\/r\\/[0-9a-f]{16}\\.[0-9a-f]{64}\\/$/.test(location.pathname) && !!document.querySelector('nav')`)));
  show('the PC lists the phone and makes a new code', await until(() => pc.js(`/iPhone/.test(document.querySelector('#phones')?.textContent) && /Connected now/.test(document.querySelector('#phones').textContent)`)) && await until(() => link !== first)); await pc.shot('pair');
  await pc.js(`document.querySelector('#screen').click()`); show('a setting is saved', await until(() => saved.screen === false));
  await pc.js(`document.querySelector('#phones button').click()`); show('the removed phone is told', await until(() => phone.js(`/removed on the PC/.test(document.querySelector('#note').textContent)`))); await phone.shot('removed');
  const late = await open(`http://127.0.0.1:${port}` + new URL(first).pathname, true); show('a used code explains itself', await until(() => late.js(`/has been used/.test(document.body.textContent)`)));
  show('nothing on the pages was blocked', !problems.length, problems.join(' | ').slice(0, 300));
} finally { spawn('taskkill', ['/pid', String(browser.pid), '/t', '/f']); server.close(); await sleep(800); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); process.exit(); }
