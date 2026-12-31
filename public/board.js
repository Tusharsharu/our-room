// A whiteboard for the whole room. Marks are small items on a 1600 x 900 page, so it looks the same on every screen.
import { S, h, icon, send, nameOf, $, layout, toast, bar, keepSoon } from './app.js';

const W = 1600, H = 900, uid = () => Math.random().toString(36).slice(2, 12);
const INKS = ['#1b1e26', '#d63a3a', '#2563d9', '#17874b', '#e07b12', '#8a3fd1'], ON_DARK = { '#1b1e26': '#f4f5f8', '#2563d9': '#7fb0ff', '#d63a3a': '#ff8080', '#17874b': '#5fd896', '#8a3fd1': '#c79bff' };
const TOOLS = [['pen', 'Pen'], ['glow', 'Highlighter'], ['rub', 'Eraser'], ['line', 'Line'], ['arrow', 'Arrow'], ['box', 'Rectangle'], ['oval', 'Circle'], ['text', 'Text'], ['laser', 'Pointer']];
const tool = { k: 'pen', c: INKS[0], w: 5 };
let el, base, top, bx, tx, dirty = true, dirtyTop = true, live = new Map(), mine = null, undo = [], redo = [], lasers = new Map(), pics = new Map(), typing = null, gone = new Set();
const B = () => S.board, page = () => B().pages[B().page] || [];
export const may = () => S.home || !B()?.lock || B()?.by === S.id;
export const boss = () => S.home || B()?.by === S.id;
const ink = (c) => (B().bg === 'dark' ? ON_DARK[c] || c : c);

/* ---------- drawing one mark ---------- */
function paint(x, i) {
  const p = i.p; x.save(); x.strokeStyle = x.fillStyle = ink(i.c); x.lineWidth = i.w; x.lineCap = x.lineJoin = 'round';
  if (i.k === 'pen' || i.k === 'glow') {
    if (i.k === 'glow') { x.globalAlpha = .34; x.lineWidth = i.w * 4; x.lineCap = 'butt'; }
    x.beginPath(); x.moveTo(p[0], p[1]);
    if (p.length < 5) x.lineTo(p[2] ?? p[0] + .1, p[3] ?? p[1]); else { for (let k = 2; k < p.length - 2; k += 2) x.quadraticCurveTo(p[k], p[k + 1], (p[k] + p[k + 2]) / 2, (p[k + 1] + p[k + 3]) / 2); x.lineTo(p.at(-2), p.at(-1)); }
    x.stroke();
  } else if (i.k === 'text') { x.font = `500 ${i.w * 6}px Inter, sans-serif`; x.textBaseline = 'top'; i.s.split('\n').forEach((l, n) => x.fillText(l, p[0], p[1] + n * i.w * 7.6)); }
  else if (i.k === 'pic') { let g = pics.get(i.id); if (!g) { g = new Image(); g.onload = () => (dirty = true); g.src = i.d; pics.set(i.id, g); } if (g.complete && g.naturalWidth) x.drawImage(g, p[0], p[1], p[2] - p[0], p[3] - p[1]); }
  else {
    const [a, b, c = a, d = b] = p; x.beginPath();
    if (i.k === 'box') x.roundRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b), 6); else if (i.k === 'oval') x.ellipse((a + c) / 2, (b + d) / 2, Math.abs(c - a) / 2, Math.abs(d - b) / 2, 0, 0, 7);
    else { x.moveTo(a, b); x.lineTo(c, d); if (i.k === 'arrow') { const t = Math.atan2(d - b, c - a), s = 12 + i.w * 2.6; for (const q of [-.45, .45]) { x.moveTo(c, d); x.lineTo(c - s * Math.cos(t + q), d - s * Math.sin(t + q)); } } }
    x.stroke();
  }
  x.restore();
}
function paper(x) {
  const g = B().bg; x.fillStyle = g === 'dark' ? '#20262f' : '#ffffff'; x.fillRect(0, 0, W, H); if (g === 'plain' || g === 'dark') return;
  x.strokeStyle = '#d5deea'; x.lineWidth = 1.4; x.beginPath(); for (let y = 50; y < H; y += 50) { x.moveTo(0, y); x.lineTo(W, y); } if (g === 'grid') for (let q = 50; q < W; q += 50) { x.moveTo(q, 0); x.lineTo(q, H); } x.stroke();
}
function frame() {
  if (!el?.classList.contains('on')) return void setTimeout(() => requestAnimationFrame(frame), 250);
  if (dirty) { dirty = false; paper(bx); for (const i of page()) if (!live.has(i.id)) paint(bx, i); dirtyTop = true; }
  if (dirtyTop || lasers.size) {
    dirtyTop = false; tx.clearRect(0, 0, W, H); for (const i of live.values()) if (i.pg === B().page) paint(tx, i);
    const t = Date.now(); for (const [id, l] of lasers) { l.p = l.p.filter((q) => t - q[2] < 900); if (!l.p.length) { lasers.delete(id); dirtyTop = true; continue; } tx.save(); tx.strokeStyle = '#ff2e4d'; tx.lineCap = 'round'; for (let k = 1; k < l.p.length; k++) { tx.globalAlpha = Math.max(0, 1 - (t - l.p[k][2]) / 900); tx.lineWidth = 9; tx.beginPath(); tx.moveTo(l.p[k - 1][0], l.p[k - 1][1]); tx.lineTo(l.p[k][0], l.p[k][1]); tx.stroke(); } const q = l.p.at(-1); tx.globalAlpha = 1; tx.fillStyle = '#ff2e4d'; tx.beginPath(); tx.arc(q[0], q[1], 9, 0, 7); tx.fill(); tx.restore(); }
  }
  requestAnimationFrame(frame);
}

