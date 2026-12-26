import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import WebSocket from 'ws';
import { createServer, isPrivate, canWatch } from '../server.js';

const token = 'x'.repeat(48), id = fs.readFileSync(new URL('../extension-id.txt', import.meta.url), 'utf8').trim();
const sent = [];
const native = { send: m => sent.push(m), ask: async () => true };
const server = createServer({ token, native });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
test.after(() => { server.close(); server.closeAllConnections(); });
const get = (path, headers = {}) => new Promise(r => http.get({ port, host: '127.0.0.1', path, headers }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => r({ code: res.statusCode, body: b })); }));
const open = (path, origin) => new Promise(r => { const w = new WebSocket(`ws://127.0.0.1:${port}${path}`, { origin }); w.log = []; w.on('message', d => w.log.push(JSON.parse(d))); w.on('open', () => r(w)); w.on('error', () => r(null)); });
const EXT = 'chrome-extension://' + id;
const until = async f => { for (let i = 0; i < 100; i++) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 10)); } assert.fail('timed out'); };

test('only home and Tailscale addresses are allowed', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:192.168.1.5', '10.0.0.2', '172.20.1.1', '100.100.1.1']) assert.ok(isPrivate(a), a);
  for (const a of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '2a00::1', '', undefined]) assert.ok(!isPrivate(a), a);
});
test('the live screen is only for Tailscale', () => {
  const net = { 'Wi-Fi': [{ address: '192.168.1.2' }], Tailscale: [{ address: '100.90.1.1' }], Odd: [{ address: '100.80.1.1' }] };
  assert.ok(canWatch('::ffff:100.100.2.2', '::ffff:100.90.1.1', net)); assert.ok(canWatch('127.0.0.1', '127.0.0.1', net));
  for (const [a, b] of [['192.168.1.5', '192.168.1.2'], ['100.100.2.2', '192.168.1.2'], ['100.100.2.2', '100.80.1.1'], ['192.168.1.5', '100.90.1.1']]) assert.ok(!canWatch(a, b, net), a + ' ' + b);
});
test('the live screen starts, checks what it is asked for, and stops with the phone', async t => {
  const told = []; let give, stops = 0;
  const s = createServer({ token, native, screen: onFrame => { give = onFrame; return { send: l => told.push(l), stop: () => stops++ }; } });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => { s.close(); s.closeAllConnections(); });
  const p = new WebSocket(`ws://127.0.0.1:${s.address().port}/r/${token}/ws`), got = [], say = m => p.send(JSON.stringify(m));
  p.on('message', (d, bin) => bin && got.push(d)); await new Promise(r => p.on('open', r));
  say({ op: 'screen', x: 0, y: 0, w: 1, px: 99999 }); await until(() => told.length);
  give(Buffer.from([2, 0, 0, 0, 123, 125, 9])); await until(() => got.length); assert.equal(got[0].length, 7);
  for (const m of [{ x: '0\nN', y: 0, w: 1 }, { x: 0, y: 0, w: 0 }, { x: -1, y: 0, w: 1 }, { next: true }]) say({ op: 'screen', ...m });
  await until(() => told.length === 2); assert.deepEqual(told, ['V 0.00000 0.00000 1.00000 1600', 'N']);
  p.close(); await until(() => stops === 1);
});
test('a missing or short token is refused', () => { assert.throws(() => createServer({ token: '', native })); assert.throws(() => createServer({ token: 'abc', native })); });
test('pages need the token, and files stay inside public', async () => {
  assert.equal((await get(`/r/${token}/`)).code, 200);
  for (const p of ['/r/wrong/', `/r/${token}/../server.js`, `/r/${token}/%2e%2e%2fserver.js`, `/r/${token}/pair.html`, `/r/${token}/..`]) assert.equal((await get(p)).code, 404, p);
});
test('the pairing page refuses other host names', async () => {
  assert.equal((await get('/pair')).code, 200);
  const bad = await get('/pair', { Host: 'evil.example:8787' });
  assert.equal(bad.code, 403); assert.ok(!bad.body.includes(token));
});
test('sockets need the token or the extension id', async () => {
  assert.equal(await open('/r/wrong/ws'), null);
  assert.equal(await open('/ext', 'https://evil.example'), null);
  assert.equal(await open('/ext', 'chrome-extension://' + 'a'.repeat(32)), null);
});
test('commands reach the extension and answers come back to the right phone', async () => {
  const phone = await open(`/r/${token}/ws`);
  phone.send(JSON.stringify({ id: 1, cmd: 'next' }));
  assert.ok((await until(() => phone.log.find(m => m.id === 1))).error);
  const ext = await open('/ext', 'chrome-extension://' + id), other = await open(`/r/${token}/ws`);
  phone.send(JSON.stringify({ id: 7, cmd: 'seek', args: { to: 5 } }));
  const got = await until(() => ext.log.find(m => m.cmd));
  assert.deepEqual([got.cmd, got.args], ['seek', { to: 5 }]);
  ext.send(JSON.stringify({ id: got.id, result: 'done' }));
  assert.equal((await until(() => phone.log.find(m => m.id === 7))).result, 'done');
  assert.ok(!other.log.some(m => m.id));
  phone.send('not json'); phone.send('null');
  phone.send(JSON.stringify({ cmd: 'activate' }));
  phone.send(JSON.stringify({ op: 'move', x: 1e9, y: 'x' }));
  assert.deepEqual(await until(() => sent[0]), { op: 'move', x: 2000, y: 0 });
  assert.equal(ext.log.filter(m => m.cmd).length, 1);
  sent.length = 0;
  for (const m of [{ op: 'type', back: 2, text: 'h\u00e9\n\u001b!' }, { op: 'type', back: -5, text: '' }, { op: 'key', key: 'Enter' }, { op: 'key', key: 'F4' }, { op: 'key', key: 'constructor' }, { op: 'key', key: 'Up' }]) phone.send(JSON.stringify(m));
  await until(() => sent.length >= 3);
  assert.deepEqual(sent, [{ op: 'type', back: 2, text: 'h\u00e9!' }, { op: 'key', vk: 13 }, { op: 'key', vk: 38 }]);
  sent.length = 0;
  for (const m of [{ op: 'key', key: 'Copy' }, { op: 'up' }, { op: 'down' }, { op: 'down' }, { op: 'move', x: 5, y: 0 }]) phone.send(JSON.stringify(m));
  await until(() => sent.length >= 3); phone.close(); // the phone vanishes mid-drag
  await until(() => sent.length >= 4);
  assert.deepEqual(sent, [{ op: 'key', vk: 67, ctrl: true }, { op: 'down' }, { op: 'move', x: 5, y: 0 }, { op: 'up' }]);
  other.close(); ext.close();
});

