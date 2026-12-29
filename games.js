// Game rules live on the server, so everyone always sees the same game.
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const WORDS = ('chai,samosa,cricket,auto rickshaw,umbrella,taj mahal,elephant,mobile,pizza,guitar,train,rain,mountain,birthday cake,' +
  'camera,helmet,mango,kite,diya,laptop,bicycle,ice cream,moon,beach,sunglasses,dosa,peacock,temple,football,rocket,cat,rainbow,' +
  'headphones,ladder,snowman,clock,fish,castle,balloon,spider,banana,key,book,glasses,lion,bridge,candle,tree house,popcorn,' +
  'traffic light,jalebi,cycle,tiger,wedding,doctor,pillow,toothbrush,island,robot,panda').split(',');

const TRUTHS = ['What was your first impression of the person on your left?', 'Which song do you secretly play on repeat?', 'What is the last thing you searched for?',
  'What small thing makes your whole day better?', 'Which photo of yourself do you like the least, and why?', 'What is a habit you have never told anyone here about?',
  'Who in this room would survive longest without a phone?', 'What is the silliest thing you have cried about?', 'What is one thing you want to do together this year?',
  'What is the best gift you ever received?', 'When did you last laugh until it hurt?', 'What did you want to be when you were ten?', 'What do you miss most when we do not talk?', 'What is your most useless talent?'];
const DARES = ['Sing one line of any song, full voice.', 'Do your best impression of someone in this room.', 'Speak only in rhymes until your next turn.', 'Show the oldest photo on your phone.',
  'Dance for ten seconds with no music.', 'Give everyone here one honest compliment.', 'Talk like a news reader for one minute.', 'Balance a book on your head for twenty seconds.',
  'Tell a joke. If nobody laughs, tell another one.', 'Draw a face on your hand and introduce it.', 'Say the alphabet backwards from M.', 'Do ten squats while telling us about your day.', 'Act out a film scene. We guess the film.', 'Close your eyes and describe what everyone is wearing.'];

const LINES = (() => {
  const out = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const l = [0, 1, 2, 3].map((k) => [r + dr * k, c + dc * k]);
    if (l.every(([y, x]) => y >= 0 && y < 6 && x >= 0 && x < 7)) out.push(l.map(([y, x]) => y * 7 + x));
  }
  return out;
})();

