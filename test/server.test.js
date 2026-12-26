import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import WebSocket from 'ws';
import { createServer, isPrivate } from '../server.js';

const token = 'x'.repeat(48), id = fs.readFileSync(new URL('../extension-id.txt', import.meta.url), 'utf8').trim();
const sent = [];
const native = { send: m => sent.push(m), ask: async () => true };
const server = createServer({ token, native });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
test.after(() => { server.close(); server.closeAllConnections(); });
const get = (path, headers = {}) => new Promise(r => http.get({ port, host: '127.0.0.1', path, headers }, res => { let b = ''; res.on('data', d => b += d); res.on('end', () => r({ code: res.statusCode, body: b })); }));
const open = (path, origin) => new Promise(r => { const w = new WebSocket(`ws://127.0.0.1:${port}${path}`, { origin }); w.log = []; w.on('message', d => w.log.push(JSON.parse(d))); w.on('open', () => r(w)); w.on('error', () => r(null)); });
const until = async f => { for (let i = 0; i < 100; i++) { const v = f(); if (v) return v; await new Promise(r => setTimeout(r, 10)); } assert.fail('timed out'); };

test('only home and Tailscale addresses are allowed', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:192.168.1.5', '10.0.0.2', '172.20.1.1', '100.100.1.1']) assert.ok(isPrivate(a), a);
  for (const a of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '2a00::1', '', undefined]) assert.ok(!isPrivate(a), a);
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
  phone.close(); other.close(); ext.close();
});
