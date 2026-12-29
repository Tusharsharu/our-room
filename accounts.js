// Accounts: who you are, and the rooms that belong to you.
// Saved in Postgres when DATABASE_URL is set, otherwise in data/accounts.json on this computer.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const scrypt = require('util').promisify(crypto.scrypt);
const CODE = /^[a-z0-9]{10}$/, USER = /^[a-z0-9][a-z0-9_.]{2,19}$/, DAYS = 180, MAX_ROOMS = 60;
const str = (s, n) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ').slice(0, n) : '');
const copy = (o) => (o == null ? null : JSON.parse(JSON.stringify(o)));

/* ---------- where things are kept ---------- */
function fileStore(dir) {
  const f = path.join(dir, 'accounts.json'); let all = {}, busy = Promise.resolve();
  if (fs.existsSync(f)) all = JSON.parse(fs.readFileSync(f, 'utf8')); // a damaged file stops the start, so it is never overwritten
  const flush = () => (busy = busy.catch(() => {}).then(async () => { await fs.promises.writeFile(f + '.new', JSON.stringify(all), { mode: 0o600 }); await fs.promises.rename(f + '.new', f); }));
  return {
    async get(k) { return Object.hasOwn(all, k) ? copy(all[k]) : null; }, async put(k, v) { all[k] = copy(v); await flush(); },
    async add(k, v) { if (Object.hasOwn(all, k)) return false; all[k] = copy(v); await flush(); return true; }, async del(k) { delete all[k]; await flush(); },
    async scan() { return Object.entries(all).filter(([k]) => k.startsWith('u:')).map(([, v]) => copy(v)); }
  };
}
function pgStore(url) {
  const { Pool } = require('pg'), pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10e3, connectionTimeoutMillis: 15e3 }); pool.on('error', () => {});
  let made = null; const q = async (sql, args) => { made ||= pool.query('CREATE TABLE IF NOT EXISTS our_room (k text PRIMARY KEY, v jsonb NOT NULL)').catch((e) => { made = null; throw e; }); await made; return pool.query(sql, args); };
  return {
    async get(k) { return (await q('SELECT v FROM our_room WHERE k=$1', [k])).rows[0]?.v ?? null; },
    async put(k, v) { await q('INSERT INTO our_room (k,v) VALUES ($1,$2) ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v', [k, JSON.stringify(v)]); },
    async add(k, v) { return (await q('INSERT INTO our_room (k,v) VALUES ($1,$2) ON CONFLICT DO NOTHING', [k, JSON.stringify(v)])).rowCount === 1; },
    async del(k) { await q('DELETE FROM our_room WHERE k=$1', [k]); },
    async scan() { return (await q("SELECT v FROM our_room WHERE k LIKE 'u:%'", [])).rows.map((r) => r.v); }
  };
}

