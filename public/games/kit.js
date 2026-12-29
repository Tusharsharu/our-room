// Shared 3D workshop for the big games: camera, light, materials, people, input and gentle quality scaling.
import * as T from '/vendor/three/three.module.min.js';
import { RoomEnvironment } from '/vendor/three/RoomEnvironment.js';
import { RoundedBoxGeometry } from '/vendor/three/RoundedBoxGeometry.js';
import { Sky } from '/vendor/three/Sky.js';
import { h } from '../app.js';
export { T, h, RoundedBoxGeometry };
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, k) => a + (b - a) * k, damp = (a, b, r, dt) => lerp(a, b, 1 - Math.exp(-r * dt)), rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a)), pick = (a) => a[Math.floor(Math.random() * a.length)];
export const seeded = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
export const ease = { out: (k) => 1 - (1 - k) ** 3, io: (k) => (k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2), lin: (k) => k };
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x, y) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b); }
export const fbm = (x, y, o = 4) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += noise(x, y) * a; x *= 2.03; y *= 2.03; a *= .5; } return s; };

/* ---------- textures painted in code ---------- */
const mem = new Map();
export function paint(key, w, hh, fn, { srgb = true, rep } = {}) {
  let c = mem.get(key); if (!c) { c = document.createElement('canvas'); c.width = w; c.height = hh; fn(c.getContext('2d'), w, hh); mem.set(key, c); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.MirroredRepeatWrapping; if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; if (rep) t.repeat.set(...[].concat(rep, rep).slice(0, 2)); return t;
}
export function pixels(key, w, hh, fn, o) { return paint(key, w, hh, (x) => { const d = x.createImageData(w, hh); for (let j = 0, p = 0; j < hh; j++) for (let i = 0; i < w; i++, p += 4) { const c = fn(i / w, j / hh); d.data[p] = c[0]; d.data[p + 1] = c[1]; d.data[p + 2] = c[2]; d.data[p + 3] = 255; } x.putImageData(d, 0, 0); }, o); }
const rgb = (c) => { const k = new T.Color(c); k.convertLinearToSRGB(); return [k.r * 255, k.g * 255, k.b * 255]; }, mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const wood = (a = '#8a5a34', b = '#5b3519', rep) => { const A = rgb(a), B = rgb(b); return pixels('wood' + a + b, 512, 512, (u, v) => { const n = fbm(u * 3, v * 26, 3), r = Math.sin((u * 5 + n * 3.2) * 6.28) * .5 + .5, f = noise(u * 9, v * 300) * .28; return mix(A, B, clamp(r * .55 + f + n * .25, 0, 1)); }, { rep }); };
export const cloth = (a = '#1f5a3e', rep) => { const A = rgb(a); return pixels('cloth' + a, 256, 256, (u, v) => { const k = .86 + .2 * noise(u * 128, v * 128) - .06 * ((Math.floor(u * 256) + Math.floor(v * 256)) % 2); return A.map((c) => c * k); }, { rep }); };
export const rock = (a = '#8d867b', b = '#5d574f', rep) => { const A = rgb(a), B = rgb(b); return pixels('rock' + a + b, 512, 512, (u, v) => mix(A, B, clamp(fbm(u * 8, v * 8, 5) * 1.5 - .25 + (noise(u * 120, v * 120) - .5) * .25, 0, 1)), { rep }); };
export const bump = (scale = 40, rep) => pixels('bump' + scale, 256, 256, (u, v) => { const k = fbm(u * scale, v * scale, 3) * 255; return [k, k, k]; }, { srgb: false, rep });
export function label(text, { w = 512, hh = 256, bg = '#0f1420', fg = '#f4efe4', font = '600 72px Fraunces, Georgia, serif', draw } = {}) { const c = document.createElement('canvas'); c.width = w; c.height = hh; const x = c.getContext('2d'), t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.say = (s) => { x.fillStyle = bg; x.fillRect(0, 0, w, hh); x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; if (draw) draw(x, s, w, hh); else [].concat(s).forEach((l, i, a) => x.fillText(l, w / 2, hh / 2 + (i - (a.length - 1) / 2) * parseInt(font.match(/(\d+)px/)[1], 10) * 1.2, w - 30)); t.needsUpdate = true; }; t.say(text); return t; }

export const mat = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: .6, metalness: 0, ...o });
export const gloss = (color, o = {}) => new T.MeshPhysicalMaterial({ color, roughness: .32, clearcoat: .7, clearcoatRoughness: .18, ...o });
export function mesh(geo, m, x = 0, y = 0, z = 0, sh = 3) { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = !!(sh & 1); o.receiveShadow = !!(sh & 2); return o; }
export const box = (w, hh, d, m, x, y, z, r = .02) => mesh(r ? new RoundedBoxGeometry(w, hh, d, 2, Math.min(r, w / 2.1, hh / 2.1, d / 2.1)) : new T.BoxGeometry(w, hh, d), m, x, y, z);
export const cyl = (a, b, hh, m, x, y, z, n = 32) => mesh(new T.CylinderGeometry(a, b, hh, n), m, x, y, z);
export const ball = (r, m, x, y, z, n = 24) => mesh(new T.SphereGeometry(r, n, n * .7 | 0), m, x, y, z);
export const lathe = (pts, m, n = 40) => mesh(new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), n), m);
export const group = (...o) => { const g = new T.Group(); g.add(...o.filter(Boolean)); return g; };

