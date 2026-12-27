const $ = id => document.getElementById(id);
let ws, seq = 0, ext = null, status = null, tab = 'home', query = '', next = null, view = 0, toastTimer, bed = null, upFor = null, gone = 0;
const waiting = new Map(), holding = {};

const raw = m => ws?.readyState === 1 && (ws.send(JSON.stringify(m)), true);
function ask(cmd, args) {
  return new Promise((res, rej) => {
    const id = ++seq;
    waiting.set(id, { res, rej });
    if (!raw({ id, cmd, args })) { waiting.delete(id); rej(new Error('Not connected to the PC')); }
  });
}
const act = (cmd, args) => { navigator.vibrate?.(8); return ask(cmd, args).catch(e => toast(e.message)); };
function toast(text) {
  $('toast').textContent = text; $('toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}
function note(text) { $('note').textContent = text || ''; $('note').hidden = !text; }

function connect() {
  if (gone || ws && ws.readyState <= 1) return;
  const s = ws = new WebSocket(new URL('ws', location.href).href.replace(/^http/, 'ws'));
  s.binaryType = 'arraybuffer';
  s.onmessage = e => {
    if (typeof e.data !== 'string') return onFrame(e.data);
    const m = JSON.parse(e.data);
    if ('mayWatch' in m) { mayWatch = m.mayWatch; safe = m.safe; $('type').placeholder = safe ? 'Type on the PC' : 'Type on the PC (not encrypted)'; drawWatch(); }
    if (m.screenOff) { watching = false; localStorage.watch = ''; drawWatch(); toast(m.screenOff === 'idle' ? 'The live screen stopped after 30 minutes without a touch.' : 'The live screen was stopped on the PC.'); }
    if (m.screenStopped && streaming) { streaming = false; setTimeout(drawWatch, 2000); }
    if ('ext' in m) {
      const was = ext; ext = m.ext;
      if (!ext) { if (was) toast('The browser was closed on the PC'); status = null; draw(); if (tab !== 'mouse' && !$('list').children.length) note('Open the browser on the PC to start.'); }
      else if (!was && tab !== 'mouse' && !$('list').children.length) load();
    }
    if ('sleep' in m) { bed = m.sleep && { ...m.sleep, at: Date.now() + m.sleep.left }; drawBed(); }
    if ('status' in m) { status = m.status; draw(); }
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.rej(new Error(m.error)) : w.res(m.result); }
  };
  s.onclose = e => {
    if (ws !== s) return;
    if (e.code === 4001 || e.code === 4002) gone = e.code;
    waiting.forEach(w => w.rej(new Error('Lost the PC. Reconnecting…'))); waiting.clear();
    ext = null; status = null; draw(); drawWatch();
    if (!$('list').children.length) note('Looking for your PC…');
    if (!gone) return setTimeout(connect, 1500);
    go('home'); const why = gone === 4001 ? 'This phone was removed on the PC. To use it again, scan a new code at localhost:8787/pair.' : 'The PC now only accepts Tailscale. Scan the Tailscale code at localhost:8787/pair.';
    setTimeout(() => { $('list').replaceChildren(); note(why); }, 50);
  };
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && connect());

const clock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
const fill = el => el.style.setProperty('--fill', (el.max > 0 ? el.value / el.max * 100 : 0) + '%');
const icon = (el, name) => el.querySelector('use').setAttribute('href', '#i-' + name);
const picture = (el, id, big) => {
  if (el.dataset.id === id) return;
  el.dataset.id = id;
  const smaller = () => { el.onerror = el.onload = null; el.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`; };
  el.onerror = smaller;
  el.onload = () => { if (el.naturalWidth <= 120) smaller(); }; // YouTube's grey "missing" picture
  el.src = `https://i.ytimg.com/vi/${id}/${big ? 'hq720' : 'mqdefault'}.jpg`;
};
function draw() {
  const s = status?.videoId ? status : null;
  $('mini').hidden = !s || tab === 'mouse';
  document.querySelectorAll('.card').forEach(i => i.classList.toggle('on', i.dataset.id === s?.videoId));
  if (!s) return closePlayer();
  $('title').textContent = $('miniTitle').textContent = s.title;
  $('channel').textContent = $('miniChannel').textContent = s.channel;
  picture($('art'), s.videoId, true); picture($('miniArt'), s.videoId);
  for (const id of ['play', 'miniPlay']) icon($(id), s.paused ? 'play' : 'pause');
  icon($('mute'), s.muted ? 'muted' : 'vol');
  if (tab === 'upnext' && upFor && upFor !== s.videoId) { upFor = s.videoId; load(); }
  $('rate').textContent = (s.rate || 1) + '×'; $('speed').classList.toggle('on', (s.rate || 1) !== 1);
  $('cc').classList.toggle('on', s.captions); $('full').classList.toggle('on', s.fullscreen);
  $('miniBar').style.width = (s.duration ? s.time / s.duration * 100 : 0) + '%';
  if (!holding.seek) { $('seek').max = Math.floor(s.duration || 1); $('seek').value = s.time; $('time').textContent = clock(s.time); fill($('seek')); }
  $('length').textContent = s.live ? 'LIVE' : clock(s.duration);
  if (!holding.volume) { $('volume').value = s.muted ? 0 : s.volume; fill($('volume')); }
}

// The player opens over everything. It gets a history entry so the phone's back gesture closes it.
const isOpen = () => $('player').classList.contains('open');
function openPlayer() {
  if (isOpen()) return;
  $('player').classList.add('open'); $('player').inert = false;
  history.pushState({ player: 1 }, '');
}
function closePlayer(viaBack) {
  if (!isOpen()) return;
  $('player').classList.remove('open'); $('player').inert = true; $('player').style.transform = '';
  if (viaBack !== true) history.back();
}
addEventListener('popstate', () => closePlayer(true));
$('open').onclick = openPlayer;
$('close').onclick = closePlayer;
let pull = null;
$('grab').onpointerdown = e => { if (!e.target.closest('button')) { pull = e.clientY; $('grab').setPointerCapture(e.pointerId); $('player').style.transition = 'none'; } };
$('grab').onpointermove = e => { if (pull !== null) $('player').style.transform = `translateY(${Math.max(0, e.clientY - pull)}px)`; };
$('grab').onpointerup = $('grab').onpointercancel = e => {
  if (pull === null) return;
  const far = e.type === 'pointerup' && e.clientY - pull > 90;
  pull = null; $('player').style.transition = ''; $('player').style.transform = '';
  if (far) closePlayer();
};

function card(v) {
  const el = (t, props, ...kids) => { const n = Object.assign(document.createElement(t), props); n.append(...kids); return n; };
  const thumb = el('span', { className: 'thumb' });
  const img = el('img', { loading: 'lazy', alt: '' }); picture(img, v.videoId, true); thumb.append(img);
  if (v.length) thumb.append(el('span', { textContent: v.length }));
  const b = el('button', { className: 'card' }, thumb, el('b', { textContent: v.title }), el('small', { textContent: v.channel || v.info }));
  b.dataset.id = v.videoId;
  b.onclick = async () => {
    if (b.classList.contains('busy')) return;
    b.classList.add('busy'); navigator.vibrate?.(8);
    try { await ask('play', { videoId: v.videoId }); if (status?.videoId) openPlayer(); } catch (e) { toast(e.message); }
    b.classList.remove('busy');
  };
  return b;
}
async function load(more) {
  const mine = more ? view : ++view, kind = tab;
  if (kind === 'upnext') upFor = status?.videoId;
  if (!more) { $('list').replaceChildren(); next = null; note('Loading…'); $('scroll').scrollTop = 0; }
  try {
    const r = await ask(more ? 'more' : 'list', more ? { kind, next } : { kind, q: query });
    if (mine !== view) return;
    $('more')?.remove(); next = r.next;
    const have = new Set([...document.querySelectorAll('.card')].map(i => i.dataset.id));
    $('list').append(...r.items.filter(v => !have.has(v.videoId)).map(card));
    if (next && r.items.length) {
      const b = Object.assign(document.createElement('button'), { id: 'more', textContent: 'Show more' });
      b.onclick = () => { b.textContent = 'Loading…'; b.disabled = true; load(true); };
      $('list').append(b);
    }
    note($('list').children.length ? '' : kind === 'search' ? 'No videos found. Try other words.' : r.loggedIn ? 'Nothing here yet.' : 'Sign in to YouTube in the browser on the PC to see this list. Search works without it.');
    draw();
  } catch (e) {
    if (mine !== view) return;
    if (more) { toast(e.message); if ($('more')) { $('more').textContent = 'Show more'; $('more').disabled = false; } } else note(e.message);
  }
}
function go(name) {
  tab = name;
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const mouse = name === 'mouse';
  $('mini').hidden = mouse || !status?.videoId;
  $('mouse').hidden = !mouse; drawWatch(); $('scroll').hidden = $('top').hidden = mouse;
  if (name !== 'search') { $('q').value = ''; $('clear').hidden = true; }
  if (mouse) { view++; $('list').replaceChildren(); note(''); } else load();
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => go(b.dataset.tab));
$('q').oninput = () => { $('clear').hidden = !$('q').value; };
$('clear').onclick = () => { $('q').value = ''; $('clear').hidden = true; $('q').focus(); };
$('search').onsubmit = e => { e.preventDefault(); query = $('q').value.trim(); if (query) { $('q').blur(); go('search'); } };

// Keyboard: compare the box with what the PC already has and send only the difference.
// That copes with autocorrect, swiping and voice typing, which replace whole words.
let typed = [];
const press = key => raw({ op: 'key', key }) || toast('Not connected to the PC');
function sync() {
  const now = Array.from($('type').value);
  let same = 0; while (same < now.length && now[same] === typed[same]) same++;
  if (raw({ op: 'type', back: typed.length - same, text: now.slice(same).join('') })) typed = now;
  else toast('Not connected to the PC');
}
const fresh = () => { typed = []; $('type').value = ''; };
$('type').oninput = sync;
$('type').onkeydown = e => {
  if (e.key === 'Enter') { e.preventDefault(); press('Enter'); fresh(); }
  else if (e.key === 'Backspace' && !$('type').value) press('Backspace');
};
$('type').onfocus = () => document.body.classList.add('typing');
$('type').onblur = () => { document.body.classList.remove('typing'); fresh(); };
const tapKey = key => {
  if (key === 'Backspace' && $('type').value) { $('type').value = Array.from($('type').value).slice(0, -1).join(''); return sync(); }
  press(key); fresh();
};
const REPEATS = new Set(['Backspace', 'Left', 'Up', 'Down', 'Right']);
document.querySelectorAll('[data-key]').forEach(b => {
  const key = b.dataset.key; let timer, repeated = false;
  const stop = () => { clearTimeout(timer); clearInterval(timer); timer = null; };
  b.onpointerdown = e => {
    e.preventDefault(); // keeps the phone's keyboard open
    stop(); repeated = false;
    if (REPEATS.has(key)) timer = setTimeout(() => { repeated = true; tapKey(key); timer = setInterval(() => ws?.readyState === 1 ? tapKey(key) : stop(), 50); }, 400);
  };
  b.onpointerup = b.onpointercancel = b.onpointerleave = stop;
  b.onclick = () => { if (repeated) { repeated = false; return; } navigator.vibrate?.(8); tapKey(key); };
});
$('moreKeys').onpointerdown = e => e.preventDefault();
const showMore = on => { $('extraKeys').hidden = !on; $('moreKeys').setAttribute('aria-expanded', on); };
$('moreKeys').onclick = () => { showMore($('extraKeys').hidden); localStorage.keys = $('extraKeys').hidden ? '' : '1'; };
showMore(!!localStorage.keys);
$('right').onpointerdown = e => e.preventDefault();
$('right').onclick = () => { navigator.vibrate?.(8); raw({ op: 'click', right: true }) || toast('Not connected to the PC'); };
$('mouse').oncontextmenu = e => e.target !== $('type') && e.preventDefault(); // no phone menu while holding

document.querySelectorAll('[data-cmd]').forEach(b => b.onclick = () => act(b.dataset.cmd));
// Speed: one button steps through the useful speeds.
const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
$('speed').onclick = () => act('speed', { to: SPEEDS[(SPEEDS.indexOf(status?.rate || 1) + 1) % SPEEDS.length] });

// Sleep timer. The PC runs it; this only shows and sets it.
const THEN = { pause: 'The sound fades out over the last minute, then the video pauses.', screen: 'Pauses, then turns the PC screen off. The Mouse tab wakes it.', pc: 'Pauses, then puts the PC to sleep. The remote can’t wake it, so you’d have to get up.' };
let then = localStorage.then in THEN ? localStorage.then : 'pause';
function drawBed() {
  $('sleep').classList.toggle('on', !!bed); $('bedOff').hidden = !bed;
  $('sleepLeft').textContent = !bed ? '' : bed.end ? 'At end' : clock(Math.max(0, bed.at - Date.now()) / 1000);
  document.querySelectorAll('[data-then]').forEach(b => b.setAttribute('aria-pressed', b.dataset.then === then));
  $('bedNote').textContent = THEN[then];
}
setInterval(() => bed && !bed.end && drawBed(), 1000);
$('sleep').onclick = () => { if (bed) then = bed.then; drawBed(); $('bed').showModal(); };
$('bedClose').onclick = () => $('bed').close();
$('bed').onclick = e => e.target === $('bed') && $('bed').close();
$('bedOff').onclick = () => { act('sleep', { off: true }); $('bed').close(); };
const setBed = args => act('sleep', { ...args, then });
document.querySelectorAll('[data-min]').forEach(b => b.onclick = () => { setBed(b.dataset.min === 'end' ? { end: true } : { minutes: Number(b.dataset.min) }); $('bed').close(); });
document.querySelectorAll('[data-then]').forEach(b => b.onclick = () => {
  then = localStorage.then = b.dataset.then; drawBed();
  if (bed) setBed(bed.end ? { end: true } : { minutes: Math.max(1, Math.round((bed.at - Date.now()) / 60000)) });
});

document.querySelectorAll('[data-skip]').forEach(b => b.onclick = () => act('skip', { by: Number(b.dataset.skip) }));
// While a slider is held, updates from the PC must not move it.
function slider(id, live, done) {
  const el = $(id); let last = 0, timer;
  el.oninput = () => { holding[id] = true; fill(el); live(Number(el.value), Date.now() - last > 120 && (last = Date.now())); };
  el.onchange = () => { done(Number(el.value)); clearTimeout(timer); timer = setTimeout(() => holding[id] = false, 1200); };
}
slider('seek', v => $('time').textContent = clock(v), v => act('seek', { to: v }));
slider('volume', (v, due) => due && ask('volume', { to: v }).catch(() => {}), v => act('volume', { to: v }));

// Live screen. `lens` is the part being looked at, as fractions of the PC's screen; x, y, w (height uses the same scale).
const pic = $('pic'), ink = pic.getContext('2d');
let mayWatch = false, safe = false, watching = localStorage.watch === '1', streaming = false, lens = { x: 0, y: 0, w: 1, h: 1 };
// Slid down, the picture's frame is taller than the PC's screen by `tallness`, so it shows the full height and part of the width.
let tall = Number(localStorage.tall) || 0, tallness = 1, aim = 0.5; // aim: the middle of what a taller picture shows. It moves only with the mouse or a finger on the picture.
let whole = null, part = null, pointer = null, lastPad = 0, frameNo = 0, shown = 0, asked = 0, askTimer;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function look(x, y, w) {
  w = clamp(w, 0.15 / tallness, 1 / tallness); const h = Math.min(1, w * tallness);
  lens = { x: clamp(x, 0, 1 - w), y: clamp(y, 0, 1 - h), w, h };
  paint(); clearTimeout(askTimer);
  const go = () => { asked = Date.now(); askScreen(); };
  Date.now() - asked > 120 ? go() : askTimer = setTimeout(go, 120);
}
// The PC sends pieces shaped like its own screen, so ask for the one around what the frame shows.
function askScreen() {
  const { x, y, w, h } = lens;
  if (streaming) raw({ op: 'screen', x: clamp(x - (h - w) / 2, 0, 1 - h), y, w: h, px: Math.min(1600, Math.round(pic.width * h / w)) });
}
function paint() {
  const W = pic.width, H = pic.height, v = lens;
  ink.clearRect(0, 0, W, H);
  for (const f of [whole, part]) if (f) ink.drawImage(f.img, (f.x - v.x) / v.w * W, (f.y - v.y) / v.h * H, f.w / v.w * W, f.w / v.h * H);
  if (!pointer) return;
  // The pointer is drawn here, so it moves without waiting for a new picture. Its real size, but never under 9 px tall.
  const css = pic.clientWidth || 1, u = Math.max(9, 19 * css / (v.w * (pointer.W || 1680))) / 18.5 * W / css;
  ink.setTransform(u, 0, 0, u, (pointer.x - v.x) / v.w * W, (pointer.y - v.y) / v.h * H);
  ink.beginPath(); for (const [x, y] of [[0, 0], [0, 16], [4, 12.5], [6.6, 18.5], [9.2, 17.4], [6.7, 11.6], [12, 11.4]]) ink.lineTo(x, y); ink.closePath();
  ink.fillStyle = '#fff'; ink.strokeStyle = '#000'; ink.lineWidth = 1.6; ink.lineJoin = 'round'; ink.stroke(); ink.fill(); ink.setTransform(1, 0, 0, 1, 0, 0);
}
async function onFrame(data) {
  if (!streaming) return;
  const n = new DataView(data).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n)));
  if (h.blocked) { whole = part = pointer = null; paint(); $('viewNote').textContent = 'Windows is hiding the screen. It’s locked, or asking for permission.'; $('viewNote').hidden = false; return; }
  pointer = { x: h.cx, y: h.cy, W: h.W || pointer?.W };
  // Zoomed in, keep the pointer in sight while the trackpad is moving it.
  if (lens.w < 1 && Date.now() - lastPad < 1000) {
    const to = (p, from, size) => { const m = size * 0.15; return clamp(p < from + m ? p - m : p > from + size - m ? p - size + m : from, 0, 1 - size); };
    const x = to(pointer.x, lens.x, lens.w), y = to(pointer.y, lens.y, lens.h);
    if (x !== lens.x || y !== lens.y) { look(x, y, lens.w); aim = lens.x + lens.w / 2; }
  }
  if (data.byteLength <= 4 + n) return paint();
  const no = ++frameNo;
  try {
    const img = await createImageBitmap(new Blob([new Uint8Array(data, 4 + n)], { type: 'image/jpeg' }));
    if (streaming && no > shown) {
      shown = no; $('viewNote').hidden = true;
      const ar = h.W / h.H; if (pic.dataset.ar !== String(ar)) { pic.dataset.ar = ar; pic.style.setProperty('--ar', ar); if (isBig()) layBig(); fit(); }
      const f = { img, x: h.x, y: h.y, w: h.w };
      if (h.w > 0.999) { whole?.img.close(); part?.img.close(); whole = f; part = null; } else { part?.img.close(); part = f; }
      paint();
    } else img.close();
  } catch {}
  if (streaming) raw({ op: 'screen', next: true });
}
function fit() {
  const ar = Number(pic.dataset.ar) || 1.6, box = $('view');
  if (!box.clientWidth) return;
  box.style.setProperty('--tall', tall + 'px'); box.classList.toggle('tall', tall > 0);
  if (tall && !isBig()) { pic.style.setProperty('--pw', Math.min(box.clientWidth, box.clientHeight * ar) + 'px'); pic.style.setProperty('--ph', box.clientHeight + 'px'); }
  const cw = pic.clientWidth, k = isBig() || !tall ? 1 : Math.max(1, ar * pic.clientHeight / cw);
  const w = Math.min(1600, Math.round(cw * devicePixelRatio)), h = Math.round(w / ar * k);
  if (!w || !h || (pic.width === w && pic.height === h)) return;
  const all = lens.w > 1 / tallness - 0.001, mid = all ? aim : lens.x + lens.w / 2, midY = lens.y + lens.h / 2;
  tallness = k; pic.width = w; pic.height = h;
  const to = all ? 1 / k : Math.min(lens.w, 1 / k); look(mid - to / 2, midY - to * k / 2, to);
}
// Runs only while it is switched on, on the Mouse screen, with the phone page in front.
function drawWatch() {
  const want = watching && mayWatch && tab === 'mouse' && document.visibilityState === 'visible' && ws?.readyState === 1;
  $('watch').setAttribute('aria-pressed', watching && mayWatch); $('view').hidden = $('slide').hidden = !(watching && mayWatch);
  document.body.classList.toggle('watching', watching && mayWatch);
  if (!(watching && mayWatch)) setBig(false);
  if (want === streaming) return;
  streaming = want;
  if (want) { shown = frameNo; $('viewNote').textContent = 'Connecting to the screen…'; $('viewNote').hidden = false; pic.width = 0; fit(); clearTimeout(askTimer); askScreen(); }
  else { raw({ op: 'screen', on: false }); whole = part = pointer = null; paint(); }
}
$('watch').onpointerdown = e => e.preventDefault();
$('watch').onclick = () => {
  if (safe && !mayWatch) return toast('Viewing is turned off on the PC. Allow it at localhost:8787/pair.');
  if (!mayWatch) return toast('The live screen only works over Tailscale. On the PC, open localhost:8787/pair and scan the Tailscale code.');
  watching = !watching; localStorage.watch = watching ? '1' : ''; drawWatch();
};
document.addEventListener('visibilitychange', drawWatch); addEventListener('resize', () => { if (isBig()) layBig(); if (streaming) fit(); });

