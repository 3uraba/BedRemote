const $ = id => document.getElementById(id);
let ws, seq = 0, ext = null, status = null, tab = 'home', query = '', next = null, view = 0, toastTimer;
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
  if (ws && ws.readyState <= 1) return;
  const s = ws = new WebSocket(new URL('ws', location.href).href.replace(/^http/, 'ws'));
  s.onmessage = e => {
    const m = JSON.parse(e.data);
    if ('ext' in m) {
      const was = ext; ext = m.ext;
      if (!ext) { status = null; draw(); if (tab !== 'pad' && !$('list').children.length) note('Open Brave on the PC to start.'); }
      else if (!was && tab !== 'pad' && !$('list').children.length) load();
    }
    if ('status' in m) { status = m.status; draw(); }
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.rej(new Error(m.error)) : w.res(m.result); }
  };
  s.onclose = () => {
    if (ws !== s) return;
    waiting.forEach(w => w.rej(new Error('Lost the PC. Reconnecting…'))); waiting.clear();
    ext = null; status = null; draw();
    if (!$('list').children.length) note('Looking for your PC…');
    setTimeout(connect, 1500);
  };
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && connect());

const clock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`; };
const fill = el => el.style.setProperty('--fill', (el.max > 0 ? el.value / el.max * 100 : 0) + '%');
const icon = (el, name) => el.querySelector('use').setAttribute('href', '#i-' + name);
function draw() {
  const s = status?.videoId ? status : null;
  $('dock').classList.toggle('idle', !s);
  $('title').textContent = s ? s.title : ext === null ? 'Connecting…' : ext ? 'Nothing playing' : 'Brave is not connected';
  $('channel').textContent = s?.channel || (ext ? 'Pick a video above' : '');
  icon($('play'), s && !s.paused ? 'pause' : 'play');
  icon($('mute'), s?.muted ? 'muted' : 'vol');
  $('cc').classList.toggle('on', !!s?.captions);
  $('full').classList.toggle('on', !!s?.fullscreen);
  if (!holding.seek) { $('seek').max = Math.floor(s?.duration || 1); $('seek').value = s?.time || 0; $('time').textContent = clock(s?.time || 0); fill($('seek')); }
  $('length').textContent = s?.live ? 'LIVE' : clock(s?.duration || 0);
  if (!holding.volume) { $('volume').value = s ? s.muted ? 0 : s.volume : 100; fill($('volume')); }
  document.querySelectorAll('.item').forEach(i => i.classList.toggle('on', i.dataset.id === s?.videoId));
}

function row(v) {
  const el = (t, props, ...kids) => { const n = Object.assign(document.createElement(t), props); n.append(...kids); return n; };
  const thumb = el('span', { className: 'thumb' }, el('img', { src: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`, loading: 'lazy', alt: '' }));
  if (v.length) thumb.append(el('span', { textContent: v.length }));
  const b = el('button', { className: 'item' }, thumb, el('span', {}, el('b', { textContent: v.title }), el('small', { textContent: v.channel }), el('small', { textContent: v.info })));
  b.dataset.id = v.videoId;
  b.onclick = async () => { b.classList.add('busy'); await act('play', { videoId: v.videoId }); b.classList.remove('busy'); };
  return b;
}
async function load(more) {
  const mine = more ? view : ++view, kind = tab;
  if (!more) { $('list').replaceChildren(); next = null; note('Loading…'); $('note').parentNode.scrollTop = 0; }
  try {
    const r = await ask(more ? 'more' : 'list', more ? { kind, next } : { kind, q: query });
    if (mine !== view) return;
    $('more')?.remove(); next = r.next;
    const have = new Set([...document.querySelectorAll('.item')].map(i => i.dataset.id));
    $('list').append(...r.items.filter(v => !have.has(v.videoId)).map(row));
    if (next && r.items.length) {
      const b = Object.assign(document.createElement('button'), { id: 'more', textContent: 'Show more' });
      b.onclick = () => { b.textContent = 'Loading…'; b.disabled = true; load(true); };
      $('list').append(b);
    }
    note($('list').children.length ? '' : kind === 'search' ? 'No videos found. Try other words.' : r.loggedIn ? 'Nothing here yet.' : 'Sign in to YouTube in Brave on the PC to see this list. Search works without it.');
    draw();
  } catch (e) {
    if (mine !== view) return;
    if (more) { toast(e.message); if ($('more')) { $('more').textContent = 'Show more'; $('more').disabled = false; } } else note(e.message);
  }
}
function go(name) {
  tab = name;
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('pad').hidden = name !== 'pad'; $('list').hidden = name === 'pad';
  if (name === 'pad') { view++; $('list').replaceChildren(); note(''); } else load();
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => go(b.dataset.tab));
$('search').onsubmit = e => { e.preventDefault(); query = $('q').value.trim(); if (query) { $('q').blur(); go('search'); } };

document.querySelectorAll('[data-cmd]').forEach(b => b.onclick = () => act(b.dataset.cmd));
document.querySelectorAll('[data-skip]').forEach(b => b.onclick = () => act('skip', { by: Number(b.dataset.skip) }));
// While a slider is held, updates from the PC must not move it.
function slider(id, live, done) {
  const el = $(id); let last = 0, timer;
  el.oninput = () => { holding[id] = true; fill(el); live(Number(el.value), Date.now() - last > 120 && (last = Date.now())); };
  el.onchange = () => { done(Number(el.value)); clearTimeout(timer); timer = setTimeout(() => holding[id] = false, 1200); };
}
slider('seek', v => $('time').textContent = clock(v), v => act('seek', { to: v }));
slider('volume', (v, due) => due && ask('volume', { to: v }).catch(() => {}), v => act('volume', { to: v }));

// Trackpad
const fingers = new Map(), pad = $('surface');
let dx = 0, dy = 0, sy = 0, travelled = 0, started = 0, most = 0, queued = false;
function flush() {
  queued = false;
  const speed = Math.min(3.5, 1.4 + Math.hypot(dx, dy) / 12);
  const x = Math.round(dx * speed), y = Math.round(dy * speed), d = Math.round(sy * 4);
  if (x || y) { raw({ op: 'move', x, y }); dx = dy = 0; }
  if (d) { raw({ op: 'scroll', d }); sy = 0; }
}
pad.onpointerdown = e => {
  pad.setPointerCapture(e.pointerId); pad.classList.add('down');
  if (!fingers.size) { travelled = 0; most = 0; started = Date.now(); dx = dy = sy = 0; }
  fingers.set(e.pointerId, [e.clientX, e.clientY]); most = Math.max(most, fingers.size);
};
pad.onpointermove = e => {
  const f = fingers.get(e.pointerId); if (!f) return;
  const x = e.clientX - f[0], y = e.clientY - f[1];
  f[0] = e.clientX; f[1] = e.clientY; travelled += Math.hypot(x, y);
  if (most > 1) sy += y / fingers.size; else { dx += x; dy += y; }
  if (!queued) { queued = true; requestAnimationFrame(flush); }
};
const lift = e => {
  if (!fingers.delete(e.pointerId) || fingers.size) return;
  pad.classList.remove('down');
  if (e.type === 'pointerup' && travelled < 10 && Date.now() - started < 350) { navigator.vibrate?.(8); raw({ op: 'click', right: most > 1 }); }
};
pad.onpointerup = pad.onpointercancel = lift;

note('Looking for your PC…');
document.querySelector('[data-tab=home]').setAttribute('aria-current', 'page');
draw(); connect();
