// Hosts the big games: loads one when it starts, gives it the shared state, and cleans up after it.
import { S, h, $, icon, send, nameOf, layout, openPanel } from './app.js';
import * as fx from './fx.js';

export const GAMES = {
  lastlight: ['The Last Light', 'An open world. Light five beacons together'], detective: ['Detective', 'Different clues each. Solve it together.'], court: ['Courtroom', 'One defends, one prosecutes.'], trail: ['The Long Way Home', 'Walk an old valley together'], race: ['Coast Run', 'Three laps by the sea'],
  tennis: ['Tennis', 'First to three games'], badminton: ['Badminton', 'First to eleven'], carrom: ['Carrom', 'Nine each and the queen'], chess: ['Chess', 'Or play the computer'], ludo: ['Ludo', 'Two to four players']
};
const MAX = { chess: 2, carrom: 2, tennis: 2, badminton: 2, court: 2, ludo: 4 };
let cur = null;
export const big = (t) => t in GAMES;
export const showing = () => !!cur && !cur.min;
export const toggle = () => { if (!cur) return; cur.min = !cur.min; cur.mod?.pause?.(cur.min); layout(); };
export const quality = (q) => cur?.mod && window.__game?.world?.quality?.(q);
export const resize = () => requestAnimationFrame(() => cur?.mod?.resize?.());
export const data = (from, d) => { if (cur && d?.g === cur.type) cur.mod?.rt?.(from, d.d); };

const api = {
  get me() { return S.id; }, get host() { return S.game?.host === S.id; }, get state() { return S.game?.state; }, get seats() { return S.game?.seats || []; },
  seat() { return this.seats.indexOf(S.id); }, people: () => [S.id, ...S.people.keys()],
  // an empty chair is played by the computer, on the host's laptop
  bot(i) { return !this.seats[i]; },
  name(i) { const id = this.seats[i]; return id ? nameOf(id) : 'Computer'; }, who: (id) => nameOf(id),
  set(state) { if (S.game) S.game.state = state; send('game', { do: 'set', state }); }, put(k, v) { if (S.game?.state) S.game.state[k] = v; send('game', { do: 'put', k, v }); },
  rt(d) { cur?.link({ g: cur.type, d }); }, again() { send('game', { do: 'again' }); }, now: () => Date.now() + S.skew, fx, h,
  win() { fx.win(); fx.cannons('birthday'); }
};
let link = () => {}; export const setLink = (f) => (link = f);

function head() {
  const g = S.game, seated = g.seats.includes(S.id), free = g.seats.includes(null) || g.seats.length < (MAX[g.type] || 8), others = g.seats.filter((x) => x && x !== S.id).length, eyes = g.watch.length;
  return h('div.ghead', {}, h('b', {}, GAMES[S.game.type][0]), eyes > 0 && h('span.eyes', {}, seated ? `${eyes} watching` : free ? 'You are watching' : 'You are watching. All seats are taken'), !seated && free && h('button.mini.hot', { onclick: () => send('game', { do: 'join' }) }, 'Join in'), h('span.grow'), cur?.mod?.panel && h('button.mini', { onclick: () => cur.mod.panel() }, 'World'), seated && others > 0 && h('button.mini', { onclick: () => send('game', { do: 'watch' }) }, 'Just watch'), seated && h('button.mini', { onclick: () => api.again() }, 'Restart'), h('button.mini', { onclick: toggle }, 'Hide'), h('button.mini', { onclick: () => send('game', { do: 'stop' }) }, 'End'));
}
export async function sync() {
  const g = S.game, type = g && !g.lobby && big(g.type) ? g.type : null, box = $('#gameBox');
  if (cur && cur.type !== type) { cur.mod?.stop?.(); cur = null; box.replaceChildren(); layout(); }
  if (!type) return;
  if (!cur) {
    const mine = (cur = { type, link: (o) => link(o) }), view = h('div.gview'), wait = h('div.gwait', {}, 'Getting the game ready'); mine.view = view; mine.top = h('div'); box.replaceChildren(view, mine.top, wait); layout();
    try { const m = await import(`/games/${type}.js`); if (cur !== mine) return; mine.mod = await m.default(view, api); if (cur !== mine) return mine.mod?.stop?.(); if (!matchMedia('(prefers-reduced-motion:reduce)').matches) view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease' }); wait.classList.add('gone'); setTimeout(() => wait.remove(), 700); mine.mod.resize?.(); }
    catch (e) { console.error(e); wait.textContent = 'This game could not start. It needs a browser with 3D graphics turned on.'; return; }
  }
  cur.top.replaceChildren(head()); cur.mod?.update?.(S.game);
}