module.exports = function accounts({ secret, dir, same, keyFor, kick = () => {} }) {
  const db = process.env.DATABASE_URL ? pgStore(process.env.DATABASE_URL) : fileStore(dir), temp = !!process.env.RENDER && !process.env.DATABASE_URL;
  if (temp) console.warn('Accounts will be forgotten when this server sleeps. Set DATABASE_URL to keep them (see SETUP.md).');
  const google = process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET ? { id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET, auth: process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth', token: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token' } : null;
  // one secret password opens the curator desk. It comes from CURATOR_PASSWORD, or from a salt:hash line in data/curator. With neither, the desk stays shut.
  const curFile = path.join(dir, 'curator'), curPass = process.env.CURATOR_PASSWORD || null, slow = { N: 131072, r: 8, p: 1, maxmem: 2 ** 28 };
  const scramble = async (pw, salt) => (await scrypt(pw.normalize('NFKC'), salt, 32, slow)).toString('hex');
  const curator = (async () => { if (curPass) { const salt = crypto.randomBytes(16).toString('hex'); return [salt, await scramble(curPass, salt)]; } return fs.existsSync(curFile) ? fs.readFileSync(curFile, 'utf8').trim().split(':') : null; })();
  const curatorOk = async (pw) => { const c = await curator; return !!c?.[1] && typeof pw === 'string' && !!pw && pw.length <= 200 && same(await scramble(pw, c[0]), c[1]); };
  const sign = (s) => crypto.createHmac('sha256', secret).update('account:' + s).digest('base64url');
  const hash = async (pw, salt = crypto.randomBytes(16).toString('hex')) => ({ s: salt, h: (await scrypt(pw.normalize('NFKC'), salt, 32)).toString('hex') });
  const check = async (pw, p) => { const x = await hash(String(pw || '').slice(0, 200), p?.s || 'nobody'); return !!p && same(x.h, p.h); };
  const recovery = () => Array.from(crypto.randomBytes(16), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('').replace(/(.{4})(?=.)/g, '$1-');

  /* ---------- codes by email ----------
     MAIL_URL: a small Google script that sends from the owner's Gmail (see SETUP.md). Free hosts block normal mail ports.
     mail     codes are emailed
     terminal on your own laptop, without MAIL_URL: the code is printed where the server runs
     off      online without MAIL_URL: no codes can be sent, so the address is saved as not verified */
  const mailUrl = /^https:\/\//.test(process.env.MAIL_URL || '') || /^http:\/\/localhost/.test(process.env.MAIL_URL || '') ? process.env.MAIL_URL : null, mailKey = process.env.MAIL_KEY || '', app = process.env.APP_NAME || 'Our Room';
  const codes = mailUrl ? 'mail' : process.env.RENDER || process.env.DATABASE_URL ? 'off' : 'terminal', waiting = new Map(); if (codes === 'off') console.warn('Emails cannot be verified until MAIL_URL is set (see SETUP.md).');
  setInterval(() => { for (const [k, w] of waiting) if (w.end < Date.now()) waiting.delete(k); }, 60e3).unref();
  async function sendCode(to, code, why) {
    if (codes === 'terminal') return console.log(`\n  Code for ${to}: ${code}\n`);
    const text = `${code} is your ${app} code.\n\nUse it to ${why}. It works for 10 minutes. If you did not ask for it, ignore this email and do not share the code.`;
    const safe = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), html = `<div style="background:#eef2f8;padding:32px 16px;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#141a28"><div style="max-width:440px;margin:0 auto;background:#ffffff;border-radius:18px;padding:32px 28px"><p style="margin:0 0 20px;font-size:17px;font-weight:600">${safe(app)}</p><p style="margin:0 0 18px;font-size:16px;line-height:1.5">Hi, use this code to ${safe(why)}.</p><p style="margin:0 0 18px;padding:18px 8px;background:#e6eefc;border-radius:14px;text-align:center;font-size:34px;font-weight:700;letter-spacing:8px;color:#1a5fd0">${code}</p><p style="margin:0 0 6px;font-size:14px;line-height:1.5;color:#4b5468">It works for 10 minutes. Do not share it with anyone, not even someone who says they are from ${safe(app)}.</p><p style="margin:0;font-size:14px;line-height:1.5;color:#4b5468">If you did not ask for it, ignore this email.</p></div><p style="max-width:440px;margin:16px auto 0;text-align:center;font-size:12px;color:#5d6679">${safe(app)}, designed and built by Tushar Sharu</p></div>`;
    const r = await fetch(mailUrl, { method: 'POST', signal: AbortSignal.timeout(25e3), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: mailKey, to, name: app, subject: `${code} is your ${app} code`, text, html }) }).then((x) => x.json()).catch((e) => ({ error: e.message }));
    if (!r?.ok) { console.error('mail', String(r?.error || 'no answer').slice(0, 200)); throw bad('Could not send the email just now. Try again in a minute.', 502); }
  }
  // starts a wait for a code; `to` empty means there is nobody to send to, which the caller never learns
  async function startCode(req, to, why, data) {
    if (many('ml-ip:' + ipOf(req), 20, 60) || (to && many('ml:' + to, 6, 60)) || (to && many('ml-all', 90, 1440))) throw bad('Too many codes asked for. Try again in an hour.', 429); if (waiting.size > 2000) throw bad('Too busy just now. Try again in a minute.', 503);
    const code = String(crypto.randomInt(1e6)).padStart(6, '0'), token = crypto.randomBytes(18).toString('base64url'); if (to) await sendCode(to, code, why); waiting.set(token, { ...data, to, why, h: sign('code:' + token + code), end: Date.now() + 600e3, left: 5, again: Date.now() + 30e3 }); return token;
  }
  function useCode(kind, m) {
    const w = waiting.get(String(m.token || '')); if (!w || w.kind !== kind || w.end < Date.now()) throw bad('That code is too old. Ask for a new one.', 410);
    if (w.left-- <= 0) { waiting.delete(m.token); throw bad('Too many wrong codes. Ask for a new one.', 429); }
    if (!w.to || !same(sign('code:' + m.token + String(m.code || '').replace(/\D/g, '')), w.h)) throw bad('That code is not right.', 401); return w;
  }

  /* one change at a time for each account */
  const lines = new Map(), seen = new Map();
  const line = (k, fn) => { const p = (lines.get(k) || Promise.resolve()).catch(() => {}).then(fn); lines.set(k, p); p.catch(() => {}).finally(() => lines.get(k) === p && lines.delete(k)); return p; };
  const load = async (id) => { const c = seen.get(id); if (c && Date.now() - c.at < 30e3) return c.u; const u = await db.get('u:' + id); if (seen.size > 500) seen.clear(); seen.set(id, { u, at: Date.now() }); return u; };
  const change = (id, fn) => line(id, async () => { const u = await db.get('u:' + id); if (!u) return null; const r = await fn(u); if (r !== false) { await db.put('u:' + id, u); seen.set(id, { u, at: Date.now() }); } return u; });

  /* slow down guessing */
  const tries = new Map(); setInterval(() => { for (const [k, t] of tries) if (t.end < Date.now()) tries.delete(k); }, 60e3).unref();
  const many = (k, max, mins) => { const t = tries.get(k); if (!t || t.end < Date.now()) { tries.set(k, { n: 1, end: Date.now() + mins * 60e3 }); return false; } return ++t.n > max; };
  const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  /* staying logged in: a signed cookie the page itself cannot read */
  const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(/;\s*/).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
  const https = (req) => String(req.headers['x-forwarded-proto'] || '').split(',')[0] === 'https';
  const put = (res, req, name, v, age) => res.appendHeader('Set-Cookie', `${name}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${https(req) ? '; Secure' : ''}`);
  const login = (req, res, u) => { const t = `${u.id}.${u.ver}.${Date.now() + DAYS * 864e5}`; put(res, req, 'room_me', `${t}.${sign(t)}`, DAYS * 86400); };
  async function userOf(req) {
    const [id, ver, end, sig] = (cookies(req).room_me || '').split('.'); if (!sig || !same(sig, sign(`${id}.${ver}.${end}`)) || +end < Date.now()) return null;
    const u = await load(id); return u && u.ver === +ver ? u : null;
  }
  const mine = (u) => ({ id: u.id, name: u.name, user: u.user, google: u.google?.email || null, email: u.email?.a || null, emailOk: !!u.email?.ok, bday: u.bday || null, pass: !!u.pass, pic: u.pic || null, hue: u.hue, at: u.at, rooms: u.rooms });
  const fresh = (name) => ({ id: crypto.randomBytes(9).toString('hex'), name, user: null, pass: null, rec: null, email: null, bday: null, google: null, pic: null, hue: crypto.randomInt(360), ver: 1, at: Date.now(), rooms: [] });

  /* rooms in an account: made, joined, pinned */
  const list = (a) => (Array.isArray(a) ? [...new Set(a.map((n) => str(n, 24)).filter(Boolean))].slice(0, 7) : undefined);
  function setRoom(u, m) {
    if (!CODE.test(m?.code)) return; let x = u.rooms.find((r) => r.code === m.code);
    if (!x) { x = { code: m.code, key: null, name: '', pin: false, at: 0 }; u.rooms.push(x); }
    if (same(m.key, keyFor(m.code))) x.key = m.key; if (typeof m.name === 'string') x.name = str(m.name, 30); if (typeof m.pin === 'boolean') x.pin = m.pin; if (typeof m.renamed === 'boolean') x.renamed = m.renamed;
    if (Number.isFinite(m.at)) x.at = Math.min(Date.now(), Math.max(x.at, m.at)); if (list(m.with)) x.with = list(m.with);
    if (u.rooms.length > MAX_ROOMS) { const old = u.rooms.filter((r) => r !== x).sort((a, b) => !!a.pin - !!b.pin || !!a.key - !!b.key || a.at - b.at)[0]; u.rooms = u.rooms.filter((r) => r !== old); }
  }

  const bad = (msg, code = 400) => Object.assign(new Error(msg), { code, say: true });
  const passOk = (p) => { if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw bad('Use a password of at least 8 characters.'); return p; };
  const userOk = (n) => { n = String(n || '').trim().toLowerCase().replace(/^@/, ''); if (!USER.test(n)) throw bad('A username has 3 to 20 letters, numbers, dots or underscores.'); return n; };
  const mailOk = (e) => { e = String(e || '').trim().toLowerCase(); if (e.length > 120 || !/^[^\s@<>"',;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e)) throw bad('Check the email address.'); return e; };
  const dayOk = (d) => (/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d || '') ? d : null);
  const byUser = async (n) => { const id = await db.get('n:' + n); return id ? db.get('u:' + id) : null; };
  const byMail = async (e) => { const x = await db.get('e:' + e); return x ? db.get('u:' + x.id) : null; };
  // a username or an email, whichever was typed
  const find = async (s) => { s = String(s || '').trim().toLowerCase().slice(0, 120); if (s.lastIndexOf('@') > 0) return byMail(s); s = s.replace(/^@/, ''); return USER.test(s) ? byUser(s) : null; };
  async function takeName(n, id) { if (!(await db.add('n:' + n, id))) throw bad('That username is taken. If it is yours, sign in instead.', 409); }
  // one account for each address; a checked address wins over one that was only typed
  const takeMail = (e, id, ok) => line('e:' + e, async () => { const x = await db.get('e:' + e), has = x && x.id !== id && (await db.get('u:' + x.id)); if (has && (x.ok || !ok)) throw bad('That email already has an account. Sign in instead.', 409); if (has) await change(x.id, (y) => { if (y.email?.a === e) y.email = null; }); await db.put('e:' + e, { id, ok }); });
  const dropMail = (e, id) => line('e:' + e, async () => { if ((await db.get('e:' + e))?.id === id) await db.del('e:' + e); });
  async function make(d, ok, req, res) {
    const u = fresh(d.name), code = ok ? null : recovery(); Object.assign(u, { user: d.user, pass: d.pass, email: { a: d.email, ok }, bday: d.bday }); if (code) u.rec = await hash(code);
    await takeName(d.user, u.id); try { await takeMail(d.email, u.id, ok); } catch (e) { await db.del('n:' + d.user); throw e; } await db.put('u:' + u.id, u); login(req, res, u); return { me: mine(u), recovery: code };
  }

  const OPEN = {
    async signup(m, req, res) {
      const d = { name: str(m.name, 24), email: mailOk(m.email), user: userOk(m.user), bday: dayOk(m.bday) }; if (!d.name) throw bad('Write your name.'); passOk(m.pass); if (many('up:' + ipOf(req), 20, 60)) throw bad('Too many new accounts from here. Try again in an hour.', 429);
      // the same details typed again: this is somebody signing in
      const had = (await byUser(d.user)) || (await byMail(d.email)); if (had && !many('in:' + (had.user || had.id), 10, 10) && (await check(m.pass, had.pass))) { login(req, res, had); return { me: mine(had) }; }
      if (await db.get('n:' + d.user)) throw bad('That username is taken. If it is yours, sign in instead.', 409); if ((await db.get('e:' + d.email))?.ok) throw bad('That email already has an account. Sign in instead.', 409);
      d.pass = await hash(m.pass); if (codes === 'off') return make(d, false, req, res);
      return { token: await startCode(req, d.email, 'finish making your account', { kind: 'signup', d }), to: d.email, terminal: codes === 'terminal' };
    },
    async verify(m, req, res) { const w = useCode('signup', m); waiting.delete(m.token); return make(w.d, true, req, res); },
    async resend(m, req) {
      const w = waiting.get(String(m.token || '')); if (!w) throw bad('That took too long. Please start again.', 410); if (w.again > Date.now()) throw bad('Wait a few seconds before asking again.', 429);
      const { kind, d, id, to, why } = w, token = await startCode(req, to, why, { kind, d, id }); waiting.delete(m.token); return { token };
    },
    async login(m, req, res) {
      const n = String(m.user || '').trim().toLowerCase().slice(0, 120); if (/\s/.test(n)) throw bad('Use your username or email here, not your name.');
      const u = await find(n), k = 'in:' + (u?.user || u?.id || n); if (many(k, 10, 10) || many('ip:' + ipOf(req), 40, 10)) throw bad('Too many tries. Wait ten minutes.', 429);
      if (!(await check(m.pass, u?.pass)) || !u) throw bad(temp ? 'That did not match. This server has no permanent storage yet, so accounts made before its last restart are gone.' : 'Username, email or password is not right.', 401); tries.delete(k); login(req, res, u); return { me: mine(u) };
    },
    // the answer is the same whether or not the account exists
    async forgot(m, req) { if (codes === 'off') return { off: true }; const u = await find(m.user); return { token: await startCode(req, u?.email?.ok ? u.email.a : '', 'set a new password', { kind: 'reset', id: u?.id }), terminal: codes === 'terminal' }; },
    async reset(m, req, res) { passOk(m.pass); const w = useCode('reset', m); waiting.delete(m.token); const p = await hash(m.pass), x = await change(w.id, (y) => { y.pass = p; y.ver++; }); if (!x) throw bad('That account is gone.', 410); kick(x.id); tries.delete('in:' + (x.user || x.id)); login(req, res, x); return { me: mine(x) }; },
    async recover(m, req, res) {
      const found = await find(m.user); if (!found?.user) throw bad('Username or recovery code is not right.', 401); const n = found.user; passOk(m.pass); if (many('re:' + n, 6, 30) || many('ip:' + ipOf(req), 40, 10)) throw bad('Too many tries. Wait half an hour.', 429);
      const u = await byUser(n), typed = String(m.code || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(.{4})(?=.)/g, '$1-'); if (!(await check(typed, u?.rec)) || !u) throw bad('Username or recovery code is not right.', 401);
      const code = recovery(), p = await hash(m.pass), r = await hash(code), x = await change(u.id, (y) => { y.pass = p; y.rec = r; y.ver++; }); kick(u.id); tries.delete('in:' + n); login(req, res, x); return { me: mine(x), recovery: code };
    }
  };
  const MINE = {
    async profile(m, req, res, u) {
      const pic = m.pic; if (pic && (typeof pic !== 'string' || pic.length > 60e3 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(pic))) throw bad('That picture is too big.');
      return { me: mine(await change(u.id, (x) => { const n = str(m.name, 24); if (n) x.name = n; if (pic !== undefined) x.pic = pic || null; if (Number.isFinite(m.hue)) x.hue = Math.round(Math.abs(m.hue)) % 360; })) };
    },
    async password(m, req, res, u) {
      passOk(m.pass); if (many('pw:' + u.id, 10, 10)) throw bad('Too many tries. Wait ten minutes.', 429); if (u.pass && !(await check(m.old, u.pass))) throw bad('Your current password is not right.', 401);
      const n = u.user ? null : userOk(m.user); if (n) await takeName(n, u.id); const p = await hash(m.pass), code = recovery(), r = await hash(code), x = await change(u.id, (y) => { if (n) y.user = n; y.pass = p; y.rec = y.email?.ok ? null : r; y.ver++; }); kick(u.id, req); login(req, res, x); return { me: mine(x), recovery: x.email?.ok ? null : code };
    },
    async email(m, req, res, u) { const e = mailOk(m.email); if (codes === 'off') throw bad('This server cannot send emails yet.', 503); if (u.pass && !(await check(m.pass, u.pass))) throw bad('That password is not right.', 401); const x = await db.get('e:' + e); if (x?.ok && x.id !== u.id) throw bad('That email already has another account.', 409); return { token: await startCode(req, e, 'add this email to your account', { kind: 'email', id: u.id, d: e }), to: e, terminal: codes === 'terminal' }; },
    async emailok(m, req, res, u) { const w = useCode('email', m); if (w.id !== u.id) throw bad('That code is not right.', 401); waiting.delete(m.token); await takeMail(w.d, u.id, true); const old = u.email?.a, x = await change(u.id, (y) => { y.email = { a: w.d, ok: true }; }); if (old && old !== w.d) await dropMail(old, u.id); return { me: mine(x) }; },
    async everywhere(m, req, res, u) { const x = await change(u.id, (y) => { y.ver++; }); kick(u.id); login(req, res, x); return { me: mine(x) }; },
    async logout(m, req, res) { put(res, req, 'room_me', '', 0); return { ok: true }; },
    async remove(m, req, res, u) {
      if (many('rm:' + u.id, 10, 10)) throw bad('Too many tries. Wait ten minutes.', 429); if (u.pass ? !(await check(m.pass, u.pass)) : m.sure !== true) throw bad('That password is not right.', 401);
      await line(u.id, async () => { if (u.user) await db.del('n:' + u.user); if (u.google) await db.del('g:' + u.google.sub); await db.del('u:' + u.id); seen.delete(u.id); }); if (u.email) await dropMail(u.email.a, u.id); kick(u.id); put(res, req, 'room_me', '', 0); return { ok: true };
    },
    // the curator desk: any logged-in person who also knows the curator password
    async desk(m, req, res, u) {
      if (many('desk:' + u.id, 8, 10) || many('desk-ip:' + ipOf(req), 20, 10) || many('desk-all', 60, 60)) throw bad('Too many tries. Wait ten minutes.', 429);
      if (!(await curatorOk(m.pass))) throw bad('That password is not right.', 401); tries.delete('desk:' + u.id);
      const us = await db.scan();
      return { accounts: us.map((x) => ({ id: x.id, name: x.name, user: x.user, google: x.google?.email || null, email: x.email?.a || null, emailOk: !!x.email?.ok, haspass: !!x.pass, at: x.at, hue: x.hue, pic: x.pic || null, rooms: (x.rooms || []).map((r) => ({ code: r.code, name: r.name, pin: !!r.pin, mine: !!r.key, at: r.at })) })).sort((a, b) => b.at - a.at), me: u.id };
    },
    async rooms(m, req, res, u) { const x = await change(u.id, (y) => { if (CODE.test(m.cut)) y.rooms = y.rooms.filter((r) => r.code !== m.cut); for (const r of (Array.isArray(m.set) ? m.set : [m.set]).slice(0, MAX_ROOMS)) if (r) setRoom(y, r); }); return { rooms: x?.rooms || [] }; }
  };

  /* ---------- Google ---------- */
  const here = (req) => (/^[\w.-]+(:\d+)?$/.test(req.headers.host || '') ? `${https(req) ? 'https' : 'http'}://${req.headers.host}` : null);
  const go = (res, to) => { res.statusCode = 302; res.setHeader('Location', to); res.setHeader('Cache-Control', 'no-store'); res.end(); };
  async function toGoogle(req, res, url) {
    const at = here(req), state = crypto.randomBytes(18).toString('base64url'), ver = crypto.randomBytes(32).toString('base64url'), link = url.searchParams.get('link') === '1' ? 1 : 0; if (!at) return go(res, '/?google=failed');
    put(res, req, 'room_go', `${state}.${ver}.${link}`, 600);
    go(res, `${google.auth}?${new URLSearchParams({ client_id: google.id, redirect_uri: at + '/auth/google/callback', response_type: 'code', scope: 'openid email profile', state, nonce: sign('nonce:' + state).slice(0, 32), code_challenge: crypto.createHash('sha256').update(ver).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' })}`);
  }
  async function fromGoogle(req, res, url) {
    const [state, ver, link] = (cookies(req).room_go || '').split('.'); put(res, req, 'room_go', '', 0); const code = url.searchParams.get('code');
    if (!state || !same(url.searchParams.get('state'), state) || !code) return go(res, '/?google=stopped');
    try {
      const r = await fetch(google.token, { method: 'POST', signal: AbortSignal.timeout(10e3), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: google.id, client_secret: google.secret, redirect_uri: here(req) + '/auth/google/callback', grant_type: 'authorization_code', code_verifier: ver }) }), t = await r.json();
      // the token comes straight from Google over https, so its claims can be trusted once they are for us
      const c = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url')); if (c.aud !== google.id || !/^(https:\/\/)?accounts\.google\.com$/.test(c.iss) || c.exp * 1000 < Date.now() || c.nonce !== sign('nonce:' + state).slice(0, 32) || !c.sub) throw new Error('claims');
      const g = { sub: String(c.sub), email: str(c.email, 120) }, had = await db.get('g:' + g.sub), now = await userOf(req);
      if (link === '1') { if (!now) return go(res, '/?google=failed'); if (had && had !== now.id) return go(res, '/?google=used'); if (now.google && now.google.sub !== g.sub) return go(res, '/?google=already'); if (!had && !(await db.add('g:' + g.sub, now.id))) return go(res, '/?google=used'); await change(now.id, (x) => { x.google = g; }); return go(res, '/?google=linked'); }
      const ge = c.email_verified === true ? g.email.toLowerCase() : ''; let u = had && (await db.get('u:' + had));
      if (!u && ge) { const x = await byMail(ge); if (x?.email?.ok && !x.google && (await db.add('g:' + g.sub, x.id))) u = await change(x.id, (y) => { y.google = g; }); }
      if (!u) { u = fresh(str(c.given_name || c.name, 24) || 'Me'); u.google = g; if (had) await db.put('g:' + g.sub, u.id); else if (!(await db.add('g:' + g.sub, u.id))) return go(res, '/?google=failed'); if (ge) try { await takeMail(ge, u.id, true); u.email = { a: ge, ok: true }; } catch {} await db.put('u:' + u.id, u); }
      login(req, res, u); go(res, '/?google=in');
    } catch (e) { console.error('google', e.message); go(res, '/?google=failed'); }
  }

  // answers the request if it is about accounts
  function handle(req, res, url, json) {
    const p = url.pathname, oops = (e) => { if (!e.say) console.error('account', e.message); json({ error: e.say ? e.message : 'Could not reach your account just now. Try again in a moment.' }, e.say ? e.code : 503); };
    if (p === '/api/me') { userOf(req).then((u) => json({ me: u && mine(u), google: !!google, temp }), oops); return true; }
    if (google && p === '/auth/google') { toGoogle(req, res, url); return true; } if (google && p === '/auth/google/callback') { fromGoogle(req, res, url).catch(oops); return true; }
    const k = p.startsWith('/api/account/') ? p.slice(13) : ''; if (!k) return false;
    const fn = Object.hasOwn(OPEN, k) ? OPEN[k] : Object.hasOwn(MINE, k) ? MINE[k] : null; if (!fn || req.method !== 'POST') { json({ error: 'Not found' }, 404); return true; }
    if (!/^application\/json/.test(req.headers['content-type'] || '') || (req.headers.origin && req.headers.origin.replace(/^https?:\/\//, '') !== req.headers.host)) { json({ error: 'Bad request' }, 400); return true; }
    let b = '', size = 0; req.setEncoding('utf8'); req.on('data', (d) => { size += d.length; if (size > 90e3) return req.destroy(); b += d; });
    req.on('end', async () => { try { let m; try { m = JSON.parse(b || '{}'); } catch { throw bad('Bad request'); } if (!m || typeof m !== 'object') throw bad('Bad request'); if (fn === OPEN[k]) return json(await fn(m, req, res)); const u = await userOf(req); if (!u) throw bad('Please sign in again.', 401); json(await fn(m, req, res, u)); } catch (e) { oops(e); } });
    return true;
  }
  return { handle, userOf, load, remember: (id, room) => change(id, (u) => setRoom(u, room)) };
};
