import { Mesh, MIC, CAM, SHARE_AUDIO, SHARE_VIDEO } from './rtc.js';
import * as fx from './fx.js';
import { renderGame, gameNames, stroke } from './games.js';
import * as tab from './remote.js';
import { Camera, FILTERS, SCENES, sceneUrl } from './camera.js';
import { Reader } from './gestures.js';
import * as sp from './spotify.js';
import * as play from './play.js';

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
function toast(text, act, ms = 4500) { const t = h('div.toast.gl', {}, h('span', {}, text), act ? h('button.go', { onclick: () => { t.remove(); act[1](); } }, act[0]) : null); $('#toasts').append(t); if (ms) setTimeout(() => t.remove(), ms); return t; }

/* ---------- state ---------- */
const code = location.pathname.match(/^\/r\/([a-z0-9]{10})$/)?.[1];
export const S = { id: null, home: false, name: mem.get('name', ''), people: new Map(), mic: true, cam: true, panel: null, chat: [], unread: 0, notes: '', photos: [], shot: 0, screen: null, media: null, queue: [], party: null, game: null, room: {}, skew: 0, joined: 0, voice: mem.get('voice', 1), vol: mem.get('vol', .5), duck: mem.get('duck', true), steer: false, saver: 'auto', weak: false, spot: null, ui: { bg: 'calm', own: null, dim: 45, accent: '', faces: 'beside', size: 'm', hide: true, trim: true, gest: false, see: true, aim: '', look: { filter: 'none', refine: 0, scene: 'none' } } };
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
function keep() { if (!S.home) return; clearTimeout(keeping); keeping = setTimeout(() => box('readwrite', (s) => s.put({ notes: S.notes, chat: S.chat, photos: S.photos, last: S.last || null, cleared: S.room.cleared || 0 }, code)), 1500); }
async function bringBack() {
  if (!S.home) return; const c = await box('readonly', (s) => s.get(code)); if (!c || (c.cleared || 0) < (S.room.cleared || 0)) return keep(); S.last = c.last || null;
  if (S.notes || S.chat.length || S.photos.length) { if (c.last && !S.room.last) send('restore', { last: c.last, cleared: c.cleared }); return keep(); } if (c.last) send('restore', { last: c.last, cleared: c.cleared });
  if (c.notes || c.chat?.length) send('restore', { notes: c.notes, chat: c.chat, cleared: c.cleared });
  for (const p of c.photos || []) { S.quiet = true; send('photo', { data: p.data, name: p.name }); await new Promise((r) => setTimeout(r, 150)); } setTimeout(() => (S.quiet = false), 1500);
}

/* ---------- theme ---------- */
const dark = matchMedia('(prefers-color-scheme: dark)');
function theme(v) { S.dark = v; root.toggleAttribute('data-dark', !!(S.dark || S.party)); $('#theme').setAttribute('aria-checked', !!S.dark); }
$('#theme').onclick = () => { if (S.party) return toast('The party has its own colours. Your theme comes back after it.'); theme(!S.dark); mem.set('dark', S.dark); };
theme(mem.get('dark', dark.matches));

/* ---------- people ---------- */
function tile(id, name) {
  let t = tiles.get(id); if (t) return t;
  const v = h('video', { autoplay: true, playsInline: true, muted: id === 'me' });
  t = { id, v, el: h('section.tile' + (id === 'me' ? '.me' : ''), { 'aria-label': name }, v, h('div.ava', {}, initials(name)), h('div.tag'), id !== 'me' && S.home && !S.people.get(id)?.home ? h('button.ic.kick', { 'aria-label': 'Remove ' + name, title: 'Remove', onclick: () => send('remove', { id }) }, icon('x')) : null) };
  tiles.set(id, t); $('#area').append(t.el); return t;
}
function dress() {
  for (const t of tiles.values()) {
    const p = t.id === 'me' ? { name: S.name || 'You', mic: S.mic, cam: S.cam, pic: S.pic, hue: S.hue } : S.people.get(t.id); if (!p) continue;
    t.el.classList.toggle('nocam', !p.cam); $('.ava', t.el).textContent = p.pic ? '' : initials(p.name); $('.ava', t.el).classList.toggle('pic', !!p.pic); $('.ava', t.el).style.backgroundImage = p.pic ? `url(${p.pic})` : ''; if (p.hue != null) $('.ava', t.el).style.setProperty('--h', p.hue);
    $('.tag', t.el).replaceChildren(...[p.mic ? null : icon('micoff'), t.id === 'me' ? 'You' : p.name].filter(Boolean));
    const who = S.party?.who?.toLowerCase(); t.el.classList.toggle('star', !!who && (p.name || '').toLowerCase() === who);
  }
}
const camera = new Camera((t) => { for (const x of mine.getVideoTracks()) if (x !== t) mine.removeTrack(x); if (!mine.getVideoTracks().includes(t)) mine.addTrack(t); t.contentHint = 'motion'; mesh?.set(CAM, t); const v = tiles.get('me')?.v; if (v) { v.srcObject = mine; v.play().catch(() => {}); } });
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
function sync() { tile('me', S.name || 'You').v.srcObject = mine; send('state', { mic: S.mic, cam: S.cam }); dress(); bar(); }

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
let vol = .5;
function loudness() {
  const goal = S.vol * (S.duck && Date.now() - talkedAt < 900 ? .35 : 1); vol += (goal - vol) * .25;
  $('#shareVideo').volume = Math.min(1, vol); const f = $('#fileBox video'); if (f) f.volume = Math.min(1, vol);
  if (yt?.setVolume) { const v = Math.round(vol * 100); if (v !== yt.was) { yt.was = v; yt.setVolume(v); } }
  for (const t of tiles.values()) if (t.id !== 'me') t.v.volume = S.voice;
  fx.setVolume(S.vol);
}

