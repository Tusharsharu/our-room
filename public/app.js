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

