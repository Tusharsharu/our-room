// Our Room: serves the app and keeps everyone in a room in step.
// Voice and video go straight between browsers (WebRTC); this server only introduces them and syncs shared state.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');
const games = require('./games');

// on your own computer, settings can live in .env.local; values already set by the host win
if (fs.existsSync(path.join(__dirname, '.env.local'))) process.loadEnvFile(path.join(__dirname, '.env.local'));

const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public'), DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const MAX_PEOPLE = 8, CODE = /^[a-z0-9]{10}$/;
fs.mkdirSync(DATA, { recursive: true });

const SECRET = process.env.ROOM_SECRET || (() => {
  const f = path.join(DATA, 'secret');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8');
})();
const keyFor = (code) => crypto.createHmac('sha256', SECRET).update('room:' + code).digest('base64url').slice(0, 22);
const same = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// logged out everywhere, or a new password: open rooms of that account close too
const acc = require('./accounts')({ secret: SECRET, dir: DATA, same, keyFor, kick: (id, req) => { for (const ws of wss.clients) if (ws.who === id) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'loggedout' })); ws.close(); } } });
const uid = (n = 6) => crypto.randomBytes(n).toString('hex');
const newBoard = () => ({ on: false, by: null, lock: false, bg: 'plain', page: 0, pages: [[]] });
const str = (s, n) => (typeof s === 'string' ? s.trim().slice(0, n) : '');
const num = (n, a, b) => (Number.isFinite(+n) ? Math.min(b, Math.max(a, +n)) : a);

const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
/* A relay for networks that block direct calls. Its login goes only to people already let into a room.
   TURN_KEY_ID + TURN_KEY_SECRET: Cloudflare, which hands out a login for two days. TURN_URL/USER/PASS: any other relay. */
const own = process.env.TURN_URL ? [{ urls: process.env.TURN_URL.split(',').map((x) => x.trim()), username: process.env.TURN_USER, credential: process.env.TURN_PASS }] : [];
const relay = { list: [], at: 0 };
async function freshRelay() {
  const id = (process.env.TURN_KEY_ID || '').trim(), key = (process.env.TURN_KEY_SECRET || '').trim();
  if (!id || !key || Date.now() - relay.at < 12 * 3600e3) return;
  try {
    const x = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: '{"ttl":172800}', signal: AbortSignal.timeout(6000) });
    if (!x.ok) throw new Error('Cloudflare said ' + x.status);
    // browsers refuse port 53 and wait on it for nothing
    const l = [(await x.json()).iceServers].flat().filter((s) => s?.username).map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !/:53(\?|$)/.test(u)) }));
    if (!l.length) throw new Error('no relay in the answer');
    if (!relay.at) console.log('Relay is ready'); Object.assign(relay, { list: l, at: Date.now() });
  } catch (e) { console.warn('Relay:', e.message); if (Date.now() - relay.at > 47 * 3600e3) relay.list = []; }
}
setInterval(freshRelay, 5 * 60e3).unref();
const iceNow = () => [...STUN, ...relay.list, ...own];