// The bar under the picture: slide it down and everything below moves down, leaving room for a taller picture. A tap goes all the way.
// If there is less room later, such as with the phone's keyboard open, the picture gives way first.
const bar = $('slide'); let slid = null, barTap = false;
new ResizeObserver(() => { if (streaming) fit(); }).observe($('view'));
const least = () => Math.min($('view').clientWidth / (Number(pic.dataset.ar) || 1.6), innerHeight * 0.38);
const roomiest = () => $('view').offsetHeight + $('surface').offsetHeight - 120;
function setTall(h, done) {
  const top = roomiest(); if (!tall) aim = 0.5;
  tall = h < least() + (done ? 24 : 1) || top <= least() ? 0 : Math.round(Math.min(h, top));
  if (done) localStorage.tall = tall || ''; fit();
}
bar.onpointerdown = e => { e.preventDefault(); bar.setPointerCapture(e.pointerId); bar.classList.add('down'); slid = { y: e.clientY, h: $('view').offsetHeight, far: 0 }; };
bar.onpointermove = e => { if (!slid) return; const d = e.clientY - slid.y; slid.far = Math.max(slid.far, Math.abs(d)); if (slid.far > 6) setTall(slid.h + d); };
bar.onpointerup = bar.onpointercancel = e => {
  if (!slid) return; const s = slid; slid = null; bar.classList.remove('down');
  if (s.far > 6) setTall(s.h + e.clientY - s.y, true); else barTap = e.type === 'pointerup';
};
bar.onclick = () => { if (barTap) { barTap = false; setTall(tall ? 0 : 9999, true); } };
bar.onkeydown = e => { const d = { ArrowDown: 40, ArrowUp: -40 }[e.key]; if (d) { e.preventDefault(); setTall($('view').offsetHeight + d, true); } };

