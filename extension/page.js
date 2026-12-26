// Runs inside the YouTube page. Everything the remote can do to the page lives here.
(() => {
  if (window.__bedRemote?.version === 2) return;
  const player = () => document.getElementById('movie_player');
  const video = () => document.querySelector('#movie_player video');
  const onWatch = () => location.pathname === '/watch';
  const need = () => { if (!onWatch() || !player()?.getVideoData) throw new Error('Play a video first'); return player(); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const text = t => !t ? '' : typeof t === 'string' ? t : t.simpleText ?? t.content ?? t.runs?.map(r => r.text).join('') ?? '';
  const findKey = (o, key, depth = 0) => {
    if (!o || typeof o !== 'object' || depth > 14) return;
    if (o[key] !== undefined) return o[key];
    for (const v of Object.values(o)) { const f = findKey(v, key, depth + 1); if (f !== undefined) return f; }
  };
  const old = v => v.videoId && ({
    videoId: v.videoId, title: text(v.title),
    channel: text(v.ownerText || v.shortBylineText || v.longBylineText),
    info: [text(v.shortViewCountText || v.viewCountText), text(v.publishedTimeText)].filter(Boolean).join(' · '),
    length: text(v.lengthText) || (JSON.stringify(v.badges || '').includes('LIVE') ? 'LIVE' : ''),
  });
  const lockup = v => {
    if (!/VIDEO/.test(v.contentType || '') || !/^[\w-]{11}$/.test(v.contentId || '')) return;
    const meta = v.metadata?.lockupMetadataViewModel;
    const rows = (meta?.metadata?.contentMetadataViewModel?.metadataRows || [])
      .map(r => (r.metadataParts || []).map(p => text(p.text)).filter(Boolean)).filter(r => r.length);
    const badge = findKey(v.contentImage, 'thumbnailBadgeViewModel');
    return { videoId: v.contentId, title: text(meta?.title), channel: rows.length > 1 ? rows[0].join(' ') : '', info: rows.at(-1)?.join(' · ') || '', length: text(badge?.text) };
  };
  function parse(data) {
    const items = [], seen = new Set();
    let next = null;
    const walk = o => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) return o.forEach(walk);
      for (const [k, v] of Object.entries(o)) {
        if (/^(adSlot|reelShelf|promoted|topbar|header$)/i.test(k)) continue;
        const item = /^(video|compactVideo|gridVideo|playlistVideo)Renderer$/.test(k) ? old(v) : k === 'lockupViewModel' ? lockup(v) : null;
        if (item) { if (item.title && !seen.has(item.videoId)) { seen.add(item.videoId); items.push(item); } }
        else if (k === 'continuationItemRenderer') next = findKey(v, 'continuationCommand')?.token || next;
        else walk(v);
      }
    };
    walk(data.contents || data.onResponseReceivedEndpoints || data.onResponseReceivedActions || data.onResponseReceivedCommands || data);
    return { items, next };
  }
  function initialData(html) {
    const at = html.search(/ytInitialData["'\]]*\s*=\s*\{/);
    if (at < 0) throw new Error('YouTube sent an unexpected page');
    const start = html.indexOf('{', at);
    return JSON.parse(html.slice(start, html.indexOf(';</script>', start)));
  }

  const PATHS = { home: '/', history: '/feed/history' };
  async function auth() {
    const cookies = Object.fromEntries(document.cookie.split('; ').map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
    const sid = cookies.SAPISID || cookies['__Secure-3PAPISID'];
    if (!sid) return {};
    const now = Math.floor(Date.now() / 1000);
    const sum = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${now} ${sid} ${location.origin}`));
    const hex = [...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('');
    const h = { Authorization: `SAPISIDHASH ${now}_${hex}`, 'X-Origin': location.origin, 'X-Goog-AuthUser': String(ytcfg.get('SESSION_INDEX') ?? 0) };
    const pageId = ytcfg.get('DELEGATED_SESSION_ID');
    if (pageId) h['X-Goog-PageId'] = pageId;
    return h;
  }

  let armed = null;
  const actions = {
    play: async () => { player().unMute(); await video().play(); return true; },
    fullscreen: async () => {
      if (document.fullscreenElement) return true;
      document.querySelector('.ytp-fullscreen-button').click();
      for (let i = 0; i < 20 && !document.fullscreenElement; i++) await sleep(50);
      return !!document.fullscreenElement;
    },
  };
  // F24, pressed by the PC helper. Being a real key press, it unlocks fullscreen and sound.
  addEventListener('keydown', e => {
    if ((e.key !== 'F24' && e.code !== 'F24') || !e.isTrusted || !armed) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const a = armed; armed = null;
    actions[a.action]().then(a.done, () => a.done(false));
  }, true);
  let armedResult = Promise.resolve(false);

  window.__bedRemote = {
    version: 2, parse, initialData,
    async list({ kind, q }) {
      const url = kind === 'upnext' ? '/watch?v=' + need().getVideoData().video_id : kind === 'search' ? '/results?search_query=' + encodeURIComponent(q) : PATHS[kind];
      if (!url) throw new Error('Unknown list');
      const data = initialData(await (await fetch(url, { credentials: 'include' })).text());
      const loggedIn = !!window.ytcfg?.get('LOGGED_IN');
      const side = data.contents?.twoColumnWatchNextResults?.secondaryResults;
      return { ...parse(kind === 'upnext' ? side ?? {} : data), loggedIn };
    },
    async more({ kind, next }) {
      const r = await fetch(`/youtubei/v1/${{ search: 'search', upnext: 'next' }[kind] || 'browse'}?prettyPrint=false`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...await auth() },
        body: JSON.stringify({ context: ytcfg.get('INNERTUBE_CONTEXT'), continuation: next }),
      });
      if (!r.ok) throw new Error('Could not load more');
      return parse(await r.json());
    },
    status() {
      const p = player(), v = video();
      if (!onWatch() || !p?.getVideoData || !v) return { videoId: null };
      const d = p.getVideoData();
      return {
        videoId: d.video_id, title: d.title, channel: d.author, live: !!d.isLive,
        time: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : 0,
        paused: v.paused, volume: p.getVolume(), muted: p.isMuted(), fullscreen: !!document.fullscreenElement,
        rate: v.playbackRate, ad: p.classList.contains('ad-showing'),
        captions: document.querySelector('.ytp-subtitles-button')?.getAttribute('aria-pressed') === 'true',
      };
    },
    // Moves inside the open page, so fullscreen survives. False means "load it the slow way".
    async open({ videoId }) {
      const app = document.querySelector('ytd-app');
      if (!app) return false;
      if (onWatch() && player()?.getVideoData?.().video_id === videoId) { player().seekTo(0, true); player().playVideo(); return true; }
      const url = '/watch?v=' + videoId;
      app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint: {
        commandMetadata: { webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } }, watchEndpoint: { videoId } } } }));
      for (let i = 0; i < 30; i++) { if (location.search.includes(videoId)) return true; await sleep(100); }
      return false;
    },
    async toggle() {
      const p = need(), v = video();
      if (!v.paused) { p.pauseVideo(); return true; }
      p.playVideo();
      await sleep(400);
      return v.paused ? 'blocked' : true;
    },
    seek({ to }) { need().seekTo(Number(to), true); },
    skip({ by }) { need().seekTo(Math.max(0, video().currentTime + Number(by)), true); },
    next() { need().nextVideo(); },
    prev() { need(); if (video().currentTime > 5) player().seekTo(0, true); else history.back(); },
    volume({ to }) { const p = need(); p.unMute(); p.setVolume(Math.max(0, Math.min(100, Number(to)))); },
    // Sleep timer: changes the volume without unmuting.
    fade({ to }) { if (onWatch()) player()?.setVolume?.(Number(to)); return true; },
    pause() { if (onWatch()) player()?.pauseVideo?.(); return true; },
    speed({ to }) { need().setPlaybackRate(Math.max(0.25, Math.min(2, Number(to) || 1))); },
    mute() { const p = need(); p.isMuted() ? p.unMute() : p.mute(); },
    captions() {
      need();
      const b = document.querySelector('.ytp-subtitles-button');
      if (!b || b.disabled || b.style.display === 'none') throw new Error('This video has no captions');
      b.click();
    },
    // YouTube's cookie notice holds every video until someone answers it. That choice is the user's.
    notice: () => [...document.querySelectorAll('ytd-consent-bump-v2-lightbox')].some(e => e.offsetHeight > 0 || [...e.children].some(c => c.offsetHeight > 0)),
    exitFullscreen: () => document.exitFullscreen().then(() => true),
    arm({ action }) {
      armedResult = new Promise(done => { armed = { action, done }; setTimeout(() => { if (armed?.done === done) { armed = null; done(false); } }, 2500); });
      return true;
    },
    armed: () => armedResult,
  };
})();