// The sleep timer, with a "minute" of 300 ms and a stand-in browser that remembers what it was told.
async function bedroom(t) {
  const did = [], s = createServer({ token, minute: 300, native: { send: m => did.push(m.op), ask: async () => true } });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const join = (path, origin) => new Promise(r => { const w = new WebSocket(`ws://127.0.0.1:${s.address().port}${path}`, { origin }); w.log = []; w.on('message', d => w.log.push(JSON.parse(d))); w.on('open', () => r(w)); });
  t.after(() => { s.close(); s.closeAllConnections(); });
  const ext = await join('/ext', EXT), phone = await join(`/r/${token}/ws`), fades = [];
  ext.on('message', d => { const m = JSON.parse(d); if (!m.cmd) return; m.cmd === 'fade' ? fades.push(m.args.to) : did.push(m.cmd); ext.send(JSON.stringify({ id: m.id, result: true })); });
  const status = x => ext.send(JSON.stringify({ status: { videoId: 'aaaaaaaaaaa', time: 10, duration: 600, rate: 1, volume: 80, ...x } }));
  status(); await until(() => phone.log.some(m => m.status));
  return { did, fades, ext, phone, status, sleep: args => phone.send(JSON.stringify({ id: 1, cmd: 'sleep', args })) };
}
test('the sleep timer fades, pauses, restores the volume and then sleeps, with the phone gone', async t => {
  const b = await bedroom(t);
  b.sleep({ minutes: 1, then: 'pc' });
  await until(() => b.phone.log.some(m => m.sleep?.left > 0)); b.phone.close();
  await until(() => b.did.includes('suspend'));
  assert.deepEqual(b.did, ['pause', 'suspend']);
  const watched = () => b.ext.log.filter(m => m.phones !== undefined).map(m => m.phones).join();
  await until(() => watched() === '0,1,1,1,0'); // still watched after the phone left, until bedtime
  assert.ok(b.fades.length > 3 && Math.min(...b.fades) < 40, b.fades.join()); assert.equal(b.fades.at(-1), 80);
});
test('turning the timer off mid-fade restores the volume and nothing stops', async t => {
  const b = await bedroom(t);
  b.sleep({ minutes: 1, then: 'pause' }); await until(() => b.fades.length > 2);
  b.sleep({ off: true }); await new Promise(r => setTimeout(r, 400));
  assert.equal(b.fades.at(-1), 80); assert.deepEqual(b.did, []);
});
test('"this video" stops before the next one, allows for speed and ignores adverts', async t => {
  const b = await bedroom(t), wait = () => new Promise(r => setTimeout(r, 60));
  b.sleep({ end: true, then: 'screen' }); await until(() => b.phone.log.some(m => m.sleep?.end));
  b.status({ time: 14, duration: 15, ad: true }); await wait(); assert.deepEqual(b.did, []);
  b.status({ time: 594 }); await wait(); assert.deepEqual(b.did, []);
  b.status({ time: 596, rate: 2 }); await until(() => b.did.includes('screenoff'));
  assert.deepEqual(b.did, ['pause', 'screenoff']);
  b.status({ live: true }); await wait(); b.sleep({ end: true, then: 'pause' });
  await until(() => b.phone.log.some(m => /live/.test(m.error)));
  for (const a of [{ minutes: 0, then: 'pause' }, { minutes: 'x', then: 'pause' }, { minutes: 5, then: 'format' }]) b.sleep(a);
  await until(() => b.phone.log.filter(m => m.error).length === 4);
});
