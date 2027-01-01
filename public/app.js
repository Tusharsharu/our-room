import { Mesh, MIC, CAM, SHARE_AUDIO, SHARE_VIDEO } from './rtc.js';
import * as fx from './fx.js';
import { renderGame, gameNames, stroke } from './games.js';
import * as tab from './remote.js';
import { Camera, FILTERS, SCENES, sceneUrl } from './camera.js';
import { Reader } from './gestures.js';
import * as sp from './spotify.js';
import * as play from './play.js';
import * as board from './board.js';
import { Edges } from './edges.js';

/* ---------- small helpers ---------- */
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const [head, ...cls] = tag.split('.'), [name, id] = head.split('#'), e = document.createElement(name || 'div');
  if (id) e.id = id;
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x != null && x !== false)); return e;
}
export const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS(s.namespaceURI, 'use'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#i-' + n); s.append(u); return s; };
const mem = { get(k, d) { try { return JSON.parse(localStorage.getItem('room.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('room.' + k, JSON.stringify(v)); } catch {} } };
const p2 = (n) => String(n).padStart(2, '0');
const tm = (s) => { s = Math.max(0, Math.floor(s || 0)); const H = Math.floor(s / 3600); return (H ? H + ':' + p2(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + p2(s % 60); };
const range = (value, max, label, oninput, extra = {}) => { const r = h('input', { type: 'range', min: 0, max, step: extra.step || 1, 'aria-label': label, oninput: (e) => { paint(r); oninput(+e.target.value, e); }, ...extra }); r.value = value; paint(r); return r; };
const paint = (r) => r.style.setProperty('--p', (r.max > 0 ? (r.value / r.max) * 100 : 0) + '%');
const initials = (n) => (n || '?').split(/\s+/).map((w) => [...w][0]).slice(0, 2).join('').toUpperCase();
export const root = document.documentElement;
export function toast(text, act, ms = 4500) { const t = h('div.toast.gl', {}, h('span', {}, text), act ? h('button.go', { onclick: () => { t.remove(); act[1](); } }, act[0]) : null); $('#toasts').append(t); if (ms) setTimeout(() => t.remove(), ms); return t; }

/* ---------- state ---------- */
const code = location.pathname.match(/^\/r\/([a-z0-9]{10})$/)?.[1];
export const S = { id: null, home: false, name: mem.get('name', ''), people: new Map(), mic: true, cam: true, panel: null, chat: [], unread: 0, notes: '', photos: [], shot: 0, screen: null, media: null, queue: [], party: null, game: null, room: {}, skew: 0, joined: 0, voice: mem.get('voice', 1), vol: mem.get('vol', .5), duck: mem.get('duck', true), steer: false, saver: 'auto', weak: false, spot: null, ui: { bg: 'calm', own: null, dim: 45, accent: '', lay: null, hide: true, trim: true, gest: false, see: true, aim: '', look: { filter: 'none', refine: 0, scene: 'none' } } };
const saveUi = () => { mem.set(code ? 'ui.' + code : 'ui', { ...S.ui, own: undefined, look: { ...S.ui.look, own: undefined } }); };
const FRESH = JSON.parse(JSON.stringify({ ...S.ui, own: null })); { const u = { ...mem.get('ui', {}), ...(code && mem.get('ui.' + code, {})) }; Object.assign(S.ui, u, { look: { ...S.ui.look, ...u.look }, own: null }); }
const wallKey = 'own-wall' + (code ? ':' + code : '');
/* the rooms you know, kept on this laptop */
const roomsAll = () => mem.get('rooms', []), roomOf = (c) => roomsAll().find((x) => x.code === c), roomSet = (c, o) => { mem.set('rooms', roomsAll().map((x) => (x.code === c ? { ...x, ...o } : x))); keepRooms({ set: { code: c, ...o } }); }, roomCut = (c) => { mem.set('rooms', roomsAll().filter((x) => x.code !== c)); keepRooms({ cut: c }); }, roomAdd = (o) => (roomOf(o.code) ? roomSet(o.code, o) : (mem.set('rooms', [...roomsAll(), { key: null, name: '', pin: false, at: 0, ...o }]), keepRooms({ set: o })));
{ const l = roomsAll(); if (l.some((x) => !x.name)) mem.set('rooms', l.map((x, i) => (x.name ? x : { ...x, name: i ? 'Room ' + (i + 1) : 'Our room' }))); } // rooms from before they had names
const roomLabel = (x) => x.name || 'Room ' + x.code.slice(0, 4);
const files = new Map(), tiles = new Map(), mine = new MediaStream();
let ws, mesh, ice = [], shared = null, capture = null, roomName = 'Our Room', wantOut = false;
export const send = (t, o = {}) => ws?.readyState === 1 && ws.send(JSON.stringify({ t, ...o }));
export const nameOf = (id) => (id === S.id ? 'You' : S.people.get(id)?.name || 'Someone');
const now = () => Date.now() + S.skew;
const pos = () => (S.media ? (S.media.playing ? S.media.pos + (now() - S.media.at) / 1000 : S.media.pos) : 0);

/* ---------- a copy of notes, chat and photos in your own browser ---------- */
const box = (mode, fn) => new Promise((ok) => { try { const o = indexedDB.open('our-room', 1); o.onupgradeneeded = () => o.result.createObjectStore('rooms'); o.onerror = () => ok(null); o.onsuccess = () => { const q = fn(o.result.transaction('rooms', mode).objectStore('rooms')); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }; } catch { ok(null); } });
let keeping = 0;
function keep() { if (!S.home) return; clearTimeout(keeping); keeping = setTimeout(() => box('readwrite', (s) => s.put({ notes: S.notes, chat: S.chat, photos: S.photos, board: S.board && { bg: S.board.bg, pages: S.board.pages }, last: S.last || null, cleared: S.room.cleared || 0 }, code)), 1500); }
export const keepSoon = () => keep();
// a free server forgets when it sleeps; pages come back one at a time, and only onto an empty board
function giveBoard(b) {
  if (!b?.pages || S.board?.pages.some((g) => g.length)) return; let pg = 0;
  for (let items of b.pages.filter((g) => g.length)) { while (items.length && JSON.stringify(items).length > 900e3) { const big = items.reduce((a, x) => ((x.d?.length || 0) > (a.d?.length || 0) ? x : a)); items = big.d ? items.filter((x) => x !== big) : items.slice(0, items.length >> 1); } if (items.length) send('board', { do: 'give', pg: pg++, bg: b.bg, items }); }
}
async function bringBack() {
  if (!S.home) return; const c = await box('readonly', (s) => s.get(code)); if (!c || (c.cleared || 0) < (S.room.cleared || 0)) return keep(); S.last = c.last || null; giveBoard(c.board);
  if (S.notes || S.chat.length || S.photos.length) { if (c.last && !S.room.last) send('restore', { last: c.last, cleared: c.cleared }); return keep(); } if (c.last) send('restore', { last: c.last, cleared: c.cleared });
  if (c.notes || c.chat?.length) send('restore', { notes: c.notes, chat: c.chat, cleared: c.cleared });
  for (const p of c.photos || []) { S.quiet = true; send('photo', { data: p.data, name: p.name }); await new Promise((r) => setTimeout(r, 150)); } setTimeout(() => (S.quiet = false), 1500);
}

/* ---------- theme ---------- */
const dark = matchMedia('(prefers-color-scheme: dark)');
function theme(v) { S.dark = v; root.toggleAttribute('data-dark', !!(S.dark || S.party)); $('#theme').setAttribute('aria-checked', !!S.dark); }
$('#theme').onclick = () => { if (S.party) return toast('The party has its own colours. Your theme comes back after it.'); theme(!S.dark); mem.set('dark', S.dark); };
theme(mem.get('dark', dark.matches));

// one line per person, so coming and going never piles up
function cameWent(name, what) { for (const x of document.querySelectorAll('[data-of]')) if (x.dataset.of === name) x.remove(); toast(name + what).dataset.of = name; }
/* a new message shows bottom right, and opens the chat when pressed */
function said(m) {
  const c = h('button.gl.msg1', { 'aria-label': `${m.name}: ${m.text}. Open chat`, onclick: () => { $('#said').replaceChildren(); openPanel('chat'); } }, face(S.people.get(m.by) || { name: m.name }), h('span', {}, h('b', {}, m.name), h('span', {}, m.text)), icon('chat'));
  const l = $('#said'); l.append(c); while (l.children.length > 3) l.firstChild.remove(); const die = () => (away() ? setTimeout(die, 3000) : c.remove()); setTimeout(die, 10000); // it waits while you are elsewhere
}
/* ---------- people ---------- */
function tile(id, name) {
  let t = tiles.get(id); if (t) return t;
  const v = h('video', { autoplay: true, playsInline: true, muted: id === 'me' });
  t = { id, v, el: h('section.tile' + (id === 'me' ? '.me' : ''), { 'aria-label': name }, v, h('div.ava', {}, initials(name)), h('div.tag')) };
  tiles.set(id, t); $('#area').append(t.el); return t;
}
function dress() {
  whoNow();
  for (const t of tiles.values()) {
    const p = t.id === 'me' ? { name: S.name || 'You', mic: S.mic, cam: S.cam, pic: S.pic, hue: S.hue } : S.people.get(t.id); if (!p) continue;
    t.el.classList.toggle('nocam', !p.cam); $('.ava', t.el).textContent = p.pic ? '' : initials(p.name); $('.ava', t.el).classList.toggle('pic', !!p.pic); $('.ava', t.el).style.backgroundImage = p.pic ? `url(${p.pic})` : ''; if (p.hue != null) $('.ava', t.el).style.setProperty('--h', p.hue);
    const tag = (p.mic ? '' : '-') + (t.id === 'me' ? 'You' : p.name); if (t.tag !== tag) { t.tag = tag; $('.tag', t.el).replaceChildren(...[p.mic ? null : icon('micoff'), t.id === 'me' ? 'You' : p.name].filter(Boolean)); }
    const who = S.party?.who?.toLowerCase(); t.el.classList.toggle('star', !!who && (p.name || '').toLowerCase() === who);
  }
}
const camera = new Camera((t) => { for (const x of mine.getVideoTracks()) if (x !== t) mine.removeTrack(x); if (!mine.getVideoTracks().includes(t)) mine.addTrack(t); t.contentHint = 'motion'; mesh?.set(CAM, t); const v = tiles.get('me')?.v; if (v) showMe(v); });
camera.onError = (m) => toast(m);
async function getMedia(kind, on) {
  const lane = kind === 'audio' ? MIC : CAM, old = mine.getTracks().find((t) => t.kind === kind);
  if (!on) { if (kind === 'audio' && old) old.enabled = false; else if (kind === 'video') { camera.detach(); if (old) { old.stop(); mine.removeTrack(old); } mesh?.set(lane, null); } return true; }
  if (kind === 'audio' && old) { old.enabled = true; return true; }
  try {
    const st = await navigator.mediaDevices.getUserMedia(kind === 'audio' ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } } : { video: { width: { ideal: 1280 }, height: { ideal: 720 }, aspectRatio: { ideal: 16 / 9 }, frameRate: { ideal: 30 } } });
    const t = st.getTracks()[0]; if (kind === 'video') await camera.attach(t); else { mine.addTrack(t); mesh?.set(lane, t); }
    t.onended = () => { mine.getTracks().filter((x) => x.kind === kind).forEach((x) => mine.removeTrack(x)); mesh?.set(lane, null); S[kind === 'audio' ? 'mic' : 'cam'] = false; sync(); };
    return true;
  } catch (e) {
    toast(e.name === 'NotAllowedError' ? `Allow your ${kind === 'audio' ? 'microphone' : 'camera'} from the lock icon in the address bar.` : `No ${kind === 'audio' ? 'microphone' : 'camera'} found. You can still join.`, null, 7000); return false;
  }
}
async function flip(k) { const want = !S[k]; S[k] = want; bar(); if (!(await getMedia(k === 'mic' ? 'audio' : 'video', want)) && want) S[k] = false; sync(); runReader(); }
// giving a video the stream it already has restarts it and it blinks, so that only happens when it is new
const showMe = (v) => { if (v.srcObject !== mine) v.srcObject = mine; if (v.paused) v.play().catch(() => {}); };
function sync() { showMe(tile('me', S.name || 'You').v); send('state', { mic: S.mic, cam: S.cam }); dress(); bar(); }

/* who is talking: lights up their tile, and lowers the film or song a little */
const ears = new Map(); let talkedAt = 0;
function listen(id, stream) {
  if (ears.has(id) || !stream.getAudioTracks().length) return;
  const a = fx.audio(), n = a.createAnalyser(); n.fftSize = 512; a.createMediaStreamSource(stream).connect(n); ears.set(id, { n, b: new Uint8Array(n.fftSize), hot: 0 });
}
const level = (e) => { e.n.getByteTimeDomainData(e.b); let s = 0; for (const x of e.b) s += (x - 128) ** 2; return Math.sqrt(s / e.b.length) / 128; };
setInterval(() => {
  const t = Date.now();
  for (const [id, e] of ears) { const muted = id === 'me' ? !S.mic : !S.people.get(id)?.mic; if (!muted && level(e) > .045) { e.hot = t; talkedAt = t; } tiles.get(id)?.el.classList.toggle('talk', t - e.hot < 450); }
  loudness();
}, 120);
const quietFor = new Set();
let vol = .5;
function loudness() {
  const goal = S.vol * (S.duck && Date.now() - talkedAt < 900 ? .35 : 1); vol += (goal - vol) * .25;
  $('#shareVideo').volume = Math.min(1, vol); const f = $('#fileBox video'); if (f) f.volume = Math.min(1, vol);
  if (yt?.setVolume) { const v = Math.round(vol * 100); if (v !== yt.was) { yt.was = v; yt.setVolume(v); } }
  for (const t of tiles.values()) if (t.id !== 'me') t.v.volume = quietFor.has(t.id) ? 0 : S.voice;
  fx.setVolume(S.vol);
}

/* ---------- layout: every face stays 16:9; films and games take the whole window ---------- */
const GAP = 12, AR = 16 / 9, still = matchMedia('(prefers-reduced-motion: reduce)');
function fit(n, x, y, w, hh) {
  let best = { tw: 0, cols: 1 };
  for (let c = 1; c <= n; c++) { const r = Math.ceil(n / c), tw = Math.min((w - GAP * (c - 1)) / c, ((hh - GAP * (r - 1)) / r) * AR); if (tw > best.tw) best = { tw, cols: c }; }
  const { tw, cols } = best, th = tw / AR, rows = Math.ceil(n / cols), top = y + (hh - rows * th - GAP * (rows - 1)) / 2;
  return Array.from({ length: n }, (_, i) => { const r = Math.floor(i / cols), k = r === rows - 1 ? n - r * cols : cols; return [x + (w - k * tw - GAP * (k - 1)) / 2 + (i % cols) * (tw + GAP), top + r * (th + GAP), tw, th]; });
}
// Boxes jump to their new place at once and glide there with transforms, which stays smooth even while a film plays.
const put = (el, b, on = true) => {
  on = !!on && !!b; const was = el._b, seen = el.classList.contains('on'); el.classList.toggle('on', on); if (!b) return;
  if (was && b.every((v, i) => Math.abs(v - was[i]) < .1)) return;
  const live = seen && was ? el.getBoundingClientRect() : null, a = $('#area').getBoundingClientRect();
  Object.assign(el.style, { left: b[0] + 'px', top: b[1] + 'px', width: b[2] + 'px', height: b[3] + 'px' }); el._b = b;
  el._fly?.cancel(); if (!live || !on || still.matches || !live.width || performance.now() < turned) return;
  el._fly = el.animate([{ transform: `translate(${live.left - a.left - b[0]}px,${live.top - a.top - b[1]}px) scale(${live.width / b[2]},${live.height / b[3]})` }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.2,.85,.2,1)' });
};
// the newest choice counts: the one made for the whole room, or your own made after it
const lay = () => { const m = S.ui.lay, r = S.room.lay; return m && m.at > (r?.at || 0) ? m : r || { f: 'beside', s: 'm', at: 0 }; };
const SIZE = { s: 170, m: 236, l: 320 };
// like fit, but the pictures may grow taller than 16:9 so a phone or an upright tablet is used in full
function fill(n, x, y, w, hh, lo = .9) {
  if (!n) return [];
  let best = null;
  for (let c = 1; c <= n; c++) { const r = Math.ceil(n / c), cw = (w - GAP * (c - 1)) / c, ch = (hh - GAP * (r - 1)) / r, ar = Math.min(AR, Math.max(lo, cw / ch)), tw = Math.max(1, Math.min(cw, ch * ar)), th = tw / ar; if (!best || tw * th > best.tw * best.th) best = { tw, th, c }; }
  const { tw, th, c } = best, rows = Math.ceil(n / c), top = y + (hh - rows * th - GAP * (rows - 1)) / 2;
  return Array.from({ length: n }, (_, i) => { const q = Math.floor(i / c), k = q === rows - 1 ? n - q * c : c; return [x + (w - k * tw - GAP * (k - 1)) / 2 + (i % c) * (tw + GAP), top + q * (th + GAP), tw, th]; });
}
/* what kind of screen this is right now: upright, or lying down and low like a phone on its side */
const form0 = { tall: false, short: false, phone: false, w: 0 };
let turned = 0;
const keysOut = () => document.activeElement?.matches?.('input:not([type=range]),textarea');
function measure() {
  const w = innerWidth, hh = innerHeight; if (Math.abs(w - form0.w) > 60 && form0.w) turned = performance.now() + 900; if (!(keysOut() && w === form0.w)) { form0.tall = hh > w * 1.05; form0.short = !form0.tall && hh <= 520; form0.phone = form0.short || form0.tall && w < 600; } form0.w = w; // a keyboard coming up does not turn the phone
  for (const k of ['tall', 'short', 'phone']) root.toggleAttribute('data-' + k, form0[k]);
  // the keyboard of a phone lies over the page: everything moves into what is left above it
  const v = window.visualViewport, kb = v ? hh - v.height - v.offsetTop : 0, on = !!v && v.scale < 1.05 && hh - v.height > 90 && keysOut() && !!document.activeElement.closest('#panel');
  if (on !== root.hasAttribute('data-typing')) setTimeout(() => { const l = $('.msgs'); if (l) l.scrollTop = 1e6; }, 80);
  root.toggleAttribute('data-typing', on); if (on) { root.style.setProperty('--kb', Math.max(0, kb) + 'px'); root.style.setProperty('--vt', v.offsetTop + 'px'); }
}
// a phone held upright sends an upright picture: in a wide place show all of it instead of only the nose
const whole = (t) => { const v = t.el.querySelector('video'), b = t.el._b; if (v && b) v.style.objectFit = v.videoWidth && b[2] / b[3] > 2 * v.videoWidth / v.videoHeight ? 'contain' : ''; };
export function layout() {
  measure(); const { tall, short, phone } = form0;
  const view = root.dataset.view, drawing = view === 'room' && board.showing(), playing = view === 'room' && !drawing && play.showing(), watching = view === 'room' && !playing && (drawing || S.screen || S.media?.mode === 'watch'), big = (watching || playing) && !tall;
  root.toggleAttribute('data-theatre', big); root.toggleAttribute('data-gaming', !!playing); root.toggleAttribute('data-film', big && !playing);
  const A = $('#area'), W = A.clientWidth, H = A.clientHeight, small = innerWidth <= 760;
  const list = [...(view === 'room' ? [...tiles.values()].filter((t) => t.id !== 'me') : []), tiles.get('me')].filter(Boolean), n = list.length;
  // whoever is pinned comes first and gets the big place
  const who = S.pin === undefined ? S.room.star : S.pin, pinned = view === 'room' && list.findIndex((t) => t.id === (who === S.id ? 'me' : who)); if (pinned > 0) list.unshift(...list.splice(pinned, 1)); const isPin = pinned !== false && pinned >= 0;
  const st = $('#stage'), sp_ = $('#strip'), pn = $('#panel'), gb = $('#gameBox'), song = view === 'room' && S.media?.mode === 'music' && (drawing || !watching), open = view === 'room' && S.panel, ar = drawing ? AR : S.screen || S.media?.kind === 'file' ? S.ar || AR : AR;
  let T = [], stage = null, strip = null, panel = null, game = null, pip = false, hidden = false, dock = 0, ghost = false, sheet = null;
  if (view === 'door' && short) {
    const w = Math.min(W * .56, H * AR), dw = Math.min(300, W - w - 16), x = (W - w - 16 - dw) / 2; T = [[x, (H - w / AR) / 2, w, w / AR]]; Object.assign($('#door').style, { top: A.offsetTop + H / 2 + 'px', left: A.offsetLeft + x + w + 16 + 'px', width: dw + 'px' });
  } else if (view === 'door') {
    const w = Math.min(620, W, (H - 110) * AR), y = Math.max(0, (H - w / AR - 100) / 2); T = [[(W - w) / 2, y, w, w / AR]];
    Object.assign($('#door').style, { left: '', top: A.offsetTop + y + w / AR + 14 + 'px', width: w + 'px' });
  } else if (short && open && root.hasAttribute('data-typing')) {
    T = list.map(() => [0, 0, 1, 1]); hidden = true; panel = [0, 0, W, H]; if (watching && !drawing) { stage = [0, 0, W, H]; ghost = true; }
  } else if (drawing && short) {
    // phone on its side: the page on the left, its tools in the space beside it
    const w = Math.min(H * AR, W - 232); stage = [0, 0, W, H]; sheet = [0, (H - w / AR) / 2, w, w / AR]; T = list.map(() => [0, 0, 1, 1]); hidden = true; if (open) { panel = [W - Math.max(300, W * .42), 0, Math.max(300, W * .42), H]; }
  } else if (big) {
    const L = lay(), left = L.f === 'left', f = L.f === 'hide' ? 'hide' : short && open ? 'over' : left || playing && ['top', 'under'].includes(L.f) ? 'beside' : L.f;
    if (f === 'top' || f === 'under') {
      // faces in a row above, the picture below them, buttons at the bottom like in a normal call
      const pw = open ? Math.min(400, W * .34) : 0, w0 = W - (pw ? pw + GAP : 0), th = Math.min(H * { s: .17, m: .24, l: .31 }[L.s], (w0 - GAP * (n - 1)) / n / AR), tw = th * AR, room = H - th - GAP, w = Math.min(w0, room * ar), hh = w / ar, all = th + GAP + hh, y0 = (H - all) / 2, x0 = (w0 - n * tw - (n - 1) * GAP) / 2;
      T = list.map((_, i) => [x0 + i * (tw + GAP), f === 'top' ? y0 : y0 + hh + GAP, tw, th]); stage = [(w0 - w) / 2, f === 'top' ? y0 + th + GAP : y0, w, hh]; if (open) panel = [w0 + GAP, 0, pw, H]; const sH = S.screen && !S.player?.dur ? 62 : 84; strip = [stage[0], stage[1] + hh - sH, w, sH];
    } else {
    const want = open ? (short ? Math.max(270, W * .4) : 336) : f === 'beside' ? Math.min(SIZE[L.s], short ? W * (playing ? .17 : .26) : 999) : 0;
    let w = W - (want ? want + GAP : 0), hh = H; if (!playing) { w = Math.min(w, H * ar); hh = w / ar; }
    const sw = want ? Math.min(W - w - GAP, open ? 460 : 420) : 0, x = playing ? 0 : (W - w - (want ? GAP + sw : 0)) / 2, y = (H - hh) / 2, box = [x, y, w, hh];
    if (playing) game = box; else stage = box;
    const sx = x + w + GAP;
    // with faces beside the picture, the buttons live under them and never cover it
    if (playing && sw >= 226 && H > 420) dock = 122; root.style.setProperty('--dx', A.offsetLeft + (left ? 0 : sx) + 'px'); root.style.setProperty('--dw', sw + 'px');
    if (open && short) { panel = [sx, 0, sw, H]; const tw = Math.min(104, w * .24), th = tw / AR; T = list.map((_, i) => [x + 8 + i * (tw + 6), y + 8, tw, th]); hidden = f === 'hide'; pip = true; }
    else if (open) { const cols = n > 1 ? 2 : 1, tw = f === 'hide' ? 0 : cols === 1 ? Math.min(sw, 260) : (sw - GAP) / 2, th = tw / AR, rows = Math.ceil(n / cols), y0 = 0, used = y0 + (f === 'hide' ? 0 : rows * (th + GAP)); T = list.map((_, i) => [sx + (cols === 1 ? (sw - tw) / 2 : (i % 2) * (tw + GAP)), y0 + Math.floor(i / 2) * (th + GAP), Math.max(1, tw), Math.max(1, th)]); panel = [sx, used, sw, H - used - dock]; hidden = f === 'hide'; }
    else if (f === 'beside') T = fit(n, sx, 0, sw, H - dock);
    else { const tw = Math.min(SIZE[L.s] * .92, w * .26), th = tw / AR, c = S.ui.corner || 'br', bx = c[1] === 'r' ? x + w - tw - 16 : x + 16; T = list.map((_, i) => [bx, c[0] === 'b' ? y + hh - 16 - th - (n - 1 - i) * (th + 10) : y + 16 + i * (th + 10), tw, th]); hidden = f === 'hide'; pip = true; }
    if (watching) { const sH = S.screen && !S.player?.dur ? 62 : 84; strip = [x, y + hh - sH, w, sH]; }
    if (left) { const flip = (b) => b && [W - b[0] - b[2], b[1], b[2], b[3]]; T = T.map(flip); [stage, strip, panel, game] = [stage, strip, panel, game].map(flip); }
    }
  } else if (watching || playing) {
    // upright: picture on top, its controls, then faces, and an open panel takes the rest
    const f = playing && lay().f !== 'hide' ? 'under' : lay().f, bars = drawing ? 134 : playing ? 0 : 96, most = H * (open ? .36 : drawing ? .62 : .5) - (drawing ? 0 : bars * .3); let w = W, hh = playing ? H * (open ? .46 : .7) : W / ar; if (!playing && hh > most) { hh = most; w = hh * ar; }
    const over = f === 'over' && !playing, none = f === 'hide' || over, row = open && !none ? Math.min(phone ? 92 : 150, H * .15) : 0, rest = H - hh - bars - GAP, fh = none ? 0 : open ? row : rest;
    let y = f === 'top' && !none ? fh + GAP : none && !open ? Math.max(0, (H - hh - bars) / 2) : 0; const faceY = f === 'top' ? 0 : y + hh + bars + GAP;
    if (playing) game = [0, y, W, hh]; else if (drawing) { stage = [0, y, W, hh + bars]; sheet = [(W - w) / 2, 44, w, hh]; } else { stage = [(W - w) / 2, y, w, hh]; strip = [0, y + hh + 8, W, 88]; }
    if (over) { const tw = w * .27, th = tw / AR; T = list.map((_, i) => [(W + w) / 2 - tw - 8 - i * (tw + 6), y + (drawing ? 52 : 8), tw, th]); } else if (none) { T = list.map(() => [0, 0, 1, 1]); hidden = true; } else T = open ? fill(n, 0, faceY, W, fh, .8) : fill(n, 0, faceY, W, fh, 1);
    if (open) { const py = f === 'top' ? y + hh + bars + GAP : y + hh + bars + (none ? 8 : fh + GAP * 2); panel = [0, py, W, H - py]; if (H - py < 190) { hidden = true; const p2 = Math.max(0, Math.min(py, y + hh + bars + 8)); panel = [0, p2, W, H - p2]; } if (panel[3] < 190) panel = [0, 0, W, H]; }
  } else if (open && tall) { const th = H < 330 ? 0 : Math.min(phone ? 110 : 190, H * .2); hidden = !th; T = fill(n, 0, 0, W, th || 20, .8); panel = [0, th ? th + 8 : 0, W, H - (th ? th + 8 : 0)]; }
  else if (open && short && root.hasAttribute('data-typing')) { T = list.map(() => [0, 0, 1, 1]); hidden = true; panel = [0, 0, W, H]; }
  else { const lw = open ? W - GAP - (S.panel === 'games' && S.game ? Math.min(W * .6, Math.max(560, W * .5)) : Math.min(430, Math.max(short ? 300 : 0, W * .42))) : W; if (open) panel = [lw + GAP, 0, W - lw - GAP, H];
    if (isPin && n > 1) { const side = tall ? 0 : Math.min(236, lw * .24), low = tall ? 110 : 0, w = Math.min(lw - (side ? side + GAP : 0), (H - (low ? low + GAP : 0)) * AR), hh = w / AR, x = (lw - w - (side ? side + GAP : 0)) / 2, y = tall ? 0 : (H - hh) / 2; T = tall ? [[0, 0, W, Math.min(H - low - GAP, W / .75)], ...fit(n - 1, 0, H - low, W, low)] : [[x, y, w, hh], ...(tall ? fit(n - 1, 0, hh + GAP, lw, H - hh - GAP) : fit(n - 1, x + w + GAP, 0, side, H))]; }
    else if (tall) T = fill(n, 0, 0, W, H, n < 3 ? .75 : .9);
    else if (short && !open) T = fill(n, 0, 0, W, H, .9);
    else if (n === 2) { const w = Math.min(lw, H * AR), hh = w / AR, x = (lw - w) / 2, y = (H - hh) / 2, pw = Math.min(w * .36, Math.max(150, w * .22)), c = S.ui.corner || 'br'; T = [[x, y, w, hh], [c[1] === 'r' ? x + w - pw - 18 : x + 18, c[0] === 'b' ? y + hh - pw / AR - 18 : y + 18, pw, pw / AR]]; pip = true; }
    else T = fit(n, 0, 0, lw, H); }
  if (stage) { const d = devicePixelRatio || 1, on = (n) => Math.round(n * d) / d, [x, y] = stage; stage = [on(x), on(y), on(x + stage[2]) - on(x), on(y + stage[3]) - on(y)]; } // whole screen pixels, or the edge shows a faint line
  const pageBox = drawing ? stage : null; if (drawing) strip = null;
  if (song) {
    const slot = open && S.panel === 'music' && $('#musicSlot');
    if (slot) { const pad = small ? 15 : 21, w = panel[2] - pad * 2, hh = Math.min(w / AR, innerHeight * .34); slot.style.height = hh + 'px'; stage = [panel[0] + pad, panel[1] + $('.ph', pn).offsetHeight + (small ? 13 : 17), w, hh]; }
    else { ghost = true; stage = [W - 214, H - 120, 214, 120]; } // a song is for listening: its picture stays out of sight until Music is open
    if (S.media.kind === 'file' && S.media.audio) stage = slot ? stage : null;
  }
  list.forEach((t, i) => { put(t.el, T[i], !hidden); t.el.classList.toggle('pip', pip && (big || t.id === 'me')); t.el.classList.toggle('tiny', T[i][2] < 200); t.el.classList.toggle('wee', T[i][2] < 112); whole(t); });
  const page = drawing && stage && !song ? stage : drawing ? pageBox : null; if (drawing && !song) { stage = null; strip = null; }
  const bd = $('#board'); bd.classList.toggle('apart', !!sheet); if (sheet) ['x', 'y', 'w', 'h'].forEach((k, i) => bd.style.setProperty('--' + k, sheet[i] + 'px'));
  put(bd, page, page); st.classList.toggle('ghost', ghost); put(st, stage, stage); put(sp_, strip, strip); sp_.classList.toggle('under', !big); put(pn, panel, panel); put(gb, game, game);
  root.toggleAttribute('data-dock', !!dock); root.toggleAttribute('data-board', drawing); glowBox = big && !playing && !drawing ? stage : null; lightUp(); st.style.zIndex = song ? 6 : 3; play.resize(); wake();
}
/* ambient light: the colours at the picture's edge spill softly into the dark around it */
let glowBox = null, glowJob = 0, glowPic = null;
const glowOn = () => S.ui.glow ?? !!S.room.glow;
function lightUp() {
  const c = $('#glow'), on = !!glowBox && glowOn(); c.classList.toggle('on', on); if (!on) { clearInterval(glowJob); glowJob = 0; return; }
  const [x, y, w, hh] = glowBox; Object.assign(c.style, { left: x - w * .035 + 'px', top: y - hh * .05 + 'px', width: w * 1.07 + 'px', height: hh * 1.1 + 'px' }); if (!glowJob) { glowJob = setInterval(shine, still.matches ? 1200 : 90); shine(); }
}
function shine() {
  if (document.hidden) return; const c = $('#glow'), x = c.getContext('2d'), m = S.media; let src = null, a = cut;
  if (!S.screen && m?.kind === 'yt') { // a YouTube frame cannot be read, so its cover gives the colours
    if (glowPic?.id !== m.yt) { glowPic = new Image(); glowPic.id = m.yt; glowPic.src = `https://i.ytimg.com/vi/${m.yt}/hqdefault.jpg`; } if (glowPic.complete && glowPic.naturalWidth) src = glowPic; a = [.125, 0, .125, 0];
  } else { const v = !S.screen && m?.kind === 'file' && m.by === S.id ? $('#fileBox video') : $('#shareVideo'); if (v?.videoWidth) src = v; }
  if (!src) return x.clearRect(0, 0, 64, 36); const W0 = src.videoWidth || src.naturalWidth, H0 = src.videoHeight || src.naturalHeight;
  x.globalAlpha = .22; // mixing each frame into the last keeps the light calm
  try { x.drawImage(src, W0 * a[3], H0 * a[0], W0 * (1 - a[1] - a[3]), H0 * (1 - a[0] - a[2]), 0, 0, 64, 36); } catch {} x.globalAlpha = 1;
}

/* controls step aside while you watch */
let sleep = 0;
function wake(e) {
  if (document.pointerLockElement) return; root.removeAttribute('data-idle'); clearTimeout(sleep); if (!root.hasAttribute('data-theatre') && !root.hasAttribute('data-full') || !S.ui.hide) return;
  const gaming = root.hasAttribute('data-gaming'); if (gaming && e?.type === 'mousemove' && e.clientY > 56 && e.clientY < innerHeight - 90 && !e.target.closest?.('#bar,.top')) return void (sleep = setTimeout(doze, 500));
  sleep = setTimeout(doze, gaming ? 1600 : 2600);
}
const doze = () => { if ($('.pop,.modal') || (!root.hasAttribute('data-theatre') && S.panel) || document.querySelector('#bar:hover,#strip:hover,.top:hover') || (!root.hasAttribute('data-gaming') && document.activeElement?.closest?.('#strip input'))) return void (sleep = setTimeout(doze, 1200)); root.setAttribute('data-idle', ''); };
for (const k of ['mousemove', 'touchstart']) addEventListener(k, wake, { passive: true }); addEventListener('keydown', (e) => { if (!root.hasAttribute('data-gaming') || e.key === 'Escape') wake(e); });
/* drag your small picture to any corner */
$('#area').addEventListener('pointerdown', (e) => {
  const t = e.target.closest('.tile.pip'); if (!t || e.target.closest('button')) return; const x0 = e.clientX, y0 = e.clientY; t.setPointerCapture(e.pointerId); let far = false;
  const move = (m) => { if (Math.hypot(m.clientX - x0, m.clientY - y0) > 5) far = true; if (far) t.style.translate = `${m.clientX - x0}px ${m.clientY - y0}px`; };
  const end = (m) => { t.removeEventListener('pointermove', move); if (!far) return; const b = t.getBoundingClientRect(), a = $('#area').getBoundingClientRect(); S.ui.corner = (b.top + b.height / 2 > a.top + a.height / 2 ? 'b' : 't') + (b.left + b.width / 2 > a.left + a.width / 2 ? 'r' : 'l'); t.style.translate = ''; saveUi(); t._b && (t._b = [b.left - a.left, b.top - a.top, b.width, b.height]); layout(); };
  t.addEventListener('pointermove', move); t.addEventListener('pointerup', end, { once: true }); t.addEventListener('pointercancel', end, { once: true });
});

/* cut off the black bars around a shared film, so the film itself fills the screen */
const edges = new Edges(); let cut = [0, 0, 0, 0], cutOn = null;
const filmEl = () => (S.screen ? $('#shareVideo') : S.media?.kind === 'file' && S.media.mode === 'watch' ? (S.media.by === S.id ? $('#fileBox video') : $('#shareVideo')) : null);
function trimBars() {
  const v = filmEl(), key = v && (S.screen ? 's' + S.screen.by : S.media.id); if (key !== cutOn) { cutOn = key; edges.reset(); }
  if (!v?.videoWidth) return setCut(v, [0, 0, 0, 0]); if (document.hidden) return; const w = v.videoWidth, hh = v.videoHeight; let c = [0, 0, 0, 0];
  if (S.ui.trim) try { c = edges.feed(v, w, hh); } catch { return; } setCut(v, c, w, hh);
}
function setCut(v, c, w, hh) {
  // half a pixel more on a cut side, so the black next to it cannot bleed in when the picture is scaled
  const q = v && w ? c.map((n) => (n ? n + .5 : 0)) : [0, 0, 0, 0], ar = w ? (w - q[1] - q[3]) / (hh - q[0] - q[2]) : AR, part = w ? [q[0] / hh, q[1] / w, q[2] / hh, q[3] / w] : q;
  const box1 = part.some(Boolean) ? `inset(${part.map((n) => (n * 100).toFixed(4) + '%').join(' ')})` : ''; if (v && v.style.objectViewBox !== box1) v.style.objectViewBox = box1;
  const to = Math.min(2.8, Math.max(1.1, ar)), fit1 = to === ar ? 'fill' : ''; if (v && v.style.objectFit !== fit1) v.style.objectFit = fit1; // the box has the film's own shape, so filling it neither stretches nor leaves a line
  cut = part; if (Math.abs((S.ar || AR) - to) < .003 * to) return; // a hair of rounding is not worth moving the picture
  S.ar = to; if (v) layout();
}
setInterval(trimBars, 500); $('#shareVideo').addEventListener('resize', trimBars);
// a turned phone settles its size a little late, so the place for pictures is watched itself
let soon = 0; const again1 = () => { cancelAnimationFrame(soon); soon = requestAnimationFrame(layout); };
addEventListener('resize', layout); addEventListener('orientationchange', () => { for (const t of [60, 300, 700]) setTimeout(layout, t); }); new ResizeObserver(again1).observe($('#area'));
if (window.visualViewport) for (const k of ['resize', 'scroll']) visualViewport.addEventListener(k, again1); for (const k of ['focusin', 'focusout']) addEventListener(k, again1);
$('#area').addEventListener('loadedmetadata', again1, true); $('#area').addEventListener('resize', (e) => e.target.closest?.('.tile') && again1(), true);
root.toggleAttribute('data-nofull', !document.fullscreenEnabled);

/* ---------- bottom bar ---------- */
// Few things up front. The rest is one tap away in More.
const canShare = !!navigator.mediaDevices?.getDisplayMedia; // phones cannot share their screen from a browser
const APPS = [canShare && ['share', 'Share'], ['watch', 'Watch'], ['games', 'Games'], ['chat', 'Chat']].filter(Boolean);
const MORE = [['music', 'Music'], ['party', 'Party'], ['board', 'Whiteboard', 'board'], ['photos', 'Photos'], ['notes', 'Notes'], ['looks', 'Camera looks', 'wow'], ['gestures', 'Gestures', 'hand'], ['lay', 'Layout', 'layout'], ['style', 'Settings', 'style']];
// swaps only the buttons that changed, so nothing else redraws
function freshen(el, next) {
  if (el.children.length !== next.length || next.some((n, i) => n.children.length !== el.children[i].children.length)) return el.replaceChildren(...next);
  next.forEach((n, i) => [...n.children].forEach((b, k) => { const old = el.children[i].children[k]; if (old.outerHTML !== b.outerHTML) old.replaceWith(b); }));
}
export function bar() {
  const b = (k, lab, ic, cls, fn, more) => h('button.it' + cls, { 'aria-label': lab, title: lab, onclick: fn, id: 'b-' + k }, icon(ic), more), pod = (...k) => h('div.pod.gl', {}, ...k), inRoom = root.dataset.view === 'room';
  const extra = MORE.find(([k]) => k === S.panel), on = (k) => (k === 'share' ? S.screen?.by === S.id : S.panel === k);
  const first = pod(b('mic', S.mic ? 'Turn microphone off' : 'Turn microphone on', S.mic ? 'mic' : 'micoff', S.mic ? '.ico' : '.ico.off', () => flip('mic')), b('cam', S.cam ? 'Turn camera off' : 'Turn camera on', S.cam ? 'cam' : 'camoff', S.cam ? '.ico' : '.ico.off', () => flip('cam')), !inRoom && b('looks', 'Camera looks', 'wow', '.ico', looksPop));
  freshen($('#bar'), (root.dataset.view === 'home' ? [] : inRoom ? [first,
    pod(APPS.map(([k, n]) => b(k, n, k, on(k) ? '.on' : '', () => (k === 'share' ? sharePop() : k === 'games' && S.game && !S.game.lobby && play.big(S.game.type) ? play.toggle() : openPanel(S.panel === k ? null : k)), [h('span.lb', {}, n), k === 'chat' && S.unread ? h('span.n', {}, S.unread) : null])),
      b('more', extra ? extra[1] : 'More', extra ? extra[2] || extra[0] : 'more', extra ? '.on' : '', morePop, h('span.lb', {}, extra ? extra[1] : 'More'))),
    pod(b('end', 'Leave', 'end', '.end', leave, h('span', {}, 'Leave')))] : [first]));
}
const morePop = () => pop('more', h('div.grid', {}, MORE.map(([k, n, ic]) => h('button.app', { id: 'm-' + k, onclick: () => { shut(); if (k === 'lay') layPop(); else if (k === 'board') board.toggle(); else openPanel(S.panel === k ? null : k); } }, icon(ic || k), h('span', {}, n)))));
/* where the faces go while a film, a shared screen or a game is on */
const LAYS = [['beside', 'Right side'], ['left', 'Left side'], ['top', 'Above'], ['under', 'Below'], ['over', 'On the picture'], ['hide', 'Only the picture']];
function setLay(o) {
  const { f, s } = { ...lay(), ...o }; if (mem.get('layfor', 'all') === 'all') { const r = S.room.lay; return r && r.f === f && r.s === s && lay() === r ? undefined : send('lay', { f, s }); }
  S.ui.lay = { f, s, at: Math.max(now(), (S.room.lay?.at || 0) + 1) }; saveUi(); layChanged();
}
function layChanged() { layout(); for (const e of document.querySelectorAll('.lays')) e.replaceWith(layUi()); }
function layUi() {
  const l = lay();
  return h('div.lays', {}, h('div.laygrid', {}, LAYS.map(([k, n]) => h('button', { 'aria-pressed': String(k === l.f), 'aria-label': n, onclick: () => setLay({ f: k }) }, h('i.ly.' + k, {}, h('u'), h('b'), h('b')), h('span', {}, n)))),
    choice('Face size', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']], l.s, (s) => setLay({ s })),
    choice('Change it for', [['all', 'Everyone'], ['me', 'Only me']], mem.get('layfor', 'all'), (k) => { mem.set('layfor', k); if (k === 'all') setLay({}); }));
}
const layPop = () => pop('lay', h('h2', {}, 'Layout'), layUi());
const looksPop = () => pop('looks', h('div.scrolly', {}, looksUi(true)));
function pop(cls, ...kids) { const old = $('.pop'); if (old) { const same = old.dataset.k === cls; old.remove(); if (same) return null; } const p = h('section.pop.gl' + (cls === 'invite' || cls === 'me' || cls === 'who' || cls === 'song' ? '.right' : ''), { role: 'dialog' }, ...kids); p.dataset.k = cls; $('#pops').append(p); return p; }
const shut = () => $('.pop')?.remove();
addEventListener('pointerdown', (e) => { if (!e.target.closest('.pop,#b-share,#b-more,#b-looks,#meBtn,#who,#song,#b-lay,.hint')) shut(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') shut(); });

/* ---------- sharing a tab, window or screen ---------- */
function sharePop() {
  if (S.screen?.by === S.id) return stopShare();
  if (!navigator.mediaDevices?.getDisplayMedia) return toast('This browser cannot share a screen. Use Chrome or Edge on a laptop.');
  const row = (k, ic, t, s) => h('button.opt', { onclick: () => { shut(); startShare(k); } }, icon(ic), h('span', {}, h('b', {}, t), h('small', {}, s)));
  pop('share', h('h2', {}, 'Share with everyone'), row('browser', 'watch', 'Browser tab', 'With sound, and its player controls right here'), row('window', 'photos', 'One window', 'Just one app'), row('monitor', 'full', 'Full screen', 'Everything on your laptop'),
    h('button.opt', { onclick: () => { shut(); openPanel('watch'); } }, icon('play'), h('span', {}, h('b', {}, 'A video link or file'), h('small', {}, 'Plays inside the room, everyone gets controls'))));
}
async function startShare(surface) {
  try {
    capture = window.CaptureController ? new CaptureController() : null;
    const st = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: surface, width: { ideal: 3840, max: 3840 }, height: { ideal: 2160, max: 2160 }, frameRate: { ideal: 30, max: 60 } }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: surface === 'browser' }, systemAudio: 'include', surfaceSwitching: 'include', selfBrowserSurface: 'exclude', ...(capture && { controller: capture }) });
    try { capture?.setFocusBehavior?.('no-focus-change'); } catch {}
    stopShare(true); shared = st; const v = st.getVideoTracks()[0], a = st.getAudioTracks()[0];
    v.contentHint = 'motion'; v.onended = () => stopShare(); mesh.set(SHARE_VIDEO, v); mesh.set(SHARE_AUDIO, a);
    S.isTab = v.getSettings().displaySurface === 'browser'; S.steer = S.tabLinked = S.allow = false; S.player = null;
    // the shared tab goes quiet and plays through the room instead, so one slider controls it
    S.ownSound = !!a?.getSettings().suppressLocalAudioPlayback; v.addEventListener('capturehandlechange', link); send('screen', { on: true }); link();
    if (!a) toast(S.isTab ? 'No sound is being shared. Tick "Also share tab audio" when you pick the tab.' : 'Windows often share without sound. Pick a browser tab when sound matters.', null, 7000);
  } catch (e) { if (e.name !== 'NotAllowedError') toast('Could not start sharing: ' + e.message); }
}
function stopShare(quiet) { if (!shared) return; shared.getTracks().forEach((t) => { t.onended = null; t.stop(); }); shared = null; S.steer = S.tabLinked = false; S.player = null; mesh.set(SHARE_VIDEO, null); mesh.set(SHARE_AUDIO, null); if (!quiet) send('screen', { on: false }); }

/* control the shared tab without leaving the room: it links itself, nothing to pick */
async function link() {
  if (!shared || !tab.ready()) return stageUp();
  const mark = shared.getVideoTracks()[0]?.getCaptureHandle?.()?.handle?.match(/^room-tab-(\d+)$/);
  let id = mark && +mark[1]; S.steer = !!id;
  if (!id) { const l = await tab.list(); id = (l.find((t) => t.audible) || (l.length === 1 && l[0]))?.id; if (!id && l.length) return pickTab(l); }
  if (!shared || !id) return stageUp();
  S.tabLinked = !!(await tab.use(id)); await look(); stageUp();
}
function pickTab(l) { const p = pop('tabs', h('h2', {}, 'Where is it playing?'), h('p', {}, 'Pick the tab once and its controls appear here.'), l.slice(0, 6).map((t) => h('button.opt', { onclick: async () => { shut(); S.tabLinked = !!(await tab.use(t.id)); await look(); stageUp(); } }, icon(t.audible ? 'music' : 'watch'), h('b', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, t.title)))); return p; }
let asking = false;
async function look() {
  if (!shared || !S.tabLinked || asking) return; asking = true; const p = await tab.state(); asking = false; if (!shared) return;
  gotPlayer(p && { ...p, at: Date.now() }); send('player', { p });
}
setInterval(look, 1000);
const shape = (p) => p && [p.title, p.paused, p.dur > 0, Math.round(p.dur), p.rate, p.next, p.cc, p.ccOn].join('|');
function gotPlayer(p) { const was = shape(S.player); S.player = p; if (shape(p) !== was && S.screen) { strip(); layout(); } }
const tabPos = () => { const p = S.player; return p ? Math.min(p.dur || 1e9, p.t + (p.paused ? 0 : ((Date.now() - p.at) / 1000) * p.rate)) : 0; };
export function setupCard() {
  const step = (n, ...t) => h('div.step', {}, h('b', {}, String(n)), h('span', {}, ...t));
  pop('setup', h('h2', {}, 'Turn on tab controls'), h('p', {}, 'Browsers never let a website touch another tab. This small helper adds play, pause, seek and clicks here. Only once, only on the laptop that shares.'),
    step(1, h('a.go', { href: '/our-room-remote.zip', download: 'our-room-remote.zip' }, 'Download the helper'), ' then double-click it to unzip.'),
    step(2, 'Open ', h('button.code', { title: 'Copy', onclick: () => navigator.clipboard.writeText('chrome://extensions').then(() => toast('Copied. Paste it in a new tab.')) }, 'chrome://extensions'), ' and turn on Developer mode, top right.'),
    step(3, 'Press Load unpacked and choose the folder our-room-remote.'), h('p', { style: 'padding-top:10px' }, 'Come back here. The controls appear by themselves.'));
}
function steerCmd(cmd) {
  const p = S.player; if (p) { const t = tabPos(); if (cmd.do === 'toggle') Object.assign(p, { t, at: Date.now(), paused: !p.paused }); if (cmd.do === 'seek') Object.assign(p, { t: cmd.to, at: Date.now() }); if (cmd.do === 'skip') Object.assign(p, { t: Math.max(0, t + cmd.by), at: Date.now() }); if (cmd.do === 'rate') Object.assign(p, { t, at: Date.now(), rate: cmd.to }); if (cmd.do === 'cc') p.ccOn = !p.ccOn; strip(); }
  if (S.screen?.by === S.id) { tab.run(cmd); setTimeout(look, 350); } else send('remote', { cmd });
}
const touch = $('#touch');
const spot = (e) => { const v = $('#shareVideo'), b = touch.getBoundingClientRect(), [ct, cr, cb, cl] = cut, vw = (v.videoWidth || 16) * (1 - cl - cr), vh = (v.videoHeight || 9) * (1 - ct - cb), k = Math.min(b.width / vw, b.height / vh), x = (e.clientX - b.left - (b.width - vw * k) / 2) / (vw * k), y = (e.clientY - b.top - (b.height - vh * k) / 2) / (vh * k); return x >= 0 && y >= 0 && x <= 1 && y <= 1 ? { x: cl + x * (1 - cl - cr), y: ct + y * (1 - ct - cb) } : null; };
let tapping = 0, waitTap = null; touch.addEventListener('keydown', () => waitTap?.(), true); touch.addEventListener('click', (e) => { const s = spot(e); clearTimeout(tapping); touch.focus(); if (s && e.detail < 2) { const go = (waitTap = () => { clearTimeout(tapping); waitTap = null; steerCmd({ do: 'click', ...s }); }); tapping = setTimeout(go, 240); } }); touch.addEventListener('dblclick', () => { clearTimeout(tapping); waitTap = null; });
let wheel = null; touch.addEventListener('wheel', (e) => { const s = spot(e); if (!s || !(tab.ready() || S.screen?.by !== S.id)) return; if (wheel) { wheel.dy += e.deltaY; return; } wheel = { do: 'scroll', ...s, dy: e.deltaY }; setTimeout(() => { steerCmd(wheel); wheel = null; }, 60); }, { passive: true });
touch.addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return; if (e.key.length === 1 || ['Enter', 'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); steerCmd({ do: 'key', key: e.key }); } });

/* ---------- watching and listening together ---------- */
let yt = null, ytReady = null, ytQuiet = 0;
const ytApi = () => (ytReady ??= new Promise((ok, no) => { if (window.YT?.Player) return ok(); window.onYouTubeIframeAPIReady = ok; const s = h('script', { src: 'https://www.youtube.com/iframe_api', onerror: () => { ytReady = null; no(new Error('blocked')); } }); document.head.append(s); }));
async function runMedia() {
  const m = S.media, box = $('#fileBox');
  if (m?.kind !== 'yt' && yt) { try { yt.destroy(); } catch {} yt = null; $('#ytBox').replaceChildren(); }
  if (!(m?.kind === 'file' && m.by === S.id) && box.firstChild) { const v = box.firstChild; v.pause(); v.remove(); URL.revokeObjectURL(v.src); if (!shared) { mesh.set(SHARE_VIDEO, null); mesh.set(SHARE_AUDIO, null); } }
  if (!m) return;
  if (m.kind === 'file' && m.by === S.id) {
    let v = box.firstChild;
    if (!v || v.dataset.id !== m.id) {
      v?.remove(); const f = files.get(m.ref); if (!f) return send('ctl', { do: 'next' });
      v = h('video', { playsInline: true, src: URL.createObjectURL(f) }); v.dataset.id = m.id; box.append(v);
      v.onloadedmetadata = () => { send('ctl', { do: 'dur', id: m.id, dur: v.duration }); follow(true); };
      v.onplaying = () => { if (v.sent || shared) return; v.sent = true; const s = v.captureStream(); mesh.set(SHARE_VIDEO, s.getVideoTracks()[0]); mesh.set(SHARE_AUDIO, s.getAudioTracks()[0]); };
      v.onended = () => send('ctl', { do: 'ended', id: m.id });
      v.onerror = () => { toast('This file type cannot play in the browser. MP4, WebM and MP3 work best.', null, 7000); send('ctl', { do: 'next' }); };
    }
    follow(true);
  }
  if (m.kind === 'yt') {
    try { await ytApi(); } catch { return toast('YouTube could not load. Check your network or ad blocker.'); }
    if (S.media?.id !== m.id) return;
    if (yt?.for === m.id) return follow(true);
    if (yt?.loadVideoById) { yt.for = m.id; ytQuiet = Date.now() + 2500; yt.loadVideoById(m.yt, pos()); return; }
    if (yt) return;
    $('#stage').classList.remove('live'); const slot = h('div'); $('#ytBox').replaceChildren(slot); ytQuiet = Date.now() + 3000;
    const me = (yt = new YT.Player(slot, { videoId: m.yt, playerVars: { autoplay: 1, controls: 0, rel: 0, playsinline: 1, disablekb: 1, iv_load_policy: 3, start: Math.floor(pos()), origin: location.origin }, events: {
      onReady: () => { if (S.media?.kind !== 'yt') return; if (S.media.id !== me.for) { me.for = S.media.id; me.loadVideoById(S.media.yt, pos()); } me.was = -1; follow(true); },
      onStateChange: (e) => {
        if (e.data === 1) $('#stage').classList.add('live');
        const x = S.media; if (!x || x.id !== me.for) return;
        if (e.data === 0) return send('ctl', { do: 'ended', id: x.id });
        if (e.data === 1 && !x.dur && me.getDuration()) send('ctl', { do: 'dur', id: x.id, dur: me.getDuration() });
        if (Date.now() < ytQuiet) return;
        if (e.data === 2 && x.playing) send('ctl', { do: 'pause' }); if (e.data === 1 && !x.playing) send('ctl', { do: 'play' });
      },
      onError: () => { if (S.media?.by === S.id) { toast('The owner does not allow this video outside YouTube. Share its browser tab instead.', null, 7000); send('ctl', { do: 'next' }); } }
    } })); me.for = m.id;
  }
}
// keep every laptop on the same second
function follow(hard) {
  const m = S.media; if (!m) return; const t = pos();
  if (m.kind === 'file' && m.by === S.id) { const v = $('#fileBox video'); if (!v?.duration) return; if (Math.abs(v.currentTime - t) > (hard ? .4 : 1.5)) v.currentTime = Math.min(t, v.duration - .05); if (m.playing && v.paused && !v.ended) v.play().catch(() => {}); if (!m.playing && !v.paused) v.pause(); }
  if (m.kind === 'yt' && yt?.getPlayerState && yt.for === m.id) {
    const s = yt.getPlayerState(); if (hard) ytQuiet = Date.now() + 1500;
    if (m.playing && [2, 5, -1].includes(s)) yt.playVideo(); if (!m.playing && s === 1) yt.pauseVideo();
    if (s !== 3 && Math.abs((yt.getCurrentTime() || 0) - t) > (hard ? .7 : 1.6)) { ytQuiet = Date.now() + 1500; yt.seekTo(t, true); }
  }
}
setInterval(() => follow(), 2000);

function stageUp() {
  const m = S.media, st = $('#stage'), v = $('#shareVideo'), src = S.screen ? S.screen.by : m?.kind === 'file' && m.by !== S.id ? m.by : null;
  if (S.screen && S.screen.by !== S.id) S.steer = !!S.screen.control && !!S.player; if (!S.screen) { S.steer = S.tabLinked = false; S.player = null; }
  const stream = src === S.id ? shared : src ? mesh?.peers.get(src)?.share : null; if (v.srcObject !== (stream || null)) v.srcObject = stream || null;
  v.muted = src === S.id && !S.ownSound; if (stream) v.play().catch(() => {});
  st.dataset.on = S.screen ? 'share' : m?.kind === 'yt' ? 'yt' : m?.kind === 'file' ? (m.by === S.id ? 'file' : 'share') : ''; st.classList.toggle('steer', !!S.steer); st.setAttribute('aria-label', S.screen ? 'Shared by ' + nameOf(S.screen.by) : m?.title || 'Playing together');
  strip(); layout(); bar(); songNow();
}
const sliders = (what) => h('div.row', {}, h('label.vol', {}, 'Voices', range(S.voice * 100, 100, 'Voices volume', (x) => { S.voice = x / 100; mem.set('voice', S.voice); })), h('label.vol', {}, what, range(S.vol * 100, 100, what + ' volume', (x) => { S.vol = x / 100; mem.set('vol', S.vol); })));
// sound hides behind one button in the player
const volBtn = (what) => h('div.vols', {}, h('button.ic', { 'aria-label': 'Volume', title: 'Volume', 'aria-expanded': String(!!S.vols), onclick: () => { S.vols = !S.vols; strip(); } }, icon('sound')), S.vols && h('div.volpop.gl', {}, sliders(what)));
const layBtn = () => { const b = ib('layout', 'Layout', layPop); b.id = 'b-lay'; return b; };
const seekBar = () => { const m = S.media, r = range(Math.min(pos(), m.dur || 0), m.dur || 1, 'Position', () => { r.busy = true; now1.textContent = tm(r.value); }, { step: .1 }); const now1 = h('span.tm', {}, tm(pos())); r.addEventListener('change', () => { r.busy = false; send('ctl', { do: 'seek', to: +r.value }); }); r.classList.add('seek'); r.now1 = now1; const d = h('div.row', {}, now1, r, h('span.tm', {}, m.dur ? tm(m.dur) : 'Live')); Object.defineProperty(d, 'now1', { set: (n) => { r.now1 = n; now1.remove(); d.lastChild.remove(); d.classList.add('sline'); } }); return d; };
const tabSeek = () => { const p = S.player, live = !p.dur, r = range(tabPos(), p.dur || 1, 'Position', () => { r.busy = true; c.textContent = tm(r.value); }, { step: .1, disabled: live }), c = h('span.tm', {}, tm(tabPos())); r.classList.add('tabseek'); r.now1 = c; r.addEventListener('change', () => { r.busy = false; steerCmd({ do: 'seek', to: +r.value }); }); const d = h('div.row.sline', {}, r); Object.defineProperty(d, 'now1', { set: (n) => (r.now1 = n) }); return d; };
const playBtn = () => h('button.pp', { 'aria-label': S.media.playing ? 'Pause for everyone' : 'Play for everyone', onclick: () => send('ctl', { do: S.media.playing ? 'pause' : 'play' }) }, icon(S.media.playing ? 'pause' : 'play'));
const ib = (ic, lab, fn) => h('button.ic', { 'aria-label': lab, title: lab, onclick: fn }, icon(ic));
function strip() {
  const el = $('#strip'), m = S.media, s = S.screen; if (!s && !m) return el.replaceChildren(); const time = (cls, now1, dur) => h('span.tm.time', {}, h('b', { class: cls }, tm(now1)), dur ? ' / ' + tm(dur) : '');
  if (s) {
    const own = s.by === S.id, p = S.player, rates = [1, 1.25, 1.5, 2, .75], seek = p?.dur ? tabSeek() : null, clock1 = p?.dur ? time('c', tabPos(), p.dur) : null; if (seek) seek.now1 = clock1.firstChild;
    const row = h('div.row', {}, p && [h('button.pp', { 'aria-label': p.paused ? 'Play' : 'Pause', onclick: () => steerCmd({ do: 'toggle' }) }, icon(p.paused ? 'play' : 'pause')), ib('back', 'Back 10 seconds', () => steerCmd({ do: 'skip', by: -10 })), ib('fwd', 'Forward 10 seconds', () => steerCmd({ do: 'skip', by: 10 })), p.next && ib('next', 'Next', () => steerCmd({ do: 'next' })), clock1],
      h('div.ttl.grow', { title: S.steer ? 'Click on the picture to use the tab itself' : '' }, p?.title || (own ? 'You are sharing' : nameOf(s.by) + ' is sharing')),
      !p && own && !tab.ready() && !matchMedia('(pointer:coarse)').matches && h('button.mini', { title: 'Play, pause and seek right here', onclick: setupCard }, 'Turn on tab controls'),
      p && [p.cc && h('button.mini', { 'aria-pressed': String(p.ccOn), title: 'Subtitles', onclick: () => steerCmd({ do: 'cc' }) }, 'CC'), h('button.mini', { title: 'Speed', 'aria-label': 'Speed ' + p.rate, onclick: () => steerCmd({ do: 'rate', to: rates[(rates.indexOf(p.rate) + 1) % rates.length] }) }, p.rate + 'x')],
      volBtn('Shared sound'), layBtn(), own && S.steer && h('button.mini', { 'aria-pressed': String(!!s.control), title: 'Let others click and type in this tab too', onclick: () => { S.allow = !s.control; send('screen', { on: true, control: S.allow }); } }, 'Share control'),
      own && h('button.mini.stop', { onclick: () => stopShare() }, 'Stop sharing'));
    return el.replaceChildren(...[seek, row].filter(Boolean));
  }
  if (m.mode !== 'watch') return el.replaceChildren();
  const bar1 = seekBar(), t1 = time('c', pos(), m.dur); bar1.now1 = t1.firstChild;
  el.replaceChildren(bar1, h('div.row', {}, playBtn(), ib('back', 'Back 10 seconds', () => send('ctl', { do: 'seek', to: Math.max(0, pos() - 10) })), ib('fwd', 'Forward 10 seconds', () => send('ctl', { do: 'seek', to: pos() + 10 })), S.queue.length ? ib('next', 'Play next', () => send('ctl', { do: 'next' })) : null, t1, h('div.ttl.grow', { title: S.queue.length ? 'Next: ' + S.queue[0].title : '' }, m.title), volBtn('Film'), layBtn(), h('button.mini.stop', { onclick: () => send('ctl', { do: 'stop' }) }, 'Stop')));
}
/* the player belongs to the picture: it comes with your pointer and goes when the pointer leaves */
let stripOff = 0; const showStrip = (on, ms = 2400) => { clearTimeout(stripOff); root.toggleAttribute('data-strip', on); if (on) stripOff = setTimeout(() => ($('#strip:hover') || S.vols || $('#strip').contains(document.activeElement) && document.activeElement.type === 'range' && document.activeElement.matches(':active') ? showStrip(true) : showStrip(false)), ms); else if (S.vols) { S.vols = false; strip(); } };
for (const k of ['#stage', '#strip']) { $(k).addEventListener('pointermove', () => showStrip(true), { passive: true }); $(k).addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && !e.relatedTarget?.closest?.('#stage,#strip')) showStrip(false); }); } $('#strip').addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) showStrip(true, 6000); });
/* ---------- the whole screen, with no browser around it ---------- */
function goFull(on = !document.fullscreenElement) { if (!on) return document.fullscreenElement && document.exitFullscreen(); root.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => toast('This browser did not allow full screen.')); }
document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement; root.toggleAttribute('data-full', on); $('#full').setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); $('#whole').setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); layout(); if (on && !mem.get('fulltip')) { mem.set('fulltip', 1); toast('Double tap again, or press Esc, to come back.'); } });
$('#area').addEventListener('dblclick', (e) => { if (!e.target.closest('button,input,textarea,a,#panel,#strip,#gameBox,#board')) goFull(); });
{ let last = null, at = 0; addEventListener('keydown', (e) => { const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range'; if (typing || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return; if (e.key === 'f' && e.target !== touch) return goFull(); if (!e.key.startsWith('Arrow') || root.hasAttribute('data-gaming') || e.target.type === 'range' || e.target === touch) return void (last = null); if (last === e.key && Date.now() - at < 380) { last = null; goFull(); } else { last = e.key; at = Date.now(); } }); }
// everything that used to sit in the top bar, behind your picture
const mePop = () => pop('me', h('h2', {}, me?.name || 'You'), code && S.home && root.dataset.view === 'room' && h('button.opt', { onclick: () => { shut(); invitePop(); } }, icon('person'), h('b', {}, 'Invite')), document.fullscreenEnabled && h('button.opt', { onclick: () => { shut(); goFull(); } }, icon('full'), h('b', {}, document.fullscreenElement ? 'Leave full screen' : 'Full screen')), h('div.opt.dk', {}, icon(S.dark ? 'moon' : 'sun'), sw('Dark mode', S.dark, () => $('#theme').click())),
  h('button.opt', { onclick: () => { shut(); if (root.dataset.view === 'room') { S.setTab = 'you'; openPanel('style'); } else $('#gear').click(); } }, icon('style'), h('b', {}, 'Settings')), h('button.opt', { onclick: () => { shut(); profile(); } }, face(me), h('b', {}, 'Your profile')));
$('#meBtn').onclick = mePop;
/* who is here, and who is at the door */
const knocker = (id, name) => h('div.wh', {}, face({ name }), h('span', {}, h('b', {}, name), h('small', {}, 'wants to join')), h('button.go', { onclick: () => answer(id, true) }, 'Let in'), ib('x', 'Not now', () => answer(id, false)));
const answer = (id, ok) => send('admit', { id, ok });
let whoOpen = null;
const pinNow = () => (S.pin === undefined ? S.room.star : S.pin) || null;
function whoRow(p) {
  const pin = pinNow() === p.id, item = (ic, t, fn, cls = '') => h('button.opt' + cls, { onclick: () => { whoOpen = null; fn(); whoNow(); } }, icon(ic), h('b', {}, t));
  return [h('div.wh', {}, face(p), h('span', {}, h('b', {}, p.name), p.you || S.raised?.has(p.id) ? h('small', {}, S.raised?.has(p.id) ? 'Hand raised' : 'You') : null), pin ? icon('pin') : null, p.mic ? null : icon('micoff'), p.cam ? null : icon('camoff'), h('button.ic', { 'aria-label': 'Options for ' + p.name, title: 'Options', 'aria-expanded': String(whoOpen === p.id), onclick: () => { whoOpen = whoOpen === p.id ? null : p.id; whoNow(); } }, icon('dots'))),
    whoOpen === p.id && h('div.whm', {}, item('pin', pin ? 'Unpin' : 'Pin for me', () => { S.pin = pin ? null : p.id; layout(); }),
      S.home && item('people', S.room.star === p.id ? 'Stop showing big for everyone' : 'Show big for everyone', () => { S.pin = undefined; send('star', { id: S.room.star === p.id ? null : p.id }); }),
      !p.you && item('sound', quietFor.has(p.id) ? 'Hear them again' : 'Mute for me', () => { quietFor.has(p.id) ? quietFor.delete(p.id) : quietFor.add(p.id); }),
      S.home && !p.you && p.mic && item('micoff', 'Turn off their microphone', () => send('quiet', { id: p.id })),
      S.home && !p.you && item('x', 'Remove from the room', () => send('remove', { id: p.id }), '.dangerous'))];
}
const whoList = () => [h('h2', {}, `In this room (${S.people.size + 1})`), knocks.size ? h('div.asks', {}, [...knocks].map(([id, n]) => knocker(id, n))) : null,
  h('div.scrolly', {}, [{ id: S.id, name: (S.name || me?.name || 'You'), you: true, mic: S.mic, cam: S.cam, pic: S.pic, hue: S.hue }, ...[...S.people].map(([id, p]) => ({ ...p, id }))].map(whoRow)),
  S.home ? h('button.opt', { onclick: () => { shut(); invitePop(); } }, icon('person'), h('b', {}, 'Invite')) : null].filter(Boolean);
function whoNow() {
  $('#who span').textContent = S.people.size + 1; $('#who').classList.toggle('ask', !!knocks.size); const p = $('.pop'); if (p?.dataset.k === 'who') p.replaceChildren(...whoList());
}
$('#who').onclick = () => { whoOpen = null; pop('who', ...whoList()); };
/* the song that is on: a small button beside the people, there only while something plays */
const tune = () => (S.media?.mode === 'music' ? { t: S.media.title, by: 'Added by ' + S.media.name, on: S.media.playing } : S.spot ? { t: S.spot.title, by: `${S.spot.artist}, on Spotify`, on: S.spot.playing, sp: true, img: S.spot.img } : null);
function songUi() {
  const x = tune(); if (!x) return [];
  return [h('div.sg', {}, x.img ? h('img', { src: x.img, alt: '' }) : h('span.eqb', {}, icon('music')), h('span', {}, h('b', {}, x.t), h('small', {}, x.by))),
    h('div.row.sgc', {}, x.sp ? ib('back', 'Previous song', () => spDo('prev')) : ib('back', 'From the start', () => send('ctl', { do: 'seek', to: 0 })), h('button.pp', { 'aria-label': x.on ? 'Pause for everyone' : 'Play for everyone', onclick: () => (x.sp ? spDo(x.on ? 'pause' : 'play') : send('ctl', { do: x.on ? 'pause' : 'play' })) }, icon(x.on ? 'pause' : 'play')), ib('next', 'Next song', () => (x.sp ? spDo('next') : send('ctl', { do: 'next' })))),
    !x.sp && seekBar(), !x.sp && h('label.vol', {}, 'Volume', range(S.vol * 100, 100, 'Music volume', (v) => { S.vol = v / 100; mem.set('vol', S.vol); })),
    h('button.opt', { onclick: () => { shut(); openPanel('music'); } }, icon('plus'), h('b', {}, 'Open Music and add songs')),
    S.party && h('button.opt', { onclick: () => { shut(); send('party', { do: 'stop' }); } }, icon('party'), h('b', {}, 'End the party')),
    h('button.opt.dangerous', { onclick: () => { shut(); if (x.sp) { spDo('pause'); } else send('ctl', { do: 'stop' }); } }, icon('x'), h('b', {}, x.sp ? 'Pause Spotify' : 'Stop the music'))].filter(Boolean);
}
function songNow() {
  const x = root.dataset.view === 'room' && tune(), b = $('#song'); b.hidden = !x; if (x) { b.querySelector('span').textContent = x.t; b.classList.toggle('still', !x.on); b.setAttribute('aria-label', 'Now playing: ' + x.t); }
  const p = $('.pop'); if (p?.dataset.k === 'song') { if (!x) shut(); else if (!p.querySelector('input:active')) p.replaceChildren(...songUi()); }
}
$('#song').onclick = () => pop('song', ...songUi());
$('#ribbon').onclick = (e) => { if (e.target.closest('button')) send('party', { do: 'stop' }); };
$('#whole').onclick = () => goFull();
$('#full').onclick = () => goFull();

/* ---------- side panel ---------- */
export function openPanel(k) {
  if (S.panel === 'games' && k !== 'games') renderGame.stop?.();
  S.panel = k; if (k === 'chat') { S.unread = 0; $('#said').replaceChildren(); } shut(); bar(); setTitle(); if (k) panel(); layout(); if (k === 'chat' && !matchMedia('(pointer:coarse)').matches) toWrite(); if (k === 'music') requestAnimationFrame(layout);
}
$('#panelClose').onclick = () => openPanel(null);
const ytId = (s) => s.match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})/)?.[1] || (/^[\w-]{11}$/.test(s.trim()) ? s.trim() : null);
function addForm(mode) {
  const i = h('input', { type: 'url', placeholder: 'Paste a YouTube link', 'aria-label': 'YouTube link' });
  const f = h('input', { type: 'file', accept: mode === 'music' ? 'audio/*,video/*' : 'video/*,audio/*', multiple: true, hidden: true, onchange: () => { for (const x of f.files) { const ref = crypto.randomUUID(); files.set(ref, x); send('add', { kind: 'file', ref, title: x.name.replace(/\.\w+$/, ''), mode, audio: x.type.startsWith('audio') }); } f.value = ''; } });
  return h('form.fields', { onsubmit: (e) => { e.preventDefault(); const id = ytId(i.value); if (!id) return toast('That does not look like a YouTube link.'); send('add', { kind: 'yt', yt: id, mode }); i.value = ''; } }, h('div.say', {}, i, h('button.go', { 'aria-label': 'Add' }, icon('plus'))), h('button.go.soft', { type: 'button', onclick: () => f.click() }, icon(mode === 'music' ? 'music' : 'watch'), canShare ? 'Play a file from this laptop' : 'Play a file from this device'), f);
}
const shareFirst = (what) => S.screen?.by === S.id || !canShare ? null : h('div.first', {}, h('button.go', { onclick: () => startShare('browser') }, icon('share'), `Share the tab with your ${what}`), h('p.muted', {}, 'Any site, no link needed. Play, pause and seek show up right here.'), h('div.or', {}, 'or play it inside the room'));
const queueList = () => S.queue.length ? h('div', {}, h('b', {}, 'Up next'), S.queue.map((q) => h('div.q', {}, q.kind === 'yt' ? h('img', { src: `https://i.ytimg.com/vi/${q.yt}/mqdefault.jpg`, alt: '', onerror: (e) => (e.target.style.visibility = 'hidden') }) : h('span.ph0', {}, icon(q.audio ? 'music' : 'watch')), h('div.grow', {}, q.title, h('small', {}, 'Added by ' + q.name)), ib('play', 'Play now', () => send('ctl', { do: 'jump', id: q.id })), ib('x', 'Remove', () => send('ctl', { do: 'drop', id: q.id }))))) : null;
const duckSwitch = () => h('div.row', {}, h('span.grow', {}, 'Lower it while someone talks'), h('button.sw.mini', { role: 'switch', 'aria-label': 'Lower it while someone talks', 'aria-checked': String(S.duck), onclick: (e) => { S.duck = !S.duck; mem.set('duck', S.duck); e.currentTarget.setAttribute('aria-checked', S.duck); } }, h('span.kn')));