// Larger: the picture fills the phone, turned sideways when the phone is upright. The back gesture closes it too.
const isBig = () => $('view').classList.contains('big');
function layBig() {
  const w = innerWidth, h = innerHeight, turned = h > w, ar = Number(pic.dataset.ar) || 1.6;
  $('view').classList.toggle('turned', turned);
  pic.style.setProperty('--long', Math.floor(turned ? Math.min(h, w * ar) : Math.min(w, h * ar)) + 'px');
}
function setBig(on, viaBack) {
  if (on === isBig()) return;
  $('view').classList.toggle('big', on); $('view').classList.remove('turned');
  if (on) { $('type').blur(); layBig(); history.pushState({ big: 1 }, ''); } else if (!viaBack) history.back();
  fit(); paint();
}
addEventListener('popstate', () => setBig(false, true));

// On the picture: tap to make it larger or smaller, pinch to zoom, slide to look around. It never moves the PC's mouse.
const spots = new Map(); let far = 0, crowd = 0, since = 0, tapped = false;
const place = (x, y) => { const r = pic.getBoundingClientRect(); if ($('view').classList.contains('turned')) return [(y - r.top) / r.height, (r.right - x) / r.width]; return [(x - r.left) / r.width, (y - r.top) / r.height]; };
const centre = () => { const a = [...spots.values()], m = i => a.reduce((s, p) => s + p[i], 0) / a.length; return [m(0), m(1), a.length > 1 ? Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]) : 0]; };
pic.onpointerdown = e => { e.preventDefault(); pic.setPointerCapture(e.pointerId); if (!spots.size) { far = crowd = 0; since = Date.now(); } spots.set(e.pointerId, place(e.clientX, e.clientY)); crowd = Math.max(crowd, spots.size); };
pic.onpointermove = e => {
  if (!spots.has(e.pointerId)) return;
  const [ax, ay, ad] = centre(), old = spots.get(e.pointerId), now = place(e.clientX, e.clientY);
  spots.set(e.pointerId, now); far += Math.hypot(now[0] - old[0], now[1] - old[1]);
  if (far < 0.03 && crowd < 2) return;
  const [bx, by, bd] = centre(), w = clamp(lens.w * (ad && bd ? ad / bd : 1), 0.15 / tallness, 1 / tallness);
  look(lens.x + ax * lens.w - bx * w, lens.y + ay * lens.h - by * w * tallness, w); aim = lens.x + lens.w / 2;
};
pic.onpointerup = pic.onpointercancel = e => {
  if (!spots.delete(e.pointerId) || spots.size) return;
  tapped = e.type === 'pointerup' && far < 0.03 && crowd < 2 && Date.now() - since < 500;
};
// Acting on the click, not the finger lifting, keeps the tap from also pressing the button that appears underneath.
pic.onclick = () => { if (tapped) { tapped = false; navigator.vibrate?.(8); setBig(!isBig()); } };

