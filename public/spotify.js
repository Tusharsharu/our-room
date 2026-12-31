// Listen together on Spotify. Each person plays through their own account; the room only shares which song and which second.
let id = null, token = null, onChange = () => {};
const K = 'room.spotify', load = () => { try { return JSON.parse(localStorage.getItem(K)); } catch { return null; } }, save = (t) => { token = t; try { t ? localStorage.setItem(K, JSON.stringify(t)) : localStorage.removeItem(K); } catch {} onChange(); };
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const back = () => location.origin + '/spotify.html';
export function init(client, changed) { id = client; onChange = changed; token = load(); addEventListener('storage', (e) => { if (e.key === K) { token = load(); onChange(); } }); }
export function use(client) { if (!client || client === id) return; id = client; onChange(); }
export const possible = () => !!id;
export const connected = () => !!token;
export const signOut = () => save(null);
export async function signIn() {
  const v = b64(crypto.getRandomValues(new Uint8Array(48))), state = b64(crypto.getRandomValues(new Uint8Array(12)));
  const w = open('about:blank', 'spotify', 'width=480,height=720'); localStorage.setItem('room.spotify.v', JSON.stringify({ v, state, id }));
  const c = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  const u = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: back(), code_challenge_method: 'S256', code_challenge: c, state, scope: 'user-read-playback-state user-modify-playback-state user-read-currently-playing' });
  if (w) w.location = u; else location.href = u;
}
async function fresh() {
  if (!token) return null; if (Date.now() < token.until - 60e3) return token.a;
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.r, client_id: id }) });
  if (!r.ok) { if (r.status === 400) save(null); return null; } const j = await r.json(); save({ a: j.access_token, r: j.refresh_token || token.r, until: Date.now() + j.expires_in * 1000 }); return token.a;
}
async function api(path, method = 'GET', body) {
  const a = await fresh(); if (!a) throw new Error('signin');
  const r = await fetch('https://api.spotify.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + a, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  if (r.status === 204 || r.status === 202) return null; if (r.status === 404) throw new Error('device'); if (r.status === 403) throw new Error('premium'); if (r.status === 429) throw new Error('slow'); if (!r.ok) throw new Error('spotify ' + r.status);
  return r.json().catch(() => null);
}
const song = (t) => ({ uri: t.uri, title: t.name, artist: (t.artists || [t.show]).filter(Boolean).map((a) => a.name).join(', '), img: (t.album || t).images?.at(-2)?.url || null, dur: t.duration_ms });
export async function current() { const s = await api('/me/player'); return s?.item ? { ...song(s.item), playing: s.is_playing, pos: s.progress_ms } : null; }
export const search = async (q) => (await api('/search?' + new URLSearchParams({ q, type: 'track', limit: '8' }))).tracks.items.map(song);
export const play = (uri, pos = 0) => api('/me/player/play', 'PUT', uri ? { uris: [uri], position_ms: Math.max(0, Math.round(pos)) } : undefined);
export const pause = () => api('/me/player/pause', 'PUT');
export const seek = (ms) => api('/me/player/seek?position_ms=' + Math.max(0, Math.round(ms)), 'PUT');
export const next = () => api('/me/player/next', 'POST');
export const prev = () => api('/me/player/previous', 'POST');
export const add = (uri) => api('/me/player/queue?uri=' + encodeURIComponent(uri), 'POST');
export const say = (e) => ({ device: 'Open Spotify on this laptop and press play once, then try again.', premium: 'Spotify only allows this with a Premium account that is added to your Spotify app.', signin: 'Connect Spotify again.', slow: 'Spotify asked us to slow down. Try again in a minute.' }[e.message] || 'Spotify did not answer. Try again.');
