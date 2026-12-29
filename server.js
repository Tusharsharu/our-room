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