/* ---------- the stage ---------- */
export function make(el, { fov = 45, near = .1, far = 400, env = .55, exposure = 1, shadow = 2048, back } = {}) {
  const r = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = exposure; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(fov, 1, near, far), offs = [], fns = [], tw = new Set(); el.append(r.domElement); r.domElement.tabIndex = 0;
  const pm = new T.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = env; if (back) scene.background = new T.Color(back);
  let top = 2, q = Math.min(devicePixelRatio, 2), slow = 0, fast = 0, last = 0, raf = 0, dead = false, still = false, busy = 0;
  const K = {
    T, scene, cam, r, el, t: 0, held: {},
    on(t, e, f, o) { t.addEventListener(e, f, o); offs.push(() => t.removeEventListener(e, f, o)); return K; },
    loop(f) { fns.push(f); return K; },
    resize() { const w = el.clientWidth, hh = el.clientHeight; if (!w || !hh) return; r.setPixelRatio(q); r.setSize(w, hh, false); cam.aspect = w / hh; cam.userData.fit?.(w / hh); cam.updateProjectionMatrix(); },
    step(dt) { K.t += dt; for (const f of [...tw]) f(dt); for (const f of fns) f(dt, K.t); },
    draw() { r.render(scene, cam); }, cap(v) { top = v; q = Math.min(devicePixelRatio, v); K.resize(); },
    pause(p) { still = p; }, get dead() { return dead; },
    stop() { dead = true; cancelAnimationFrame(raf); offs.forEach((f) => f()); scene.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { for (const k in m) m[k]?.isTexture && m[k].dispose(); m.dispose(); } }); pm.dispose(); r.dispose(); r.forceContextLoss(); r.domElement.remove(); },
    tween(ms, f, e = ease.io) { return new Promise((ok) => { let t = 0; const run = (dt) => { t += dt * 1000; const k = Math.min(1, t / ms); f(e(k)); if (k === 1) { tw.delete(run); ok(); } }; tw.add(run); }); },
    wait: (ms) => K.tween(ms, () => {}),
    ndc(e) { const b = r.domElement.getBoundingClientRect(); return new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); },
    hit(e, list) { ray.setFromCamera(K.ndc(e), cam); return ray.intersectObjects(list, true)[0]; },
    floor(e, y = 0) { ray.setFromCamera(K.ndc(e), cam); return ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -y), new T.Vector3()); },
    hud(cls, ...kids) { const d = h('div.hud' + cls, {}, kids); el.append(d); return d; },
    sun({ color = '#fff1dc', power = 2.6, at = [6, 12, 5], size = 12, soft = 4 } = {}) { const l = new T.DirectionalLight(color, power); l.position.set(...at); l.castShadow = true; l.shadow.mapSize.set(shadow, shadow); Object.assign(l.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: .5, far: 90 }); l.shadow.bias = -.0004; l.shadow.normalBias = .03; l.shadow.radius = soft; scene.add(l, l.target); return l; },
    sky({ elevation = 12, azimuth = 200, turbidity = 6, rayleigh = 1.6 } = {}) { const s = new Sky(); s.scale.setScalar(far * .9); const u = s.material.uniforms, p = new T.Vector3().setFromSphericalCoords(1, T.MathUtils.degToRad(90 - elevation), T.MathUtils.degToRad(azimuth)); u.turbidity.value = turbidity; u.rayleigh.value = rayleigh; u.mieCoefficient.value = .004; u.mieDirectionalG.value = .82; u.sunPosition.value.copy(p); scene.add(s); const e = new T.Scene(), k = s.clone(); e.add(k); scene.environment = pm.fromScene(e, 0, .1, far).texture; s.dir = p; return s; },
    // drag to look around, scroll to come closer
    orbit({ at = [0, 0, 0], dist = 10, az = 0, el: up = .9, min = 4, max = 20, low = .08, high = 1.5, only } = {}) {
      const o = { at: new T.Vector3(...at), dist, az, up, d: dist, a: az, u: up, free: true }; let p = null, slow = K.intro || 0; if (slow) { o.az = az - 1; o.up = .1; o.dist = dist * 1.25; } // first the view, then the board
      K.on(r.domElement, 'pointerdown', (e) => { if (o.free && (!only || e.button === 2 || only(e))) p = [e.clientX, e.clientY]; }).on(window, 'pointermove', (e) => { if (!p) return; o.a -= (e.clientX - p[0]) * .006; o.u = clamp(o.u + (e.clientY - p[1]) * .005, low, high); p = [e.clientX, e.clientY]; }).on(window, 'pointerup', () => (p = null)).on(r.domElement, 'wheel', (e) => { e.preventDefault(); o.d = clamp(o.d * (1 + e.deltaY * .001), min, max); }, { passive: false }).on(r.domElement, 'contextmenu', (e) => e.preventDefault());
      K.loop((dt) => { if (slow > 0) { slow -= dt; if (p) slow = 0; } const k = slow > 0 ? (slow > 2.6 ? .08 : 1.7) : 9; o.az = damp(o.az, o.a, k, dt); o.up = damp(o.up, o.u, k, dt); o.dist = damp(o.dist, o.d, 7, dt); const wide = Math.max(1, 1.35 / cam.aspect) * o.dist; cam.position.set(o.at.x + Math.sin(o.az) * Math.cos(o.up) * wide, o.at.y + Math.sin(o.up) * wide, o.at.z + Math.cos(o.az) * Math.cos(o.up) * wide); cam.lookAt(o.at.x, o.at.y + Math.max(0, .42 - o.up) * 9, o.at.z); }); return o;
    },
    // look around by just moving the mouse; hold and drag, or click to lock the mouse, work too
    gaze(turn, on = () => true, far = () => {}) {
      const c = r.domElement, set = (k1, d) => { try { return JSON.parse(localStorage.getItem('room.' + k1)) ?? d; } catch { return d; } }, free = () => set('look', 'free') !== 'drag' && matchMedia('(pointer:fine)').matches, sp = () => set('lookSpeed', 1), locked = () => document.pointerLockElement === c; let drag = null, was = null, went = 0, over = null;
      K.on(c, 'pointerdown', (e) => { drag = [e.clientX, e.clientY]; went = 0; if (!locked()) c.setPointerCapture(e.pointerId); })
        .on(window, 'pointermove', (e) => { const p = [e.clientX, e.clientY], lk = locked(), from = drag || was; over = !lk && e.target === c && e.pointerType !== 'touch' ? p : null; was = e.target === c ? p : null; let dx = 0, dy = 0; if (lk) { dx = e.movementX; dy = e.movementY; } else if (from && (drag || (free() && e.pointerType !== 'touch' && e.target === c))) { dx = p[0] - from[0]; dy = p[1] - from[1]; } if (drag) { drag = p; went += Math.abs(dx) + Math.abs(dy); } if (Math.abs(dx) + Math.abs(dy) > 400) return; if ((dx || dy) && on()) turn(dx * sp(), dy * sp()); })
        .on(window, 'pointerup', () => (drag = null)).on(c, 'pointerleave', () => { was = over = null; }).on(document.documentElement, 'mouseleave', () => { was = over = null; })
        .on(c, 'click', () => { if (went > 6 || !free() || !on()) return; if (locked()) document.exitPointerLock(); else c.requestPointerLock?.()?.catch?.(() => {}); }).on(document, 'pointerlockchange', () => el.classList.toggle('locked', locked())).on(c, 'wheel', (e) => { e.preventDefault(); far(e.deltaY); }, { passive: false });
      // resting the pointer near a side keeps turning, so you never run out of screen
      K.loop((dt) => { if (locked() && !on()) document.exitPointerLock(); if (!over || drag || !free() || !on()) return; const b = c.getBoundingClientRect(), x = (over[0] - b.left) / b.width, k1 = x < .1 ? x / .1 - 1 : x > .9 ? (x - .9) / .1 : 0; if (k1) turn(k1 * 420 * dt * sp(), 0); }); offs.push(() => locked() && document.exitPointerLock());
    },
    // keyboard, and the same keys as buttons on a phone
    keys(map, pad) {
      const typing = () => /INPUT|TEXTAREA/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range';
      K.on(window, 'keydown', (e) => { const k = map[e.code]; if (!k || typing() || e.metaKey || e.ctrlKey) return; e.preventDefault(); if (!e.repeat) { K.held[k] = true; K.press?.(k); } }).on(window, 'keyup', (e) => { const k = map[e.code]; if (k) { K.held[k] = false; K.lift?.(k); } }).on(window, 'blur', () => (K.held = {}));
      if (pad && matchMedia('(pointer:coarse)').matches) { const b = ([k, n]) => h('button.gbtn.alt', { onpointerdown: (e) => { e.preventDefault(); K.held[k] = true; K.press?.(k); }, onpointerup: () => { K.held[k] = false; K.lift?.(k); }, onpointerleave: () => (K.held[k] = false) }, n); el.append(h('div.hud.gpad', {}, h('div', {}, pad[0].map(b)), h('div', {}, pad[1].map(b)))); }
    }
  }, ray = new T.Raycaster();
  const obs = new ResizeObserver(() => { K.resize(); if (K.t) K.draw(); }); obs.observe(el); offs.push(() => obs.disconnect());
  const run = (now) => {
    raf = requestAnimationFrame(run); if (still || document.hidden) { last = now; return; } const raw = now - last; last = now; const dt = Math.min(.05, raw / 1000);
    for (let i = window.__fast || 1; i--;) K.step(dt); K.draw(); if (raw < 250) { slow = raw > 26 ? slow + 1 : Math.max(0, slow - .5); fast = raw < 18 ? fast + 1 : 0; } else busy++;
    // keep it smooth: soften the picture before dropping frames
    if (K.t < 4) slow = busy = 0; if ((slow > 45 || busy > 3) && K.slow && q <= 1.05 && K.slow()) { slow = busy = 0; } else if ((slow > 30 || busy > 3) && q > .5) { q = Math.max(.5, q * .8); slow = busy = 0; K.resize(); K.draw(); } else if (slow > 60 && !K.world && r.shadowMap.enabled && q <= .5) { r.shadowMap.autoUpdate = false; slow = 0; }
  };
  K.start = () => { K.resize(); last = performance.now(); raf = requestAnimationFrame(run); window.__game = K; return K; };
  return K;
}

