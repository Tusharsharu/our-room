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