const PANELS = {
  watch: ['Watch together', () => [S.media?.mode === 'watch' ? null : h('div', {}, h('p.muted', {}, 'Everyone sees the same second. Anyone can pause, skip or add the next one.')), shareFirst('film'), addForm('watch'), duckSwitch(), queueList(), S.media?.mode === 'music' && h('button.go.soft', { onclick: () => send('ctl', { do: 'mode', mode: 'watch' }) }, 'Put what is playing on the big screen')]],
  music: ['Music', () => {
    const m = S.media?.mode === 'music' ? S.media : null;
    return [m && h('div#musicSlot', { style: m.kind === 'file' && m.audio ? 'display:grid;place-items:center;border-radius:16px;background:url(/img/w-dance.jpg) center/cover' : '' }), m && h('div.row', {}, playBtn(), h('div.grow', {}, h('div.ttl', {}, m.title), h('div.sub', {}, 'Added by ' + m.name)), ib('next', 'Next song', () => send('ctl', { do: 'next' })), ib('x', 'Stop music', () => send('ctl', { do: 'stop' }))), m && seekBar(), m && sliders('Music'), !m && h('p.muted', {}, 'Everyone hears the same song at the same second.'), spotifyUi(), shareFirst('song'), addForm('music'), duckSwitch(), queueList(), !S.party && h('button.go.soft', { onclick: () => send('party', { do: 'start', type: 'dance' }) }, icon('party'), 'Turn on dance lights')];
  }],
  photos: ['Photos', () => {
    const f = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async () => { for (const x of [...f.files].slice(0, 10)) await sendPhoto(x); f.value = ''; } }), add = h('button.go', { onclick: () => f.click() }, icon('plus'), 'Add photos');
    if (!S.photos.length) return [h('div.empty', {}, h('h3', {}, 'No photos yet'), h('p', {}, 'Add one and it opens for everyone.'), add, f)];
    S.shot = Math.min(S.shot, S.photos.length - 1); const p = S.photos[S.shot];
    return [h('div.shot', {}, h('img', { src: p.data, alt: 'Photo from ' + p.name })), h('div.row', {}, h('span.grow.muted', {}, 'From ' + p.name), ib('x', 'Delete this photo', () => send('unphoto', { id: p.id })), add), h('div.thumbs', {}, S.photos.map((q, i) => h('button', { 'aria-label': 'Photo ' + (i + 1), 'aria-pressed': String(i === S.shot), onclick: () => { S.shot = i; panel(); } }, h('img', { src: q.data, alt: '' })))), f];
  }],
  notes: ['Notes', () => { let t; return [h('p.muted', {}, 'Saved here for next time. Everyone can write.'), h('textarea#noteText', { 'aria-label': 'Shared notes', placeholder: 'Trip plans, film list, anything', value: S.notes, oninput: (e) => { S.notes = e.target.value; keep(); clearTimeout(t); t = setTimeout(() => send('notes', { text: S.notes }), 300); } })]; }],
  chat: ['Chat', () => { const l = h('div.msgs'); requestAnimationFrame(() => { fillChat(l); grow(); }); return [canTell(), l, composer()]; }],
  games: ['Games', () => renderGame()],
  looks: ['Camera looks', () => looksUi()],
  gestures: ['Gestures', () => gestureUi()],
  style: ['Settings', () => settingsUi()],
  party: ['Party', partyPanel]
};
const bubble = (c) => { const me = c.by === S.id || (S.home && c.name === S.name); return h('div.msg' + (me ? '.mine' : ''), {}, me ? null : h('small', {}, c.name), c.text); };
function fillChat(l = $('.msgs')) { if (!l) return; l.replaceChildren(...(S.chat.length ? S.chat.map(bubble) : [h('p.muted', { style: 'margin:auto' }, 'Say something.')])); l.scrollTop = 1e6; }
// what you are writing stays yours: it wraps and grows, and survives closing the chat or leaving the tab
let typed = '', caret = [0, 0], writing = false;
const grow = (i = $('.cin')) => { if (!i) return; i.style.height = '0'; i.style.height = Math.min(150, Math.max(46, i.scrollHeight + 2)) + 'px'; };
function composer() {
  const i = h('textarea.cin', { rows: 1, 'aria-label': 'Message', placeholder: 'Message', maxLength: 1000, enterKeyHint: 'send', value: typed, oninput: () => { typed = i.value; grow(i); }, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } } });
  const f = h('form.say.csay', { onsubmit: (e) => { e.preventDefault(); if (i.value.trim()) send('chat', { text: i.value }); i.value = typed = ''; grow(i); i.focus(); } }, i, h('button.go', { 'aria-label': 'Send' }, icon('send')));
  return f;
}
// the panel is hidden for its first moment and cannot take the cursor yet, so try until it can
function toWrite(n = 0) { if (S.panel !== 'chat' || document.activeElement?.matches('.cin') || n > 25) return; toCaret([typed.length, typed.length]); setTimeout(toWrite, 60, n + 1); }
const toCaret = (at = caret) => { const i = $('.cin'); if (i) { i.focus({ preventScroll: true }); i.setSelectionRange(...at); } };
document.addEventListener('selectionchange', () => { const i = document.activeElement; if (i?.matches?.('.cin') && document.hasFocus() && !document.hidden) caret = [i.selectionStart, i.selectionEnd]; });
addEventListener('blur', () => { const i = document.activeElement; writing = !!i?.matches?.('.cin'); if (writing) caret = [i.selectionStart, i.selectionEnd]; });
addEventListener('focus', () => { if (writing) { writing = false; toCaret([...caret]); } seenChat(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) seenChat(); });
/* being told about a message, also while you are in another tab */
const away = () => document.hidden || !document.hasFocus();
function seenChat() { if (S.panel === 'chat' && S.unread && !away()) { S.unread = 0; bar(); setTitle(); } }
const askTell = async () => { try { const ok = await Notification.requestPermission(); toast(ok === 'granted' ? 'Done. You will hear about messages in other tabs too.' : 'Notifications stay off. You can allow them from the lock icon in the address bar.', null, 6000); } catch {} $('.tellme')?.remove(); };
const canTell = () => window.Notification?.permission === 'default' ? h('button.opt.tellme', { type: 'button', onclick: askTell }, icon('chat'), h('span', {}, h('b', {}, 'Get message notifications'), h('small', {}, 'Even when you are in another tab'))) : null;
function tellOut(m) {
  if (window.Notification?.permission !== 'granted') return;
  try { const n = new Notification(m.name, { body: m.text.slice(0, 200), tag: 'chat-' + code, renotify: true, silent: true, icon: '/icon.svg' }); n.onclick = () => { window.focus(); if (S.panel !== 'chat') openPanel('chat'); n.close(); }; } catch {}
}
function panel() { const [t, f] = PANELS[S.panel]; $('#panelTitle').textContent = S.panel === 'games' && S.game && !S.game.lobby ? gameNames[S.game.type] || play.GAMES[S.game.type]?.[0] : t; if (panel.was !== S.panel) { panel.was = S.panel; if (!still.matches) $('#panelBody').animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.85,.2,1)' }); } const b = $('#panelBody'), y = b.scrollTop; b.replaceChildren(...[f()].flat(9).filter(Boolean)); b.scrollTop = y; }
export const refresh = (...k) => { if (!k.includes(S.panel)) return; if (S.panel === 'chat') return fillChat(); const a = document.activeElement; if (a?.matches?.('#panelBody :is(input:not([type=range]),textarea)')) { const v = a.value, l = a.getAttribute('aria-label'), at = [a.selectionStart, a.selectionEnd]; panel(); const n = [...document.querySelectorAll('#panelBody :is(input,textarea)')].find((x) => x.getAttribute('aria-label') === l); if (n) { n.value = v; n.focus(); try { n.setSelectionRange(...at); } catch {} } } else panel(); layout(); };
async function sendPhoto(file) {
  try {
    const b = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = h('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) }); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
    let q = .85, d; do d = c.toDataURL('image/jpeg', q); while (d.length > 850e3 && (q -= .12) > .2); send('photo', { data: d });
  } catch { toast('Could not open ' + file.name); }
}
setInterval(() => { const r = document.querySelector(S.media?.mode === 'music' ? '#panelBody .seek' : '#strip .seek'); if (r && !r.busy && S.media?.dur) { r.value = pos(); paint(r); r.now1.textContent = tm(pos()); } }, 500);

setInterval(() => { const r = $('#strip .tabseek'); if (r && !r.busy && S.player?.dur) { r.value = tabPos(); paint(r); r.now1.textContent = tm(tabPos()); } }, 250);

/* ---------- your own look: camera, background, colours ---------- */
const sw = (label, on, fn, note) => h('div.row', {}, h('span.grow', {}, label, note && h('small.muted', { style: 'display:block' }, note)), h('button.sw.mini', { role: 'switch', 'aria-label': label, 'aria-checked': String(!!on), onclick: (e) => { const v = e.currentTarget.getAttribute('aria-checked') !== 'true'; e.currentTarget.setAttribute('aria-checked', v); fn(v); } }, h('span.kn')));
const press = (e) => { const me = e.currentTarget; me.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b === me)); };
const choice = (label, opts, val, fn) => h('div.choice', { role: 'group', 'aria-label': label }, h('span', {}, label), h('div', {}, opts.map(([k, n]) => h('button', { 'aria-pressed': String(k === val), onclick: (e) => { press(e); fn(k); } }, n))));
const swatches = (items, val, fn) => h('div.swatches', {}, items.map(([k, n, css]) => h('button', { 'aria-pressed': String(k === val), 'aria-label': n, onclick: (e) => { press(e); fn(k); } }, h('i', { style: css }), h('span', {}, n))));
const chooseImage = (max, fn) => { const f = h('input', { type: 'file', accept: 'image/*', onchange: async () => { try { const b = await createImageBitmap(f.files[0]), k = Math.min(1, max / Math.max(b.width, b.height)), c = h('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) }); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); fn(c.toDataURL('image/jpeg', .86)); } catch { toast('Could not open that picture.'); } } }); f.click(); };
function setLook(o) { Object.assign(S.ui.look, o); saveUi(); camera.set(o); if ('own' in o) box('readwrite', (s) => s.put(o.own, 'own-scene')); if (!S.cam) toast('Turn your camera on to see this.'); }
function looksUi(small) {
  const l = S.ui.look, face = 'linear-gradient(160deg,#e9c9a8,#a8674a 55%,#33424f 56%,#7f99a6)', css = { fresh: 'saturate(1.25) contrast(1.06)', warm: 'sepia(.35) saturate(1.3)', cool: 'hue-rotate(14deg) saturate(.9) brightness(1.05)', film: 'saturate(.75) contrast(1.1) sepia(.15) brightness(1.06)', rose: 'sepia(.15) hue-rotate(-24deg) saturate(1.25)', drama: 'contrast(1.4) saturate(.75)', mono: 'grayscale(1)', noir: 'grayscale(1) contrast(1.6)', candy: 'saturate(1.7)' };
  return [h('div.fields', {}, h('label.vol', {}, 'Auto refine', range(l.refine * 100, 100, 'Auto refine', (x) => setLook({ refine: x / 100 }))), h('small.muted', {}, 'Evens out the light and softens skin a little. Zero turns it off.')),
    h('h3', {}, 'Filter'), swatches(Object.entries(FILTERS).map(([k, [n]]) => [k, n, `background:${face};filter:${css[k] || 'none'}`]), l.filter, (k) => setLook({ filter: k })),
    h('h3', {}, 'Background'), swatches(Object.entries(SCENES).map(([k, n]) => [k, n, k === 'none' ? `background:${face}` : k === 'soft' ? `background:url(/img/bg-hills.jpg) center/cover;filter:blur(1.5px)` : k === 'blur' ? `background:url(/img/bg-hills.jpg) center/cover;filter:blur(5px)` : `background:url(${sceneUrl(k)}) center/cover`]).concat(l.own ? [['own', 'Yours', `background:url(${l.own}) center/cover`]] : []), l.scene, (k) => setLook({ scene: k })),
    h('button.go.soft', { onclick: () => chooseImage(1280, (d) => { setLook({ own: d, scene: 'own' }); if (small) { shut(); looksPop(); } else refresh('looks'); }) }, icon('photos'), 'Use my own picture')];
}
const WALLS = [['calm', 'Calm', 'background:linear-gradient(150deg,#22304a,#101725 60%,#2a2230)'], ['silk', 'Silk', 'background:url(/img/wd.jpg) center/cover'], ['graphite', 'Graphite', 'background:#17191d'], ['ocean', 'Ocean', 'background:linear-gradient(160deg,#0c2a3a,#081620)'], ['forest', 'Forest', 'background:linear-gradient(160deg,#16352b,#0b1a17)'], ['plum', 'Plum', 'background:linear-gradient(160deg,#36203c,#170f1f)'], ['sand', 'Sand', 'background:linear-gradient(160deg,#e9dccb,#cdb79d)'], ['hills', 'Hills', 'background:url(/img/bg-hills.jpg) center/cover']];
function dressRoom() {
  const u = S.ui; root.dataset.bg = u.bg; root.style.setProperty('--dim', u.dim / 100);
  if (u.accent) { root.style.setProperty('--ac', u.accent); root.style.setProperty('--on', '#0c1526'); } else { root.style.removeProperty('--ac'); root.style.removeProperty('--on'); }
  $('.wall.mine').style.backgroundImage = u.bg === 'own' && u.own ? `url(${u.own})` : '';
}
function styleUi() {
  const u = S.ui, set = (o) => { Object.assign(u, o); saveUi(); dressRoom(); layout(); };
  return [h('h3', {}, 'Room background'), swatches(WALLS.concat(u.own ? [['own', 'Yours', `background:url(${u.own}) center/cover`]] : []), u.bg, (k) => set({ bg: k })),
    h('button.go.soft', { onclick: () => chooseImage(1920, (d) => { set({ own: d, bg: 'own' }); box('readwrite', (s) => s.put(d, wallKey)); refresh('style'); }) }, icon('photos'), 'Use my own picture'),
    h('label.vol', {}, 'Dim it', range(u.dim, 85, 'Dim the background', (x) => set({ dim: x }))),
    h('h3', {}, 'Colour'), swatches([['', 'Default', 'background:#8fbcff'], ['#ffb59b', 'Peach', 'background:#ffb59b'], ['#f3a6c4', 'Pink', 'background:#f3a6c4'], ['#c5b3ff', 'Lilac', 'background:#c5b3ff'], ['#8fe0c0', 'Mint', 'background:#8fe0c0'], ['#f2d17c', 'Gold', 'background:#f2d17c']], u.accent, (k) => set({ accent: k })),
    h('h3', {}, 'While watching or playing'), layUi(),
    sw('Ambient light', glowOn(), (v) => { if (S.home) { u.glow = undefined; S.room.glow = v; send('room', { glow: v }); } else u.glow = v; saveUi(); lightUp(); }, S.home ? 'The film\'s colours glow softly around it, for everyone in this room.' : 'The film\'s colours glow softly around it.'),
    sw('Hide buttons when I stop moving', u.hide, (v) => set({ hide: v })), sw('Cut off black bars', u.trim, (v) => { set({ trim: v }); trimBars(); }), h('p.muted', {}, 'Background, colour and these switches are only for you.')];
}

/* ---------- your account ---------- */
const post = (path, body = {}) => fetch('/api/account/' + path, { method: 'POST', keepalive: JSON.stringify(body).length < 50e3, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ error: 'Could not reach the server.' }));
let me = null, google = false, temp = false;
const face = (p, cls = '') => h('span.face' + cls, { style: `--h:${p?.hue ?? 215}` + (p?.pic ? `;background-image:url(${p.pic})` : '') }, p?.pic ? '' : initials(p?.name));
function took(m) { me = m; S.name = m.name; S.pic = m.pic; S.hue = m.hue; mem.set('name', m.name); mem.set('owner', m.id); mem.set('rooms', m.rooms); $('#name').value = m.name; $('#meBtn').hidden = false; $('#meBtn').replaceChildren(face(m)); }
const keepRooms = (o) => me && post('rooms', o).then((r) => { if (r.error) toast('Your account did not save that: ' + r.error); });
const field = (label, props) => h('label.fld', {}, h('span', {}, label), h('input', props));
// the way back in when the password is forgotten: shown once
function showCodeOnce(c, done) {
  const m = h('div.modal', {}, h('section.gl', { role: 'alertdialog', 'aria-label': 'Recovery code' }, h('h2', {}, 'Keep this recovery code'), h('p', {}, 'If you forget your password, this is the only way back in. It is shown just this once.'), h('div.code', {}, c),
    h('div.acts2.two', {}, h('button.go.soft', { onclick: () => navigator.clipboard.writeText(c).then(() => toast('Recovery code copied')) }, 'Copy'), h('button.go.soft', { onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([`${roomName}\nUsername: ${me?.user || ''}\nRecovery code: ${c}\n`], { type: 'text/plain' })), download: 'our-room-recovery-code.txt' }); a.click(); } }, 'Download')), h('button.go', { onclick: () => { m.remove(); done?.(); } }, 'I have saved it')));
  $('#modals').append(m);
}
const googleBtn = (label, link) => h('button.go.soft.goog', { type: 'button', onclick: () => { try { sessionStorage.setItem('after', location.pathname + location.hash); } catch {} location.href = '/auth/google' + (link ? '?link=1' : ''); } }, h('i.g'), label);
// a password box with an eye, so a slip of the finger can be seen
const passField = (label, props = {}) => { const i = h('input', { type: 'password', name: 'pass', required: true, maxLength: 200, ...props }), b = h('button.eye', { type: 'button', 'aria-label': 'Show password', onclick: () => { const on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.textContent = on ? 'Hide' : 'Show'; b.setAttribute('aria-label', on ? 'Hide password' : 'Show password'); } }, 'Show'); return h('label.fld', {}, h('span', {}, label), h('span.pw1', {}, i, b)); };
const codeField = () => h('label.fld', {}, h('span', {}, 'Code from the email'), h('input.otp', { name: 'code', required: true, inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, placeholder: '000000' }));
const resend = (get, set) => { const b = h('button.lnk', { type: 'button', onclick: async () => { b.disabled = true; const r = await post('resend', { token: get() }); if (r.error) { b.disabled = false; return toast(r.error); } set(r.token); toast('A new code is on its way.'); wait(); } }); const wait = () => { let n = 30; b.disabled = true; const t = setInterval(() => { b.textContent = --n > 0 ? `Send again in ${n}s` : 'Send a new code'; if (n <= 0) { clearInterval(t); b.disabled = false; } }, 1000); b.textContent = `Send again in ${n}s`; }; wait(); return b; };
const terminalNote = (r) => r?.terminal && h('p.warn', {}, 'Emails are not set up on this laptop yet, so the code is written in the terminal window where the app runs.');
let draftAcc = {}, sent = null;
/* sign in comes first; making an account, codes and lost passwords are steps from there */
function authUi(mode = 'login') {
  root.dataset.view = 'auth'; const box1 = $('#auth'), user = (label = 'Username or email') => field(label, { name: 'user', maxLength: 120, required: true, autocomplete: 'username', autocapitalize: 'off', spellcheck: false, value: draftAcc.user || '' }), link = (t, m) => h('button.lnk', { type: 'button', onclick: () => authUi(m) }, t);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], two = (n) => String(n).padStart(2, '0');
  const V = {
    login: { t: 'Sign in', s: code ? 'Sign in, then you go straight to the room.' : 'Welcome back. Your rooms are waiting.', f: () => [user(), passField('Password', { autocomplete: 'current-password' })], b: 'Sign in', end: () => [link('Forgot your password?', 'forgot'), h('p.alt', {}, 'New here? ', link('Create an account', 'signup'))] },
    signup: { t: 'Create your account', s: 'You do this once. After that you just sign in.', wide: true, f: () => [field('Full name', { name: 'name', maxLength: 24, required: true, autocomplete: 'name', value: draftAcc.name || '' }), field('Username', { name: 'user', maxLength: 21, required: true, autocomplete: 'username', autocapitalize: 'off', spellcheck: false, placeholder: 'Letters, numbers, dots', value: draftAcc.user || '' }), field('Email', { name: 'email', type: 'email', maxLength: 120, required: true, autocomplete: 'email', value: draftAcc.email || '' }), h('div.fld', {}, h('span', {}, 'Birthday (optional)'), h('div.bd', {}, h('select', { name: 'bd', 'aria-label': 'Day' }, h('option', { value: '' }, 'Day'), Array.from({ length: 31 }, (_, i) => h('option', { value: two(i + 1), selected: draftAcc.bd === two(i + 1) }, i + 1))), h('select', { name: 'bm', 'aria-label': 'Month' }, h('option', { value: '' }, 'Month'), MONTHS.map((n, i) => h('option', { value: two(i + 1), selected: draftAcc.bm === two(i + 1) }, n))))), passField('Password', { minLength: 8, autocomplete: 'new-password', placeholder: 'At least 8 characters' }), passField('Password again', { name: 'pass2', minLength: 8, autocomplete: 'new-password' })], b: 'Continue', end: () => [h('small.muted', {}, 'The owner of this app can see your name, username, email and rooms. Nobody can see your password.'), h('p.alt', {}, 'Already have an account? ', link('Sign in', 'login'))] },
    verify: { t: 'Check your email', s: `We sent a 6 digit code to ${sent?.to}. Look in spam too.`, f: () => [codeField(), terminalNote(sent)], b: 'Create account', end: () => [resend(() => sent.token, (t) => (sent.token = t)), link('Change my details', 'signup')] },
    forgot: { t: 'Forgot your password?', s: 'We email you a code to set a new one.', f: () => [user()], b: 'Email me a code', end: () => [link('I have a recovery code', 'recover'), link('Back to sign in', 'login')] },
    reset: { t: 'Set a new password', s: 'If that account has a checked email, a code is on its way to it.', f: () => [codeField(), passField('New password', { minLength: 8, autocomplete: 'new-password', placeholder: 'At least 8 characters' }), terminalNote(sent)], b: 'Save and sign in', end: () => [resend(() => sent.token, (t) => (sent.token = t)), link('I have a recovery code', 'recover'), link('Back to sign in', 'login')] },
    recover: { t: 'Use a recovery code', s: 'The code you saved when you made your account.', f: () => [user(), field('Recovery code', { name: 'code', required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: false }), passField('New password', { minLength: 8, autocomplete: 'new-password', placeholder: 'At least 8 characters' })], b: 'Save and sign in', end: () => [link('Back to sign in', 'login')] }
  }[mode];
  const err = h('p.err', { role: 'alert' }), b = h('button.go', {}, V.b), f = h('form' + (V.wide ? '.two' : ''), { onsubmit: async (e) => {
    e.preventDefault(); if (b.disabled) return; const d = Object.fromEntries(new FormData(f)); err.textContent = ''; if (mode === 'signup') { draftAcc = { name: d.name, user: d.user, email: d.email, bd: d.bd, bm: d.bm }; if (d.pass !== d.pass2) { err.textContent = 'The two passwords are not the same.'; return; } delete d.pass2; d.bday = d.bm && d.bd ? `${d.bm}-${d.bd}` : null; } else if (d.user) draftAcc.user = d.user;
    if (mode === 'verify' || mode === 'reset') d.token = sent.token; b.disabled = true; const r = await post(mode, d); b.disabled = false; if (r.error) { err.textContent = r.error; return; }
    if (r.off) { authUi('recover'); return toast('This server cannot send emails yet. Use your recovery code.'); } if (r.token) { sent = { ...r, for: mode }; return authUi(mode === 'signup' ? 'verify' : 'reset'); }
    const go1 = async () => { await entered(r.me); location.reload(); }; me = r.me; r.recovery ? showCodeOnce(r.recovery, go1) : go1();
  } }, V.f(), err, b);
  box1.classList.toggle('wide', !!V.wide); box1.replaceChildren(h('div.who', {}, h('h1', {}, V.t), h('p', {}, V.s)), ...(google && (mode === 'login' || mode === 'signup') ? [googleBtn('Continue with Google'), h('p.or', {}, 'or')] : []), f, h('div.ends', {}, V.end()), ...(temp && mode === 'signup' ? [h('p.warn', {}, 'This server has no permanent storage yet, so accounts are lost when it sleeps. The owner can fix it with DATABASE_URL (see SETUP.md).')] : []));
  if (mode === 'verify') $('.otp', f).addEventListener('input', (e) => { if (e.target.value.replace(/\D/g, '').length === 6) f.requestSubmit(); });
  if (!still.matches) box1.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 220 }); bar(); if (!matchMedia('(pointer:coarse)').matches) setTimeout(() => ([...f.querySelectorAll('input')].find((i) => !i.value) || $('input', f))?.focus(), 60);
}
// rooms made on this laptop before accounts existed move into the account
async function entered(m) {
  const here = roomsAll().filter((x) => x.key && !m.rooms.some((y) => y.code === x.code && y.key)), owner = mem.get('owner'); let bring = here.length && !owner;
  if (here.length && owner && owner !== m.id) bring = await new Promise((ok1) => { const w = sure(`Bring ${here.length === 1 ? 'the room' : here.length + ' rooms'} on this laptop?`, `${here.map(roomLabel).slice(0, 4).join(', ')} ${here.length === 1 ? 'was' : 'were'} used here before. Add only if ${here.length === 1 ? 'it is' : 'they are'} yours.`, [['Add to my account', () => ok1(true)]]); const o = new MutationObserver(() => { if (!w.isConnected) { o.disconnect(); setTimeout(() => ok1(false), 30); } }); o.observe($('#modals'), { childList: true }); });
  if (bring) { const r = await post('rooms', { set: here }); if (r.rooms) m.rooms = r.rooms; } took(m);
}
async function logout() { await post('logout'); for (const k of ['rooms', 'owner', 'name']) try { localStorage.removeItem('room.' + k); } catch {} for (const x of me.rooms) try { localStorage.removeItem('room.pass.' + x.code); } catch {} wantOut = true; location.href = '/'; }
async function saveMe(o) { const r = await post('profile', o); if (r.error) { toast(r.error); return false; } took(r.me); send('rename'); dress(); if (!code) home(); return true; }
const since = (t) => new Date(t).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
// the email of an account: shown when checked, otherwise a way to add it
function mailBox(done) {
  if (me.email && me.emailOk) return h('p.muted', {}, me.email + ' (verified)');
  const box1 = h('div.pw'), step = (r) => { let token = r.token; const f = h('form.pw', { onsubmit: async (e) => { e.preventDefault(); const x = await post('emailok', { token, code: new FormData(f).get('code') }); if (x.error) return toast(x.error); took(x.me); toast('Email verified'); done(); } }, h('p.muted', {}, 'Code sent to ' + r.to), codeField(), terminalNote(r), h('button.go', {}, 'Verify')); box1.replaceChildren(f, resend(() => token, (t) => (token = t))); };
  const f = h('form.pw', { onsubmit: async (e) => { e.preventDefault(); const r = await post('email', Object.fromEntries(new FormData(f))); if (r.error) return toast(r.error); step(r); } }, h('p.muted', {}, 'Add an email to get back in if you forget your password.'), field('Email', { name: 'email', type: 'email', required: true, maxLength: 120, autocomplete: 'email', value: me.email || '' }), me.pass && passField('Your password', { autocomplete: 'current-password' }), h('button.go.soft', {}, 'Email me a code')); box1.append(f); return box1;
}
function profile() {
  $('.modal.prof')?.remove(); const last = roomsAll().filter((x) => x.at).sort((a, b) => b.at - a.at)[0], inRoom = !!code, again = () => profile(), n = h('input', { value: me.name, maxLength: 24, 'aria-label': 'Your name' });
  const pic = () => chooseImage(640, (d) => { const i = new Image(); i.onload = async () => { const k = Math.min(i.width, i.height), c = h('canvas', { width: 192, height: 192 }); c.getContext('2d').drawImage(i, (i.width - k) / 2, (i.height - k) / 2, k, k, 0, 0, 192, 192); if (await saveMe({ pic: c.toDataURL('image/jpeg', .84) })) again(); }; i.src = d; });
  const pw = h('form.pw', { onsubmit: async (e) => { e.preventDefault(); const r = await post('password', Object.fromEntries(new FormData(pw))); if (r.error) return toast(r.error); took(r.me); m.remove(); toast('Password saved. Other devices are signed out.'); if (r.recovery) showCodeOnce(r.recovery); } }, !me.user && field('Choose a username', { name: 'user', required: true, maxLength: 21, autocomplete: 'username', autocapitalize: 'off' }), me.pass && passField('Current password', { name: 'old', autocomplete: 'current-password' }), passField('New password', { minLength: 8, autocomplete: 'new-password' }), h('button.go.soft', {}, 'Save password'));
  const m = h('div.modal.prof', { onclick: (e) => e.target === m && m.remove() }, h('section.gl.sets', { role: 'dialog', 'aria-label': 'Profile' }, h('div.ph', {}, h('h2', {}, 'Profile'), ib('x', 'Close', () => m.remove())), h('div.scrolly', {},
    h('div.idc', {}, h('button.pic', { 'aria-label': 'Change your picture', title: 'Change your picture', onclick: pic }, face(me, '.xl'), icon('photos')), h('div', {}, h('b', {}, me.name), h('small', {}, [me.user && '@' + me.user, me.google].filter(Boolean).join(', ')), h('small', {}, `Here since ${since(me.at)}, ${me.rooms.length} ${me.rooms.length === 1 ? 'room' : 'rooms'}`), last && h('small', {}, `Last in ${roomLabel(last)}, ${when(last.at).toLowerCase()}`))),
    h('form.say', { onsubmit: async (e) => { e.preventDefault(); if (await saveMe({ name: n.value })) { again(); toast('Name saved'); } } }, n, h('button.go', {}, 'Save')),
    h('div.hues', { role: 'group', 'aria-label': 'Your colour' }, [350, 20, 45, 150, 190, 215, 265, 310].map((x) => h('button', { style: `--h:${x}`, 'aria-label': 'Colour ' + x, 'aria-pressed': String(me.hue === x), onclick: async () => { if (await saveMe({ hue: x })) again(); } })), me.pic && h('button.mini', { onclick: async () => { if (await saveMe({ pic: null })) again(); } }, 'Remove picture')),
    ...(inRoom ? [h('small.muted', {}, 'Email, password and sign out are on the home page.')] : [h('h3', {}, 'Email'), mailBox(again), h('h3', {}, 'Signing in'), google && (me.google ? h('p.muted', {}, 'Google connected: ' + me.google) : googleBtn('Connect Google', true)), h('details', {}, h('summary', {}, me.pass ? 'Change password' : 'Add a username and password'), pw),
      h('div.acts2.two', {}, h('button.go.soft', { onclick: logout }, 'Sign out'), h('button.go.soft', { onclick: async () => { const r = await post('everywhere'); if (r.error) return toast(r.error); took(r.me); toast('Every other device is signed out.'); } }, 'Sign out other devices')),
            h('button.go.soft.dangerous', { onclick: () => { m.remove(); const p = h('input', { type: 'password', placeholder: 'Your password', 'aria-label': 'Your password', autocomplete: 'current-password' }), w = sure('Delete your account?', 'Your profile and list of rooms are removed for good. The rooms stay for the others in them.', [['Delete my account', async () => { const r = await post('remove', me.pass ? { pass: p.value } : { sure: true }); if (r.error) return toast(r.error); await logout(); }, '.danger']]); if (me.pass) { $('.acts2', w).before(p); p.focus(); } } }, 'Delete account')]))));
  $('#modals').append(m);
}