const TYPES = {
  four: {
    start(g, ids, by) { g.seats = [by, ids.find((i) => i !== by) || null]; g.first = g.first ? 0 : 1; this.fresh(g); g.wins = [0, 0]; },
    fresh(g) { g.board = Array(42).fill(0); g.first = 1 - g.first; g.turn = g.first; g.win = null; g.draw = false; g.last = -1; },
    act(g, id, m) {
      if (m.do === 'sit' && !g.seats.includes(id)) { const i = g.seats.indexOf(null); if (i >= 0) g.seats[i] = id; return; }
      if (m.do === 'again' && (g.win || g.draw)) return this.fresh(g);
      const c = m.col;
      if (m.do !== 'drop' || g.win || g.draw || g.seats[g.turn] !== id || !Number.isInteger(c) || c < 0 || c > 6) return;
      for (let r = 5; r >= 0; r--) if (!g.board[r * 7 + c]) {
        const p = g.turn + 1; g.board[r * 7 + c] = p; g.last = r * 7 + c;
        const l = LINES.find((x) => x.every((i) => g.board[i] === p));
        if (l) { g.win = l; g.wins[g.turn]++; g.cheer = Date.now(); } else if (g.board.every(Boolean)) g.draw = true; else g.turn = 1 - g.turn;
        return;
      }
    },
    left(g, id) { const i = g.seats.indexOf(id); if (i >= 0) g.seats[i] = null; }
  },

  draw: {
    start(g, ids) { g.order = [...ids]; g.n = -1; g.scores = {}; g.rounds = Math.max(ids.length * 2, 4); this.next(g, ids); },
    next(g, ids) {
      g.n++; g.strokes = []; g.right = []; g.guesses = [];
      const list = g.order.filter((i) => ids.includes(i)); for (const i of ids) if (!list.includes(i)) list.push(i);
      g.order = list;
      if (g.n >= g.rounds || !list.length) { g.over = true; g.ends = 0; g.drawer = null; g.cheer = Date.now(); return; }
      g.drawer = list[g.n % list.length]; g.reveal = null; g.ends = Date.now() + 80000;
      g.word = pick(WORDS.filter((w) => w !== g.word)); g.hint = g.word.replace(/[a-z]/g, '_');
    },
    close(g) { g.reveal = g.word; g.ends = Date.now() + 5000; },
    act(g, id, m, ids) {
      if (m.do === 'again' && g.over) { g.over = false; return this.start(g, ids); }
      if (g.over || g.reveal) return;
      if (m.do === 'skip' && id === g.drawer) return this.close(g);
      if (m.do === 'clear' && id === g.drawer) { g.strokes = []; return; }
      if (m.do === 'guess' && id !== g.drawer && !g.right.includes(id) && typeof m.text === 'string') {
        const t = m.text.trim().toLowerCase().slice(0, 40); if (!t) return;
        if (t === g.word) {
          g.right.push(id); g.scores[id] = (g.scores[id] || 0) + Math.max(2, 11 - g.right.length * 2); g.scores[g.drawer] = (g.scores[g.drawer] || 0) + 3;
          g.guesses.push({ id, ok: true });
          if (ids.filter((i) => i !== g.drawer).every((i) => g.right.includes(i))) this.close(g);
        } else g.guesses.push({ id, text: t });
        g.guesses = g.guesses.slice(-8);
      }
    },
    tick(g, ids) { if (!g.over && g.ends && Date.now() > g.ends) { if (g.reveal) this.next(g, ids); else this.close(g); return true; } },
    left(g, id) { if (g.drawer === id && !g.reveal && !g.over) this.close(g); },
    view(g, id) { const { word, ...v } = g; return id === g.drawer ? { ...v, word } : v; }
  },

  tap: {
    start(g) { g.round = 0; g.scores = {}; g.over = false; this.arm(g); },
    arm(g) { g.round++; g.phase = 'wait'; g.times = {}; g.at = Date.now() + 2200 + Math.random() * 3200; },
    act(g, id, m, ids) {
      if (m.do === 'again' && g.over) return this.start(g);
      if (m.do !== 'tap' || id in g.times || g.over || g.phase === 'done') return;
      if (g.phase === 'wait') g.times[id] = -1;
      else if (g.phase === 'go') g.times[id] = Math.max(60, Math.min(5000, Math.round(+m.ms) || 5000));
      if (ids.every((i) => i in g.times)) this.done(g);
    },
    done(g) {
      g.phase = 'done'; g.at = Date.now() + 3200; g.best = null;
      const ok = Object.entries(g.times).filter(([, t]) => t > 0).sort((a, b) => a[1] - b[1]);
      if (ok[0]) { g.best = ok[0][0]; g.scores[g.best] = (g.scores[g.best] || 0) + 1; }
    },
    tick(g) {
      if (g.over || Date.now() < g.at) return;
      if (g.phase === 'wait') { g.phase = 'go'; g.at = Date.now() + 5000; } else if (g.phase === 'go') this.done(g);
      else if (g.round >= 5) { g.over = true; g.cheer = Date.now(); } else this.arm(g);
      return true;
    }
  },

  truth: {
    start(g) { g.who = null; g.turn = 0; g.kind = null; g.text = null; g.used = []; },
    act(g, id, m, ids) {
      if (m.do === 'spin') { const o = ids.filter((i) => i !== g.who); g.who = pick(o.length ? o : ids); g.turn++; g.kind = g.text = null; }
      if (m.do === 'pick' && g.who === id && ['truth', 'dare'].includes(m.kind)) {
        const all = m.kind === 'truth' ? TRUTHS : DARES; let left = all.filter((x) => !g.used.includes(x));
        if (!left.length) { g.used = g.used.filter((x) => !all.includes(x)); left = all; }
        g.kind = m.kind; g.text = pick(left); g.used.push(g.text);
      }
    },
    left(g, id) { if (g.who === id) g.who = g.kind = g.text = null; },
    view(g) { const { used, ...v } = g; return v; }
  }
};

// Bigger games run in the browsers. The server keeps the shared state, the seats and who hosts the computer players.
const SEATS = { lastlight: 8, chess: 2, carrom: 2, tennis: 2, badminton: 2, court: 2, ludo: 4, race: 8, trail: 8, detective: 8 };
const shared = (n) => ({
  start(g, ids, by) { g.seats = [by, ...ids.filter((i) => i !== by)].slice(0, n); g.host = by; g.state = null; g.rev = 0; },
  act(g, id, m) {
    if (m.do === 'sit') { if (g.seats.includes(id)) return; const i = g.seats.indexOf(null); if (i >= 0) g.seats[i] = id; else if (g.seats.length < n) g.seats.push(id); return; }
    if (m.do === 'put' && g.state && typeof m.k === 'string' && /^[a-z][\w:-]{0,40}$/i.test(m.k) && m.k !== '__proto__' && m.k !== 'constructor') { g.state[m.k] = m.v; g.rev++; }
    if (m.do === 'set' && m.state && typeof m.state === 'object' && (g.seats.includes(id) || g.host === id)) { g.state = m.state; g.rev++; }
    if (m.do === 'again') { g.state = null; g.rev++; if (n === 2 && g.seats.length === 2) g.seats.reverse(); }
  },
  left(g, id, ids) { const i = g.seats.indexOf(id); if (i >= 0) g.seats[i] = null; while (g.seats.length > 1 && g.seats.at(-1) === null) g.seats.pop(); if (g.host === id && ids?.length) g.host = ids[0]; }
});
for (const [k, n] of Object.entries(SEATS)) TYPES[k] = shared(n);

