// Confetti, sparkles, hearts and party sounds. Nothing here strobes.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const PAL = { birthday: ['#ffd36b', '#ff7d8e', '#ffffff', '#ffa45c', '#c98bff'], appreciation: ['#f6dc9a', '#ffffff', '#d9a94e', '#a9e2c8'], anniversary: ['#ff8fa3', '#ffd3cb', '#ffffff', '#e4506c'], dance: ['#38d6e0', '#ff63b5', '#8b7bff', '#ffffff'] };
let cv, cx, parts = [], rain = null, last = 0, raf = 0;

function size() { const d = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * d; cv.height = innerHeight * d; cx.setTransform(d, 0, 0, d, 0, 0); }
export function init(canvas) { cv = canvas; cx = cv.getContext('2d'); size(); addEventListener('resize', size); }

const R = (a, b) => a + Math.random() * (b - a), one = (a) => a[Math.floor(Math.random() * a.length)];
const SHAPE = {
  confetti(p) { cx.scale(1, Math.cos(p.flip)); cx.fillRect(-p.s / 2, -p.s * .32, p.s, p.s * .64); },
  dot(p) { cx.beginPath(); cx.arc(0, 0, p.s * .36, 0, 7); cx.fill(); },
  heart(p) { const s = p.s; cx.beginPath(); cx.moveTo(0, s * .45); cx.bezierCurveTo(-s * .95, -s * .15, -s * .45, -s * .8, 0, -s * .3); cx.bezierCurveTo(s * .45, -s * .8, s * .95, -s * .15, 0, s * .45); cx.fill(); },
  star(p) { cx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? p.s * .28 : p.s * .62, a = i * Math.PI / 5 - Math.PI / 2; cx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } cx.closePath(); cx.fill(); },
  lips(p) {
    const s = p.s; cx.scale(1, 1 + .1 * Math.sin(p.age * 14)); cx.beginPath(); cx.moveTo(-s, 0); cx.bezierCurveTo(-s * .6, -s * .3, -s * .35, -s * .62, -s * .16, -s * .52); cx.quadraticCurveTo(0, -s * .42, s * .16, -s * .52); cx.bezierCurveTo(s * .35, -s * .62, s * .6, -s * .3, s, 0); cx.bezierCurveTo(s * .55, s * .52, s * .25, s * .62, 0, s * .62); cx.bezierCurveTo(-s * .25, s * .62, -s * .55, s * .52, -s, 0); cx.fill();
    cx.fillStyle = 'rgba(70,0,18,.75)'; cx.beginPath(); cx.moveTo(-s * .82, 0); cx.quadraticCurveTo(-s * .3, -s * .14, 0, -s * .03); cx.quadraticCurveTo(s * .3, -s * .14, s * .82, 0); cx.quadraticCurveTo(0, s * .2, -s * .82, 0); cx.fill();
    cx.fillStyle = 'rgba(255,255,255,.4)'; cx.beginPath(); cx.ellipse(-s * .22, s * .33, s * .26, s * .06, -.1, 0, 7); cx.fill();
  },
  petal(p) { cx.scale(1, .35 + .65 * Math.abs(Math.cos(p.flip * .6))); cx.beginPath(); cx.moveTo(0, -p.s * .6); cx.bezierCurveTo(p.s * .6, -p.s * .5, p.s * .5, p.s * .4, 0, p.s * .6); cx.bezierCurveTo(-p.s * .5, p.s * .4, -p.s * .6, -p.s * .5, 0, -p.s * .6); cx.fill(); },
  bloom(p) { for (let i = 0; i < 5; i++) { const a = i * 1.2566; cx.beginPath(); cx.ellipse(Math.cos(a) * p.s * .42, Math.sin(a) * p.s * .42, p.s * .4, p.s * .27, a, 0, 7); cx.fill(); } cx.fillStyle = '#ffd45e'; cx.beginPath(); cx.arc(0, 0, p.s * .24, 0, 7); cx.fill(); },
  spark(p) { const s = p.s * (.55 + .45 * Math.sin(p.flip * 1.3)); cx.beginPath(); for (let i = 0; i < 8; i++) { const r = i % 2 ? s * .13 : s, a = i * Math.PI / 4; cx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } cx.closePath(); cx.fill(); }
};
function add(o) { if (parts.length < 900) parts.push({ rot: R(0, 6), vr: R(-3, 3), flip: R(0, 6), vf: R(3, 9), g: 420, drag: .985, life: 6, age: 0, ...o }); if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }

