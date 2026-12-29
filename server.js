// Our Room: serves the app and keeps everyone in a room in step.
// Voice and video go straight between browsers (WebRTC); this server only introduces them and syncs shared state.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');
const games = require('./games');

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
const str = (s, n) => (typeof s === 'string' ? s.trim().slice(0, n) : '');
const num = (n, a, b) => (Number.isFinite(+n) ? Math.min(b, Math.max(a, +n)) : a);

const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER, credential: process.env.TURN_PASS });

/* ---------- web pages ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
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
  if (url.pathname === '/api/config') return json({ ice, name: process.env.APP_NAME || 'Our Room', spotify: process.env.SPOTIFY_CLIENT_ID || null });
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
    r = { code, people: new Map(), waiting: new Map(), passes: new Set(), chat: saved.chat || [], notes: saved.notes || '', photos: saved.photos || [], name: saved.name || '', pin: !!saved.pin, last: saved.last || null, cleared: saved.cleared || 0, screen: null, media: null, queue: [], party: null, game: null };
    if (r.pin) { r.queue = saved.queue || []; if (saved.media) r.media = { ...saved.media, playing: false, at: Date.now() }; }
    rooms.set(code, r);
  }
  return r;
}
function save(r) {
  clearTimeout(r.saving);
  r.saving = setTimeout(() => fs.writeFile(path.join(DATA, r.code + '.json'), JSON.stringify({ chat: r.chat, notes: r.notes, photos: r.photos, name: r.name, pin: r.pin, last: r.last, cleared: r.cleared, ...(r.pin && { queue: r.queue.filter((q) => q.kind === 'yt'), media: r.media?.kind === 'yt' ? { ...r.media, pos: posOf(r.media), playing: false } : r.kept || null }) }), () => {}), 800);
}
const info = (r) => ({ name: r.name, pin: r.pin, last: r.last && { type: r.last.type, at: r.last.at }, cleared: r.cleared });
// the game on the table is remembered, so a pinned room can carry on with it another day
function note(r) { if (!games.keeps(r.game)) { if (r.game && !r.game.lobby && r.last?.type === r.game.type && r.game.state) r.last = null; return; } r.last = { type: r.game.type, state: JSON.parse(JSON.stringify(r.game.state)), names: r.game.seats.map((i, k) => r.people.get(i)?.name || (r.last?.type === r.game.type && r.last.names[k]) || null), at: Date.now() }; }
function clear(r) { r.chat = []; r.notes = ''; r.photos = []; r.last = null; r.queue = []; r.media = null; r.game = null; r.cleared = Date.now(); all(r, { t: 'cleared', at: r.cleared }); pushMedia(r); pushGame(r); save(r); }
const tell = (p, o) => p.ws.readyState === 1 && p.ws.send(JSON.stringify(o));
const all = (r, o, not) => { for (const p of r.people.values()) if (p.id !== not) tell(p, o); };
const card = (p) => ({ id: p.id, name: p.name, home: p.home, mic: p.mic, cam: p.cam, pic: p.pic, hue: p.hue });
const ids = (r) => [...r.people.keys()];
const pushGame = (r) => { for (const p of r.people.values()) tell(p, { t: 'game', game: games.view(r.game, p.id) || null }); };
const pushMedia = (r) => all(r, { t: 'media', media: r.media, queue: r.queue, now: Date.now() });

function enter(r, p) {
  if (r.people.size >= MAX_PEOPLE) { tell(p, { t: 'full' }); return p.ws.close(); }
  const pass = p.home ? null : uid(12); if (pass) r.passes.add(pass);
  r.people.set(p.id, p); p.room = r; p.in = true; games.came(r.game, p.id, p.uid);
  tell(p, { t: 'welcome', id: p.id, home: p.home, pass, people: [...r.people.values()].filter((x) => x !== p).map(card), chat: r.chat, notes: r.notes, photos: r.photos, screen: r.screen, media: r.media, queue: r.queue, spot: r.spot || null, party: r.party, game: games.view(r.game, p.id) || null, room: info(r), now: Date.now() });
  all(r, { t: 'join', person: card(p) }, p.id); if (r.game) pushGame(r);
  if (p.home) for (const w of r.waiting.values()) tell(p, { t: 'knock', id: w.id, name: w.name });
}
function leave(p) {
  const r = p.room; if (!r) return; if (r.people.has(p.id)) note(r);
  if (r.waiting.delete(p.id)) all(r, { t: 'unknock', id: p.id });
  if (!r.people.delete(p.id)) return;
  all(r, { t: 'leave', id: p.id });
  if (r.screen?.by === p.id) { r.screen = null; all(r, { t: 'screen', screen: null }); }
  r.queue = r.queue.filter((q) => q.kind === 'yt' || q.by !== p.id);
  if (r.media?.kind === 'file' && r.media.by === p.id) next(r); else pushMedia(r);
  if (r.spot?.by === p.id) { r.spot = null; all(r, { t: 'spot', spot: null }); }
  if (r.game) { r.game = games.left(r.game, p.id, ids(r), p.uid, [...r.people.values()].filter((x) => x.uid === p.uid).at(-1)?.id); pushGame(r); }
  if (!r.people.size) { save(r); if (r.pin) { r.queue = r.queue.filter((q) => q.kind === 'yt'); if (r.media) { r.media.pos = posOf(r.media); r.media.playing = false; } if (r.media?.kind !== 'yt') r.media = null; } else { r.media = null; r.queue = []; } r.party = r.game = null; if (!r.waiting.size) setTimeout(() => { if (!r.people.size && !r.waiting.size && rooms.get(r.code) === r) rooms.delete(r.code); }, 60e3).unref(); }
}

/* ---------- watching and listening together ---------- */
const posOf = (m) => (m.playing ? m.pos + (Date.now() - m.at) / 1000 : m.pos);
function play(r, item, mode) {
  r.media = { ...item, mode: mode || r.media?.mode || 'watch', playing: true, pos: 0, dur: 0, at: Date.now() };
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