// How many can play at once; everybody else watches.
const room = (t) => SEATS[t] || (t === 'four' ? 2 : 8);
// Games worth picking up again another day, and how to bring their saved state back to life.
const KEEP = new Set(['chess', 'carrom', 'ludo', 'lastlight', 'trail', 'detective', 'court', 'tennis', 'badminton']);
function wake(type, last) {
  const s = JSON.parse(JSON.stringify(last.state)); if (type === 'tennis' || type === 'badminton') return { ...s, dead: false, next: Date.now() + 2500 }; if (type !== 'lastlight') return s;
  if (s.start) s.start += Date.now() - last.at; if (s.won) return null; s.drv = s.pas = null; for (const k in s) if (/^c\d+$/.test(k) && !/^b\d$/.test(s[k])) s[k] = null; return s;
}
function launch(type, players, ids, last) {
  const g = { type, watch: ids.filter((i) => !players.slice(0, room(type)).includes(i)) }; TYPES[type].start(g, players, players[0]); if (last && SEATS[type]) g.state = wake(type, last); return g;
}
// Someone suggests a game, each person says play or watch, and it starts when all have answered.
function settle(g, ids, now) {
  const asked = ids.filter((i) => !g.ask[i]); if (asked.length && !now) return g; const players = Object.keys(g.ask).filter((i) => g.ask[i] === 'play' && ids.includes(i)); if (!players.length) return null;
  if (g.last?.names) { const out = [], rest = []; for (const p of players) { const i = g.last.names.indexOf(g.names[p]); if (i >= 0 && !out[i]) out[i] = p; else rest.push(p); } for (let i = 0; rest.length; i++) if (!out[i]) out[i] = rest.shift(); players.splice(0, players.length, ...out.filter(Boolean)); } return launch(g.type, players, ids, g.last);
}
const playing = (g, ids) => (g.watch ? ids.filter((i) => !g.watch.includes(i)) : ids);

const api = {
  has: (t) => Object.hasOwn(TYPES, t), keeps: (g) => !!g && !g.lobby && KEEP.has(g.type) && !!g.state && g.state.win === undefined && !g.state.over && !g.state.done && !g.state.won,
  start(type, ids, by, names = {}, last = null) { if (last && (last.type !== type || !last.state)) last = null; return ids.length < 2 ? launch(type, [by], ids, last) : { type, lobby: true, by, max: room(type), ask: { [by]: 'play' }, names, last }; },
  // gives back the game as it is after this: the same one, a new one, or null when it is over before it began
  act(g, id, m, ids) {
    if (g.lobby) { if (m.do === 'answer' && ['play', 'watch'].includes(m.v)) { delete g.ask[id]; g.ask[id] = m.v; return settle(g, ids); } if (m.do === 'begin' && g.ask[id] === 'play') return settle(g, ids, true); return g; }
    const seats = SEATS[g.type] || g.type === 'four';
    if (m.do === 'join' || m.do === 'sit') { if (seats) { if (g.seats.includes(id)) return g; const i = g.seats.indexOf(null); if (i >= 0) g.seats[i] = id; else if (g.seats.length < room(g.type)) g.seats.push(id); else return g; } g.watch = g.watch.filter((x) => x !== id); return g; }
    if (m.do === 'watch') { if (g.watch.includes(id) || playing(g, ids).length < 2) return g; TYPES[g.type].left?.(g, id, playing(g, ids).filter((x) => x !== id)); g.watch.push(id); return g; }
    if (!g.watch.includes(id)) TYPES[g.type].act(g, id, m, playing(g, ids)); return g;
  },
  // someone who dropped out for a moment gets the same seat back
  came(g, id, name) { if (!g || g.lobby) return; const x = g.gone?.[name]; if (x && Date.now() - x.at < 90e3 && (x.i < 0 || (g.seats && !g.seats[x.i]))) { if (x.i >= 0) g.seats[x.i] = id; delete g.gone[name]; return; } if (!g.watch.includes(id)) g.watch.push(id); },
  tick(g, ids) { return !g.lobby && !!TYPES[g.type].tick?.(g, playing(g, ids)); },
  left(g, id, ids, name, twin) {
    // back already on a new connection before the old one was noticed gone
    if (!g.lobby && twin && g.watch.includes(twin) && !g.watch.includes(id)) { if (g.seats) { const i = g.seats.indexOf(id); if (i >= 0) g.seats[i] = twin; } if (g.host === id) g.host = twin; g.watch = g.watch.filter((x) => x !== twin); return g; }
    if (!g.lobby && !g.watch.includes(id) && name) (g.gone ||= {})[name] = { i: g.seats ? g.seats.indexOf(id) : -1, at: Date.now() };
    if (g.lobby) { delete g.ask[id]; if (g.by === id) g.by = ids[0]; return ids.length ? settle(g, ids) : null; } const was = g.watch.includes(id); g.watch = g.watch.filter((x) => x !== id); if (was) return g;
    const rest = playing(g, ids); TYPES[g.type].left?.(g, id, rest); return ids.length && !rest.length ? null : g;
  },
  view(g, id) { if (!g) return g; if (g.lobby) { const { last, ...v } = g; return { ...v, again: !!last }; } const { gone, ...v } = TYPES[g.type].view?.(g, id) || g; return { ...v, watch: g.watch }; }
};
module.exports = api;
