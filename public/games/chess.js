import { T, h, make, table, wood, mat, gloss, mesh, box, cyl, lathe, group, clamp, ease, bump } from './kit.js';
import { Chess } from '/vendor/chess.js';
const Q = 1.05, at = (sq) => [('abcdefgh'.indexOf(sq[0]) - 3.5) * Q, (4.5 - sq[1]) * Q], VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const PROFILE = {
  p: [[0, 0], [.33, 0], [.34, .07], [.27, .13], [.25, .2], [.14, .32], [.11, .55], [.2, .6], [.2, .64], [.1, .67], [.155, .74], [.17, .84], [.13, .95], [0, 1]],
  r: [[0, 0], [.38, 0], [.39, .08], [.31, .15], [.29, .24], [.2, .38], [.18, .85], [.28, .92], [.3, .98], [.3, 1.2], [.21, 1.2], [.21, 1.08], [0, 1.08]],
  b: [[0, 0], [.37, 0], [.38, .08], [.3, .15], [.27, .24], [.15, .42], [.12, .92], [.24, .98], [.24, 1.03], [.12, 1.07], [.19, 1.2], [.2, 1.3], [.13, 1.48], [.05, 1.55], [.07, 1.61], [0, 1.66]],
  q: [[0, 0], [.41, 0], [.42, .09], [.33, .17], [.3, .27], [.17, .5], [.13, 1.15], [.27, 1.22], [.27, 1.27], [.14, 1.32], [.2, 1.5], [.29, 1.72], [.22, 1.68], [.15, 1.72], [.09, 1.8], [.09, 1.86], [0, 1.92]],
  k: [[0, 0], [.42, 0], [.43, .09], [.34, .18], [.31, .28], [.18, .52], [.14, 1.25], [.29, 1.32], [.29, 1.38], [.15, 1.43], [.2, 1.6], [.27, 1.8], [.2, 1.87], [.08, 1.9], [0, 1.9]]
};
const smooth = (p) => { const c = new T.CatmullRomCurve3(p.map(([x, y]) => new T.Vector3(x, y, 0)), false, 'catmullrom', .12); return c.getPoints(p.length * 5).map((v) => [Math.max(0, v.x), v.y]); };
function piece(type, m) {
  const g = new T.Group();
  if (type !== 'n') g.add(lathe(smooth(PROFILE[type]), m, 44));
  else {
    g.add(lathe(smooth([[0, 0], [.38, 0], [.39, .08], [.31, .15], [.28, .25], [.2, .34], [.24, .4], [0, .42]]), m, 44)); const s = new T.Shape(); s.moveTo(-.2, 0); s.bezierCurveTo(-.3, .3, -.24, .62, -.06, .92); s.lineTo(-.02, 1.08); s.lineTo(.06, .96); s.bezierCurveTo(.2, .92, .28, .78, .38, .6); s.bezierCurveTo(.45, .5, .42, .42, .33, .41); s.bezierCurveTo(.25, .41, .2, .48, .1, .47); s.bezierCurveTo(.14, .34, .28, .2, .22, 0); s.closePath();
    const e = mesh(new T.ExtrudeGeometry(s, { depth: .16, bevelEnabled: true, bevelThickness: .09, bevelSize: .06, bevelSegments: 5, curveSegments: 18 }), m); e.position.set(0, .4, -.08); g.add(e); for (const z of [-.175, .175]) g.add(mesh(new T.SphereGeometry(.028, 12, 8), m, .16, 1.17, z)); const mane = mesh(new T.TorusGeometry(.42, .045, 8, 24, 1.25), m, .17, .86, 0); mane.rotation.z = 2.35; g.add(mane);
  }
  if (type === 'k') g.add(box(.07, .3, .07, m, 0, 2.02, 0, .02), box(.22, .07, .07, m, 0, 2.05, 0, .02)); if (type === 'q') for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; g.add(mesh(new T.SphereGeometry(.045, 10, 8), m, Math.cos(a) * .27, 1.73, Math.sin(a) * .27)); }
  if (type === 'b') { const c = box(.02, .22, .3, mat('#0b0908'), .13, 1.36, 0, .005); c.rotation.z = -.6; g.add(c); } if (type === 'r') for (let i = 0; i < 4; i++) { const c = box(.62, .13, .08, m, 0, 1.19, 0, .01); c.scale.x = .97; c.rotation.y = i * Math.PI / 4; c.visible = false; g.add(c); }
  return g;
}
/* a small but honest opponent */
const PST = (t, f, r) => { const c = 3.5 - Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5)); return t === 'p' ? r * r * 1.6 + (f > 1 && f < 6 ? r * 4 : 0) : t === 'n' ? c * 14 : t === 'b' ? c * 8 + (r ? 8 : 0) : t === 'q' ? c * 3 : t === 'r' ? (r === 6 ? 22 : 0) + (f > 2 && f < 5 ? 6 : 0) : -r * 14 + (f < 3 || f > 5 ? 18 : 0); };
function score(g) { let s = 0; const b = g.board(); for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { const p = b[r][f]; if (p) s += (p.color === 'w' ? 1 : -1) * (VAL[p.type] + PST(p.type, f, p.color === 'w' ? 7 - r : r)); } return g.turn() === 'w' ? s : -s; }
export function think(fen, level = 1) {
  const g = new Chess(fen), end = performance.now() + [120, 500, 1500][level], order = (l) => l.sort((a, b) => (b.captured ? VAL[b.captured] * 10 - VAL[b.piece] : 0) + (b.promotion ? 800 : 0) - (a.captured ? VAL[a.captured] * 10 - VAL[a.piece] : 0) - (a.promotion ? 800 : 0)); let out = false;
  const search = (d, a, b, quiet) => { if (performance.now() > end) { out = true; return 0; } let l = g.moves({ verbose: true }); if (!l.length) return g.inCheck() ? -20000 - d : 0; if (d <= 0) { const s = score(g); if (quiet <= 0 || s >= b) return s; a = Math.max(a, s); l = l.filter((m) => m.captured); if (!l.length) return s; } for (const m of order(l)) { g.move(m); const s = -search(d - 1, -b, -a, d <= 0 ? quiet - 1 : quiet); g.undo(); if (out) return 0; if (s >= b) return b; if (s > a) a = s; } return a; };
  let root = order(g.moves({ verbose: true })), best = root[0]; const noise = [140, 24, 0][level];
  for (let d = 0; d < 6 && !out; d++) { let a = -1e9, pick = null; const rated = []; for (const m of root) { g.move(m); const s = -search(d, -1e9, noise ? 1e9 : -a, 2) + (Math.random() - .5) * noise; g.undo(); if (out) break; rated.push([s, m]); if (s > a) { a = s; pick = m; } } if (!out && pick) { best = pick; root = rated.sort((x, y) => y[0] - x[0]).map((x) => x[1]); } if (level === 0 && d === 1) break; }
  return best;
}
export default async function (el, api) {
  const K = make(el, { fov: 36 }), s = K.scene; table(K);
  const W = gloss('#ead7b4', { roughness: .3 }), B = gloss('#2b1a14', { roughness: .28 }), light = wood('#d9b98a', '#c29a66'), dark = wood('#6b3e22', '#482511'), cells = [], dots = [], men = new Map();
  s.add(box(9.6, .34, 9.6, new T.MeshPhysicalMaterial({ map: wood('#4a2a16', '#2c170b'), roughness: .35, clearcoat: .5 }), 0, .17, 0, .1)); const trim = mat('#c9a35c', { metalness: .9, roughness: .3 }); for (const k of [-1, 1]) s.add(box(8.6, .02, .035, trim, 0, .345, k * 4.27, 0), box(.035, .02, 8.6, trim, k * 4.27, .345, 0, 0));
  for (const f of 'abcdefgh') for (let r = 1; r < 9; r++) { const sq = f + r, [x, z] = at(sq), c = mesh(new T.BoxGeometry(Q, .05, Q), new T.MeshPhysicalMaterial({ map: (('abcdefgh'.indexOf(f) + r) % 2 ? dark : light).clone(), roughness: .34, clearcoat: .45, clearcoatRoughness: .2 }), x, .345, z, 2); c.material.map.offset.set(Math.random(), Math.random()); c.material.map.repeat.set(.22, .22); c.userData.sq = sq; cells.push(c); s.add(c); }
  const glow = (c, o) => new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false }), pads = [0, 1, 2, 3].map((i) => { const p = mesh(new T.PlaneGeometry(Q, Q), glow(['#ffd773', '#ffd773', '#8fbcff', '#ff5a4f'][i], .34), 0, .375, 0, 0); p.rotation.x = -Math.PI / 2; p.visible = false; s.add(p); return p; });
  const cam = K.orbit({ at: [0, .3, 0], dist: 14.6, up: .92, min: 9, max: 22, el: .92, low: .3, high: 1.5, only: () => !sel });
  const info = K.hud('.t'), foot = K.hud('.b'); let sel = null, g = new Chess(), n = -1, busy = false, level = 1, over = null, thinking = false;
  const side = () => (api.seat() === 1 ? 'b' : 'w'), idx = () => (g.turn() === 'w' ? 0 : 1), mine = () => !g.isGameOver() && api.seat() === idx();
  const add = (p, sq) => { const m = piece(p.type, p.color === 'w' ? W : B), [x, z] = at(sq); m.position.set(x, .37, z); m.rotation.y = p.type === 'n' ? (p.color === 'w' ? Math.PI / 2 - .5 : -Math.PI / 2 - .5) : 0; m.scale.setScalar(.98); m.userData = { sq, ...p }; m.traverse((o) => (o.userData.man = m)); s.add(m); return m; };
  const setAll = () => { men.forEach((m) => s.remove(m)); men.clear(); for (const row of g.board()) for (const c of row) if (c) men.set(c.square, add(c, c.square)); };
  const show = (p, sq) => { p.visible = !!sq; if (sq) { const [x, z] = at(sq); p.position.x = x; p.position.z = z; } };
  const choose = (sq) => { sel = sq; dots.splice(0).forEach((d) => s.remove(d)); show(pads[2], sq); if (sq) for (const m of g.moves({ square: sq, verbose: true })) { const [x, z] = at(m.to), d = m.captured ? mesh(new T.RingGeometry(.4, .49, 32), glow('#8fbcff', .9), x, .38, z, 0) : mesh(new T.CircleGeometry(.14, 24), glow('#8fbcff', .85), x, .38, z, 0); d.rotation.x = -Math.PI / 2; s.add(d); dots.push(d); } };
  let gone = [0, 0];
  async function play(m) {
    busy = true; choose(null); const man = men.get(m.from), [x, z] = at(m.to), hitSq = m.flags.includes('e') ? m.to[0] + m.from[1] : m.to, dead = m.captured && men.get(hitSq); if (!man) { setAll(); busy = false; return; }
    const from = man.position.clone(), lift = m.piece === 'n' ? 1.5 : m.captured ? .8 : .28; men.delete(m.from);
    if (dead) { men.delete(hitSq); const c = dead.userData.color === 'w' ? 0 : 1, i = gone[c]++, a = dead.position.clone(), to = new T.Vector3((c ? 1 : -1) * (5.5 + (i > 7 ? .85 : 0)), .02, (c ? 1 : -1) * (3.6 - (i % 8) * .92)); K.wait(210).then(() => K.tween(620, (k) => { dead.position.lerpVectors(a, to, k); dead.position.y += Math.sin(k * Math.PI) * 1.6; dead.scale.setScalar(.98 - k * .2); })); }
    if (m.san.startsWith('O-O')) { const r = m.to[1], q = m.san.startsWith('O-O-O'), a = (q ? 'a' : 'h') + r, b = (q ? 'd' : 'f') + r, rk = men.get(a), [rx] = at(b), x0 = rk.position.x; men.delete(a); men.set(b, rk); K.tween(520, (k) => { rk.position.x = x0 + (rx - x0) * k; rk.position.y = .37 + Math.sin(k * Math.PI) * .9; }); }
    await K.tween(440, (k) => { man.position.set(from.x + (x - from.x) * k, .37 + Math.sin(k * Math.PI) * lift, from.z + (z - from.z) * k); }); api.fx.hit(.5, 1500);
    if (m.promotion) { s.remove(man); men.set(m.to, add({ type: m.promotion, color: m.color }, m.to)); } else men.set(m.to, man); show(pads[0], m.from); show(pads[1], m.to); busy = false; follow();
  }
  const go = (m) => { const st = api.state || { m: [] }; g.move(m); const hst = g.history({ verbose: true }), mv = hst.at(-1); st.m = [...st.m, mv.from + mv.to + (mv.promotion || '')]; n = st.m.length; api.set({ ...st }); play(mv); };
  function follow() { // catch up with whatever the room says
    if (busy || K.dead) return; const st = api.state; if (!st) { if (api.host) api.set({ m: [] }); return; }
    level = st.level ?? 1; if (st.m.length < n || n < 0 || st.m.length > n + 1) { g = new Chess(); for (const m of st.m) g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); n = st.m.length; gone = [0, 0]; choose(null); setAll(); pads.forEach((p) => (p.visible = false)); over = null; cam.a = side() === 'b' ? Math.PI : 0; }
    else if (st.m.length === n + 1) { const m = st.m[n++]; g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); play(g.history({ verbose: true }).at(-1)); return; }
    const chk = g.inCheck() && [...men.entries()].find(([, m]) => m.userData.type === 'k' && m.userData.color === g.turn()); show(pads[3], chk?.[0]);
    status(); if (!g.isGameOver() && api.host && api.bot(idx()) && !thinking) { thinking = true; setTimeout(() => { thinking = false; if (K.dead || busy || !api.bot(idx()) || g.isGameOver()) return follow(); go(think(g.fen(), level)); }, 500); }
  }
  function status() {
    const end = g.isGameOver(), w = end && g.isCheckmate() ? (g.turn() === 'w' ? 1 : 0) : -1;
    info.replaceChildren(...[0, 1].map((i) => h('div.tag2' + (!end && idx() === i ? '.on' : ''), {}, `${api.name(i)}, ${i ? 'black' : 'white'}`)));
    foot.replaceChildren(h('div.tip', {}, end ? (w >= 0 ? `Checkmate. ${api.name(w)} ${api.seats[w] === api.me ? 'win' : 'wins'}.` : 'A draw.') : mine() ? (g.inCheck() ? 'You are in check.' : 'Your move') : `${api.name(idx())} ${api.bot(idx()) ? 'is thinking' : 'to move'}`), (api.bot(0) || api.bot(1)) && !end && api.host ? h('div.gseg', {}, ['Easy', 'Medium', 'Hard'].map((t, i) => h('button', { 'aria-pressed': String(i === level), onclick: () => { level = i; api.put('level', i); status(); } }, t))) : '', end ? h('button.gbtn', { onclick: () => api.again() }, 'Play again') : '');
    if (end && !over) { over = true; if (api.seats[w] === api.me) api.win(); }
  }
  function promote(m) { const d = h('div.big', {}, h('h2', {}, 'Choose a piece'), h('div.gseg', {}, [['q', 'Queen'], ['r', 'Rook'], ['b', 'Bishop'], ['n', 'Knight']].map(([k, t]) => h('button', { onclick: () => { d.remove(); go({ ...m, promotion: k }); } }, t)))); el.append(d); }
  let down = null; K.on(K.r.domElement, 'pointerdown', (e) => (down = [e.clientX, e.clientY]));
  K.on(K.r.domElement, 'pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6 || busy || !mine() || e.button) return; const x = K.hit(e, [...cells, ...men.values()]); if (!x) return choose(null); const sq = x.object.userData.sq || [...men].find(([, m]) => m === x.object.userData.man)?.[0], p = g.get(sq);
    if (p && p.color === g.turn()) return choose(sel === sq ? null : sq); if (!sel) return; const l = g.moves({ square: sel, verbose: true }).filter((m) => m.to === sq); if (!l.length) return choose(null); const m = { from: sel, to: sq }; choose(null); l[0].promotion ? promote(m) : go(m);
  });
  K.loop((dt, t) => dots.forEach((d) => (d.material.opacity = .7 + Math.sin(t * 4) * .15)));
  setAll(); K.start(); K.test = { cells, at, get g() { return g; }, go };
  return { update: follow, resize: K.resize, stop: K.stop, pause: K.pause };
}
