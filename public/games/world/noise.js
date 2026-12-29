// Seeded gradient (Perlin) noise and the shapes built from it. No browser features, so the worker and the page share it.
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, k) => a + (b - a) * k, sm = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
export const rng = (s) => { s = (s | 0) || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const hash2 = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647 - 58); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
export function perlin(seed) {
  const P = new Uint8Array(512), r = rng(seed), a = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } for (let i = 0; i < 512; i++) P[i] = a[i & 255];
  const GX = new Float64Array(16), GY = new Float64Array(16); for (let i = 0; i < 16; i++) { GX[i] = Math.cos(i / 16 * 6.28318530718 + .2); GY[i] = Math.sin(i / 16 * 6.28318530718 + .2); }
  // period wraps the pattern, for textures that must tile
  const n = (x, y, per = 0) => { let i = Math.floor(x), j = Math.floor(y); const u = x - i, v = y - j; let i1 = i + 1, j1 = j + 1; if (per) { i = ((i % per) + per) % per; j = ((j % per) + per) % per; i1 = ((i1 % per) + per) % per; j1 = ((j1 % per) + per) % per; } i &= 255; j &= 255; i1 &= 255; j1 &= 255; const a = P[P[i] + j] & 15, b = P[P[i1] + j] & 15, c = P[P[i] + j1] & 15, d = P[P[i1] + j1] & 15, U = u * u * u * (u * (u * 6 - 15) + 10), V = v * v * v * (v * (v * 6 - 15) + 10); const p = GX[a] * u + GY[a] * v, q = GX[b] * (u - 1) + GY[b] * v, s = GX[c] * u + GY[c] * (v - 1), t = GX[d] * (u - 1) + GY[d] * (v - 1); return (p + (q - p) * U + (s - p) * V + (p - q - s + t) * U * V) * 1.5; };
  n.fbm = (x, y, o = 5, per = 0) => { let s = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { s += n(x * f + (per ? 0 : i * 17.3), y * f - (per ? 0 : i * 9.1), per * f) * a; f *= 2; a *= .5; } return s; };
  n.ridged = (x, y, o = 5) => { let s = 0, a = .55, w = 1, f = 1; for (let i = 0; i < o; i++) { let v = 1 - Math.abs(n(x * f + i * 31.7, y * f + i * 11.9)); v *= v; v *= w; w = clamp(v * 1.8, 0, 1); s += v * a; f *= 2.07; a *= .48; } return s; };
  return n;
}
// Bridson's Poisson disk sampling on a tile that wraps, so neighbouring tiles keep their distance too
export function poisson(size, r, seed) {
  const R = rng(seed), g = Math.max(1, Math.floor(size / (r / Math.SQRT2))), c = size / g, grid = new Int32Array(g * g).fill(-1), pts = [], act = []; const wrap = (v) => ((v % size) + size) % size, cell = (v) => Math.min(g - 1, Math.floor(v / c));
  const ok = (x, y) => { const i = cell(x), j = cell(y); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const k = grid[((j + b + g) % g) * g + ((i + a + g) % g)]; if (k < 0) continue; let dx = Math.abs(pts[k][0] - x), dy = Math.abs(pts[k][1] - y); dx = Math.min(dx, size - dx); dy = Math.min(dy, size - dy); if (dx * dx + dy * dy < r * r) return false; } return true; }, add = (x, y) => { grid[cell(y) * g + cell(x)] = pts.length; act.push(pts.length); pts.push([x, y, R(), R()]); };
  add(R() * size, R() * size); while (act.length) { const k = Math.floor(R() * act.length), p = pts[act[k]]; let hit = false; for (let t = 0; t < 22; t++) { const a = R() * 6.2831853, d = r * (1 + R()), x = wrap(p[0] + Math.cos(a) * d), y = wrap(p[1] + Math.sin(a) * d); if (ok(x, y)) { add(x, y); hit = true; break; } } if (!hit) { act[k] = act[act.length - 1]; act.pop(); } } return pts;
}