/* ---------- changing it ---------- */
const put = (i, pg = B().page) => { const g = B().pages[pg]; if (!g) return; const k = g.findIndex((x) => x.id === i.id); if (k < 0) g.push(i); else g[k] = i; };
const cut = (ids, pg = B().page) => { const s = new Set(ids); B().pages[pg] = (B().pages[pg] || []).filter((x) => !s.has(x.id)); dirty = true; };
const done = (step) => { undo.push(step); if (undo.length > 200) undo.shift(); redo = []; keepSoon(); };
const place = (i) => { const pg = B().page; put(i); dirty = true; send('board', { do: 'draw', pg, item: i, end: true }); done({ pg, add: [i] }); };
function rub(items) { const pg = B().page; if (!items.length) return; cut(items.map((x) => x.id)); send('board', { do: 'erase', pg, ids: items.map((x) => x.id) }); return items; }
function step(from, to, back) {
  const s = from.pop(); if (!s) return; const add = back ? s.del : s.add, del = back ? s.add : s.del;
  if (B().page !== s.pg) send('board', { do: 'go', to: s.pg });
  if (del?.length) { cut(del.map((x) => x.id), s.pg); send('board', { do: 'erase', pg: s.pg, ids: del.map((x) => x.id) }); }
  for (const i of add || []) { put(i, s.pg); send('board', { do: 'draw', pg: s.pg, item: i, end: true }); }
  dirty = true; to.push(s); tools(); keepSoon();
}
const at = (e) => { const b = top.getBoundingClientRect(); return [Math.round((e.clientX - b.left) / b.width * W * 10) / 10, Math.round((e.clientY - b.top) / b.height * H * 10) / 10]; };
const far = (px, py, a, b, c, d) => { const l = (c - a) ** 2 + (d - b) ** 2, t = l ? Math.max(0, Math.min(1, ((px - a) * (c - a) + (py - b) * (d - b)) / l)) : 0; return Math.hypot(px - a - t * (c - a), py - b - t * (d - b)); };
const size = (i) => { bx.save(); bx.font = `500 ${i.w * 6}px Inter, sans-serif`; const l = i.s.split('\n'), w = Math.max(...l.map((q) => bx.measureText(q).width)); bx.restore(); return [i.p[0], i.p[1], i.p[0] + w, i.p[1] + l.length * i.w * 7.6]; };
function hit(i, x, y, r) {
  const p = i.p; r += i.w / 2; if (i.k === 'text' || i.k === 'pic') { const [a, b, c, d] = i.k === 'text' ? size(i) : p; return x > a - 4 && x < c + 4 && y > b - 4 && y < d + 4; }
  if (i.k === 'box') { const [a, b, c, d] = p; return [[a, b, c, b], [c, b, c, d], [c, d, a, d], [a, d, a, b]].some((s) => far(x, y, ...s) < r); }
  if (i.k === 'oval') { const [a, b, c, d] = p, rx = Math.abs(c - a) / 2 || 1, ry = Math.abs(d - b) / 2 || 1, q = Math.hypot((x - (a + c) / 2) / rx, (y - (b + d) / 2) / ry); return Math.abs(q - 1) * Math.min(rx, ry) < r + 4; }
  if (p.length < 4) return Math.hypot(x - p[0], y - p[1]) < r + 4; if (i.k === 'glow') r += i.w * 1.5; for (let k = 0; k < p.length - 2; k += 2) if (far(x, y, p[k], p[k + 1], p[k + 2], p[k + 3]) < r) return true; return false;
}