/* ---------- a warm room with a table, for the board games ---------- */
export function table(K, { top = '#6b4022', size = 11 } = {}) {
  const s = K.scene; s.background = new T.Color('#120e0c'); s.fog = new T.Fog('#120e0c', 16, 42);
  const m = new T.MeshPhysicalMaterial({ map: wood(top, '#3a2010', [2, 2]), roughness: .42, clearcoat: .35, clearcoatRoughness: .3 }), t = cyl(size, size, .5, m, 0, -.25, 0, 90); s.add(t, mesh(new T.PlaneGeometry(120, 120), mat('#1b1411'), 0, -7, 0).rotateX(-Math.PI / 2));
  const l = new T.SpotLight('#ffe2b8', 520, 40, .62, .7, 2); l.position.set(3, 13, 3); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -.0003; l.shadow.normalBias = .02; l.shadow.radius = 5; const f = new T.PointLight('#7fa3ff', 60, 40); f.position.set(-10, 7, -8); s.add(l, l.target, f);
  // out of focus lamps far behind the table
  const g = new T.SphereGeometry(1, 16, 12), R = seeded(11); for (let i = 0; i < 26; i++) { const a = R() * 6.28, b = new T.Mesh(g, new T.MeshBasicMaterial({ color: ['#ffb870', '#ff8f5a', '#ffd9a0', '#8fb4ff'][i % 4], transparent: true, opacity: .1 + R() * .16, fog: false })); b.position.set(Math.cos(a) * 30, R() * 13 - 3, Math.sin(a) * 30); b.scale.setScalar(.5 + R() * 1.1); s.add(b); }
  return t;
}