/* ---------- settings: this room, how it looks, games, you ---------- */
function sure(title, text, acts) { const m = h('div.modal', { onclick: (e) => e.target === m && m.remove() }, h('section.gl', { role: 'alertdialog', 'aria-label': title }, h('h2', {}, title), h('p', {}, text), h('div.acts2', {}, acts.map(([n, fn, cls]) => h('button.go' + (cls || ''), { onclick: () => { m.remove(); fn(); } }, n)), h('button.go.soft', { onclick: () => m.remove() }, 'Cancel')))); $('#modals').append(m); $('button', m).focus(); return m; }
const erase = (x) => fetch('/api/erase', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: x.code, key: x.key }) }).then((y) => y.json()).catch(() => ({ error: 'Could not reach the server.' }));
async function forget(c) { roomCut(c); try { for (const k of ['ui.', 'pass.']) localStorage.removeItem('room.' + k + c); } catch {} await box('readwrite', (s) => s.delete(c)); await box('readwrite', (s) => s.delete('own-wall:' + c)); }
const askDelete = (x, done) => !x.key ? sure(`Remove ${roomLabel(x)}?`, 'It leaves your list. You can join again with the code.', [['Remove from my list', async () => { await forget(x.code); done(); }]]) : sure(`Delete ${roomLabel(x)}?`, 'Remove it from your list only, or erase its chat, notes, photos and saved games for everyone.', [['Remove from my list', async () => { await forget(x.code); done(); }], ['Erase for everyone', async () => { const e = await erase(x); if (e.error) return toast(e.error); await forget(x.code); done(); }, '.danger']]);
const resetLook = async () => { Object.assign(S.ui, JSON.parse(JSON.stringify(FRESH))); saveUi(); await box('readwrite', (s) => s.delete(wallKey)); dressRoom(); camera.set(S.ui.look); edges.reset(); trimBars(); layout(); };
function gamesUi() {
  const w = (() => { try { return JSON.parse(localStorage.getItem('room.world') || '{}'); } catch { return {}; } })(), setW = (o) => { try { localStorage.setItem('room.world', JSON.stringify({ ...w, ...o })); } catch {} };
  return [choice('Picture quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], w.quality || 'medium', (k) => { setW({ quality: k }); play.quality(k); }), h('small.muted', {}, 'Lower it if a game feels slow.'),
    choice('Looking around', [['free', 'Move the mouse'], ['drag', 'Hold and drag']], mem.get('look', 'free'), (k) => mem.set('look', k)), h('label.vol', {}, 'Mouse speed', range(mem.get('lookSpeed', 1) * 50, 100, 'Mouse speed', (v) => mem.set('lookSpeed', Math.max(.1, v / 50)))), h('small.muted', {}, 'For The Last Light and The Long Way Home. Click once in the game to lock the mouse, press Esc to free it.')];
}
function youUi() {
  const st = mem.get('start', { mic: true, cam: true });
  return [choice('Shared picture', [['auto', 'Auto'], ['4k', '4K'], ['1080', '1080p'], ['720', '720p']], mem.get('sharq', 'auto'), (k) => { mem.set('sharq', k); mesh?.setShare(k); }), h('small.muted', {}, 'For what you share. Auto picks the sharpest your internet can carry, up to 4K.'), h('button.go.soft.mep', { onclick: () => { [...document.querySelectorAll('.modal')].forEach((m) => m.remove()); profile(); } }, face(me), 'Open your profile'), sw('Sound for new messages', mem.get('ding', true), (v) => { mem.set('ding', v); if (v) fx.ding(); }), sw('Join with the microphone on', st.mic, (v) => mem.set('start', { ...mem.get('start', st), mic: v })), sw('Join with the camera on', st.cam, (v) => mem.set('start', { ...mem.get('start', st), cam: v })), sw('Dark mode', S.dark, () => $('#theme').click()), h('button.go.soft.curator', { onclick: () => { [...document.querySelectorAll('.modal')].forEach((x) => x.remove()); curatorDesk(); } }, icon('person'), 'Curator desk')];
}
function roomUi() {
  const x = roomOf(code) || {}, n = h('input', { value: S.room.name || x.name || '', maxLength: 30, placeholder: 'Our room', 'aria-label': 'Room name' });
  if (!S.home) return [h('p.muted', {}, 'Only the people this room belongs to can change it.')];
  return [h('form.say', { onsubmit: (e) => { e.preventDefault(); send('room', { name: n.value.trim() }); toast('Room name saved'); } }, n, h('button.go', {}, 'Save')), sw('Pin this room', !!x.pin, (v) => { roomSet(code, { pin: v }); send('room', { pin: v }); }, 'It stays on top, and keeps its queue, your unfinished game and everything else for next time.'),
    h('h3', {}, 'Start fresh'), h('button.go.soft', { onclick: () => sure('Reset how it looks?', 'Background, colours, face sizes and camera looks go back to the start. Only for you.', [['Reset looks', async () => { await resetLook(); panel(); toast('Back to the start'); }]]) }, 'Reset how it looks'),
    h('button.go.soft', { onclick: () => sure('Clear this room?', 'Chat, notes, photos, the queue and saved games are erased for everyone in this room.', [['Clear the room', () => send('clear'), '.danger']]) }, 'Clear chat, notes and photos'), x.key && h('button.go.soft.dangerous', { onclick: () => askDelete(x, () => { wantOut = true; location.href = '/'; }) }, 'Delete this room')];
}
const TABS = [['room', 'Room'], ['look', 'Look'], ['games', 'Games'], ['you', 'You']];
function settingsUi() { const t = S.setTab || 'look'; return [h('div.seg', { role: 'tablist' }, TABS.map(([k, n]) => h('button', { role: 'tab', 'aria-selected': String(k === t), onclick: () => { S.setTab = k; panel(); $('#panelBody').scrollTop = 0; } }, n))), ...{ room: roomUi, look: styleUi, games: gamesUi, you: youUi }[t]()]; }

/* ---------- curator desk ---------- */
async function curatorDesk() {
  const m = h('div.modal', { onclick: (e) => e.target === m && m.remove() }, h('section.gl.sets.wide', { role: 'dialog', 'aria-label': 'Curator desk' }, h('div.ph', {}, h('h2', {}, 'Curator desk'), ib('x', 'Close', () => m.remove())), h('div.scrolly.desk', {}))); $('#modals').append(m);
  const body = $('.desk', m);
  const show = (r) => body.replaceChildren(
    h('p.muted', {}, `${r.accounts.length} ${r.accounts.length === 1 ? 'person' : 'people'}. Passwords are never shown, not even here \u2014 they are kept as one-way scrambles so no one can read them.`),
    h('div.filt', {}, (() => { const s = h('input', { placeholder: 'Search name, username, email, room', 'aria-label': 'Search accounts' }); s.oninput = () => { const q = s.value.toLowerCase(); for (const c of body.querySelectorAll('.acct')) c.hidden = !!q && !c.dataset.find.includes(q); }; return s; })()),
    h('div.accts', {}, r.accounts.map((x) => h('div.acct', { 'data-find': [x.name, x.user, x.email, x.google, ...x.rooms.map((y) => y.name)].filter(Boolean).join(' ').toLowerCase() },
      face({ name: x.name, hue: x.hue, pic: x.pic }), h('div.grow', {},
        h('b', {}, x.name, x.id === r.me ? h('span.you', {}, 'you') : null), h('small', {}, [x.user ? '@' + x.user : null, x.email && x.email + (x.emailOk ? '' : ' (not verified)'), x.google && x.google.toLowerCase() !== x.email ? x.google : null].filter(Boolean).join(' \u00b7 ') || 'Google only'),
        h('small', {}, `Joined ${since(x.at)} \u00b7 ${x.rooms.length} ${x.rooms.length === 1 ? 'room' : 'rooms'}`),
        x.rooms.length ? h('div.tags', {}, x.rooms.slice(0, 12).map((y) => h('span', { title: (y.mine ? 'Owns' : 'Guest in') + ' \u00b7 code ' + showCode(y.code) }, (y.pin ? '\u2605 ' : '') + (y.name || showCode(y.code)) + (y.mine ? '' : ' \u00b7 guest')))) : null)))));
  const gate = () => { const pw = h('input', { type: 'password', placeholder: 'Curator password', autocomplete: 'off', 'aria-label': 'Curator password' }), err = h('p.err', { role: 'alert' }),
    f = h('form.gate', { onsubmit: async (e) => { e.preventDefault(); const b = $('button', f); b.disabled = true; err.textContent = ''; const r = await post('desk', { pass: pw.value }); b.disabled = false; if (r.error) { err.textContent = r.error; pw.select(); return; } show(r); } }, h('p.muted', {}, 'This is your own curator password, not anyone\u2019s account password.'), pw, err, h('button.go', {}, 'Open'));
    body.replaceChildren(f); setTimeout(() => pw.focus(), 60); };
  gate();
}

/* ---------- the front page: your last room, then the rest ---------- */
const when = (t) => { if (!t) return 'Not joined yet'; const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5), c = new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); return d <= 0 ? 'Today, ' + c : d === 1 ? 'Yesterday, ' + c : d < 30 ? `${d} days ago` : new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
const story = (x) => when(x.at) + (x.at && x.with?.length ? ', with ' + (x.with.length > 2 ? `${x.with.slice(0, 2).join(', ')} and ${x.with.length - 2} more` : x.with.join(' and ')) : '') + (x.key ? '' : '. Guest');
const roomUrl = (x) => `/r/${x.code}` + (x.key ? '#' + x.key : '');
let editing = null;
function home() {
  const l = roomsAll().slice(), last = l.filter((x) => x.at).sort((x, y) => y.at - x.at)[0], rest = l.filter((x) => x !== last).sort((x, y) => !!y.pin - !!x.pin || (y.at || 0) - (x.at || 0)), box1 = $('#doorRooms'), was = new Map([...box1.querySelectorAll('.rm')].map((e) => [e.dataset.c, e.getBoundingClientRect().top]));
  root.setAttribute('data-rooms', ''); { const d = new Date(), today = String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); $('#doorTitle').textContent = (me.bday === today ? 'Happy birthday, ' : 'Hi, ') + me.name.split(' ')[0]; } $('#doorText').textContent = l.length ? 'Your rooms, just as you left them.' : 'Make your first room, or join one with a code.'; $('#doorGo').textContent = 'Create';
  const row = (x, big) => { const e = editing === x.code ? h('form.rm', { onsubmit: (e) => { e.preventDefault(); const v = e.target.firstChild.value.trim(); editing = null; if (v) roomSet(x.code, { name: v, renamed: !!x.key }); home(); } }, h('input', { value: roomLabel(x), maxLength: 30, 'aria-label': 'Room name' }), h('button.go', {}, 'Save'))
    : h('div.rm' + (big ? '.top1' : ''), {}, h('button.open', { onclick: () => (location.href = roomUrl(x)) }, h('span.face', { style: `--h:${[...x.code].reduce((s, c) => s + c.charCodeAt(0) * 7, 0) % 360}` }, initials(roomLabel(x))), h('span.grow', {}, h('b', {}, roomLabel(x)), h('small', {}, story(x))), big && h('span.go', {}, 'Join')), h('button.ic' + (x.pin ? '.pinned' : ''), { 'aria-label': (x.pin ? 'Unpin ' : 'Pin ') + roomLabel(x), title: x.pin ? 'Unpin' : 'Pin', onclick: () => { roomSet(x.code, { pin: !x.pin }); home(); } }, icon('pin')),
      h('button.ic', { 'aria-label': 'More for ' + roomLabel(x), title: 'More', onclick: () => pop('room', h('h2', {}, roomLabel(x)), h('button.opt', { onclick: () => { shut(); editing = x.code; home(); $('.rm input').select(); } }, icon('notes'), h('b', {}, 'Rename')), x.key && h('button.opt', { onclick: () => { shut(); navigator.clipboard.writeText(location.origin + roomUrl(x)).then(() => toast('Your own link copied')); } }, icon('person'), h('b', {}, 'Copy your own link')), h('button.opt', { onclick: () => { shut(); navigator.clipboard.writeText(x.code).then(() => toast('Room code copied: ' + showCode(x.code))); } }, icon('notes'), h('b', {}, 'Copy room code')), h('button.opt.dangerous', { onclick: () => { shut(); askDelete(x, home); } }, icon('x'), h('b', {}, x.key ? 'Delete' : 'Remove from my list'))) }, icon('dots'))); e.dataset.c = x.code; return e; };
  box1.replaceChildren(...[last && h('h3', {}, 'Last joined'), last && row(last, true), rest.length && h('h3', {}, last ? 'Your other rooms' : 'Your rooms'), ...rest.map((x) => row(x))].filter(Boolean)); if (!still.matches) for (const e of box1.querySelectorAll('.rm')) { const y = was.get(e.dataset.c), n = e.getBoundingClientRect().top; if (y !== undefined && Math.abs(y - n) > 1) e.animate([{ transform: `translateY(${y - n}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.85,.2,1)' }); }
}
$('#gear').onclick = () => { const m = h('div.modal', { onclick: (e) => e.target === m && m.remove() }, h('section.gl.sets', { role: 'dialog', 'aria-label': 'Settings' }, h('div.ph', {}, h('h2', {}, 'Settings'), ib('x', 'Close', () => m.remove())), h('div.scrolly', {}, h('h3', {}, 'You'), youUi(), h('h3', {}, 'Games'), gamesUi(), h('h3', {}, 'Everything'), h('button.go.soft.dangerous', { onclick: () => sure('Reset this laptop?', 'Looks, sounds and copies kept in this browser are removed. Your account and its rooms stay.', [['Reset everything', async () => { try { for (const k of Object.keys(localStorage)) if (k.startsWith('room.')) localStorage.removeItem(k); } catch {} await box('readwrite', (s) => s.clear()); location.reload(); }, '.danger']]) }, 'Reset everything on this laptop')))); $('#modals').append(m); };
addEventListener('keydown', (e) => { if (e.key === 'Escape') [...document.querySelectorAll('.modal:not(.ask)')].at(-1)?.remove(); });

/* ---------- who wants to play? ---------- */
function ask() {
  const g = S.game?.lobby && root.dataset.view === 'room' ? S.game : null; let m = $('.modal.ask'); if (!g) { if (m && !m.gone) { m.gone = true; m.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).onfinish = () => m.remove(); } return; } if (m?.gone) { m.remove(); m = null; }
  const name = play.GAMES[g.type]?.[0] || gameNames[g.type], all = [S.id, ...S.people.keys()], mineA = g.ask[S.id], yes = Object.keys(g.ask).filter((i) => g.ask[i] === 'play'), say = (v) => send('game', { do: 'answer', v }), left = all.filter((i) => !g.ask[i]).length, body = h('section.gl', { role: 'dialog', 'aria-label': 'Who wants to play?' },
    play.big(g.type) ? h('div.cover', { style: `background-image:url(/img/g-${g.type}.jpg)` }) : null, h('h2', {}, g.by === S.id ? name : `${nameOf(g.by)} wants to play ${name}`), h('p', {}, (g.again ? 'Carries on from where you stopped. ' : '') + (g.max < all.length ? `Up to ${g.max} can play, the rest watch.` : 'Play, or sit back and watch.')),
    h('div.votes', {}, all.map((i) => { const v = g.ask[i], over = v === 'play' && yes.indexOf(i) >= g.max; return h('div', { class: v || 'wait' }, face(i === S.id ? me : S.people.get(i)), h('b', {}, nameOf(i)), h('small', {}, v === 'play' ? (over ? 'Next in line' : 'Playing') : v === 'watch' ? 'Watching' : 'Choosing')); })),
    h('div.acts2', {}, h('button.go' + (mineA === 'play' ? '' : '.soft'), { 'aria-pressed': String(mineA === 'play'), onclick: () => say('play') }, 'I will play'), h('button.go' + (mineA === 'watch' ? '' : '.soft'), { 'aria-pressed': String(mineA === 'watch'), onclick: () => say('watch') }, 'I will watch')),
    h('div.row', {}, h('small.muted.grow', {}, left ? 'Starts when everyone has chosen.' : 'Starting'), mineA === 'play' && left > 0 && h('button.mini', { onclick: () => send('game', { do: 'begin' }) }, yes.length > 1 ? 'Start now' : 'Start without them'), (g.by === S.id || S.home) && h('button.mini', { onclick: () => send('game', { do: 'stop' }) }, 'Cancel')));
  if (!m) { $('#modals').append((m = h('div.modal.ask', {}, body))); if (g.by !== S.id) fx.came(); } else { body.style.animation = 'none'; m.replaceChildren(body); }
}

/* ---------- gestures ---------- */
let reader = null; const faces = new Map();
// name, how to do it with the camera, and whether it is aimed at someone
const MOVES = {
  kiss: ['Kisses', 'Pout your lips'], heart: ['Hearts', 'Heart with both hands'], hug: ['Hug', 'Both palms open', 1], flowers: ['Flowers', 'Tap only', 1],
  slap: ['Slap', 'Swipe your open hand', 1], punch: ['Punch', 'Push a fist forward', 1], tomato: ['Tomato', 'Thumbs down', 1], laugh: ['Haha', 'Tap only'], sleepy: ['Sleepy', 'Tap only'],
  thumb: ['Stars', 'Thumbs up'], clap: ['Applause', 'Clap your hands'], peace: ['Confetti', 'Two fingers up'], rock: ['Rock', 'Index and little finger up'], wow: ['Wow', 'Open your mouth wide'],
  raise: ['Raise hand', 'Hold one palm up still']
};
const MOVE_SETS = [['Love', ['kiss', 'heart', 'hug', 'flowers']], ['Fun', ['slap', 'punch', 'tomato', 'laugh', 'sleepy']], ['Cheer', ['thumb', 'clap', 'peace', 'rock', 'wow']], ['Class', ['raise']]];
async function runReader() {
  const want = S.ui.gest && root.dataset.view === 'room' && S.cam; if (!want) return reader?.stop();
  reader ??= new Reader($('.tile.me video'), (kind, x) => send('gesture', { kind, dir: x?.dir, to: aim() }), (f) => { faces.set('me', f); if (Date.now() - (runReader.at || 0) > 700) { runReader.at = Date.now(); mesh?.say({ k: 'face', f }); } }); reader.video = $('.tile.me video');
  try { await reader.start(); } catch (e) { console.warn('gestures', e); reader.stop(); S.ui.gest = false; toast('Gestures could not start on this laptop.'); refresh('gestures'); }
}
const aim = () => (S.people.has(S.ui.aim) ? S.ui.aim : [...S.people.keys()][0] || S.id);
function gestureUi() {
  const o = [...S.people.values()];
  return [sw('Read my gestures', S.ui.gest, (v) => { S.ui.gest = v; saveUi(); if (v) toast(S.cam ? 'Getting ready. The first time takes a few seconds.' : 'Turn your camera on for this.'); runReader(); }, 'Your camera picture is read on this laptop only.'), sw('Show gestures on my screen', S.ui.see, (v) => { S.ui.see = v; saveUi(); }),
    o.length > 1 && choice('Send to', o.map((p) => [p.id, p.name]), aim(), (k) => { S.ui.aim = k; saveUi(); }),
    MOVE_SETS.map(([t, l]) => h('div.mvs', {}, h('h3', {}, t), h('div.moves', {}, l.map((k) => h('button', { title: MOVES[k][1], onclick: () => send('gesture', { kind: k, dir: 1, to: aim() }) }, icon('g-' + k), h('span', {}, h('b', {}, MOVES[k][0]), h('small', {}, MOVES[k][1]))))))), h('p.muted', {}, 'Tap one to send it, or do it in front of your camera.')];
}
const HAND = '<svg viewBox="0 0 120 130"><defs><linearGradient id="hs" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7cfae"/><stop offset=".55" stop-color="#e0a27a"/><stop offset="1" stop-color="#b87450"/></linearGradient></defs><path d="M39 126c-9-10-21-27-29-41-5-9 5-16 13-8l13 13V26c0-11 14-11 15 0l2 30 2-44c1-11 15-11 15 0l1 44 5-39c1-10 15-9 14 2l-3 41 7-27c3-10 15-7 13 3-5 27-7 45-13 62-4 12-11 21-17 28z" fill="url(#hs)"/><path d="M42 88c8-6 24-8 38-2M44 100c12-2 22 1 30 8M40 28c3-2 6-2 9 0M57 15c3-2 7-2 10 0M77 19c3-2 6-2 9 0M96 34c3-1 5-1 7 1" fill="none" stroke="#a5623f" stroke-opacity=".55" stroke-width="1.6" stroke-linecap="round"/></svg>';
const GLOVE = '<svg viewBox="0 0 100 100"><path d="M22 40c0-16 12-26 30-26s32 10 32 28c0 14-6 24-14 30v14H32V72c-8-6-10-18-10-32z" fill="#d8322c"/><path d="M22 46c-8-2-14 4-12 12s12 14 24 10l8-6c4-4 2-12-4-12z" fill="#b8231f"/><path d="M32 78h38v10H32z" fill="#f4f1ec"/><path d="M40 26c8-4 22-4 30 4" stroke="#ff8d80" stroke-width="5" stroke-linecap="round" fill="none"/></svg>', TOMATO = '<svg viewBox="0 0 100 100"><circle cx="50" cy="56" r="36" fill="#e03a26"/><path d="M30 40c4-8 12-12 20-12" stroke="#ff9a84" stroke-width="6" stroke-linecap="round" fill="none"/><path d="M50 26l-16-6 10 12-8 6 14-4 14 4-8-6 10-12z" fill="#3f8f3a"/></svg>', SPLAT = '<svg viewBox="0 0 120 120"><path d="M60 14c8 0 8 14 16 16s16-10 22-4-4 14 0 22 18 6 18 14-14 8-16 16 10 16 4 22-14-4-22 0-6 16-14 16-6-14-14-18-16 8-22 2 6-14 2-22S14 72 14 62s16-6 20-14-8-14-2-20 12 4 18 0 4-14 10-14z" fill="#d9301f" opacity=".9"/><g fill="#ffd9a8"><ellipse cx="50" cy="54" rx="3" ry="5"/><ellipse cx="68" cy="60" rx="3" ry="5"/><ellipse cx="58" cy="74" rx="3" ry="5"/></g><path d="M52 104c0 8 2 12 4 12s4-4 4-12" fill="#d9301f"/></svg>';
function shake(el, d, k0) { if (still.matches) return; for (const v of el.querySelectorAll('video,.ava')) { const me = v.closest('.me') && v.tagName === 'VIDEO', base = me ? 'scaleX(-1) ' : ''; v.animate([0, 1, -.6, .35, -.15, 0].map((k) => ({ transform: `${base}translateX(${k * d * k0 * (me ? -1 : 1) * 9}%) rotate(${k * d * k0 * 7}deg) scale(1.08)` })), { duration: 560, easing: 'ease-out' }); } }
// a raised hand stays up for a while, on the picture and in the list; raising it again takes it down
function raised(id) {
  S.raised ??= new Map(); const el = tiles.get(id === S.id ? 'me' : id)?.el, off = () => { clearTimeout(S.raised?.get(id)); S.raised?.delete(id); el?.querySelector('.up')?.remove(); whoNow(); };
  if (S.raised.has(id)) return off(); el?.append(h('div.up', { 'aria-label': 'Hand raised' }, icon('g-raise'))); S.raised.set(id, setTimeout(off, 60e3)); if (id !== S.id) { fx.came(); toast(nameOf(id) + ' raised a hand'); } whoNow();
}
function gesture(m) {
  if (!S.ui.see) return;
  const key = (id) => (id === S.id ? 'me' : id), from = tiles.get(key(m.id))?.el, to = tiles.get(key(m.to || m.id))?.el;
  const spotOf = (el, id) => { const b = el.getBoundingClientRect(), f = faces.get(key(id)); return { b, x: f ? (id === S.id ? 1 - f.x : f.x) : .5, y: f ? f.y : .36, s: f ? f.s : .2 }; };
  if (!from) return; const a = spotOf(from, m.id), ax = a.b.left + a.b.width * a.x, ay = a.b.top + a.b.height * a.y;
  if (m.kind === 'kiss') return fx.kisses(ax, ay + a.b.height * .08);
  if (m.kind === 'heart') { fx.react('heart', ax, ay); return void setTimeout(() => fx.react('heart', ax, ay), 250); }
  if (m.kind === 'thumb') return fx.react('star', ax, ay); if (m.kind === 'peace') { fx.cannons('dance'); return fx.pop(); }
  if (m.kind === 'raise') return raised(m.id);
  if (m.kind === 'clap') { fx.claps(); return fx.react('star', ax, ay); }
  if (m.kind === 'wow' || m.kind === 'laugh' || m.kind === 'sleepy') { fx.words({ wow: ['Wow!'], laugh: ['Ha', 'ha', 'ha!'], sleepy: ['z', 'Z', 'Z'] }[m.kind], ax, ay, a.b.width); return m.kind === 'wow' ? fx.react('wow', ax, ay) : undefined; }
  if (m.kind === 'rock') { fx.riff(); fx.burst(ax, ay, ['spark', 'star'], ['#ffb347', '#ff5e3a', '#ffe28a', '#ffffff'], 46, 620); return shake(from, 1, .5); }
  if (!to) return; const goal = spotOf(to, m.to), gx = goal.b.left + goal.b.width * goal.x, gy = goal.b.top + goal.b.height * goal.y;
  if (m.kind === 'flowers') return fx.flowers(goal.b);
  if (m.kind === 'hug') { for (const [x, y] of [[ax, ay], [gx, gy]]) fx.react('heart', x, y); for (const e of new Set([from, to])) { const w = h('div.hug'); e.append(w); setTimeout(() => w.remove(), 2600); } return; }
  if (m.kind === 'punch' || m.kind === 'tomato') {
    const s0 = Math.max(64, goal.b.width * Math.min(.36, goal.s * 1.2)), f = h('div.shot1', { style: `width:${s0}px;height:${s0}px;left:${gx}px;top:${gy}px` }); f.innerHTML = m.kind === 'punch' ? GLOVE : TOMATO; $('#float').append(f); const mine1 = m.id === S.id, fromX = mine1 && from === to ? innerWidth / 2 - gx : ax - gx, fromY = mine1 && from === to ? innerHeight - gy : ay - gy;
    f.animate([{ transform: `translate(-50%,-50%) translate(${fromX}px,${fromY}px) scale(.35) rotate(${m.kind === 'tomato' ? -240 : 0}deg)`, opacity: 1 }, { transform: 'translate(-50%,-50%) scale(1.25)', opacity: 1 }], { duration: 330, easing: 'cubic-bezier(.5,0,1,.7)' }).onfinish = () => {
      f.remove(); shake(to, 1, m.kind === 'punch' ? 1.2 : .6); if (m.kind === 'punch') { fx.thud(); fx.burst(gx, gy, ['star', 'spark'], ['#ffd76a', '#ffffff', '#ff7b54'], 24, 380); fx.words(['Pow!'], gx, gy, goal.b.width); }
      else { fx.splat(); fx.burst(gx, gy, ['dot'], ['#d9301f', '#f0563f', '#ffb39c'], 30, 330); const sp1 = h('div.splat', { style: `width:${s0 * 1.5}px;left:${goal.x * 100}%;top:${goal.y * 100}%` }); sp1.innerHTML = SPLAT; to.append(sp1); setTimeout(() => sp1.remove(), 3400); }
    }; return;
  }
  const t = spotOf(to, m.to), size = Math.max(70, t.b.width * Math.min(.5, t.s * 1.7)), d = m.id === S.id ? m.dir : -m.dir, hand = h('div.hand', { style: `width:${size}px;left:${t.x * 100}%;top:${t.y * 100}%` }); hand.innerHTML = HAND; to.append(hand);
  hand.animate([{ transform: `translate(-50%,-50%) translateX(${-d * t.b.width * .9}px) rotate(${-d * 40}deg) scaleX(${d})`, opacity: 1 }, { transform: `translate(-50%,-50%) translateX(0) rotate(${d * 6}deg) scaleX(${d * .8}) scaleY(1.06)`, opacity: 1, offset: .36, easing: 'ease-out' }, { transform: `translate(-50%,-50%) translateX(${d * t.b.width * .7}px) rotate(${d * 50}deg) scaleX(${d})`, opacity: 0 }], { duration: 520, easing: 'cubic-bezier(.5,0,.9,.6)' }).onfinish = () => hand.remove();
  setTimeout(() => {
    fx.smackHand(); fx.burst(t.b.left + t.b.width * t.x, t.b.top + t.b.height * t.y, ['star', 'spark'], ['#ffd76a', '#ffffff', '#ff9d6b'], 16, 260);
    const mark = h('div.print', { style: `width:${size * .72}px;left:${(t.x - d * .02) * 100}%;top:${(t.y + .04) * 100}%;--r:${d * 14}deg;--f:${d}` }); mark.innerHTML = HAND; to.append(mark); setTimeout(() => mark.remove(), 3200);
    shake(to, d, 1);
  }, 185);
}

/* ---------- Spotify, each through their own account ---------- */
let spSong = null, spFound = [], spAt = 0, spLead = false;
const spPos = () => (S.spot ? S.spot.pos + (S.spot.playing ? now() - S.spot.at : 0) : 0), spTry = async (f) => { try { return await f(); } catch (e) { toast(sp.say(e), null, 7000); return null; } };
function spotifyUi() {
  const card = (sub, act) => h('div.spc', {}, h('span.eqb', {}, icon('music')), h('span', {}, h('b', {}, 'Spotify'), h('small', {}, sub)), act);
  if (!sp.possible()) return S.home ? card('Not set up yet. It takes five minutes, once.', h('button.go.sm', { onclick: spotifySetup }, 'Set up')) : card('The host has to set it up once for this room.', null);
  if (!sp.connected()) return card('Play songs from your own account.', h('button.go.sm', { onclick: () => sp.signIn() }, 'Connect'));
  const s = S.spot, i = h('input', { 'aria-label': 'Search Spotify', placeholder: 'Search Spotify' });
  return h('div.fields.spot', {}, s && h('div.row', {}, s.img && h('img', { src: s.img, alt: '' }), h('div.grow', {}, h('div.ttl', {}, s.title), h('div.sub', {}, `${s.artist}, from ${s.name}`)), ib('back', 'Previous', () => spDo('prev')), h('button.pp', { 'aria-label': s.playing ? 'Pause' : 'Play', onclick: () => spDo(s.playing ? 'pause' : 'play') }, icon(s.playing ? 'pause' : 'play')), ib('next', 'Next', () => spDo('next'))),
    h('form.say', { onsubmit: async (e) => { e.preventDefault(); if (!i.value.trim()) return; const v = i.value; spFound = (await spTry(() => sp.search(v))) || []; refresh('music'); } }, i, h('button.go', { 'aria-label': 'Search' }, icon('send'))),
    spFound.map((x) => h('div.q', {}, x.img ? h('img', { src: x.img, alt: '' }) : null, h('div.grow', {}, x.title, h('small', {}, x.artist)), ib('play', 'Play for everyone', () => { spFound = []; spDo('uri', x); }))),
    h('div.row', {}, h('small.muted.grow', {}, s ? 'Everyone connected hears this at the same second.' : 'Play anything in your Spotify app and it shows up here.'), h('button.mini', { onclick: () => { sp.signOut(); if (S.spot?.by === S.id) send('spot', {}); refresh('music'); } }, 'Disconnect')));
}
function spotifySetup() {
  const addr = location.origin + '/spotify.html', st = (n, ...t) => h('div.step', {}, h('b', {}, String(n)), h('span', {}, ...t)), i = h('input', { 'aria-label': 'Client ID', placeholder: 'Paste the Client ID here', spellcheck: false, autocomplete: 'off' }), err = h('p.err');
  const m = h('div.modal', { onclick: (e) => e.target === m && m.remove() }, h('section.gl', {}, h('h2', {}, 'Set up Spotify'), h('p', {}, 'Spotify gives every app its own free ID. Only you do this, and only once.'), h('div', {},
    st(1, 'Open ', h('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'developer.spotify.com/dashboard'), ', sign in and press Create app. That account needs Premium.'), st(2, 'As Redirect URI, add ', h('button.code', { type: 'button', title: 'Copy', onclick: () => navigator.clipboard.writeText(addr).then(() => toast('Copied.')) }, addr), ' and tick Web API.'), st(3, 'Under User Management add the Spotify email of everyone who will connect. Five people at most.'), st(4, 'Copy the Client ID and paste it here.')),
    h('form.fields', { onsubmit: (e) => { e.preventDefault(); const v = i.value.trim(); if (!/^[0-9a-f]{32}$/.test(v)) return void (err.textContent = 'A Client ID is 32 letters and numbers. Do not paste the Client secret.'); send('room', { spid: v }); m.remove(); toast('Done. Everyone in this room can press Connect now.', null, 6000); } }, i, err, h('div.acts2', {}, h('button.go', {}, 'Save'), h('button.go.soft', { type: 'button', onclick: () => m.remove() }, 'Not now')))));
  $('#modals').append(m); i.focus();
}
async function spDo(what, x) {
  if (S.spot && S.spot.by !== S.id && what !== 'uri') return send('spotctl', { do: what });
  await spTry(async () => { if (what === 'uri') await sp.play(x.uri); else if (what === 'play') await sp.play(); else await sp[what](); }); if (what === 'uri') spLead = true; setTimeout(spWatch, 700);
}
async function spWatch() {
  if (!sp.connected() || root.dataset.view !== 'room') return; let c; try { c = await sp.current(); } catch (e) { if (e.message === 'slow') spAt = Date.now() + 60e3; return; }
  const s = S.spot; spSong = c;
  if (!s || s.by === S.id || spLead) { if (!c) return s?.by === S.id ? void send('spot', {}) : undefined; if ((c.playing || s) && (!s || spLead || c.uri !== s.uri || c.playing !== s.playing || Math.abs(c.pos - spPos()) > 2500)) { send('spot', { s: c }); spLead = false; } return; }
  spFollow(c);
}
async function spFollow(c) {
  const s = S.spot; if (!s || s.by === S.id || !sp.connected()) return;
  try { if (s.playing && (!c || c.uri !== s.uri || !c.playing)) await sp.play(s.uri, spPos()); else if (s.playing && Math.abs(c.pos - spPos()) > 2500) await sp.seek(spPos()); else if (!s.playing && c?.playing) await sp.pause(); } catch (e) { if (Date.now() - (spFollow.said || 0) > 60e3) { spFollow.said = Date.now(); toast(sp.say(e), null, 7000); } }
}
setInterval(() => { if (Date.now() > spAt) spWatch(); }, 5000);

/* ---------- parties ---------- */
const PARTY = { birthday: ['Birthday', 'Cake, candles, confetti', (w) => (w ? `Happy birthday, ${w}!` : 'Happy birthday!')], appreciation: ['Appreciation', 'Spotlight and kind words', (w) => (w ? `Three cheers for ${w}` : 'Three cheers')], anniversary: ['Anniversary', 'Hearts and slow light', (w) => (w ? `Happy anniversary, ${w}` : 'Happy anniversary')], dance: ['Dance', 'Moving lights and music', () => 'Dance time'] };
const draft = { type: 'birthday', who: '', msg: '' };
function partyPanel() {
  const p = S.party;
  if (!p) {
    const who = h('input', { value: draft.who, maxLength: 40, placeholder: 'Who is it for?', 'aria-label': 'Who is it for?', list: 'names', oninput: (e) => (draft.who = e.target.value) }), msg = h('input', { value: draft.msg, maxLength: 120, placeholder: 'A line from you (optional)', 'aria-label': 'Message', oninput: (e) => (draft.msg = e.target.value) });
    return [h('p.muted', {}, 'The whole room changes for everyone at the same moment.'), h('div.pick', {}, Object.entries(PARTY).map(([k, [n, s]]) => h('button.fest', { style: `background-image:linear-gradient(180deg,transparent,rgba(0,0,0,.45)),url(/img/w-${k}.jpg)`, 'aria-pressed': String(draft.type === k), onclick: () => { draft.type = k; panel(); } }, h('b', {}, n), h('small', {}, s)))),
      draft.type !== 'dance' && h('div.fields', {}, who, msg, h('datalist#names', {}, [S.name, ...[...S.people.values()].map((x) => x.name)].map((n) => h('option', { value: n })))), h('button.go', { onclick: () => send('party', { do: 'start', ...draft }) }, icon('party'), 'Start the party')];
  }
  const end = h('button.go.soft', { onclick: () => send('party', { do: 'stop' }) }, 'End the party'), boom = h('button.go', { onclick: () => send('react', { kind: 'party' }) }, icon('party'), 'More confetti');
  if (p.type === 'birthday') { const lit = p.candles.some(Boolean); return [cake(p), h('p', { style: 'text-align:center' }, lit ? 'Tap a flame to blow it out, or blow into your microphone.' : 'Make a wish!'), lit ? h('button.go', { onclick: blowMic }, icon('mic'), blowing ? 'Blow now!' : 'Blow with the microphone') : h('button.go', { onclick: () => send('party', { do: 'light' }) }, 'Light them again'), h('div.row', { style: 'justify-content:center' }, boom, end)]; }
  if (p.type === 'dance') { const x = tune(); return [x ? h('div.sg.big', {}, h('span.eqb', {}, icon('music')), h('span', {}, h('b', {}, x.t), h('small', {}, x.by)), ib(x.on ? 'pause' : 'play', x.on ? 'Pause' : 'Play', () => (x.sp ? spDo(x.on ? 'pause' : 'play') : send('ctl', { do: x.on ? 'pause' : 'play' }))), !x.sp && ib('next', 'Next song', () => send('ctl', { do: 'next' })), !x.sp && ib('x', 'Stop the music', () => send('ctl', { do: 'stop' }))) : h('div.empty', {}, h('h3', {}, 'The lights are on'), h('p', {}, 'Put on a song and dance.')), addForm('music'), spotifyUi(), queueList(), h('div.row', { style: 'justify-content:center' }, boom, end), h('p.muted', { style: 'text-align:center' }, 'Ending the party stops its music too.')]; }
  const i = h('input', { 'aria-label': 'Kind words', placeholder: p.who ? `Something kind for ${p.who}` : 'Something kind', maxLength: 160 });
  return [h('p.muted', {}, 'Your words float across everyone\u2019s screen.'), h('form.say', { onsubmit: (e) => { e.preventDefault(); if (i.value.trim()) send('party', { do: 'note', text: i.value }); i.value = ''; } }, i, h('button.go', { 'aria-label': 'Send' }, icon('send'))), h('div.wishes', {}, [...p.notes].reverse().map((n) => h('div.wish', {}, n.text, h('small', {}, n.name)))), h('div.row', { style: 'justify-content:center' }, boom, end)];
}
function cake(p) {
  const x = [92, 121, 150, 179, 208], w = h('div'); w.innerHTML = `<svg class="cake" viewBox="0 0 300 250" role="group" aria-label="Birthday cake"><ellipse cx="150" cy="226" rx="138" ry="14" fill="#fff" opacity=".28"/><path d="M34 150h232v62a14 14 0 0 1-14 14H48a14 14 0 0 1-14-14z" fill="#8d3b5e"/><path d="M34 150h232v26c-12 0-12 16-26 16s-14-14-28-14-14 20-29 20-14-18-28-18-14 14-29 14-14-20-28-20-14 16-28 16-13-14-24-14-12-6-12-12z" fill="#ffe9ef"/><path d="M66 96h168v58H66z" fill="#c9567a"/><path d="M66 90a8 8 0 0 1 8-8h152a8 8 0 0 1 8 8v22c-10 0-10 14-22 14s-12-12-24-12-12 16-25 16-12-14-24-14-12 12-24 12-12-16-25-16-12 10-24 10z" fill="#fff6f0"/><g fill="#ffcf5c"><circle cx="58" cy="208" r="5"/><circle cx="104" cy="212" r="5"/><circle cx="150" cy="208" r="5"/><circle cx="196" cy="212" r="5"/><circle cx="242" cy="208" r="5"/></g>${x.map((c, i) => `<rect x="${c - 5}" y="44" width="10" height="42" rx="3" fill="${['#6fd3e0', '#ffcf5c', '#ff8fa3', '#b79bff', '#7fdca4'][i]}"/><path d="M${c} 44v-6" stroke="#4a2a20" stroke-width="2"/><g class="fl${p.candles[i] ? '' : ' out'}" data-i="${i}" ${p.candles[i] ? 'tabindex="0" role="button"' : ''} aria-label="Candle ${i + 1}"><rect x="${c - 14}" y="0" width="28" height="42" fill="transparent"/><path d="M${c} 6c9 11 10 17 10 21a10 10 0 0 1-20 0c0-4 1-10 10-21z" fill="#ffb02e"/><path d="M${c} 18c5 6 5 9 5 11a5 5 0 0 1-10 0c0-2 0-5 5-11z" fill="#fff3b8"/></g>`).join('')}</svg>`;
  const s = w.firstChild, out = (e) => { const f = e.target.closest('.fl'); if (f && (e.type === 'click' || e.key === 'Enter')) send('party', { do: 'blow', i: +f.dataset.i }); }; s.addEventListener('click', out); s.addEventListener('keydown', out); return s;
}
let blowing = 0;
function blowMic() {
  if (!mine.getAudioTracks()[0]?.enabled) return toast('Turn your microphone on first.'); if (blowing) return; listen('me', mine); const e = ears.get('me'); let hot = 0, n = 0;
  blowing = setInterval(() => { hot = level(e) > .13 ? hot + 1 : 0; if (hot >= 4) { hot = 0; send('party', { do: 'blow' }); } if (++n > 160 || !S.party?.candles.some(Boolean)) { clearInterval(blowing); blowing = 0; refresh('party'); } }, 60); refresh('party');
}
let introJob = 0;
function setParty(p, late) {
  const old = S.party; S.party = p; const el = $('#intro');
  if (!p) { if (old?.type === 'dance' && S.spot?.by === S.id && S.spot.playing) spDo('pause'); clearTimeout(introJob); el.className = ''; el.replaceChildren(); fx.stop(); root.removeAttribute('data-party'); root.removeAttribute('data-ribbon'); $('#ribbon').classList.remove('on'); }
  else if (old?.id !== p.id) {
    const title = PARTY[p.type][2](p.who); $('#fest').style.backgroundImage = `url(/img/w-${p.type}.jpg)`; $('#ribbon').replaceChildren(h('span', {}, title), h('button', { 'aria-label': 'End the party', title: 'End the party' }, icon('x')));
    const settle = () => { root.dataset.ribbon = ''; $('#ribbon').classList.add('on'); layout(); };
    if (late > 12000) { root.dataset.party = p.type; settle(); fx.pour(p.type, 15); }
    else {
      clearTimeout(introJob); el.className = 'on'; let n = 3;
      const step = () => {
        if (n > 0) { el.replaceChildren(h('div.cnt', {}, String(n))); fx.tick(n--); introJob = setTimeout(step, 1000); return; }
        root.dataset.party = p.type; theme(S.dark); fx.tick(0); el.replaceChildren(h('div', {}, h('h1', {}, title), p.msg ? h('p', {}, p.msg) : null)); fx.cannons(p.type); fx.pour(p.type, 60); setTimeout(() => S.party && fx.tune(p.type), 500); setTimeout(() => S.party && fx.cannons(p.type), 900); el.classList.remove('on');
        introJob = setTimeout(() => { el.classList.add('bye'); settle(); if (!S.panel || S.panel === 'party') openPanel('party'); introJob = setTimeout(() => { el.className = ''; el.replaceChildren(); }, 700); }, 4600);
      }; step();
    }
  } else {
    const a = old.candles.filter(Boolean).length, b = p.candles.filter(Boolean).length; if (b < a) fx.pop(); if (a && !b) { fx.win(); fx.cannons('birthday'); fx.pour('birthday', 25); }
    const fresh = p.notes.at(-1); if (fresh && fresh.id !== old.notes.at(-1)?.id) { const f = h('div.fly', { style: `left:${8 + Math.random() * 60}%;--r:${(Math.random() * 6 - 3).toFixed(1)}deg` }, fresh.text, h('small', {}, fresh.name)); $('#float').append(f); setTimeout(() => f.remove(), 8000); fx.came(); }
  }
  theme(S.dark); dress(); layout(); refresh('party', 'music');
}

/* ---------- the room ---------- */
const ON = {
  waiting() { $('#doorText').textContent = 'Knocking. Someone inside will let you in.'; $('#doorGo').disabled = true; },
  denied() { goOut(root.dataset.view === 'room' ? 'The host removed you from this room.' : 'You were not let in this time.'); },
  elsewhere() { goOut('Your account joined this room from another tab or device. Press Join to use it here.', 9000); },
  full() { goOut('The room is full. It holds eight people.'); },
  welcome(m) {
    if (m.back && mesh && m.id === S.id) return cameBack(m);
    for (const e of document.querySelectorAll('[data-knock]')) e.remove(); if (knocks.size) { knocks.clear(); setTitle(); } // after a reconnect the server lists who is still knocking
    S.id = m.id; S.home = m.home; S.skew = m.now - Date.now(); if (m.pass) mem.set('pass.' + code, m.pass); S.joined ||= Date.now();
    Object.assign(S, { chat: m.chat, notes: m.notes, photos: m.photos, screen: m.screen, media: m.media, queue: m.queue, game: m.game, spot: m.spot }); S.people.clear();
    for (const [k, t] of tiles) if (k !== 'me') { t.el.remove(); tiles.delete(k); ears.delete(k); }
    mesh?.close(); if (m.ice) ice = m.ice; mesh = new Mesh({ ice, send: (to, data) => send('signal', { to, data }), onStream, onQuality, onData: (id, d) => { if (d.k === 'face') faces.set(id, d.f); else if (d.k === 'laser') board.point(id, d.x, d.y); else play.data(id, d); }, onLink: (id, s) => { if (s === 'closed' || s === 'failed') send('link', { id }); if (s === 'connected') send('link', { id, on: true }); if (s === 'connected' || s === 'failed' || s === 'disconnected') tiles.get(id)?.el.classList.toggle('away', s !== 'connected'); } }); mesh.want = mem.get('sharq', 'auto');
    mine.getTracks().forEach((t) => (mesh.local[t.kind === 'audio' ? MIC : CAM] = t)); play.setLink((o) => { if (mesh.say(o)) send('rt', { d: o }); }); if (shared) stopShare(true);
    S.room = m.room || S.room; { const id = mem.get('spid.' + code); if (!S.room.spid && id && S.home) send('room', { spid: id }); sp.use(S.room.spid || id); } S.pin = undefined; board.start(m.board);
    if (S.room.lay) mem.set('lay.' + code, S.room.lay); else if (mem.get('lay.' + code)) { S.room.lay = mem.get('lay.' + code); send('lay', S.room.lay); } { const mineR = roomOf(code) || {}; roomAdd({ code, at: Date.now(), with: m.people.map((p) => p.name) }); if (S.home && mineR.renamed && mineR.name) { send('room', { name: mineR.name }); roomSet(code, { renamed: false }); S.room = { ...S.room, name: mineR.name }; } else if (m.room?.name) roomSet(code, { name: m.room.name }); else if (S.home && mineR.name) send('room', { name: mineR.name }); if (S.home && mineR.pin && !m.room?.pin) send('room', { pin: true }); } titled();
    root.dataset.view = 'room'; for (const p of m.people) { S.people.set(p.id, p); tile(p.id, p.name); mesh.call(p.id, true); }
    listen('me', mine); bringBack(); sync(); stageUp(); play.sync(); runReader(); runMedia(); if (S.panel) panel(); setParty(m.party, m.party ? m.now - m.party.at : 0); layout(); $('#invite').hidden = !S.home; if (S.home && !m.people.length) toast('You are the first one here.', ['Invite', invitePop], 7000).dataset.alone = '';
  },
  join({ person: p }) { const w = roomOf(code)?.with || []; if (p.name !== S.name && !w.includes(p.name)) roomSet(code, { with: [p.name, ...w].slice(0, 7) }); $('[data-alone]')?.remove(); S.people.set(p.id, p); tile(p.id, p.name); dress(); layout(); fx.came(); cameWent(p.name, ' joined'); refresh('games', 'party'); },
  gesture, rt(m) { if (m.d?.k === 'laser') board.point(m.from, m.d.x, m.d.y); else play.data(m.from, m.d); },
  room(m) {
    const was = S.room.lay?.at || 0, star = S.room.star; S.room = m.room; sp.use(m.room.spid); if (star !== m.room.star) { S.pin = undefined; } lightUp(); layout(); whoNow();
    if (m.room.spid) mem.set('spid.' + code, m.room.spid); if ((m.room.lay?.at || 0) !== was) { mem.set('lay.' + code, m.room.lay); layChanged(); if (m.by && m.by !== S.id) { $('[data-layt]')?.remove(); toast(nameOf(m.by) + ' changed the layout for everyone').dataset.layt = ''; } }
    if (m.room.name && m.room.name !== roomOf(code)?.name) roomSet(code, { name: m.room.name }); titled(); refresh('style', 'games', 'music', 'party'); },
  loggedout() { goOut(); toast('Please sign in again.'); setTimeout(() => location.reload(), 1200); },
  named(m) { const p = S.people.get(m.id); if (p) Object.assign(p, { name: m.name, pic: m.pic, hue: m.hue }); dress(); play.sync(); },
  cleared(m) { S.chat = []; S.notes = ''; S.photos = []; S.last = null; S.room.cleared = m.at; S.room.last = null; box('readwrite', (s) => s.put({ notes: '', chat: [], photos: [], cleared: m.at }, code)); if (S.panel) panel(); toast('This room was cleared.'); },
  spot(m) { S.spot = m.spot; if (m.now) S.skew = m.now - Date.now(); refresh('music'); songNow(); spFollow(spSong); },
  spotctl(m) { spDo(m.do, m.uri ? { uri: m.uri } : null); },
  leave({ id }) { faces.delete(id); S.raised?.delete(id); quietFor.delete(id); if (S.pin === id) S.pin = undefined; const n = nameOf(id); mesh.drop(id); S.people.delete(id); ears.delete(id); tiles.get(id)?.el.remove(); tiles.delete(id); layout(); whoNow(); cameWent(n, ' left'); refresh('games'); },
  state(m) { Object.assign(S.people.get(m.id) || {}, { mic: m.mic, cam: m.cam }); dress(); },
  restored(m) { S.notes = m.notes; S.chat = m.chat; refresh('notes', 'chat'); },
  signal(m) { mesh.signal(m.from, m.data); },
  board(m) { board.news(m); },
  async quiet(m) { if (S.mic) { await flip('mic'); toast(m.by + ' turned your microphone off.'); } },
  knock(m) { if (knocks.has(m.id)) return; fx.letIn(); knocks.set(m.id, m.name); setTitle(); const c = h('div.gl.kn1', {}, knocker(m.id, m.name)); c.dataset.knock = m.id; $('#knocks').append(c); whoNow(); },
  unknock(m) { $(`[data-knock="${m.id}"]`)?.remove(); if (knocks.delete(m.id)) setTitle(); whoNow(); },
  chat({ msg }) { S.chat.push(msg); keep(); const open = S.panel === 'chat', l = open && $('.msgs'); if (l) { if (S.chat.length === 1) l.replaceChildren(); l.append(bubble(msg)); l.scrollTop = 1e6; }
    if (msg.by === S.id) return; if (mem.get('ding', true)) fx.ding();
    if (!open || away()) { S.unread++; S.from = msg.name; bar(); setTitle(); $('#b-chat .n')?.classList.add('new'); } if (!open) said(msg); if (away()) tellOut(msg);
    if (!open && window.Notification?.permission === 'default' && !mem.get('tellasked')) { mem.set('tellasked', 1); toast('Hear about messages in other tabs too?', ['Turn on', askTell], 12000); }
  },
  notes(m) { S.notes = m.text; keep(); const t = $('#noteText'); if (t) { const a = t.selectionStart; t.value = m.text; t.setSelectionRange(a, a); } },
  photo(m) { S.photos.push(m.photo); S.shot = S.photos.length - 1; keep(); if (!S.panel && !S.quiet) openPanel('photos'); else refresh('photos'); },
  unphoto(m) { S.photos = S.photos.filter((p) => p.id !== m.id); keep(); refresh('photos'); },
  react(m) { const b = tiles.get(m.id === S.id ? 'me' : m.id)?.el.getBoundingClientRect(); if (m.kind === 'party') { fx.cannons(S.party?.type || 'birthday'); fx.pop(); } else if (b) fx.react(m.kind, b.left + b.width / 2, b.top + b.height * .75); },
  screen(m) { const was = S.screen; S.screen = m.screen; if (shared && m.screen?.by !== S.id) stopShare(true); if (m.screen && !was && ['watch', 'music'].includes(S.panel)) S.panel = null; stageUp(); },
  media(m) { const was = S.media; S.media = m.media; S.queue = m.queue; S.skew = m.now - Date.now(); if (m.media?.mode === 'watch' && was?.mode !== 'watch' && S.panel === 'watch') S.panel = null; runMedia(); stageUp(); refresh('watch', 'music'); if (S.panel === 'party' && S.party?.type === 'dance') refresh('party'); },
  party(m) { setParty(m.party, m.party ? m.now - m.party.at : 0); },
  game(m) {
    const was = S.game, live = (g) => (g && !g.lobby ? g : null), old = live(was), g = live(m.game); S.game = m.game; play.sync(); ask();
    if (S.home && g?.state) { clearTimeout(ON.saver); ON.saver = setTimeout(() => { S.last = S.game?.state ? { type: S.game.type, state: S.game.state, names: S.game.seats?.map((i) => (i ? (i === S.id ? S.name : nameOf(i)) : null)) || [], at: Date.now() } : S.last; keep(); }, 2000); }
    if (g && !old && !play.big(g.type) && S.panel !== 'games') { if (!g.watch.includes(S.id) || (innerWidth > 760 && !S.panel)) openPanel('games'); else toast('A game started', ['Open', () => openPanel('games')]); }
    if (g && play.big(g.type) && !old && S.panel === 'games') S.panel = null;
    if (g && !old && g.watch.includes(S.id)) toast('You are watching. You can join from the top of the game.');
    if (g && old && g.seats && old.type === g.type) for (const [i, was1] of (old.seats || []).entries()) if (was1 && !g.seats[i] && was1 !== S.id && play.big(g.type)) toast(`${ON.names?.[was1] || 'A player'} stopped playing. ${g.watch.includes(S.id) ? 'You can take the seat.' : 'The computer fills in until someone joins.'}`);
    ON.names = Object.fromEntries([...S.people].map(([i, p]) => [i, p.name]));
    if (g?.cheer && g.cheer !== old?.cheer && old) { fx.win(); fx.cannons('birthday'); } refresh('games'); if (!!old !== !!g || !!was !== !!m.game) { bar(); layout(); }
  },
  stroke(m) { stroke(m.s); },
  remote(m) { const c = m.cmd; if (shared && c && (S.allow || ['toggle', 'skip', 'seek', 'next', 'cc', 'rate'].includes(c.do))) { tab.run(c); setTimeout(look, 350); } },
  player(m) { const had = !!S.player; gotPlayer(m.player && { ...m.player, at: Date.now() }); if (had !== !!S.player) stageUp(); }
};
function onStream(id, p) { const t = tiles.get(id); if (t && t.v.srcObject !== p.cam) t.v.srcObject = p.cam; t?.v.play().catch(() => {}); listen(id, p.cam); stageUp(); }

let bad = 0;
function onQuality({ loss, rtt, room }) {
  const weak = loss > .06 || rtt > .45 || room < 350e3; bad = Math.max(-4, Math.min(4, bad + (weak ? 2 : -1))); S.weak = bad > 1; if (S.saver === 'auto') mesh.setSaver(S.weak); netLabel();
}
function netLabel() { const on = S.saver === true || (S.saver === 'auto' && S.weak); $('#net').classList.toggle('weak', on); $('#net span').textContent = on ? 'Voice first' : 'Good connection'; $('#net').title = on ? 'Weak connection, voices go first' : 'Good connection'; }
$('#net').onclick = () => { S.saver = S.saver === true ? 'auto' : true; mesh?.setSaver(S.saver === true || S.weak); netLabel(); toast(S.saver === true ? 'Voice first: your video is lighter so voices stay clear.' : 'Automatic: video drops only when the network is weak.'); };

function invitePop() {
  const url = `${location.origin}/r/${code}`, copy = (t, n) => navigator.clipboard.writeText(t).then(() => toast(n + ' copied'), () => toast(t, null, 15000));
  const key = mem.get('rooms', []).find((r) => r.code === code)?.key;
  pop('invite', h('h2', {}, 'Invite'), h('button.opt', { onclick: () => copy(code, 'Room code') }, icon('notes'), h('span', {}, h('b', {}, 'Room code ', h('code.rc', {}, showCode(code))), h('small', {}, 'They type it on the home page, knock, and you let them in.'))), h('button.opt', { onclick: () => copy(url, 'Guest link') }, icon('person'), h('span', {}, h('b', {}, 'Guest link'), h('small', {}, 'For friends. They knock and you let them in.'))), key && h('button.opt', { onclick: () => copy(url + '#' + key, 'Your own link') }, icon('heart'), h('span', {}, h('b', {}, 'Your own link'), h('small', {}, 'For the two of you. Opens straight away, every day.'))), h('p', { style: 'padding-top:8px' }, 'Links never change. Keep your own link private.'));
}
$('#invite').onclick = invitePop;

const codeOf = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, ''), showCode = (c) => c.slice(0, 5) + ' ' + c.slice(5);
$('#joinForm').onsubmit = async (e) => {
  e.preventDefault();
  const c = codeOf($('#joinCode').value); if (!/^[a-z0-9]{10}$/.test(c)) { toast('A room code has 10 letters and numbers.'); return $('#joinCode').focus(); }
  const own = roomOf(c)?.key;
  if (!own) { const r = await fetch('/api/open?code=' + c).then((x) => x.json()).catch(() => null); if (!r) return toast('Could not reach the server.'); if (!r.open) return toast('That room is not open right now. Check the code, or ask them to open the room first.', null, 6000); }
  sessionStorage.setItem('autojoin', c); location.href = `/r/${c}` + (own ? '#' + own : '');
};
let tries = 0, again = 0, asked = 0; const sid = crypto.randomUUID?.() || String(Math.random()).slice(2);
function connect() {
  const r = mem.get('rooms', []).find((x) => x.code === code);
  // one connection at a time: the one before is let go first, and whatever it still says is ignored
  clearTimeout(again); if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; ws.close(4000); }
  const me = (ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)); asked = 0;
  me.onopen = () => { asked = 0; send('hello', { sid, code, key: r?.key, pass: mem.get('pass.' + code), mic: S.mic, cam: S.cam }); };
  me.onmessage = (e) => { asked = 0; const m = JSON.parse(e.data); if (m.t === 'welcome' || m.t === 'waiting') { tries = 0; $('[data-lost]')?.remove(); } ON[m.t]?.(m); };
  me.onclose = () => { if (wantOut) return; lost(); again = setTimeout(connect, Math.min(8000, tries ? 700 * tries : 150)); tries++; };
}
// the voices and videos do not need this connection, so a short break is not worth a word
function lost() { if ($('[data-lost]') || lost.t) return; lost.t = setTimeout(() => { lost.t = 0; if (!wantOut && tries) toast('Connection dropped. Coming back.', null, 0).dataset.lost = ''; }, 5000); }
// a dead network often says nothing at all, so ask now and then and do not wait for an answer forever
setInterval(() => { if (wantOut || !ws || ws.readyState > 1) return; if (asked && Date.now() - asked > 14e3) return connect(); if (!asked) { asked = Date.now(); send('time'); } }, 5000);
addEventListener('online', () => { if (ws && !wantOut && root.dataset.view === 'room') connect(); });
/* back after a break: the call never stopped, so only catch up on what was missed */
function cameBack(m) {
  ice = mesh.ice = m.ice; S.skew = m.now - Date.now(); Object.assign(S, { chat: m.chat, notes: m.notes, photos: m.photos, room: m.room || S.room });
  const here = new Map(m.people.map((p) => [p.id, p])); for (const id of [...S.people.keys()]) if (!here.has(id)) ON.leave({ id });
  for (const [id, p] of here) { if (S.people.has(id)) Object.assign(S.people.get(id), p); else ON.join({ person: p }); if (!mesh.live(id)) mesh.renew(id, S.id < id); }
  if (JSON.stringify(m.screen) !== JSON.stringify(S.screen)) ON.screen(m); if (!shared) stageUp(); if (S.spot || m.spot) ON.spot(m); if (m.party?.type !== S.party?.type) ON.party(m); ON.media(m); ON.game(m); board.start(m.board);
  titled(); sync(); refresh('notes', 'chat', 'photos'); layout();
}
dressRoom();
function goDoor() { root.dataset.view = 'door'; S.panel = null; titled(); $('#doorText').textContent = 'Joining as ' + S.name; ask(); bar(); layout(); }
let baseTitle = document.title; const knocks = new Map();
function setTitle(n = baseTitle) { baseTitle = n; const k = [...knocks.values()]; document.title = !k.length ? (S.unread ? `(${S.unread}) ${S.from || 'Someone'} sent a message · ${n}` : n) : `🔔 ${k.length === 1 ? k[0] + ' is' : k.length + ' people are'} knocking · ${n}`; }
function titled() { const n = S.room.name || roomOf(code)?.name || roomName; $('#roomName').textContent = $('#meet strong').textContent = n; setTitle(n); if (root.dataset.view === 'door' || root.dataset.view === 'load') $('#doorTitle').textContent = n; }
const leave = () => goOut('You left the room. See you soon.');
// out of the room for whatever reason: the call ends and nothing of it stays on the screen
addEventListener('pagehide', () => { if (root.dataset.view !== 'room' || !ws || wantOut) return; send('bye'); try { navigator.sendBeacon('/api/bye', sid); } catch {} mesh?.close(); });
function goOut(why, ms) {
  wantOut = true; clearTimeout(again); if (ws) ws.onmessage = ws.onclose = null; knocks.clear(); shut(); for (const l of ['#knocks', '#said', '#toasts']) $(l).replaceChildren(); stopShare(true); S.media = null; runMedia(); setParty(null); send('bye'); ws?.close(); mesh?.close(); S.id = null; if (S.board) S.board.on = false; S.media = null; S.spot = null; S.raised = null; quietFor.clear(); for (const [k, t] of tiles) if (k !== 'me') { t.el.remove(); tiles.delete(k); ears.delete(k); }
  Object.assign(S, { screen: null, queue: [], game: null, spot: null, joined: 0, unread: 0 }); play.sync(); reader?.stop(); S.people.clear(); stageUp(); goDoor(); setTitle(); $('#doorGo').disabled = false; if (why) toast(why, null, ms);
}
$('#doorForm').onsubmit = async (e) => {
  e.preventDefault();
  if (!code) { const n = $('#newRoom').value.trim() || (roomsAll().length ? 'Room ' + (roomsAll().length + 1) : 'Our room'); $('#doorGo').disabled = true; const r = await fetch('/api/rooms?name=' + encodeURIComponent(n), { method: 'POST' }).then((x) => x.json()).catch(() => ({ error: 'Could not reach the server.' })); $('#doorGo').disabled = false; if (r.error) return toast(r.error); location.href = `/r/${r.code}#${r.key}`; return; }
  if (ws && !wantOut && ws.readyState < 2) return; // already on the way in
  fx.audio(); fx.warm(); wantOut = false; tries = 0; connect();
};

// a waiting page kept in the browser, for when the host needs a minute to start (not while developing)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || mem.get('trywait'))) navigator.serviceWorker.register('/sw.js').catch(() => {});
const clock = () => { const d = new Date(); $('#day').textContent = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); $('#clock').textContent = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); $('#callTime').textContent = S.joined ? tm((Date.now() - S.joined) / 1000) : ''; };
setInterval(clock, 1000); clock();
fx.init($('#fx')); tab.init(() => { if ($('.pop')?.dataset.k === 'setup') shut(); toast('Tab controls are on.'); if (shared) link(); });
(async () => {
  try { const c = await fetch('/api/config').then((r) => r.json()); ice = c.ice; roomName = c.name; sp.init(c.spotify, () => refresh('music', 'party')); } catch {}
  setTitle(roomName); $('#roomName').textContent = $('#doorTitle').textContent = roomName; $('#name').value = S.name;
  let who; for (let n = 0; !who; n++) { who = await fetch('/api/me').then((r) => (r.ok ? r.json() : null)).catch(() => null); if (!who) { if (!n) toast('Getting things ready. One moment.'); await new Promise((r) => setTimeout(r, 1500)); } } google = who.google; temp = who.temp;
  const said = new URLSearchParams(location.search).get('google'); if (said) history.replaceState(null, '', location.pathname + location.hash);
  if (!who.me) { if (said) toast(said === 'stopped' ? 'Google sign in was stopped.' : 'Google sign in did not work. Try again.'); $('#gear').hidden = true; return authUi(); }
  await entered(who.me);
  if (said) { const to = sessionStorage.getItem('after'); sessionStorage.removeItem('after'); if (said === 'in' && /^\/r\/[a-z0-9]{10}(#[\w-]{22})?$/.test(to || '')) return location.replace(to); const t = { linked: 'Google is connected.', used: 'That Google account belongs to another profile here.', already: 'Another Google account is already connected.', failed: 'Google did not connect. Try again.', stopped: 'Google was not connected.' }[said]; if (t) toast(t); }
  if (!code) { root.dataset.view = 'home'; $('#gear').hidden = false; home(); bar(); return; }
  const key = location.hash.slice(1); if (/^[\w-]{22}$/.test(key) && roomOf(code)?.key !== key) roomAdd({ code, key });
  goDoor(); if (!roomOf(code)?.key) $('#doorText').textContent = 'Someone inside will let you in';
  const [ow, os] = await Promise.all([wallKey, 'own-scene'].map((k) => box('readonly', (s) => s.get(k)))); S.ui.own = ow || null; S.ui.look.own = os || null; dressRoom(); await camera.set(S.ui.look);
  tile('me', S.name || 'You'); sync();
  if (!navigator.mediaDevices) { S.mic = S.cam = false; sync(); return toast('Camera and microphone need an https link.', null, 0); }
  const wants = mem.get('start', { mic: true, cam: true }), a = wants.mic && (await getMedia('audio', true)), v = wants.cam && (await getMedia('video', true)); S.mic = a; S.cam = v; sync(); layout();
  if (sessionStorage.getItem('autojoin') === code) { sessionStorage.removeItem('autojoin'); $('#doorForm').requestSubmit(); }
})();