function down(e) {
  if (e.button) return; if (typing) { finish(); return; } if (!may()) return toast('Only the teacher can write right now.'); const [x, y] = at(e); top.setPointerCapture(e.pointerId); e.preventDefault();
  if (tool.k === 'text') { const old = [...page()].reverse().find((i) => i.k === 'text' && hit(i, x, y, 6)); return write(old ? old.p[0] : x, old ? old.p[1] : y - tool.w * 3, old); }
  mine = { k: tool.k, x, y, pg: B().page, sent: 0, at: 0, rubbed: [] };
  if (tool.k === 'rub' || tool.k === 'laser') return move(e);
  mine.i = { id: uid(), k: tool.k, c: tool.c, w: tool.w, p: [x, y], pg: B().page }; live.set(mine.i.id, mine.i); dirtyTop = true;
}
function move(e) {
  if (!mine) return; const all = e.getCoalescedEvents?.() || [], evs = all.length ? all : [e];
  for (const v of evs) {
    const [x, y] = at(v);
    if (mine.k === 'rub') { const g = page().filter((i) => hit(i, x, y, 12)); if (g.length) mine.rubbed.push(...rub(g)); continue; }
    if (mine.k === 'laser') { point('me', x, y); continue; }
    const p = mine.i.p; if (mine.k === 'pen' || mine.k === 'glow') { if (Math.hypot(x - p.at(-2), y - p.at(-1)) > 1.6 && p.length < 6000) p.push(x, y); }
    else { let c = x, d = y; if (e.shiftKey) { const s = Math.max(Math.abs(x - p[0]), Math.abs(y - p[1])); if (mine.k === 'line' || mine.k === 'arrow') { const t = Math.round(Math.atan2(y - p[1], x - p[0]) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(x - p[0], y - p[1]); c = p[0] + l * Math.cos(t); d = p[1] + l * Math.sin(t); } else { c = p[0] + Math.sign(x - p[0]) * s; d = p[1] + Math.sign(y - p[1]) * s; } } p[2] = c; p[3] = d; }
  }
  dirtyTop = true; const t = Date.now(); if (t - mine.at < 45) return; mine.at = t;
  if (mine.k === 'laser') { const [x, y] = at(e); return send('rt', { d: { k: 'laser', x, y } }); } if (mine.i) stream(false);
}
// a line travels in little pieces while it is being drawn, so everyone sees the hand move
function stream(end) {
  const { p, pg, ...o } = mine.i, inkish = o.k === 'pen' || o.k === 'glow'; if (p.length < 4 && !end) return; if (p.length < 4) p.push(p[0], p[1]);
  if (!mine.sent || !inkish) { send('board', { do: 'draw', pg, item: { ...o, p: p.slice(0, 1600) }, end: end && p.length <= 1600 }); mine.sent = Math.min(p.length, 1600); if (p.length <= mine.sent) return; }
  while (mine.sent < p.length || end) { const part = p.slice(mine.sent, mine.sent + 800); mine.sent += part.length; const last = mine.sent >= p.length; send('board', { do: 'draw', more: true, pg, item: { id: o.id, p: part }, end: end && last }); if (last) break; }
}
function up() {
  if (!mine) return; const m = mine;
  if (m.k === 'rub') { if (m.rubbed.length) done({ pg: m.pg, del: m.rubbed }); }
  else if (m.i) { const p = m.i.p, shape = !['pen', 'glow'].includes(m.k); if (shape && (p.length < 4 || Math.hypot(p[2] - p[0], p[3] - p[1]) < 5)) { live.delete(m.i.id); if (m.sent) send('board', { do: 'erase', pg: m.pg, ids: [m.i.id] }); } else { stream(true); live.delete(m.i.id); const { pg, ...i } = m.i; put(i, pg); if (pg === B().page) paint(bx, i); done({ pg, add: [i] }); } }
  mine = null; dirtyTop = true; tools();
}
export function point(id, x, y) { const l = lasers.get(id) || { p: [] }; l.p.push([x, y, Date.now()]); lasers.set(id, l); }

function write(x, y, old) {
  const s = el.querySelector('.paper').clientWidth / W, w = old?.w || tool.w, t = h('textarea.btext', { 'aria-label': 'Text on the board', value: old?.s || '', rows: 1, maxLength: 600, style: `left:${x * s}px;top:${y * s}px;font-size:${w * 6 * s}px;color:${ink(old?.c || tool.c)};` });
  const fit = () => { t.style.width = '0'; t.style.width = Math.max(60, t.scrollWidth + 12) + 'px'; t.style.height = '0'; t.style.height = t.scrollHeight + 'px'; };
  t.oninput = fit; t.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) finish(); }; t.onblur = () => finish();
  typing = { t, x, y, w, old }; if (old) cut([old.id]); el.querySelector('.paper').append(t); setTimeout(() => { t.focus(); fit(); }, 0);
}
function finish() {
  const q = typing; if (!q) return; typing = null; const s = q.t.value.trim(); q.t.remove(); const pg = B().page;
  if (q.old && s === q.old.s) { put(q.old); dirty = true; return; }
  if (q.old) send('board', { do: 'erase', pg, ids: [q.old.id] });
  const i = s && { id: uid(), k: 'text', c: q.old?.c || tool.c, w: q.w, p: [q.x, q.y], s }; if (i) { put(i); send('board', { do: 'draw', pg, item: i, end: true }); }
  if (i || q.old) done({ pg, add: i ? [i] : [], del: q.old ? [q.old] : [] }); dirty = true; tools();
}
async function picture(file) {
  const g = await createImageBitmap(file).catch(() => null); if (!g) return toast('That picture could not be opened.'); let k = Math.min(1, 1400 / Math.max(g.width, g.height)), d; const c = document.createElement('canvas');
  for (let q = .85; q > .3; q -= .15) { c.width = g.width * k; c.height = g.height * k; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(g, 0, 0, c.width, c.height); d = c.toDataURL('image/jpeg', q); if (d.length < 640e3) break; k *= .85; }
  if (d.length > 690e3) return toast('That picture is too large.'); const z = Math.min(900 / c.width, 700 / c.height, 1.2), w = c.width * z, hh = c.height * z; place({ id: uid(), k: 'pic', c: '#1b1e26', w: 1, p: [(W - w) / 2, (H - hh) / 2, (W + w) / 2, (H + hh) / 2].map(Math.round), d }); tools();
}
function savePic() { finish(); const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); paper(x); for (const i of page()) paint(x, i); c.toBlob((b) => { const a = h('a', { href: URL.createObjectURL(b), download: `Whiteboard page ${B().page + 1}.png` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }); }

/* ---------- the board on the screen ---------- */
const ib = (ic, lab, fn, cls = '', o = {}) => h('button.bt' + cls, { 'aria-label': lab, title: lab, onclick: fn, ...o }, icon(ic));
export function tools() {
  if (!el) return; const b = B(), can = may(), n = b.count || b.pages.length, f = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => f.files[0] && picture(f.files[0]) });
  el.classList.toggle('dark', b.bg === 'dark'); top.className = can ? 'k-' + tool.k : 'k-no';
  el.querySelector('.btools').replaceChildren(...(can ? [
    h('div', {}, TOOLS.map(([k, t]) => ib('b-' + k, t, () => { finish(); tool.k = k; tools(); }, '', { 'aria-pressed': String(tool.k === k) }))),
    h('div', {}, INKS.map((c, i) => h('button.ink', { 'aria-label': ['Black', 'Red', 'Blue', 'Green', 'Orange', 'Purple'][i], 'aria-pressed': String(tool.c === c), style: '--c:' + ink(c), onclick: () => { tool.c = c; if (tool.k === 'rub' || tool.k === 'laser') tool.k = 'pen'; tools(); } }))),
    h('div', {}, [[3, 'Thin'], [5, 'Medium'], [10, 'Thick']].map(([w, t]) => h('button.bt.dotw', { 'aria-label': t, title: t, 'aria-pressed': String(tool.w === w), onclick: () => { tool.w = w; tools(); } }, h('i', { style: `width:${w * 1.6 + 1}px;height:${w * 1.6 + 1}px` })))),
    h('div', {}, ib('b-undo', 'Undo', () => step(undo, redo, true), '', { disabled: !undo.length }), ib('b-redo', 'Redo', () => step(redo, undo, false), '', { disabled: !redo.length }), ib('photos', 'Add a picture', () => f.click()), f)] : [h('span.only', {}, 'Watching. Only the teacher writes.')]));
  el.querySelector('.bhead').replaceChildren(...[
    h('div', {}, ib('b-prev', 'Previous page', () => send('board', { do: 'go', to: b.page - 1 }), '', { disabled: !can || b.page < 1 }), h('span', {}, `${b.page + 1} / ${n}`), ib('b-next', 'Next page', () => send('board', { do: 'go', to: b.page + 1 }), '', { disabled: !can || b.page >= n - 1 }), can && ib('plus', 'New page', () => send('board', { do: 'add' }))),
    can && h('div', {}, ib('b-paper', 'Paper: ' + { plain: 'plain', lines: 'lines', grid: 'squares', dark: 'blackboard' }[b.bg], () => { const l = ['plain', 'lines', 'grid', 'dark']; send('board', { do: 'bg', bg: l[(l.indexOf(b.bg) + 1) % 4] }); }), ib('b-bin', n > 1 ? 'Delete this page' : 'Clear the page', () => { const g = page(); if (n > 1 && !g.length) return send('board', { do: 'drop' }); if (g.length) { done({ pg: b.page, del: rub([...g]) }); tools(); toast('Page cleared.', ['Undo', () => step(undo, redo, true)]); } })),
    h('div', {}, boss() && ib(b.lock ? 'b-lock' : 'b-open', b.lock ? 'Only you can write. Let everyone write' : 'Everyone can write. Make it only you', () => send('board', { do: 'lock', lock: !b.lock }), '', { 'aria-pressed': String(b.lock) }), ib('b-save', 'Save as a picture', savePic), boss() && ib('x', 'Close the whiteboard for everyone', () => send('board', { do: 'close' })))].filter(Boolean));
}
function open() {
  if (el) return; el = $('#board'); el.append(h('div.paper', {}, base = h('canvas', { width: W, height: H }), top = h('canvas', { width: W, height: H, 'aria-label': 'Whiteboard' })), h('div.bhead'), h('div.btools')); bx = base.getContext('2d'); tx = top.getContext('2d');
  top.addEventListener('pointerdown', down); top.addEventListener('pointermove', move); for (const k of ['pointerup', 'pointercancel']) top.addEventListener(k, up); frame();
}
export const showing = () => !!B()?.on;
export function toggle() { if (B()?.on) { if (boss()) send('board', { do: 'close' }); else toast(nameOf(B().by) + ' has the whiteboard open.'); } else if (B()?.lock && !S.home) toast('The host keeps the whiteboard for themselves right now.'); else send('board', { do: 'open' }); }
export function start(b) { S.board = b || { on: false, by: null, lock: false, bg: 'plain', page: 0, pages: [[]] }; live.clear(); undo = []; redo = []; dirty = true; if (S.board.on) { open(); tools(); } }
export function news(m) {
  const b = B(); if (!b) return;
  if (m.do === 'info') { const { count, ...i } = m.info, was = b.on, pg = b.page; if (pg !== i.page || !i.on) finish(); Object.assign(b, i); while (b.pages.length < count) b.pages.push([]); if (b.on) open(); dirty = true; tools(); if (was !== b.on) { layout(); bar(); if (m.who && m.who !== S.id) toast(nameOf(m.who) + (b.on ? ' opened the whiteboard' : ' closed the whiteboard')); } }
  else if (m.do === 'all') { finish(); Object.assign(b, m.board); undo = []; redo = []; live.clear(); dirty = true; tools(); }
  else if (m.do === 'page') { b.pages[m.pg] = m.items; const { count, ...i } = m.info; Object.assign(b, i); dirty = true; tools(); }
  else if (m.do === 'erase') { cut(m.ids, m.pg); for (const i of m.ids) { live.delete(i); pics.delete(i); } }
  else if (m.do === 'fullup') { cut([m.id]); toast('This whiteboard is full. Delete some pages first.'); }
  else if (m.do === 'draw') {
    const i = m.item, l = live.get(i.id); if (m.more) { const x = l || b.pages[m.pg]?.find((q) => q.id === i.id); if (!x) return; x.p.push(...i.p); } else live.set(i.id, { ...i, pg: m.pg });
    if (m.end) { const { pg, ...x } = live.get(i.id) || {}; live.delete(i.id); if (x.id) { put(x, m.pg); if (m.pg === b.page && el) paint(bx, x); } } dirtyTop = true;
  }
  keepSoon();
}
addEventListener('keydown', (e) => { if (!showing() || !may() || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.target.matches?.('input,textarea')) return; e.preventDefault(); if (e.shiftKey) step(redo, undo, false); else step(undo, redo, true); });