/* ---------- web pages ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
// Builds the Tab Remote download with this site's address inside, so it connects by itself.
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (const x of b) c = (c >>> 8) ^ CRC[(c ^ x) & 255]; return ~c >>> 0; };
function zip(files) {
  const out = [], dir = []; let at = 0;
  for (const [name, body] of files) {
    const n = Buffer.from(name), h = Buffer.alloc(30), d = Buffer.alloc(46), c = crc(body);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(c, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(body.length, 22); h.writeUInt16LE(n.length, 26);
    d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); h.copy(d, 6, 4, 30); d.writeUInt32LE(at, 42);
    out.push(h, n, body); dir.push(d, n); at += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...out, cd, e]);
}
function remoteZip(req) {
  const host = req.headers.host || '', proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0] === 'https' ? 'https' : 'http';
  if (!/^[\w.-]+(:\d+)?$/.test(host)) return null;
  const from = path.join(__dirname, 'tab-remote');
  return zip([...fs.readdirSync(from).filter((f) => /\.(js|json|html)$/.test(f) && f !== 'site.json').map((f) => ['our-room-remote/' + f, fs.readFileSync(path.join(from, f))]), ['our-room-remote/site.json', Buffer.from(JSON.stringify({ origin: `${proto}://${host}` }))]]);
}
const made = new Map(), zipped = new Map();
// the face and hand reader needs eval, so it runs in a sealed frame with no access to the room
const READER_CSP = "sandbox allow-scripts; default-src 'none'; script-src 'self' 'unsafe-eval' blob:; connect-src 'self' data: blob:; img-src data: blob:; frame-ancestors 'self'";
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://www.youtube.com https://s.ytimg.com; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com; img-src 'self' data: blob: https://i.ytimg.com https://i.scdn.co; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self' ws: wss: https://api.spotify.com https://accounts.spotify.com; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const server = http.createServer((req, res) => {
  let url, p; try { url = new URL(req.url, 'http://x'); p = decodeURIComponent(url.pathname).replace(/\0/g, ''); } catch { res.writeHead(400); return res.end(); }
  const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP, 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cache-Control': type.startsWith('image') ? 'max-age=86400' : 'no-cache' }); res.end(body); };
  const json = (o, c = 200) => send(c, 'application/json', JSON.stringify(o));
  if (acc.handle(req, res, url, json)) return;
  // erasing a room needs its private key
  if (url.pathname === '/api/erase' && req.method === 'POST') { let b = ''; req.on('data', (d) => { b += d; if (b.length > 500) req.destroy(); }); return req.on('end', () => { let m; try { m = JSON.parse(b); } catch { return json({ error: 'Bad request' }, 400); } if (!CODE.test(m?.code) || !same(m.key, keyFor(m.code))) return json({ error: 'Not your room' }, 403); const r = getRoom(m.code); r.name = ''; r.pin = false; clear(r); all(r, { t: 'room', room: info(r) }); if (!r.people.size) rooms.delete(m.code); json({ ok: true }); }); }
  if (url.pathname === '/healthz') return send(200, 'text/plain', 'ok');
  // a page that is closing says so here too, as its other line may already be cut
  if (url.pathname === '/api/bye' && req.method === 'POST') { let b = ''; req.on('data', (d) => { b += d; if (b.length > 100) req.destroy(); }); return req.on('end', () => { if (/^[\w-]{16,40}$/.test(b)) for (const r of rooms.values()) for (const x of [...r.people.values(), ...r.waiting.values()]) if (x.sid === b) byeFor(x); res.writeHead(204).end(); }); }
  if (url.pathname === '/api/config') return json({ ice: STUN, relay: iceNow().length > 1, name: process.env.APP_NAME || 'Our Room', spotify: process.env.SPOTIFY_CLIENT_ID || null });
  if (url.pathname === '/our-room-remote.zip') { const z = remoteZip(req); return z ? send(200, 'application/zip', z) : send(400, 'text/plain', 'Bad address'); }
  if (url.pathname === '/api/open') { const c = url.searchParams.get('code') || '', r = CODE.test(c) && rooms.get(c); return json({ open: !!r && [...r.people.values()].some((x) => x.home) }); }
  if (url.pathname === '/api/rooms' && req.method === 'POST') {
    if (req.headers.origin && req.headers.origin.replace(/^https?:\/\//, '') !== req.headers.host) return json({ error: 'Bad request' }, 400);
    return acc.userOf(req).then(async (u) => {
      if (!u) return json({ error: 'Please sign in first.' }, 401); const n = (made.get(u.id) || 0) + 1; made.set(u.id, n); if (n > 20) return json({ error: 'Too many rooms, try later' }, 429);
      const code = Array.from(crypto.randomBytes(10), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''), name = str(url.searchParams.get('name'), 30); await acc.remember(u.id, { code, key: keyFor(code), name, renamed: !!name });
      json({ code, key: keyFor(code) });
    }).catch((e) => { console.error('rooms', e.message); json({ error: 'Could not make the room just now. Try again.' }, 503); });
  }
  if (p === '/' || /^\/r\/[a-z0-9]{10}$/.test(p)) p = '/index.html';
  const f = path.normalize(path.join(PUB, p));
  if (!f.startsWith(PUB + path.sep)) return send(404, 'text/plain', 'Not found');
  const type = TYPES[path.extname(f)] || 'application/octet-stream', big = p.startsWith('/vendor/');
  const give = (b, enc) => { res.writeHead(200, { 'Content-Type': type, ...(p === '/index.html' && { 'X-Our-Room': '1' }), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': p === '/reader.html' ? READER_CSP : CSP, ...((big || p === '/reader.js') && { 'Access-Control-Allow-Origin': '*' }), 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cache-Control': big ? 'max-age=2592000' : type.startsWith('image') ? 'max-age=86400' : 'no-cache', Vary: 'Accept-Encoding', ...(enc && { 'Content-Encoding': 'gzip' }) }); res.end(b); };
  const squash = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && !/image\/jpeg|woff2/.test(type);
  if (squash && zipped.has(f)) return give(zipped.get(f), true);
  fs.readFile(f, (e, b) => {
    if (e) return send(404, 'text/plain', 'Not found'); if (!squash) return give(b);
    zlib.gzip(b, (x, z) => { if (x) return give(b); zipped.set(f, z); give(z, true); });
  });
});
setInterval(() => made.clear(), 3600e3).unref();

/* ---------- rooms ---------- */
const rooms = new Map();
function getRoom(code) {
  let r = rooms.get(code);
  if (!r) {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(path.join(DATA, code + '.json'), 'utf8')); } catch {}
    r = { code, people: new Map(), waiting: new Map(), passes: new Set(), chat: saved.chat || [], notes: saved.notes || '', photos: saved.photos || [], name: saved.name || '', lay: saved.lay || null, glow: !!saved.glow, spid: saved.spid || null, board: { ...newBoard(), ...saved.board, on: false }, pin: !!saved.pin, last: saved.last || null, cleared: saved.cleared || 0, screen: null, media: null, queue: [], party: null, game: null };
    if (r.pin) { r.queue = saved.queue || []; if (saved.media) r.media = { ...saved.media, playing: false, at: Date.now() }; }
    rooms.set(code, r);
  }
  return r;
}
function save(r) {
  clearTimeout(r.saving);
  r.saving = setTimeout(() => fs.writeFile(path.join(DATA, r.code + '.json'), JSON.stringify({ chat: r.chat, notes: r.notes, photos: r.photos, name: r.name, lay: r.lay, glow: r.glow, spid: r.spid, board: r.board, pin: r.pin, last: r.last, cleared: r.cleared, ...(r.pin && { queue: r.queue.filter((q) => q.kind === 'yt'), media: r.media?.kind === 'yt' ? { ...r.media, pos: posOf(r.media), playing: false } : r.kept || null }) }), () => {}), 800);
}
const info = (r) => ({ name: r.name, pin: r.pin, last: r.last && { type: r.last.type, at: r.last.at }, cleared: r.cleared, lay: r.lay, glow: !!r.glow, star: r.people.has(r.star) ? r.star : null, spid: r.spid || null });
// the game on the table is remembered, so a pinned room can carry on with it another day
function note(r) { if (!games.keeps(r.game)) { if (r.game && !r.game.lobby && r.last?.type === r.game.type && r.game.state) r.last = null; return; } r.last = { type: r.game.type, state: JSON.parse(JSON.stringify(r.game.state)), names: r.game.seats.map((i, k) => r.people.get(i)?.name || (r.last?.type === r.game.type && r.last.names[k]) || null), at: Date.now() }; }
function clear(r) { r.chat = []; r.notes = ''; r.photos = []; r.board = newBoard(); r.last = null; r.queue = []; r.media = null; r.game = null; r.cleared = Date.now(); all(r, { t: 'cleared', at: r.cleared }); pushMedia(r); pushGame(r); save(r); }
const tell = (p, o) => p.ws.readyState === 1 && p.ws.send(JSON.stringify(o));
const all = (r, o, not) => { for (const p of r.people.values()) if (p.id !== not) tell(p, o); };
const card = (p) => ({ id: p.id, name: p.name, home: p.home, mic: p.mic, cam: p.cam, pic: p.pic, hue: p.hue });
const ids = (r) => [...r.people.keys()];
const pushGame = (r) => { for (const p of r.people.values()) tell(p, { t: 'game', game: games.view(r.game, p.id) || null }); };
const pushMedia = (r) => all(r, { t: 'media', media: r.media, queue: r.queue, now: Date.now() });