function frame(t) {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  cx.clearRect(0, 0, innerWidth, innerHeight);
  if (rain && t < rain.end) {
    const left = (rain.end - t) / rain.len; rain.due += dt * rain.rate * (.25 + .75 * left);
    while (rain.due > 1) { rain.due--; const k = one(rain.kinds); add({ kind: k, c: one(rain.pal), x: R(-20, innerWidth + 20), y: -24, vx: R(-22, 22), vy: R(50, 130), g: k === 'spark' ? 6 : 28, drag: 1, s: k === 'spark' ? R(5, 13) : R(8, 15), life: 14, sway: R(12, 40) }); }
  }
  parts = parts.filter((p) => (p.age += dt) < p.life && p.y < innerHeight + 60);
  for (const p of parts) {
    p.vy += p.g * dt; p.vx *= p.drag; p.vy *= p.drag; p.x += (p.vx + (p.sway ? Math.sin(p.age * 1.6 + p.rot) * p.sway : 0)) * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.flip += p.vf * dt;
    cx.save(); cx.translate(p.x, p.y); if (p.kind !== 'heart') cx.rotate(p.rot); cx.globalAlpha = Math.min(1, (p.life - p.age) * 1.4); cx.fillStyle = p.c; SHAPE[p.kind](p); cx.restore();
  }
  raf = parts.length || (rain && t < rain.end) ? requestAnimationFrame(frame) : 0;
  if (!raf) { cx.clearRect(0, 0, innerWidth, innerHeight); rain = null; }
}

export function burst(x, y, kinds, colors, n = 70, power = 620) {
  if (calm.matches) n = 0;
  for (let i = 0; i < n; i++) { const a = R(0, 6.283), v = R(.2, 1) * power; add({ kind: one(kinds), c: one(colors), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * .45, s: R(8, 17), life: R(2.2, 4) }); }
}
export function cannons(type) {
  const c = PAL[type] || PAL.birthday, k = type === 'anniversary' ? ['heart', 'spark', 'dot'] : type === 'appreciation' ? ['star', 'spark', 'confetti'] : ['confetti', 'confetti', 'dot', 'spark'];
  burst(innerWidth * .14, innerHeight * .82, k, c, 90, 900); burst(innerWidth * .86, innerHeight * .82, k, c, 90, 900);
}
export function pour(type, seconds = 40) {
  if (calm.matches) return;
  rain = { end: performance.now() + seconds * 1000, len: seconds * 1000, due: 0, rate: 34, pal: PAL[type], kinds: { birthday: ['spark', 'spark', 'confetti', 'confetti', 'dot'], appreciation: ['spark', 'spark', 'star'], anniversary: ['heart', 'spark'], dance: ['spark', 'dot'] }[type] };
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
}
export function stop() { rain = null; for (const p of parts) p.life = Math.min(p.life, p.age + 1); }
export function react(kind, x, y) {
  const [k, c] = { heart: [['heart'], PAL.anniversary], star: [['star'], PAL.appreciation], party: [['confetti', 'dot'], PAL.birthday], wow: [['spark'], PAL.dance] }[kind];
  if (calm.matches) return;
  for (let i = 0; i < 16; i++) add({ kind: one(k), c: one(c), x: x + R(-40, 40), y: y + R(-10, 30), vx: R(-60, 60), vy: R(-420, -200), g: 60, drag: .985, s: R(13, 28), life: R(1.6, 2.8), vr: R(-1, 1) });
}

// kisses fly out of one face and fill the whole screen
export function kisses(x, y) {
  smack(); if (calm.matches) return; const c = ['#e0244e', '#f2466b', '#c9183f', '#ff6f8f'];
  for (let i = 0; i < 46; i++) setTimeout(() => { const a = R(0, 6.283), v = R(.25, 1) * Math.max(innerWidth, innerHeight) * .62; add({ kind: Math.random() < .78 ? 'lips' : 'heart', c: one(c), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .75, g: -30, drag: .965, s: R(16, 46), life: R(2.6, 4.4), rot: R(-.5, .5), vr: R(-.4, .4) }); if (i % 9 === 0) smack(); }, i * 34);
}

