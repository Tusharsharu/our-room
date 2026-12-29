// Only the room addresses saved here may ask for anything. The first one comes with the download.
const origins = async () => (await chrome.storage.local.get('origins')).origins || [];
const web = (t) => /^https?:/.test(t.url || '');
const siteOf = (t) => { try { return new URL(t.url).origin; } catch { return ''; } };

async function apply(list) {
  await chrome.storage.local.set({ origins: list });
  await chrome.scripting.unregisterContentScripts().catch(() => {});
  if (!list.length) return;
  await chrome.scripting.registerContentScripts([{ id: 'bridge', matches: [...new Set(list.map((o) => { const u = new URL(o); return `${u.protocol}//${u.hostname}/*`; }))], js: ['bridge.js'], runAt: 'document_start' }]);
  for (const t of await chrome.tabs.query({})) if (list.includes(siteOf(t))) chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['bridge.js'] }).catch(() => {});
  tagAll();
}
chrome.runtime.onInstalled.addListener(async () => {
  const list = await origins();
  try { const { origin } = await (await fetch(chrome.runtime.getURL('site.json'))).json(); if (origin && !list.includes(origin)) list.push(origin); } catch {}
  apply(list);
});

// A quiet name tag on each tab. When you share one, the room can tell which tab it is. Only the room can read it.
const mark = (id, allow) => { try { navigator.mediaDevices.setCaptureHandleConfig({ handle: 'room-tab-' + id, permittedOrigins: allow }); } catch {} };
async function tag(t, list) { if (t && web(t) && !list.includes(siteOf(t))) await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', func: mark, args: [t.id, list] }).catch(() => {}); }
async function tagAll() { const l = await origins(); if (l.length) for (const t of await chrome.tabs.query({})) tag(t, l); }
chrome.tabs.onUpdated.addListener(async (id, c, t) => { if (c.status) { const l = await origins(); if (l.length) tag(t, l); } });

/* ---- runs inside the shared tab ---- */
function player(c) {
  let all = [...document.querySelectorAll('video,audio')];
  if (!all.length && window === top) { const dig = (r, d) => { for (const e of r.querySelectorAll('*')) if (e.shadowRoot && d < 6) { all.push(...e.shadowRoot.querySelectorAll('video,audio')); dig(e.shadowRoot, d + 1); } }; dig(document, 0); }
  all = all.filter((v) => v.readyState > 0 && (v.duration > 2 || !v.paused)); if (!all.length) return null;
  const size = (v) => v.clientWidth * v.clientHeight, v = all.sort((a, b) => size(b) + (b.paused ? 0 : 4e5) - size(a) - (a.paused ? 0 : 4e5))[0];
  const find = (q) => [...document.querySelectorAll(q)].find((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true');
  const next = find('.ytp-next-button,[data-uia*="next" i],button[aria-label*="next episode" i],button[title*="next episode" i],button[aria-label="Next" i],button[aria-label*="next track" i],button[aria-label*="next song" i],.next-button button,.vjs-next-button,.jw-icon-next,[data-testid="control-button-skip-forward"]');
  const ccBtn = find('.ytp-subtitles-button,button[aria-label*="subtitle" i],button[aria-label*="caption" i],button[title*="subtitle" i],button[title*="caption" i],.vjs-subs-caps-button button'), subs = [...(v.textTracks || [])].filter((t) => /subtitles|captions/.test(t.kind));
  if (c) {
    if (c.do === 'toggle') v.paused ? v.play().catch(() => {}) : v.pause();
    if (c.do === 'skip') v.currentTime = Math.max(0, v.currentTime + c.by);
    if (c.do === 'seek') v.currentTime = c.to;
    if (c.do === 'rate') v.playbackRate = c.to;
    if (c.do === 'next') next?.click();
    if (c.do === 'cc') { if (subs.length) { const on = subs.find((t) => t.mode === 'showing'); if (on) on.mode = 'hidden'; else subs[0].mode = 'showing'; } else ccBtn?.click(); }
  }
  const ms = navigator.mediaSession?.metadata;
  return { rank: size(v) + (v.paused ? 0 : 4e5), title: ms?.title || '', paused: v.paused, t: v.currentTime, dur: Number.isFinite(v.duration) ? v.duration : 0, rate: v.playbackRate, next: !!next, cc: !!(ccBtn || subs.length), ccOn: subs.length ? subs.some((t) => t.mode === 'showing') : ccBtn?.getAttribute('aria-pressed') === 'true' };
}
function page(c) {
  const x = c.x * innerWidth, y = c.y * innerHeight;
  if (c.do === 'click') {
    let el = document.elementFromPoint(x, y); while (el?.shadowRoot) { const i = el.shadowRoot.elementFromPoint(x, y); if (!i || i === el) break; el = i; }
    if (!el) return null;
    if (el.tagName === 'IFRAME') { const b = el.getBoundingClientRect(); return { frame: el.src, x: (x - b.left) / b.width, y: (y - b.top) / b.height }; }
    const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, pointerId: 1, isPrimary: true, pointerType: 'mouse' };
    for (const t of ['pointermove', 'mousemove']) el.dispatchEvent(new (t[0] === 'p' ? PointerEvent : MouseEvent)(t, o));
    el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new MouseEvent('mousedown', o));
    el.closest('input,textarea,select,button,a,[tabindex],[contenteditable]')?.focus?.();
    el.dispatchEvent(new PointerEvent('pointerup', o)); el.dispatchEvent(new MouseEvent('mouseup', o)); el.dispatchEvent(new MouseEvent('click', o));
  } else if (c.do === 'scroll') {
    let el = document.elementFromPoint(x, y);
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    (el || document.scrollingElement).scrollBy({ top: c.dy });
  } else if (c.do === 'key') {
    const el = document.activeElement || document.body, field = el.matches('input,textarea') || el.isContentEditable;
    const o = { key: c.key, code: c.key === ' ' ? 'Space' : c.key.length === 1 ? 'Key' + c.key.toUpperCase() : c.key, bubbles: true, cancelable: true, composed: true };
    if (el.dispatchEvent(new KeyboardEvent('keydown', o)) && field) {
      if (c.key.length === 1) document.execCommand('insertText', false, c.key); else if (c.key === 'Backspace') document.execCommand('delete'); else if (c.key === 'Enter') el.form?.requestSubmit?.();
    }
    el.dispatchEvent(new KeyboardEvent('keyup', o));
  }
  return null;
}

/* ---- requests from the room ---- */
const num = (n, a, b, d = 0) => (Number.isFinite(+n) ? Math.min(b, Math.max(a, +n)) : d);
async function playerIn(tabId, cmd) {
  const all = (await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: player, args: [null] })).filter((r) => r.result).sort((a, b) => b.result.rank - a.result.rank)[0];
  if (!all) return null;
  const now = cmd ? (await chrome.scripting.executeScript({ target: { tabId, frameIds: [all.frameId] }, func: player, args: [cmd] }))[0].result : all.result;
  if (now && !now.title) now.title = (await chrome.tabs.get(tabId)).title || ''; return now;
}
async function pageIn(tabId, c) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: page, args: [c] }), f = r?.result; if (!f?.frame) return;
  // the click landed on an embedded player: pass it on to that frame
  const seen = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => ({ u: location.href, a: innerWidth * innerHeight }) });
  const hit = seen.filter((s) => s.frameId && s.result).sort((a, b) => (b.result.u === f.frame) - (a.result.u === f.frame) || b.result.a - a.result.a)[0];
  if (hit) await chrome.scripting.executeScript({ target: { tabId, frameIds: [hit.frameId] }, func: page, args: [{ ...c, x: f.x, y: f.y }] });
}
chrome.runtime.onMessage.addListener((m, from, reply) => {
  (async () => {
    if (m.setup) { if (from.tab) return null; const l = await origins(); return apply(m.setup.off ? l.filter((o) => o !== m.setup.origin) : [...new Set([...l, m.setup.origin])]); }
    const list = await origins(); if (!from.tab || from.frameId !== 0 || !list.includes(from.origin)) return null;
    const slot = 'target' + from.tab.id;
    if (m.cmd === 'ping') { tagAll(); return true; }
    if (m.cmd === 'tabs') return (await chrome.tabs.query({})).filter((t) => web(t) && !list.includes(siteOf(t))).sort((a, b) => b.audible - a.audible || (b.lastAccessed || 0) - (a.lastAccessed || 0)).map((t) => ({ id: t.id, title: t.title, audible: !!t.audible }));
    if (m.cmd === 'use') { const t = await chrome.tabs.get(+m.arg); if (!web(t)) return null; await chrome.storage.session.set({ [slot]: t.id }); return true; }
    const id = (await chrome.storage.session.get(slot))[slot]; if (!id) return null;
    if (m.cmd === 'state') return playerIn(id);
    if (m.cmd === 'run') {
      const c = m.arg || {}, a = { do: String(c.do), x: num(c.x, 0, 1), y: num(c.y, 0, 1), dy: num(c.dy, -2000, 2000), by: num(c.by, -600, 600), to: c.do === 'rate' ? num(c.to, .25, 4, 1) : num(c.to, 0, 1e6), key: String(c.key || '').slice(0, 12) };
      if (['toggle', 'skip', 'seek', 'next', 'cc', 'rate'].includes(a.do)) return playerIn(id, a); await pageIn(id, a); return true;
    }
    return null;
  })().then((x) => reply(x ?? null), () => reply(null)); return true;
});