/* ---------- people ---------- */
export const SKIN = ['#c98f68', '#a86f4a', '#e0b08c', '#8a5a3c'];
// one full step cycle for a speed: seconds, share of time on the ground, reach and lift of the foot
export const gait = (v) => { const run = clamp((v - 2.6) / 2, 0, 1), fr = lerp(.62, .36, run), way = lerp(.78, 1, run) * clamp(v / 1.1, .3, 1); return { T: clamp(way / Math.max(.05, v * fr), .4, 1.5), fr, h: way / 2, lift: lerp(.085, .2, run) * clamp(v, 0, 1), run }; };
export function person({ skin = '#c08660', top = '#2f4a6d', legs = '#23262e', hair = '#1b1412', shoe = '#16161a', style = 'short', jacket, tie, robe, skirt, build = 1 } = {}) {
  const S = new T.MeshPhysicalMaterial({ color: skin, roughness: .62, sheen: .4, sheenColor: '#ff9d7a', sheenRoughness: .6 }), M = mat(robe || jacket || top, { roughness: .85, bumpMap: bump(60, 3), bumpScale: .4 }), L = mat(legs, { roughness: .9 }), H = mat(hair, { roughness: .75, bumpMap: bump(50, [8, 1]), bumpScale: 2 }), W = mat('#f6f3ee', { roughness: .3 }), B = mat('#1c1410', { roughness: .2 }), root = new T.Group(), hip = new T.Group(), J = {};
  const cap = (r, l, m) => mesh(new T.CapsuleGeometry(r, l, 6, 16), m); hip.position.y = .93; root.add(hip);
  const torso = new T.Group(); hip.add(torso); const body = lathe([[0, -.1], [.15, -.09], [.165, .02], [.15, .14], [.172, .3], [.185, .4], [.16, .49], [.07, .545], [0, .55]].map(([x, y]) => [x * build, y]), M, 28); body.scale.z = .68; torso.add(body);
  if (jacket || robe) { const v = mesh(new T.CircleGeometry(.1, 3), mat(top === jacket ? '#f2efe8' : top), 0, .425, .1335); v.rotation.z = -Math.PI / 2; v.scale.set(1.35, .62, 1); v.rotation.x = -.05; torso.add(v); if (tie) { const k = box(.035, .19, .012, mat(tie), 0, .37, .142, .004); k.rotation.x = -.06; torso.add(k); } }
  if (robe || skirt) { const k = lathe([[.13, .04], [.17, -.1], [.21, -.5], [robe ? .27 : .24, robe ? -.86 : -.52]], M, 24); k.material.side = T.DoubleSide; k.scale.z = .8; hip.add(k); }
  const neck = new T.Group(); neck.position.y = .53; torso.add(neck); neck.add(cyl(.052, .06, .12, S, 0, .03, 0, 16));
  const head = new T.Group(); head.position.y = .19; neck.add(head); const sk = mesh(new T.SphereGeometry(.112, 36, 28), S), p = sk.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const low = clamp(-y / .112, 0, 1); x *= 1 - low * .3; z *= 1 - low * .12; y *= 1.22; if (z > 0) { const nose = Math.exp(-((x / .017) ** 2) - ((y + .012) / .03) ** 2); z += nose * .026; z += Math.exp(-((x / .035) ** 2) - ((y + .1) / .022) ** 2) * .012; z -= Math.exp(-(((Math.abs(x) - .04) / .02) ** 2) - ((y - .022) / .016) ** 2) * .011; z += Math.exp(-((x / .06) ** 2) - ((y - .05) / .012) ** 2) * .005; } p.setXYZ(i, x * .93, y, z); } sk.geometry.computeVertexNormals(); head.add(sk);
  const eyes = [-1, 1].map((k) => { const e = ball(.0155, W, k * .037, .02, .0905, 14), b = ball(.0098, B, 0, -.0015, .0082, 14); b.scale.z = .75; e.add(b); const br = cap(.0045, .026, H); br.rotation.z = Math.PI / 2 - k * .13; br.position.set(k * .038, .05, .104); const lid = ball(.0172, S, k * .037, .023, .0885, 14); lid.scale.y = .42; lid.position.y += .0115; head.add(e, br, lid); head.add((() => { const r = ball(.024, S, k * .105, .005, 0, 12); r.scale.set(.4, 1.1, .8); return r; })()); return e; });
  const lips = cap(.0055, .026, mat(new T.Color(skin).multiply(new T.Color('#c9706a')), { roughness: .45 })); lips.rotation.z = Math.PI / 2; lips.position.set(0, -.06, .0985); lips.scale.set(1, 1, .6); head.add(lips);
  const cover = mesh(new T.SphereGeometry(.123, 30, 20, 0, 6.29, 0, style === 'bald' ? .01 : 1.45), H, 0, .018, -.012); cover.scale.set(.95, 1.18, 1.02); cover.rotation.x = -.38; { const q = cover.geometry.attributes.position; for (let i = 0; i < q.count; i++) { const a = Math.atan2(q.getX(i), q.getZ(i)), k = 1 + (noise(a * 9 + 20, q.getY(i) * 26) - .35) * .1 + Math.max(0, q.getY(i)) * .55; q.setXYZ(i, q.getX(i) * k, q.getY(i) * (1 + (k - 1) * .6), q.getZ(i) * k); } cover.geometry.computeVertexNormals(); } head.add(cover);
  if (style === 'long') { const b = lathe([[.02, .06], [.1, .02], [.118, -.08], [.125, -.2], [.1, -.29], [.02, -.3]], H, 20); b.scale.z = .62; b.position.set(0, .02, -.055); head.add(b); } if (style === 'bun') head.add(ball(.05, H, 0, .1, -.12));
  if (style === 'pony') { const b = cap(.03, .17, H); b.position.set(0, -.03, -.15); b.rotation.x = .25; head.add(b); }
  const limb = (x, y, par, r1, l1, r2, l2, m1, m2, foot) => { const a = new T.Group(); a.position.set(x, y, 0); par.add(a); const u = cap(r1, l1, m1); u.position.y = -l1 / 2; a.add(u); const b = new T.Group(); b.position.y = -l1 - r1 * .4; a.add(b); const d = cap(r2, l2, m2); d.position.y = -l2 / 2; b.add(d); const e = new T.Group(); e.position.y = -l2 - r2; b.add(e); e.add(foot); return [a, b, e]; };
  const hand = () => { const o = ball(.038, S, 0, -.025, 0, 14); o.scale.set(.62, 1.25, .9); return o; }, foot = () => { const o = box(.085, .075, .25, mat(shoe, { roughness: .4 }), 0, -.02, .06, .035); return o; };
  [J.la, J.lb, J.lh] = limb(-.197 * build, .45, torso, .054, .25, .038, .23, M, M, hand()); [J.ra, J.rb, J.rh] = limb(.197 * build, .45, torso, .054, .25, .038, .23, M, M, hand());
  [J.ll, J.lk, J.lf] = limb(-.09, -.03, hip, .076, .36, .056, .36, L, L, foot()); [J.rl, J.rk, J.rf] = limb(.09, -.03, hip, .076, .36, .056, .36, L, L, foot());
  J.la.rotation.z = -.09; J.ra.rotation.z = .09; let ph = 0, blink = 2; const P = { root, hip, torso, neck, head, J, lips, eyes, phase: 0 };
  P.sit = () => { hip.position.y = .55; for (const k of ['ll', 'rl']) J[k].rotation.x = -1.5; for (const k of ['lk', 'rk']) J[k].rotation.x = 1.5; J.la.rotation.x = J.ra.rotation.x = -.55; J.lb.rotation.x = J.rb.rotation.x = -.8; P.seated = true; return P; };
  P.move = (speed, dt, arms = true) => { // walking and running, blended from the speed in metres a second
    if (speed > .05) ph += dt * 6.2831853 / gait(speed).T; P.ph = ph; const k = clamp(speed / 1.4, 0, 1), run = clamp((speed - 2) / 3, 0, 1), a = (.45 + run * .45) * k, s = Math.sin(ph), c = Math.cos(ph), b = Math.sin(performance.now() / 900) * .5 + .5;
    J.ll.rotation.x = -s * a; J.rl.rotation.x = s * a; J.lk.rotation.x = Math.max(0, c) * (.7 + run * .9) * k; J.rk.rotation.x = Math.max(0, -c) * (.7 + run * .9) * k; J.lf.rotation.x = -.2 * k * s; J.rf.rotation.x = .2 * k * s;
    if (arms) { J.la.rotation.x = s * a * .9; J.ra.rotation.x = -s * a * .9; J.lb.rotation.x = J.rb.rotation.x = -.15 - run * 1.25 - k * .15; J.la.rotation.z = -.09 - run * .1; J.ra.rotation.z = .09 + run * .1; }
    hip.position.y = .93 + Math.abs(c) * .035 * k - run * .03; torso.rotation.x = run * .22 + k * .03; torso.rotation.y = s * .1 * k; torso.scale.y = 1 + b * .008; };
  P.idle = (dt, talk) => { blink -= dt; const o = blink < .12 ? .1 : 1; eyes.forEach((e) => (e.scale.y = o)); if (blink < 0) blink = 2 + Math.random() * 4; const t = performance.now() / 1000; head.rotation.y = damp(head.rotation.y, P.look || Math.sin(t * .37) * .08, 5, dt); head.rotation.x = Math.sin(t * .8) * .02 + (talk ? Math.sin(t * 5.1) * .035 : 0); lips.scale.y = 1; lips.scale.x = talk ? 1 + Math.abs(Math.sin(t * 13)) * 1.9 : 1; torso.scale.y = 1 + Math.sin(t * 1.5) * .006; if (talk && !P.seated) { J.ra.rotation.x = -.5 - Math.sin(t * 2.3) * .18; J.rb.rotation.x = -1 - Math.sin(t * 3.1) * .25; } };
  return P;
}
/* names floating above somebody */
export function tag(text) { const t = label(text, { w: 512, hh: 110, bg: 'rgba(0,0,0,0)', font: '600 56px Inter, sans-serif', draw: (x, s, w, hh) => { x.clearRect(0, 0, w, hh); x.font = '600 54px Inter, sans-serif'; const m = Math.min(w - 10, x.measureText(s).width + 56); x.fillStyle = 'rgba(12,15,23,.7)'; x.beginPath(); x.roundRect((w - m) / 2, 10, m, 90, 45); x.fill(); x.fillStyle = '#fff'; x.fillText(s, w / 2, 58, w - 60); } }), s = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(1.2, .26, 1); s.renderOrder = 9; return s; }
/* somebody's live picture, for screens inside a game */
export function live(id) { const v = document.querySelector(id === 'me' ? '.tile.me video' : `.tile[data-id="${CSS.escape(id)}"] video`); if (!v) return null; const t = new T.VideoTexture(v); t.colorSpace = T.SRGBColorSpace; return t; }
