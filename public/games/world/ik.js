// Two-bone IK for the legs: each foot finds the ground under it, the hips sink to the lower one, and a planted foot stays put.
import * as T from '/vendor/three/three.module.min.js';
import { clamp, lerp, sm } from './noise.js';
import { gait } from '../kit.js';
const L1 = .3904, L2 = .416, SOLE = .0575, v = new T.Vector3(), w = new T.Vector3(), damp = (a, b, r, dt) => lerp(a, b, 1 - Math.exp(-r * dt));
/* P is a person from kit.js, already posed by its walk; ground(x, z) is the shared height, speed in metres a second */
export function feet(P, ground, normal, speed, dt, on = true, air = false, way = null) {
  const J = P.J, R = P.root, S = (P.ik ??= { k: 0, hip: 0, legs: [{ o: 0, side: .5 }, { o: 0, side: 0 }] }); S.k = damp(S.k, on && !air && !P.seated ? 1 : 0, 9, dt); if (S.k < .003) { S.legs.forEach((q) => (q.pin = null)); return; } R.updateMatrixWorld(true);
  const legs = [[J.ll, J.lk, J.lf, S.legs[0]], [J.rl, J.rk, J.rf, S.legs[1]]], hy = P.hip.position.y, G = gait(speed), go = sm(.08, .5, speed), yaw = R.rotation.y, fx = Math.sin(yaw), fz = Math.cos(yaw), mir = R.scale.x < 0 ? -1 : 1; let drop = 0;
  legs.forEach(([a, , , q], i) => {
    const u = (((P.ph / 6.2831853 - .25 + i * .5) % 1) + 1) % 1, plant = go < .05 || u < G.fr, w1 = plant ? u / G.fr : (u - G.fr) / (1 - G.fr), e = w1 * w1 * (3 - 2 * w1); q.x = a.position.x; q.z = (plant ? lerp(G.h, -G.h, w1) : lerp(-G.h, G.h, e)) * go; q.up = plant ? sm(.62, 1, w1) * .075 * go : (Math.sin(w1 * Math.PI) ** 1.35 * G.lift + .075 * (1 - w1) ** 2) * go; q.tip = (plant ? sm(.55, 1, w1) * .55 - (1 - sm(0, .14, w1)) * .22 : lerp(.55, -.22, w1)) * go;
    const sx = way ? way[0] : 0, sz = way ? way[1] : 1, wide = way?.[2] || 0; q.x += (i ? 1 : -1) * wide; v.set(q.x + q.z * sx, 0, q.z * sz); R.localToWorld(v); let x = v.x, z = v.z; const fresh = q.wx === undefined || Math.hypot(q.wx - x, q.wz - z) > 1.4; if (fresh) { q.wx = x; q.wz = z; q.pin = null; }
    // a foot on the ground keeps its place in the world until it lifts; standing still, it only steps when it is left behind
    if (plant) { if (!q.pin) { q.pin = [q.wx, q.wz]; q.drift = 0; } const d = Math.hypot(q.pin[0] - x, q.pin[1] - z), m = go < .05 ? .3 : .3; if (go < .05 && d > .07 && !S.legs[1 - i].step) q.step = 1; if (q.step) { q.pin[0] = damp(q.pin[0], x, 11, dt); q.pin[1] = damp(q.pin[1], z, 11, dt); q.up += Math.min(.06, d * .4); if (d < .03) q.step = 0; } else if (d > m) { const k = m / d; q.pin[0] = x + (q.pin[0] - x) * k; q.pin[1] = z + (q.pin[1] - z) * k; } x = q.pin[0]; z = q.pin[1]; q.wx = x; q.wz = z; q.lx = undefined; }
    else { q.step = 0; q.pin = null; if (q.lx === undefined) { w.set(q.wx, 0, q.wz); R.worldToLocal(w); q.lx = w.x - q.x - q.z * sx; q.lz = w.z - q.z * sz; } const k = (1 - w1) ** 2; v.set(q.x + q.z * sx + q.lx * k, 0, q.z * sz + q.lz * k); R.localToWorld(v); q.wx = v.x; q.wz = v.z; } // leaves from where it really was, lands where it should
    const g = clamp(ground(q.wx, q.wz) - R.position.y, -.55, .55); q.o = plant ? damp(q.o, g, 26, dt) : damp(q.o, Math.max(g, q.o - .02), 14, dt); q.n = normal(q.wx, q.wz); drop = Math.min(drop, q.o);
  });
  S.hip = damp(S.hip, clamp(drop, -.45, 0), 10, dt); S.low = damp(S.low ?? .036, .038 + go * lerp(.058, .1, G.run), 8, dt); const bob = Math.sin(P.ph * 2) * .016 * go; P.hip.position.y = lerp(hy, .93 - S.low + bob + S.hip - (way?.[3] || 0), S.k); // hips follow the lower foot
  for (const [a, b, f, q] of legs) {
    w.set(q.wx, 0, q.wz); R.worldToLocal(w); const tx = w.x - a.position.x, tz = w.z, ty = SOLE + q.up + q.o - (P.hip.position.y + a.position.y); let L = Math.hypot(tx, ty, tz); const max = (L1 + L2) * .999, soft = max * .955; if (L > soft) L = soft + (max - soft) * (1 - Math.exp(-(L - soft) / (max - soft))); L = Math.max(.26, L); // ease into a straight leg, so the knee never snaps
    const B = Math.acos(clamp((L1 * L1 + L * L - L2 * L2) / (2 * L1 * L), -1, 1)), C = Math.acos(clamp((L1 * L1 + L2 * L2 - L * L) / (2 * L1 * L2), -1, 1)), th = Math.atan2(-tz, Math.hypot(ty, tx)) - B, kn = Math.PI - C; a.rotation.x = lerp(a.rotation.x, th, S.k); b.rotation.x = lerp(b.rotation.x, kn, S.k); a.rotation.z = Math.atan2(tx, -ty) * S.k;
    const n = q.n, gnd = 1 - sm(.03, .14, q.up); q.pf = damp(q.pf || 0, Math.atan2(n[0] * fx + n[2] * fz, n[1]) * gnd, 14, dt); q.pr = damp(q.pr || 0, Math.atan2((n[0] * fz - n[2] * fx) * mir, n[1]) * gnd, 14, dt); f.rotation.x = lerp(f.rotation.x, -(a.rotation.x + b.rotation.x) + q.pf + q.tip, S.k); f.rotation.z = (-a.rotation.z - q.pr) * S.k;
  }
}
export { SOLE };
/* the same idea for a car: each wheel rides the ground on its own spring, and the body settles between them */
export class Suspension {
  constructor(points, travel = .28, k = 70, c = 9) { this.p = points.map(([x, z]) => ({ x, z, y: 0, v: 0, s: 0 })); this.travel = travel; this.k = k; this.c = c; this.y = null; this.vy = 0; this.pitch = 0; this.roll = 0; this.vp = 0; this.vr = 0; }
  update(x, z, yaw, ground, dt, lean = 0, dive = 0, on = true) {
    const s = Math.sin(yaw), c = Math.cos(yaw), P = this.p, h = P.map((p) => ground(x + p.x * c + p.z * s, z - p.x * s + p.z * c)); if (this.y === null) { this.y = h.reduce((a, b) => a + b) / h.length; } if (!on) { this.y = ground(x, z); this.pitch = this.roll = 0; P.forEach((p) => (p.s = 0)); return; }
    let my = 0, X = 0, Z = 0, xx = 0, zz = 0; P.forEach((p, i) => { my += h[i] / P.length; }); P.forEach((p, i) => { X += p.x * (h[i] - my); Z += p.z * (h[i] - my); xx += p.x * p.x; zz += p.z * p.z; }); const n = Math.max(1, Math.ceil(dt / .012)), d = dt / n, tp = -Math.atan(Z / zz) + dive, tr = Math.atan(X / xx) + lean; for (let i = 0; i < n; i++) { this.vy += ((my - this.y) * this.k * 3 - this.vy * this.c * 1.9) * d; this.y += this.vy * d; this.vp += ((tp - this.pitch) * this.k * 1.7 - this.vp * this.c * 1.2) * d; this.pitch += this.vp * d; this.vr += ((tr - this.roll) * this.k * 1.7 - this.vr * this.c * 1.2) * d; this.roll += this.vr * d; } if (this.y < my - this.travel * .55) { this.y = my - this.travel * .55; this.vy = Math.max(0, this.vy); }
    P.forEach((p, i) => { const body = this.y - Math.sin(this.pitch) * p.z + Math.sin(this.roll) * p.x; p.s = clamp(h[i] - body, -this.travel, this.travel); });
  }
}