function enter(r, p, back) {
  if (!back && r.people.size >= MAX_PEOPLE) { tell(p, { t: 'full' }); return p.ws.close(); }
  const pass = p.home || back ? null : uid(12); if (pass) r.passes.add(pass);
  if (!back) { r.people.set(p.id, p); p.room = r; p.in = true; games.came(r.game, p.id, p.uid); }
  tell(p, { t: 'welcome', back: !!back, ice: iceNow(), id: p.id, home: p.home, pass, people: [...r.people.values()].filter((x) => x !== p).map(card), chat: r.chat, notes: r.notes, photos: r.photos, board: r.board, screen: r.screen, media: r.media, queue: r.queue, spot: r.spot || null, party: r.party, game: games.view(r.game, p.id) || null, room: info(r), now: Date.now() });
  if (back) return all(r, { t: 'state', id: p.id, mic: p.mic, cam: p.cam }, p.id);
  all(r, { t: 'join', person: card(p) }, p.id); if (r.game) pushGame(r);
  if (p.home) for (const w of r.waiting.values()) tell(p, { t: 'knock', id: w.id, name: w.name });
}
// whatever this person was playing for everyone stops with them
function hush(r, p) {
  if (r.screen?.by === p.id) { r.screen = null; all(r, { t: 'screen', screen: null }); }
  r.queue = r.queue.filter((q) => q.kind === 'yt' || q.by !== p.id);
  if (r.media?.kind === 'file' && r.media.by === p.id) next(r); else pushMedia(r);
  if (r.spot?.by === p.id) { r.spot = null; all(r, { t: 'spot', spot: null }); }
}
function leave(p) {
  clearTimeout(p.gone);
  const r = p.room; if (!r) return; if (r.people.has(p.id)) note(r);
  if (r.waiting.delete(p.id)) all(r, { t: 'unknock', id: p.id });
  if (!r.people.delete(p.id)) return;
  all(r, { t: 'leave', id: p.id }); hush(r, p);
  if (r.game) { r.game = games.left(r.game, p.id, ids(r), p.uid, [...r.people.values()].filter((x) => x.uid === p.uid).at(-1)?.id); pushGame(r); }
  if (!r.people.size) { save(r); if (r.pin) { r.queue = r.queue.filter((q) => q.kind === 'yt'); if (r.media) { r.media.pos = posOf(r.media); r.media.playing = false; } if (r.media?.kind !== 'yt') r.media = null; } else { r.media = null; r.queue = []; } r.party = r.game = null; if (!r.waiting.size) setTimeout(() => { if (!r.people.size && !r.waiting.size && rooms.get(r.code) === r) rooms.delete(r.code); }, 60e3).unref(); }
}

