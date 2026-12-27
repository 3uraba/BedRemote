const SERVER = 'ws://127.0.0.1:8787/ext';
let ws, phones = 0, tabId = null, nid = 0;
const natives = new Map();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const send = m => ws?.readyState === 1 && ws.send(JSON.stringify(m));

function connect() {
  if (ws && ws.readyState <= 1) return;
  const s = ws = new WebSocket(SERVER);
  s.onmessage = async e => {
    const m = JSON.parse(e.data);
    if (m.phones !== undefined) { phones = m.phones; tick(); }
    else if (m.nativeId) { natives.get(m.nativeId)?.(m.ok); natives.delete(m.nativeId); }
    else if (m.id) {
      try { send({ id: m.id, result: (await run(m.cmd, m.args)) ?? null }); }
      catch (err) { send({ id: m.id, error: String(err?.message || err) }); }
      tick();
    }
  };
  s.onclose = () => { if (ws === s) { ws = null; phones = 0; setTimeout(connect, 3000); } };
}
// Traffic every 20 s keeps the worker awake; the alarm revives it if the server was down.
setInterval(() => send({ ping: 1 }), 20000);
setInterval(() => phones && tick(), 1000);
chrome.alarms.create('connect', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
connect();

const native = (op, title) => new Promise(res => {
  const id = ++nid; natives.set(id, res);
  setTimeout(() => { if (natives.delete(id)) res(false); }, 6000);
  send({ native: op, nativeId: id, title });
});

async function findTab() {
  const tabs = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
  const pick = tabs.find(t => t.id === tabId) || tabs.find(t => t.audible) || tabs.find(t => t.url.includes('/watch'))
    || tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  tabId = pick?.id ?? null;
  return pick;
}
async function loaded(id) {
  for (let i = 0; i < 80; i++) {
    if ((await chrome.tabs.get(id)).status === 'complete') return;
    await sleep(250);
  }
}
async function needTab() {
  let t = await findTab();
  if (!t) {
    if ((await chrome.windows.getAll({ windowTypes: ['normal'] })).length) t = await chrome.tabs.create({ url: 'https://www.youtube.com/' });
    else t = (await chrome.windows.create({ url: 'https://www.youtube.com/' })).tabs[0];
    tabId = t.id;
  }
  if (t.discarded) await chrome.tabs.reload(t.id);
  await loaded(t.id);
  return chrome.tabs.get(t.id);
}
async function page(id, fn, args = {}) {
  const call = async () => (await chrome.scripting.executeScript({
    target: { tabId: id }, world: 'MAIN', injectImmediately: true, args: [fn, args], // don't wait for a slow page to finish
    func: async (fn, args) => {
      if (window.__bedRemote?.version !== 2) return { missing: true };
      try { return { value: await window.__bedRemote[fn](args) }; } catch (e) { return { error: e.message }; }
    },
  }))[0].result;
  let r = await call();
  if (r?.missing) {
    await chrome.scripting.executeScript({ target: { tabId: id }, world: 'MAIN', injectImmediately: true, files: ['page.js'] });
    r = await call();
  }
  if (r?.error) throw new Error(r.error);
  return r?.value;
}

async function toFront(id) {
  const t = await chrome.tabs.update(id, { active: true });
  await chrome.windows.update(t.windowId, { focused: true });
  await sleep(150);
  return chrome.tabs.get(id);
}
// Runs an action in the page from a real key press, which fullscreen and sound need.
async function withKey(id, action) {
  let front = false;
  for (let i = 0; i < 3; i++) {
    await page(id, 'arm', { action });
    // The window is found by its title, which YouTube changes while a video opens, so look again each time.
    if (await native('activate', (await toFront(id)).title)) { front = true; if (await page(id, 'armed')) return true; }
    else await sleep(400);
  }
  if (!front) throw new Error('Could not bring the browser to the front');
  return false;
}

async function run(cmd, args) {
  if (cmd === 'pause' || cmd === 'fade') { // from the sleep timer, which must never open or start anything
    const t = await findTab();
    return t && !t.discarded ? page(t.id, cmd, args) : false;
  }
  const tab = await needTab();
  if (cmd === 'play') {
    if (!/^[\w-]{11}$/.test(args.videoId)) throw new Error('Bad video');
    const before = await page(tab.id, 'status');
    await toFront(tab.id);
    const reload = async () => {
      await chrome.tabs.update(tab.id, { url: 'https://www.youtube.com/watch?v=' + args.videoId });
      await sleep(400); await loaded(tab.id);
    };
    // Switching inside the page keeps fullscreen, but YouTube only does it reliably from another video.
    let inPage = !!before?.videoId && await page(tab.id, 'open', args);
    if (!inPage) await reload();
    let s, stopped = 0;
    for (let i = 0; i < 60; i++) {
      s = await page(tab.id, 'status').catch(() => null);
      const here = s?.videoId === args.videoId;
      if (here && !s.paused && s.time > 0) break;
      // Paused for a while after loading means the browser is waiting for a key press.
      if (here && s.paused && s.duration && ++stopped > 6) break;
      if (inPage && !here && i === 25) { inPage = false; await reload(); }
      await sleep(150);
    }
    // Browsers start videos paused or muted until a real key press.
    const silent = s => s?.videoId === args.videoId && (s.paused || (s.muted && !(before?.videoId && before.muted)));
    for (let i = 0; i < 3 && silent(s); i++) {
      if (await page(tab.id, 'notice')) throw new Error('YouTube is asking about cookies on the PC. Answer it with the Mouse tab, then play again.');
      await withKey(tab.id, 'play');
      await sleep(500); // YouTube can mute or pause it again while it is still starting
      s = await page(tab.id, 'status').catch(() => null);
    }
    await native('focus', (await chrome.tabs.get(tab.id)).title);
    if (before?.fullscreen && !(await page(tab.id, 'status'))?.fullscreen) await withKey(tab.id, 'fullscreen');
    return { inPage };
  }
  if (cmd === 'fullscreen') {
    const s = await page(tab.id, 'status');
    if (!s.videoId) throw new Error('Play a video first');
    if (s.fullscreen) return page(tab.id, 'exitFullscreen');
    if (!await withKey(tab.id, 'fullscreen')) throw new Error('Fullscreen did not work. Try again.');
    return true;
  }
  if (cmd === 'toggle' && await page(tab.id, 'toggle') === 'blocked') return withKey(tab.id, 'play');
  if (cmd !== 'toggle') return page(tab.id, cmd, args);
}

let ticking = false;
async function tick() {
  if (ticking || !phones) return;
  ticking = true;
  try { const t = await findTab(); send({ status: t && !t.discarded ? await page(t.id, 'status') : null }); }
  catch { send({ status: null }); }
  finally { ticking = false; }
}
