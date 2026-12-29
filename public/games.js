import { S, h, icon, send, nameOf } from './app.js';
import { GAMES, big, toggle } from './play.js';

export const gameNames = { four: 'Four in a row', draw: 'Draw and guess', tap: 'Fastest tap', truth: 'Truth or dare' };
const ABOUT = { four: 'Two play, everyone watches', draw: 'One draws, the rest guess', tap: 'Wait for green, then tap', truth: 'Spin and see who gets it' };
const act = (o) => send('game', o);
const others = () => S.people.size;
const endBtn = () => h('button.go.soft', { onclick: () => act({ do: 'stop' }) }, 'All games');
const scores = (g, on) => h('div.score', {}, [S.id, ...S.people.keys()].map((id) => h('span.chip' + (on === id ? '.on' : ''), {}, `${nameOf(id)}  ${g.scores[id] || 0}`)));

let last = -1, goAt = 0, ctx = null, clockJob = 0;
const pen = { c: '#111111', w: 7 };

const VIEW = {
  four(g) {
    const me = g.seats.indexOf(S.id), free = g.seats.includes(null) || g.seats.length < 2, who = (i) => (g.seats[i] ? nameOf(g.seats[i]) : 'Empty seat'), mine = me === g.turn && !g.win && !g.draw && !free;
    const line = g.win ? (g.seats[g.turn] === S.id ? 'You win!' : `${who(g.turn)} wins!`) : g.draw ? 'A draw' : free ? 'Waiting for a second player' : mine ? 'Your turn' : `${who(g.turn)}'s turn`;
    const fell = g.last !== last ? g.last : -1; last = g.last;
    return [h('div.score', {}, [0, 1].map((i) => h('span.chip' + (g.turn === i && !g.win ? '.on' : ''), {}, h('i.disc', { style: `background:${i ? '#ff6b6b' : '#ffcf4a'}` }), `${who(i)}  ${g.wins[i]}`))), h('b', { style: 'font-size:22px;letter-spacing:-.02em', 'aria-live': 'polite' }, line),
      h('div.four', {}, Array.from({ length: 7 }, (_, c) => h('button', { disabled: !mine, 'aria-label': 'Drop in column ' + (c + 1), onclick: () => act({ do: 'drop', col: c }) }, Array.from({ length: 6 }, (_, r) => { const k = r * 7 + c, v = g.board[k]; return h('i' + (v ? '.p' + v : '') + (k === fell ? '.new' : '') + (g.win?.includes(k) ? '.win' : '')); })))),
      h('div.row', { style: 'justify-content:center' }, free && me < 0 && h('button.go', { onclick: () => act({ do: 'join' }) }, 'Take the seat'), (g.win || g.draw) && h('button.go', { onclick: () => act({ do: 'again' }) }, 'Play again'), endBtn())];
  },

  draw(g) {
    if (g.over) { const top = Object.entries(g.scores).sort((a, b) => b[1] - a[1])[0]; return [h('div.empty', {}, h('h3', {}, top ? `${nameOf(top[0])} ${top[0] === S.id ? 'win' : 'wins'} with ${top[1]} points` : 'No points this time'), scores(g), h('div.row', {}, h('button.go', { onclick: () => act({ do: 'again' }) }, 'Play again'), endBtn()))]; }
    const mine = g.drawer === S.id, got = g.right.includes(S.id), c = h('canvas', { width: 1000, height: 625, 'aria-label': 'Drawing' }); ctx = c.getContext('2d'); ctx.lineCap = ctx.lineJoin = 'round'; g.strokes.forEach(stroke);
    if (mine && !g.reveal) {
      let pts = null, sent = 0; const at = (e) => { const b = c.getBoundingClientRect(); return [Math.round(((e.clientX - b.left) / b.width) * 1000), Math.round(((e.clientY - b.top) / b.height) * 625)]; };
      const push = () => { if (!pts || pts.length < 2) return; const s = { ...pen, p: pts }; act({ do: 'stroke', s }); g.strokes.push(s); pts = pts.slice(-2); sent = Date.now(); };
      c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); pts = at(e); stroke({ ...pen, p: pts }); push(); }; c.onpointermove = (e) => { if (!pts) return; const q = at(e); stroke({ ...pen, p: [...pts.slice(-2), ...q] }); pts.push(...q); if (Date.now() - sent > 60) push(); }; c.onpointerup = c.onpointercancel = () => { push(); pts = null; };
    }
    const left = h('span.chip'); const tickDown = () => (left.textContent = Math.max(0, Math.ceil((g.ends - Date.now() - S.skew) / 1000)) + ' s'); clearInterval(clockJob); clockJob = setInterval(tickDown, 250); tickDown();
    const i = h('input', { placeholder: 'Your guess', 'aria-label': 'Your guess', maxLength: 40, autocomplete: 'off' });
    return [h('div.row', {}, h('b.grow', {}, mine ? 'You are drawing' : `${nameOf(g.drawer)} is drawing`), left), h('div.word', {}, g.reveal ? g.reveal : mine ? g.word : g.hint), h('div.pad' + (mine ? '.mine' : ''), {}, c),
      mine ? h('div.pens', {}, ['#111111', '#d6333f', '#1f63d6', '#1f9d5b', '#f0a818', '#8a4fd3', '#ffffff'].map((k) => h('button.pen', { style: 'background-color:' + k, 'aria-label': k === '#ffffff' ? 'Eraser' : 'Colour ' + k, title: k === '#ffffff' ? 'Eraser' : '', 'aria-pressed': String(pen.c === k), onclick: (e) => { pen.c = k; pen.w = k === '#ffffff' ? 34 : 7; e.currentTarget.parentNode.querySelectorAll('.pen').forEach((b) => b.setAttribute('aria-pressed', b === e.currentTarget)); } })), h('button.go.soft', { onclick: () => act({ do: 'clear' }) }, 'Clear'), h('button.go.soft', { onclick: () => act({ do: 'skip' }) }, 'Skip'))
        : got || g.reveal ? null : h('form.say', { onsubmit: (e) => { e.preventDefault(); act({ do: 'guess', text: i.value }); i.value = ''; } }, i, h('button.go', { 'aria-label': 'Guess' }, icon('send'))),
      h('div.score', {}, g.guesses.map((x) => h('span.chip' + (x.ok ? '.on' : ''), {}, x.ok ? `${nameOf(x.id)} got it!` : `${nameOf(x.id)}: ${x.text}`))), scores(g, g.drawer), h('div.row', { style: 'justify-content:center' }, endBtn())];
  },

  tap(g) {
    if (g.over) { const top = Object.entries(g.scores).sort((a, b) => b[1] - a[1])[0]; return [h('div.empty', {}, h('h3', {}, top ? `${nameOf(top[0])} ${top[0] === S.id ? 'are' : 'is'} the fastest` : 'Nobody was ready'), scores(g), h('div.row', {}, h('button.go', { onclick: () => act({ do: 'again' }) }, 'Play again'), endBtn()))]; }
    const t = g.times[S.id]; if (g.phase === 'go' && !goAt) goAt = performance.now(); if (g.phase !== 'go') goAt = 0;
    const [big, small, cls] = g.phase === 'done' ? [g.best ? `${nameOf(g.best)}: ${g.times[g.best]} ms` : 'Too early, everyone!', 'Next round in a moment', ''] : t === -1 ? ['Too early', 'Wait for the next round', '.bad'] : t ? [`${t} ms`, 'Waiting for the others', ''] : g.phase === 'go' ? ['Tap!', '', '.go1'] : ['Wait for green', 'Tap as soon as it turns', ''];
    return [h('div.row', {}, h('b.grow', {}, `Round ${g.round} of 5`)), h('button.tapper' + cls, { onpointerdown: () => act({ do: 'tap', ms: goAt ? performance.now() - goAt : 0 }), onkeydown: (e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && act({ do: 'tap', ms: goAt ? performance.now() - goAt : 0 }) }, big, h('small', {}, small)), scores(g, g.best), h('div.row', { style: 'justify-content:center' }, endBtn())];
  },

  truth(g) {
    const me = g.who === S.id;
    return [h('div.truth', {}, !g.who ? [h('h3', {}, 'Who goes first?')] : g.text ? [h('span.chip.on', {}, `${nameOf(g.who)}: ${g.kind}`), h('h3', {}, g.text)] : [h('h3', {}, me ? 'It is you!' : `${nameOf(g.who)}, your turn`), me ? h('div.row', {}, h('button.go', { onclick: () => act({ do: 'pick', kind: 'truth' }) }, 'Truth'), h('button.go', { onclick: () => act({ do: 'pick', kind: 'dare' }) }, 'Dare')) : h('p.muted', {}, 'Choosing truth or dare')]), h('div.row', { style: 'justify-content:center' }, h('button.go' + (g.who && !g.text ? '.soft' : ''), { onclick: () => act({ do: 'spin' }) }, g.who ? 'Next person' : 'Spin'), endBtn())];
  }
};