/* ---------- watching and listening together ---------- */
const posOf = (m) => (m.playing ? m.pos + (Date.now() - m.at) / 1000 : m.pos);
function play(r, item, mode) {
  r.media = { ...item, mode: mode || r.media?.mode || 'watch', playing: true, pos: 0, dur: 0, at: Date.now() };
  if (r.media.mode === 'watch') shutBoard(r);
  if (r.media.mode === 'watch' && r.screen) { r.screen = null; all(r, { t: 'screen', screen: null }); }
  pushMedia(r);
}
function next(r) { const q = r.queue.shift(); if (q) play(r, q); else { r.media = null; pushMedia(r); } }
async function titleOf(r, item) {
  try {
    const x = await fetch('https://www.youtube.com/oembed?format=json&url=https://youtu.be/' + item.yt, { signal: AbortSignal.timeout(5000) });
    const title = str((await x.json()).title, 120); if (!title) return;
    for (const m of [r.media, ...r.queue]) if (m?.id === item.id) m.title = title;
    pushMedia(r);
  } catch {}
}

/* ---------- what people can do ---------- */
/* the whiteboard: every mark is one small item on a 1600 x 900 page */
const boardInfo = (b) => ({ on: b.on, by: b.by, lock: b.lock, bg: b.bg, page: b.page, count: b.pages.length });
function shutBoard(r) { if (r.board.on) { r.board.on = false; all(r, { t: 'board', do: 'info', info: boardInfo(r.board) }); } }
const n1 = (v) => Math.round(num(v, -200, 1800) * 10) / 10;
function mark(x) {
  if (!x || !/^[\w-]{4,24}$/.test(x.id) || !['pen', 'glow', 'line', 'arrow', 'box', 'oval', 'text', 'pic'].includes(x.k)) return null;
  const o = { id: x.id, k: x.k, c: /^#[0-9a-f]{6}$/.test(x.c) ? x.c : '#1b1e26', w: num(x.w, 1, 90), p: (Array.isArray(x.p) ? x.p : []).slice(0, 6000).map(n1) };
  if (x.k === 'text') { o.s = str(x.s, 600); if (!o.s) return null; } if (x.k === 'pic') { if (typeof x.d !== 'string' || x.d.length > 700e3 || !/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(x.d)) return null; o.d = x.d; }
  return o.p.length > 1 ? o : null;
}
const weigh = (b) => b.pages.reduce((n, g) => n + g.reduce((k, x) => k + 60 + x.p.length * 6 + (x.d?.length || 0), 0), 0);
function board(r, p, m) {
  const b = r.board, may = p.home || !b.lock || b.by === p.id, tellAll = (o, not) => all(r, { t: 'board', ...o }, not), news = () => tellAll({ do: 'info', info: boardInfo(b), who: p.id });
  if (m.do === 'open') { if (b.lock && !p.home) return; b.on = true; b.by = p.id; b.at = Date.now(); return news(); }
  if (m.do === 'close') { if (p.home || b.by === p.id) { b.on = false; news(); save(r); } return; }
  if (m.do === 'lock') { if (p.home || b.by === p.id) { b.lock = !!m.lock; news(); } return; }
  // a browser gives back what a restarted server forgot
  if (m.do === 'give') { if (!p.home || !Array.isArray(m.items) || m.pg !== b.pages.length - (b.pages.length === 1 && !b.pages[0].length ? 1 : 0) || m.pg > 29) return; b.pages[m.pg] = m.items.slice(0, 4000).map(mark).filter(Boolean); if (m.bg) b.bg = str(m.bg, 8); tellAll({ do: 'page', pg: m.pg, items: b.pages[m.pg], info: boardInfo(b) }); return save(r); }
  if (!may) return; const g = b.pages[m.pg ?? b.page]; if (!g) return;
  if (m.do === 'draw') {
    const old = g.find((x) => x.id === m.item?.id);
    if (m.more) { if (!old || !Array.isArray(m.item.p) || old.p.length > 6000) return; const add = m.item.p.slice(0, 800).map(n1); old.p.push(...add); tellAll({ do: 'draw', more: true, pg: m.pg, item: { id: old.id, p: add }, end: !!m.end, by: p.id }, p.id); }
    else { const x = mark(m.item); if (!x) return; if (old) Object.assign(old, x); else { if (g.length >= 4000 || weigh(b) > 8e6) return tell(p, { t: 'board', do: 'fullup', id: x.id }); g.push(x); } tellAll({ do: 'draw', pg: m.pg, item: x, end: !!m.end, by: p.id }, p.id); }
    if (m.end) save(r); return;
  }
  if (m.do === 'erase') { const ids = new Set(Array.isArray(m.ids) ? m.ids.slice(0, 4000) : []); b.pages[m.pg ?? b.page] = g.filter((x) => !ids.has(x.id)); tellAll({ do: 'erase', pg: m.pg ?? b.page, ids: [...ids] }, p.id); return save(r); }
  if (m.do === 'go') { b.page = Math.trunc(num(m.to, 0, b.pages.length - 1)); return news(); }
  if (m.do === 'add') { if (b.pages.length >= 30) return; b.pages.splice(b.page + 1, 0, []); b.page++; tellAll({ do: 'all', board: b }); return save(r); }
  if (m.do === 'drop') { if (b.pages.length > 1) b.pages.splice(b.page, 1); else b.pages[0] = []; b.page = Math.min(b.page, b.pages.length - 1); tellAll({ do: 'all', board: b }); return save(r); }
  if (m.do === 'bg' && ['plain', 'grid', 'lines', 'dark'].includes(m.bg)) { b.bg = m.bg; news(); save(r); }
}
const PLAYER = ['toggle', 'skip', 'seek', 'next', 'cc', 'rate'];
const DO = {
  board,
  signal(r, p, m) { const to = r.people.get(m.to); if (to) tell(to, { t: 'signal', from: p.id, data: m.data }); },
  state(r, p, m) { p.mic = !!m.mic; p.cam = !!m.cam; all(r, { t: 'state', id: p.id, mic: p.mic, cam: p.cam }, p.id); },
  admit(r, p, m) {
    const w = r.waiting.get(m.id); if (!w || !p.home) return;
    r.waiting.delete(w.id); all(r, { t: 'unknock', id: w.id });
    if (m.ok) enter(r, w); else { tell(w, { t: 'denied' }); w.ws.close(); }
  },
  remove(r, p, m) { const x = r.people.get(m.id); if (x && p.home && x !== p) { if (!x.home) r.passes.clear(); tell(x, { t: 'denied' }); leave(x); x.ws.close(); } },
  // someone's direct call to x just ended or came back. If x is not talking to the server either, x has left
  link(r, p, m) { const x = r.people.get(m.id); if (!x || x === p) return; if (m.on) { x.dead = 0; return; } x.dead = Date.now(); if (x.off) byeFor(x); },
  // the host quietens a microphone; only its owner can turn it on again
  quiet(r, p, m) { const x = r.people.get(m.id); if (x && p.home && x !== p) tell(x, { t: 'quiet', by: p.name }); },
  star(r, p, m) { if (!p.home) return; r.star = r.people.has(m.id) ? m.id : null; all(r, { t: 'room', room: info(r) }); },
  chat(r, p, m) { const text = str(m.text, 1000); if (!text) return; const c = { id: uid(4), by: p.id, name: p.name, text, at: Date.now() }; r.chat = [...r.chat, c].slice(-200); all(r, { t: 'chat', msg: c }); save(r); },
  notes(r, p, m) { if (typeof m.text !== 'string') return; r.notes = m.text.slice(0, 20000); all(r, { t: 'notes', text: r.notes }, p.id); save(r); },
  photo(r, p, m) {
    if (typeof m.data !== 'string' || m.data.length > 900e3 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(m.data)) return;
    const x = { id: uid(4), name: (p.home && str(m.name, 24)) || p.name, data: m.data };
    if (r.photos.some((q) => q.data === x.data)) return; r.photos = [...r.photos, x].slice(-30); all(r, { t: 'photo', photo: x }); save(r);
  },
  unphoto(r, p, m) { r.photos = r.photos.filter((x) => x.id !== m.id); all(r, { t: 'unphoto', id: m.id }); save(r); },
  // Free hosts forget files when they sleep. The couple's own browsers keep a copy and bring it back.
  restore(r, p, m) {
    if (!p.home || +m.cleared > r.cleared && ((r.cleared = +m.cleared), false)) return;
    if (!r.last && m.last && games.has(m.last.type) && m.last.state && JSON.stringify(m.last).length < 60e3 && !(m.last.at < r.cleared)) { r.last = { type: m.last.type, state: m.last.state, names: Array.isArray(m.last.names) ? m.last.names.slice(0, 8) : [], at: +m.last.at || Date.now() }; all(r, { t: 'room', room: info(r) }); }
    if (r.chat.length || r.notes) return;
    r.notes = typeof m.notes === 'string' ? m.notes.slice(0, 20000) : '';
    r.chat = (Array.isArray(m.chat) ? m.chat : []).slice(-200).map((c) => ({ id: uid(4), by: null, name: str(c?.name, 24), text: str(c?.text, 1000), at: +c?.at || 0 })).filter((c) => c.text);
    all(r, { t: 'restored', notes: r.notes, chat: r.chat }); save(r);
  },
  // how faces and film are arranged, for the whole room. `at` lets a browser give back what a restarted server forgot
  lay(r, p, m) {
    if (!['beside', 'left', 'top', 'under', 'over', 'hide'].includes(m.f) || !['s', 'm', 'l'].includes(m.s)) return;
    if (m.at && r.lay) return; r.lay = { f: m.f, s: m.s, at: m.at ? Math.min(+m.at || 1, Date.now()) : Date.now() };
    all(r, { t: 'room', room: info(r), by: m.at ? null : p.id }); save(r);
  },
  room(r, p, m) { if (!p.home) return; if (typeof m.name === 'string') r.name = str(m.name, 30); if (typeof m.pin === 'boolean') r.pin = m.pin; if (typeof m.glow === 'boolean') r.glow = m.glow; if (typeof m.spid === 'string' && /^([0-9a-f]{32})?$/.test(m.spid)) r.spid = m.spid || null; all(r, { t: 'room', room: info(r) }); save(r); },
  clear(r, p) { if (p.home) clear(r); },
  // the account has a new name, picture or colour
  async rename(r, p) { const u = await acc.load(p.uid).catch(() => null); if (!u || !p.in) return; p.name = u.name; p.pic = u.pic || null; p.hue = u.hue; all(r, { t: 'named', id: p.id, name: p.name, pic: p.pic, hue: p.hue }); },
  gesture(r, p, m) { if (['slap', 'kiss', 'heart', 'thumb', 'peace', 'punch', 'tomato', 'hug', 'flowers', 'clap', 'rock', 'wow', 'laugh', 'sleepy', 'raise'].includes(m.kind)) all(r, { t: 'gesture', kind: m.kind, id: p.id, to: r.people.has(m.to) ? m.to : null, dir: m.dir < 0 ? -1 : 1 }); },
  rt(r, p, m) { all(r, { t: 'rt', from: p.id, d: m.d }, p.id); },
  spot(r, p, m) {
    const x = m.s; if (!x) { if (r.spot?.by === p.id) { r.spot = null; all(r, { t: 'spot', spot: null }); } return; }
    if (!/^spotify:(track|episode):\w+$/.test(x.uri)) return;
    r.spot = { by: p.id, name: p.name, uri: x.uri, title: str(x.title, 120), artist: str(x.artist, 120), img: /^https:\/\/i\.scdn\.co\//.test(x.img) ? x.img : null, playing: !!x.playing, pos: num(x.pos, 0, 1e8), dur: num(x.dur, 0, 1e8), at: Date.now() };
    all(r, { t: 'spot', spot: r.spot, now: Date.now() });
  },
  spotctl(r, p, m) { const to = r.spot && r.people.get(r.spot.by); if (to && ['play', 'pause', 'next', 'prev', 'uri'].includes(m.do)) tell(to, { t: 'spotctl', do: m.do, uri: str(m.uri, 80) }); },
  react(r, p, m) { if (['heart', 'star', 'party', 'wow'].includes(m.kind)) all(r, { t: 'react', kind: m.kind, id: p.id }); },

  screen(r, p, m) {
    if (m.on) { if (!r.screen) shutBoard(r); r.screen = { by: p.id, control: !!m.control }; if (r.media?.mode === 'watch' && r.media.playing) { r.media.pos = posOf(r.media); r.media.playing = false; pushMedia(r); } }
    else if (r.screen?.by === p.id) r.screen = null; else return;
    all(r, { t: 'screen', screen: r.screen });
  },
  // Someone else steering the shared tab.
  // Play, pause and seek are open to everyone, like in Watch. Clicks and typing are not.
  remote(r, p, m) { const s = r.screen, to = s && r.people.get(s.by); if (to && to !== p && (s.control || PLAYER.includes(m.cmd?.do))) tell(to, { t: 'remote', cmd: m.cmd }); },
  player(r, p, m) {
    if (r.screen?.by !== p.id) return; const x = m.p;
    r.player = x && { title: str(x.title, 120), paused: !!x.paused, t: num(x.t, 0, 1e6), dur: num(x.dur, 0, 1e6), rate: num(x.rate, .25, 4), next: !!x.next, cc: !!x.cc, ccOn: !!x.ccOn };
    all(r, { t: 'player', player: r.player }, p.id);
  },

  add(r, p, m) {
    const item = { id: uid(4), by: p.id, name: p.name, title: str(m.title, 120) || 'YouTube video' };
    if (m.kind === 'yt' && /^[\w-]{11}$/.test(m.yt)) Object.assign(item, { kind: 'yt', yt: m.yt });
    else if (m.kind === 'file' && /^[\w-]{4,40}$/.test(m.ref)) Object.assign(item, { kind: 'file', ref: m.ref, audio: !!m.audio });
    else return;
    const mode = m.mode === 'music' ? 'music' : 'watch';
    if (!r.media || m.now) play(r, item, mode); else if (r.queue.length < 50) { r.queue.push(item); pushMedia(r); }
    if (item.kind === 'yt') titleOf(r, item);
  },
  ctl(r, p, m) {
    const x = r.media; if (!x) return;
    if (m.do === 'play' || m.do === 'pause') { x.pos = posOf(x); x.at = Date.now(); x.playing = m.do === 'play'; }
    else if (m.do === 'seek') { x.pos = num(m.to, 0, 1e6); x.at = Date.now(); }
    else if (m.do === 'mode') x.mode = m.mode === 'music' ? 'music' : 'watch';
    else if (m.do === 'next' || (m.do === 'ended' && m.id === x.id)) return next(r);
    else if (m.do === 'stop') { r.media = null; r.queue = []; }
    else if (m.do === 'drop') r.queue = r.queue.filter((q) => q.id !== m.id);
    else if (m.do === 'jump') { const q = r.queue.find((q) => q.id === m.id); if (q) { r.queue = r.queue.filter((z) => z !== q); return play(r, q); } }
    else if (m.do === 'dur' && m.id === x.id) { if (x.dur) return; x.dur = num(m.dur, 0, 1e6); }
    else return;
    pushMedia(r);
  },

  party(r, p, m) {
    if (m.do === 'start' && ['birthday', 'appreciation', 'anniversary', 'dance'].includes(m.type)) r.party = { id: uid(4), type: m.type, who: str(m.who, 40), msg: str(m.msg, 120), by: p.name, at: Date.now(), candles: [1, 1, 1, 1, 1], notes: [] };
    else if (!r.party) return;
    else if (m.do === 'stop') { const was = r.party.type; r.party = null; if (was === 'dance' && r.media?.mode === 'music') { r.media = null; r.queue = []; pushMedia(r); } }
    else if (m.do === 'blow') { const lit = r.party.candles.map((c, i) => (c ? i : -1)).filter((i) => i >= 0); const i = lit.includes(m.i) ? m.i : lit[0]; if (i === undefined) return; r.party.candles[i] = 0; }
    else if (m.do === 'light') r.party.candles = [1, 1, 1, 1, 1];
    else if (m.do === 'note') { const text = str(m.text, 160); if (!text) return; r.party.notes = [...r.party.notes, { id: uid(4), name: p.name, text }].slice(-40); }
    else return;
    all(r, { t: 'party', party: r.party, now: Date.now() });
  },

  game(r, p, m) {
    if (m.do === 'start' && games.has(m.type)) { note(r); r.game = games.start(m.type, ids(r), p.id, Object.fromEntries([...r.people.values()].map((x) => [x.id, x.name])), m.resume ? r.last : null); }
    else if (m.do === 'stop') { note(r); r.game = null; save(r); all(r, { t: 'room', room: info(r) }); }
    else if (m.do === 'stroke') {
      const g = r.game, s = m.s; if (g?.type !== 'draw' || g.drawer !== p.id || g.reveal || !Array.isArray(s?.p) || s.p.length > 400 || g.strokes.length > 3000) return;
      const k = { c: /^#[0-9a-f]{6}$/.test(s.c) ? s.c : '#111111', w: num(s.w, 1, 40), p: s.p.map((n) => num(n, -50, 1050)) };
      g.strokes.push(k); return all(r, { t: 'stroke', s: k }, p.id);
    } else if (r.game) r.game = games.act(r.game, p.id, m, ids(r)); else return;
    pushGame(r);
  }
};
setInterval(() => { for (const r of rooms.values()) if (r.game && r.people.size && games.tick(r.game, ids(r))) pushGame(r); }, 100).unref();

/* ---------- connections ---------- */
// A place is only held for someone whose network blinked. Leaving, closing the page, or a call that ended on everyone else's side frees it at once
const HOLD = 45e3, SILENT = 12e3, byeFor = (p) => { leave(p); p.in = false; };
setInterval(() => { for (const r of rooms.values()) for (const x of [...r.people.values()]) if (x.dead && Date.now() - x.seen > SILENT) byeFor(x); }, 3e3).unref();
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1e6 });
wss.on('connection', (ws, req) => {
  let p = { id: uid(), ws, mic: true, cam: true, budget: 200 };
  ws.alive = 2; ws.on('pong', () => (ws.alive = 2)); ws.on('error', () => {});
  const hello = setTimeout(() => ws.close(), 10e3);
  ws.on('message', async (raw) => {
    p.seen = Date.now(); if (--p.budget < 0) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'bye') { byeFor(p); return ws.close(); }
    if (m.t === 'time') return tell(p, { t: 'time', a: m.a, now: Date.now() });
    if (p.in) { if (Object.hasOwn(DO, m.t)) try { DO[m.t](p.room, p, m); } catch (e) { console.error(m.t, e.message); } return; }
    if (m.t !== 'hello' || p.room || p.busy || !CODE.test(m.code)) return;
    p.busy = true; const u = (req.headers.origin || '').replace(/^https?:\/\//, '') === req.headers.host ? await acc.userOf(req).catch(() => undefined) : null;
    if (ws.readyState !== 1) return; if (!u) { if (u === null) tell(p, { t: 'loggedout' }); return ws.close(); } p.busy = false; p.uid = ws.who = u.id; p.pic = u.pic || null; p.hue = u.hue;
    clearTimeout(hello);
    const r = getRoom(m.code); p.name = u.name; p.mic = m.mic !== false; p.cam = m.cam !== false;
    p.home = same(m.key, keyFor(m.code));
    // one account has one place in a room. The same page after a network blink, a refresh, or another device takes that place over,
    // so nobody sees the same name twice; a page that was replaced is told and steps out
    p.sid = str(m.sid, 40); const same1 = (x) => x.uid === p.uid, was = [...r.people.values()].find(same1);
    if (was) { const dead = was.ws, moved = was.sid !== p.sid; clearTimeout(was.gone); if (moved) { tell(was, { t: 'elsewhere' }); dead.close(); hush(r, was); } else dead.terminate(); Object.assign(was, { ws, off: false, dead: 0, seen: Date.now(), sid: p.sid, mic: p.mic, cam: p.cam, budget: 200, home: p.home || was.home }); p = was; return enter(r, p, true); }
    for (const x of [...r.waiting.values()].filter(same1)) { leave(x); if (x.sid !== p.sid) tell(x, { t: 'elsewhere' }); x.ws.close(); }
    if (p.home || r.passes.has(m.pass)) return enter(r, p);
    if (r.waiting.size >= 10) { tell(p, { t: 'full' }); return ws.close(); }
    p.room = r; r.waiting.set(p.id, p); tell(p, { t: 'waiting' });
    for (const x of r.people.values()) if (x.home) tell(x, { t: 'knock', id: p.id, name: p.name });
  });
  // closing the page says goodbye; a network that only blinked does not, so that place is held for a while
  ws.on('close', (why) => { clearTimeout(hello); clearInterval(fill); if (p.ws !== ws) return; if ((why === 1006 || why === 4000) && p.in) { clearTimeout(p.gone); if (p.dead && Date.now() - p.dead < 8e3) return byeFor(p); p.off = true; p.gone = setTimeout(() => leave(p), HOLD); } else leave(p); });
  const fill = setInterval(() => (p.budget = Math.min(300, p.budget + 100)), 1000);
});
setInterval(() => { for (const ws of wss.clients) { if (ws.alive-- <= 0) { ws.terminate(); continue; } ws.ping(); } }, 20e3).unref();

freshRelay().finally(() => server.listen(PORT, () => console.log(`Our Room is open at http://localhost:${PORT}`)));