/* ---------- sound ---------- */
let ac; const vol = { v: .5 };
export const setVolume = (v) => (vol.v = v);
export function audio() { ac ??= new AudioContext(); if (ac.state === 'suspended') ac.resume(); return ac; }
function note(f, at, len, gain = .16, type = 'triangle') {
  const a = audio(), o = a.createOscillator(), g = a.createGain(), t = a.currentTime + at;
  o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * vol.v, t + .02); g.gain.exponentialRampToValueAtTime(.0004, t + len);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + len + .05);
}
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const line = (n, beat, g) => { let t = 0; for (const [m, d] of n) { note(hz(m), t, d * beat * 1.5, g); note(hz(m + 12), t, d * beat, g * .3, 'sine'); t += d * beat; } };
const TUNES = {
  birthday: () => line([[67, .75], [67, .25], [69, 1], [67, 1], [72, 1], [71, 2], [67, .75], [67, .25], [69, 1], [67, 1], [74, 1], [72, 2], [67, .75], [67, .25], [79, 1], [76, 1], [72, 1], [71, 1], [69, 2], [77, .75], [77, .25], [76, 1], [72, 1], [74, 1], [72, 3]], .42, .2),
  appreciation: () => line([[60, .5], [64, .5], [67, .5], [72, 1], [67, .5], [72, .5], [76, 2.5]], .34, .2),
  anniversary: () => line([[64, 1], [67, 1], [71, 1], [72, 2], [71, 1], [67, 1], [64, 1], [69, 3]], .42, .16),
  dance: () => line([[57, .5], [60, .5], [64, .5], [69, .5], [67, .5], [64, .5], [60, .5], [64, .5], [69, 1.5]], .24, .2)
};
export const tune = (type) => TUNES[type]?.();
export const tick = (n) => note(n ? 523 : 1047, 0, n ? .18 : .7, .22, 'sine');
// Recorded little sounds. They keep their own loudness, so a film turned low does not hide them
const heard = {};
const load = (n) => (heard[n] ??= fetch(`/sounds/${n}.mp3`).then((r) => r.arrayBuffer()).then((b) => audio().decodeAudioData(b)).catch(() => { delete heard[n]; return null; }));
export const warm = () => ['message', 'letin', 'came'].forEach(load);
async function ring(n, gain) { const b = await load(n); if (!b) return; const a = audio(), s = a.createBufferSource(), g = a.createGain(); s.buffer = b; g.gain.value = gain; s.connect(g).connect(a.destination); s.start(); }
export const ding = () => ring('message', .9), letIn = () => ring('letin', .9), came = () => ring('came', .4);
export const win = () => line([[72, .4], [76, .4], [79, .4], [84, 1.4]], .26, .2);
export const pop = () => note(420, 0, .09, .16, 'sine');
function noise(len, f, gain, sweep = 1) {
  const a = audio(), b = a.createBuffer(1, a.sampleRate * len, a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const s = a.createBufferSource(), q = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; q.type = 'bandpass'; q.frequency.setValueAtTime(f, a.currentTime); q.frequency.exponentialRampToValueAtTime(f * sweep, a.currentTime + len); q.Q.value = .8; g.gain.value = gain * vol.v; s.connect(q).connect(g).connect(a.destination); s.start();
}
export const smackHand = () => { noise(.16, 1700, 2.6, .5); noise(.09, 420, 2); };
export const smack = () => { noise(.09, 900, .9, 3.2); setTimeout(() => note(880, 0, .07, .07, 'sine'), 45); };
export const thud = () => { noise(.12, 240, 3, .5); note(95, 0, .16, .5, 'sine'); }, splat = () => { noise(.2, 520, 2.4, .35); noise(.08, 1500, 1); };
export const claps = () => { for (let i = 0; i < 16; i++) setTimeout(() => noise(.05 + Math.random() * .03, 1100 + Math.random() * 900, .7 + Math.random() * .6, .7), i * 85 + Math.random() * 50); };
export const riff = () => { for (const [m, t] of [[40, 0], [47, 0], [52, 0], [43, .22], [50, .22], [55, .22], [45, .44], [52, .44], [57, .44]]) note(hz(m), t, .5, .16, 'sawtooth'); };
// flowers and petals fall over one picture
export function flowers(b) {
  chimeUp(); if (calm.matches) return; const c = ['#ff9ebb', '#ffc4d6', '#f7709b', '#fff0f5', '#d9a7ff'];
  for (let i = 0; i < 54; i++) setTimeout(() => add({ kind: Math.random() < .35 ? 'bloom' : 'petal', c: one(c), x: b.left + Math.random() * b.width, y: b.top - 10 + Math.random() * b.height * .2, vx: R(-16, 16), vy: R(40, 110), g: 16, drag: 1, s: R(12, 24), life: R(2.6, 4), sway: R(16, 44) }), i * 34);
}
const chimeUp = () => [72, 76, 79, 84].forEach((m, i) => note(hz(m), i * .08, .5, .12, 'sine'));
// big playful words that jump out of a face
export function words(l, x, y, w) {
  const box = document.getElementById('float'); l.forEach((t, i) => { const e = document.createElement('b'); e.className = 'wordy'; e.textContent = t; e.style.cssText = `left:${x + (i - (l.length - 1) / 2) * w * .17}px;top:${y - i * 16}px;font-size:${Math.max(26, Math.min(84, w * .13)) * (1 + i * .12)}px;animation-delay:${i * .17}s;--r:${R(-14, 14)}deg`; box.append(e); setTimeout(() => e.remove(), 2400 + i * 170); if (!calm.matches) setTimeout(() => note(420 + i * 90, 0, .09, .14, 'sine'), i * 170); });
}
export const hit = (v = 1, f = 900) => noise(.07, f, v, .6);
export const tone = note;
export const colors = PAL;
