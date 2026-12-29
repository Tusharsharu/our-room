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

