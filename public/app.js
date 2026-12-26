const $ = id => document.getElementById(id);
let ws, seq = 0, ext = null, status = null, tab = 'home', query = '', next = null, view = 0, toastTimer, bed = null, upFor = null;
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
      if (!ext) { if (was) toast('Brave was closed on the PC'); status = null; draw(); if (tab !== 'mouse' && !$('list').children.length) note('Open Brave on the PC to start.'); }
      else if (!was && tab !== 'mouse' && !$('list').children.length) load();
    }
    if ('sleep' in m) { bed = m.sleep && { ...m.sleep, at: Date.now() + m.sleep.left }; drawBed(); }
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
  const mouse = name === 'mouse';
  $('mini').hidden = mouse || !status?.videoId;
  $('mouse').hidden = !mouse; $('scroll').hidden = $('top').hidden = mouse;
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
  if (x || y) { raw({ op: 'move', x, y }); dx = dy = 0; }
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

note('Looking for your PC…');
document.querySelector('[data-tab=home]').setAttribute('aria-current', 'page');
draw(); drawBed(); connect();
