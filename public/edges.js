// Finds where a film really begins inside a shared picture, to the pixel: black bars and thin dark lines are left out,
// and nothing of the film is lost. A quick small look finds the bars, then a close look at each edge finds the exact line.
const pad = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
const CW = 96, CH = 54, N = 64, DARK = 18;

export class Edges {
  constructor() { this.eye = pad(CW, CH); this.lens = pad(256, 256); this.reset(); }
  reset() { this.cut = [0, 0, 0, 0]; this.seen = []; this.hold = [0, 0, 0, 0]; this.gave = 0; }   // top, right, bottom, left in picture pixels

  look(v, w, h) {
    this.eye.drawImage(v, 0, 0, CW, CH); const d = this.eye.getImageData(0, 0, CW, CH).data; let sum = 0;
    const lit = (x, y) => { const i = (y * CW + x) * 4; return d[i] + d[i + 1] + d[i + 2] > DARK * 3; };
    const row = (y) => { for (let x = 0; x < CW; x++) if (lit(x, y)) return true; }, col = (x) => { for (let y = 0; y < CH; y++) if (lit(x, y)) return true; };
    let t = 0, b = 0, l = 0, r = 0; while (t < CH / 2 && !row(t)) t++; if (t >= CH / 2) return null;   // a dark moment says nothing
    while (b < CH / 2 - 1 && !row(CH - 1 - b)) b++; while (l < CW / 2 && !col(l)) l++; while (r < CW / 2 - 1 && !col(CW - 1 - r)) r++;
    for (let i = 0; i < d.length; i += 68) sum = (sum * 31 + d[i]) | 0; this.sign = sum;
    const X = [l * w / CW, (CW - r) * w / CW], Y = [t * h / CH, (CH - b) * h / CH];
    return [this.near(v, 't', t * h / CH, h / CH, h, X), this.near(v, 'r', r * w / CW, w / CW, w, Y), this.near(v, 'b', b * h / CH, h / CH, h, X), this.near(v, 'l', l * w / CW, w / CW, w, Y)];
  }
  // one edge at full size, line by line from the outside in
  near(v, side, at, cell, full, [a, z]) {
    const from = Math.max(0, Math.floor(at - cell * 1.5)), n = Math.min(250, Math.ceil(cell * 3.5) + 10), across = side === 'l' || side === 'r', far = side === 'r' || side === 'b', c = this.lens;
    const s = far ? full - from - n : from; if (across) c.drawImage(v, s, a, n, z - a, 0, 0, n, N); else c.drawImage(v, a, s, z - a, n, 0, 0, N, n);
    const d = c.getImageData(0, 0, across ? n : N, across ? N : n).data, W = across ? n : N, mean = [], many = [];
    for (let k = 0; k < n; k++) { let m = 0, q = 0; const e = far ? n - 1 - k : k; for (let j = 0; j < N; j++) { const i = (across ? j * W + e : e * W + j) * 4, g = (d[i] + d[i + 1] + d[i + 2]) / 3; m += g; if (g > DARK) q++; } mean.push(m / N); many.push(q); }
    let k = 0; while (k < n - 8 && many[k] < 2) k++;
    // the first line or two is often half black, half film
    const film = (mean[k + 4] + mean[k + 5] + mean[k + 6]) / 3; const near = k > 0 || mean[0] < film * .62; for (let s2 = 0; near && s2 < 4 && mean[k] < film * .84; s2++) k++;
    return from + k;
  }

  // what to leave out now. A bar has to stay put to be believed; film that shows up inside a bar is given back at once
  feed(v, w, h, now = Date.now()) {
    if (w !== this.w || h !== this.h) { if (this.w && Math.abs(w / h - this.w / this.h) < .01) this.cut = this.cut.map((q, i) => Math.round(q * (i % 2 ? w / this.w : h / this.h))); else this.reset(); this.w = w; this.h = h; this.seen = []; }
    const m = this.look(v, w, h); if (!m) return this.cut;
    this.seen = [...this.seen, { m, s: this.sign }].slice(-12); const S = this.seen, moving = new Set(S.map((q) => q.s)).size > 1, cut = [...this.cut]; let back = false;
    for (let i = 0; i < 4; i++) {
      if (m[i] < cut[i] - 3) { cut[i] = m[i]; back = true; this.hold[i] = now + Math.min(60e3, 4e3 * 2 ** this.gave); continue; }
      if (S.length < (moving ? 3 : 7) || now < this.hold[i]) continue;
      const low = Math.min(...S.map((q) => q.m[i])), same = S.filter((q) => q.m[i] - low <= 1).map((q) => q.m[i]).sort((a, b) => a - b), want = same[same.length >> 1];
      if (same.length >= S.length * (cut[i] ? .8 : .6) && want !== cut[i] && want < (i % 2 ? w : h) * .4) cut[i] = want;
    }
    if (back) { this.gave = Math.min(4, this.gave + 1); this.seen = []; } return (this.cut = cut);
  }
}
