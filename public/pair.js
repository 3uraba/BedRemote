const $ = id => document.getElementById(id);
const post = (action, body = {}) => fetch('/admin/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? m + ' minutes ago' : m < 2880 ? Math.round(m / 60) + ' hours ago' : Math.round(m / 1440) + ' days ago'; };
let phones = null;
function draw(s) {
  if (phones !== null && s.devices.length > phones) return location.reload(); // that code is used up
  phones = s.devices.length;
  $('ext').textContent = s.ext ? 'Browser extension connected' : 'Browser extension not connected yet';
  $('ext').className = s.ext ? 'ok' : 'no';
  $('screen').checked = s.screen; $('tailscaleOnly').checked = s.tailscaleOnly;
  const rows = s.devices.map(d => {
    const row = document.createElement('div'), name = document.createElement('span'), when = document.createElement('small'), b = document.createElement('button');
    row.className = 'row'; name.append(d.name, document.createElement('br'), when);
    when.textContent = d.online ? 'Connected now' : d.seen ? 'Last used ' + ago(d.seen) : 'Not used yet';
    b.textContent = 'Remove'; b.onclick = () => post('remove', { id: d.id }).then(draw);
    row.append(name, b); return row;
  });
  $('phones').replaceChildren(...rows.length ? rows : [Object.assign(document.createElement('p'), { className: 'dim', textContent: 'None yet.' })]);
}
for (const id of ['screen', 'tailscaleOnly']) $(id).onchange = () => post('set', { [id]: $(id).checked }).then(draw);
$('all').onclick = () => confirm('Remove every phone? Each one has to be paired again.') && post('remove', { all: true }).then(draw);
const poll = () => post('state').then(draw).catch(() => {});
poll(); setInterval(poll, 3000); setTimeout(() => location.reload(), 240000);