export function stroke(s) {
  if (!ctx) return; const p = s.p; ctx.strokeStyle = ctx.fillStyle = s.c; ctx.lineWidth = s.w; ctx.beginPath();
  if (p.length === 2) { ctx.arc(p[0], p[1], s.w / 2, 0, 7); ctx.fill(); return; }
  ctx.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]); ctx.stroke();
}
export function renderGame() {
  clearInterval(clockJob); ctx = null;
  if (S.game?.lobby) return [h('div.empty', {}, h('h3', {}, 'Who wants to play?'), h('p', {}, 'Everyone is choosing.'))];
  if (S.game && big(S.game.type)) return [h('div.empty', {}, h('h3', {}, GAMES[S.game.type][0]), h('div.row', {}, h('button.go', { onclick: toggle }, 'Show or hide the game'), endBtn()))];
  if (S.game) return VIEW[S.game.type](S.game);
  last = -1;
  const old = S.room.last, n = old && (GAMES[old.type]?.[0] || gameNames[old.type]);
  return [h('p.muted', {}, others() ? 'Pick one. Everyone chooses to play or watch.' : 'You are alone, so the computer plays with you. When others are here, you play each other.'), n && h('button.resume', { style: `background-image:linear-gradient(90deg,rgba(8,10,16,.82),rgba(8,10,16,.25)),url(/img/g-${old.type}.jpg)`, onclick: () => act({ do: 'start', type: old.type, resume: true }) }, h('b', {}, 'Carry on with ' + n), h('small', {}, 'From where you stopped')), h('div.pick.covers', {}, Object.entries(GAMES).map(([k, [n, s]]) => h('button.fest', { style: `background-image:linear-gradient(180deg,transparent 30%,rgba(0,0,0,.72)),url(/img/g-${k}.jpg)`, onclick: () => act({ do: 'start', type: k }) }, h('b', {}, n), h('small', {}, s)))), h('b', {}, 'Quick ones'), h('div.pick', {}, Object.keys(gameNames).map((k) => h('button', { onclick: () => act({ do: 'start', type: k }) }, h('b', {}, gameNames[k]), h('small', {}, ABOUT[k]))))];
}
renderGame.stop = () => { clearInterval(clockJob); ctx = null; };