// Trackpad
const fingers = new Map(), pad = $('surface');
// The hint goes once the trackpad has been used a few times.
let uses = Number(localStorage.pad) || 0;
document.body.classList.toggle('knows', uses > 20);
let dx = 0, dy = 0, sy = 0, travelled = 0, started = 0, most = 0, queued = false, holdTimer, dragging = false;
function flush() {
  queued = false;
  const speed = Math.min(3.5, 1.4 + Math.hypot(dx, dy) / 12);
  const x = Math.round(dx * speed), y = Math.round(dy * speed), d = Math.round(sy * 4);
  if (x || y) { lastPad = Date.now(); raw({ op: 'move', x, y }); dx = dy = 0; }
  if (d) { raw({ op: 'scroll', d }); sy = 0; }
}
pad.onpointerdown = e => {
  pad.setPointerCapture(e.pointerId); pad.classList.add('down');
  if (!fingers.size) { 
    travelled = 0; most = 0; started = Date.now(); dx = dy = sy = 0;
    // Held still for a moment: press the PC's button until the finger lifts, to select text or drag things.
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      if (travelled > 8 || most > 1 || !fingers.size) return;
      dx = dy = 0; dragging = raw({ op: 'down' }) || false;
      pad.classList.toggle('drag', dragging); if (dragging) navigator.vibrate?.(25);
    }, 350);
  }
  fingers.set(e.pointerId, [e.clientX, e.clientY]); most = Math.max(most, fingers.size);
};
pad.onpointermove = e => {
  const f = fingers.get(e.pointerId); if (!f) return;
  const x = e.clientX - f[0], y = e.clientY - f[1];
  f[0] = e.clientX; f[1] = e.clientY; travelled += Math.hypot(x, y);
  if (dragging) { dx += x; dy += y; } // a second finger can take over when the first runs out of room
  else if (most > 1) sy += y / fingers.size; else { dx += x; dy += y; }
  if (!queued) { queued = true; requestAnimationFrame(flush); }
};
const lift = e => {
  if (!fingers.delete(e.pointerId) || fingers.size) return;
  if (uses <= 20) { localStorage.pad = ++uses; document.body.classList.toggle('knows', uses > 20); }
  clearTimeout(holdTimer); pad.classList.remove('down');
  if (dragging) { flush(); raw({ op: 'up' }); dragging = false; pad.classList.remove('drag'); return; }
  if (e.type === 'pointerup' && travelled < 10 && Date.now() - started < 350) { navigator.vibrate?.(8); raw({ op: 'click', right: most > 1 }); }
};
pad.onpointerup = pad.onpointercancel = lift;
// Otherwise the browser treats a fast slide as a flick and swallows the next tap while it coasts.
for (const el of [pad, pic, bar]) el.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

note('Looking for your PC…');
document.querySelector('[data-tab=home]').setAttribute('aria-current', 'page');
draw(); drawBed(); connect();
