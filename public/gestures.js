// Reads your own face and hands, on your own laptop only. Nothing but the name of the gesture is sent.
const D = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) * .5625);

export class Reader {
  constructor(video, onGesture, onFace) { Object.assign(this, { video, onGesture, onFace, quiet: 0, trail: [], base: [], held: {} }); }

  async start() {
    if (this.on) return; this.on = true;
    if (!this.box) await this.open();
    const c = (this.c ??= Object.assign(document.createElement('canvas'), { width: 320, height: 180 })), x = c.getContext('2d'); let n = 0;
    const loop = async () => {
      if (!this.on) return; const t = performance.now();
      if (this.video.readyState >= 2 && !document.hidden) { x.drawImage(this.video, 0, 0, 320, 180); const pic = await createImageBitmap(c); await new Promise((ok) => { this.next = ok; this.box.contentWindow.postMessage({ pic, face: n++ % 2 }, '*', [pic]); }); }
      // the reader rests as long as it works, so an older laptop stays quick
      const took = performance.now() - t; setTimeout(loop, Math.max(25, 75 - took, took > 90 ? took : 0));
    };
    loop();
  }
  // a sealed frame does the reading: it gets small pictures and gives back points, nothing else
  open() {
    return new Promise((ok, no) => {
      const f = Object.assign(document.createElement('iframe'), { src: '/reader.html', hidden: true, title: 'Gesture reader' }); f.setAttribute('sandbox', 'allow-scripts'); const late = setTimeout(() => { f.remove(); no(new Error('too slow')); }, 60e3);
      addEventListener('message', ({ source, data }) => {
        if (source !== f.contentWindow) return; const t = performance.now();
        if (data.ready) { clearTimeout(late); this.box = f; ok(); } else if (data.error) { clearTimeout(late); f.remove(); no(new Error(data.error)); }
        else { if (this.on) { if (data.face !== undefined) this.readFace(data.face, t); this.readHands(data.hands || [], t); } this.next?.(); }
      }); document.body.append(f);
    });
  }
  stop() { this.on = false; }

  fire(kind, extra) { const t = performance.now(); if (t < this.quiet) return; this.quiet = t + (kind === 'slap' ? 900 : 2200); this.held = {}; this.onGesture(kind, extra); }
  hold(kind, yes, t, ms) { if (!yes) { delete this.held[kind]; return; } this.held[kind] ??= t; if (t - this.held[kind] > ms) this.fire(kind); }

  readFace(l, t) {
    if (!l) { this.mouth = null; return; }
    const w = D(l[234], l[454]), wide = D(l[61], l[291]) / w, open = D(l[13], l[14]) / w, turn = Math.abs(D(l[1], l[234]) - D(l[1], l[454])) / w; this.mouth = l[13]; this.size = w;
    this.onFace({ x: (l[234].x + l[454].x) / 2, y: (l[10].y + l[152].y) / 2, s: w });
    // your own resting mouth is the yardstick, so it works on every face
    const sorted = [...this.base].sort((a, b) => a - b), rest = sorted[Math.floor(sorted.length * .6)] || .38, pout = turn < .3 && open < .09 && wide < rest * .8 && wide < .33;
    if (!pout) { this.base.push(wide); if (this.base.length > 60) this.base.shift(); }
    this.hold('kiss', pout && this.base.length > 6, t, 380);
    this.hold('wow', turn < .35 && open > .24 && wide < rest * 1.12, t, 450);
  }

  readHands(hs, t) {
    const up = (h, tip, mid) => D(h[tip], h[0]) > D(h[mid], h[0]) * 1.12, info = hs.map((h) => ({ h, f: [up(h, 8, 6), up(h, 12, 10), up(h, 16, 14), up(h, 20, 18)], size: D(h[0], h[9]), c: { x: (h[0].x + h[9].x) / 2, y: (h[0].y + h[9].y) / 2 } }));
    const palm = info.filter((i) => i.f.filter(Boolean).length >= 3 && i.size > .1).sort((a, b) => b.size - a.size)[0];
    // slap: an open hand sweeping quickly sideways
    if (palm) { this.trail.push({ ...palm.c, t }); this.trail = this.trail.filter((p) => t - p.t < 420); const a = this.trail[0], b = palm.c, dx = b.x - a.x, dt = (t - a.t) / 1000; if (this.trail.length > 1 && dt > .04 && Math.abs(dx) > .3 && Math.abs(dx) / dt > 1.05 && Math.abs(dx) > Math.abs(b.y - a.y) * 1.3) { this.trail = []; return this.fire('slap', { dir: dx > 0 ? -1 : 1 }); } } else if (this.trail.length && t - this.trail.at(-1).t > 160) this.trail = [];
    const two = info.length === 2 && info[0].h, other = two && info[1].h;
    this.hold('heart', !!two && D(two[8], other[8]) < .075 && D(two[4], other[4]) < .085 && two[8].y < two[4].y - .05, t, 350);
    // two open palms: apart and still is a hug, meeting quickly is a clap
    const flat = (i) => i && i.f.filter(Boolean).length >= 3, gap = two && D(info[0].c, info[1].c) / Math.max(.05, (info[0].size + info[1].size) / 2);
    if (two && flat(info[0]) && flat(info[1])) { if (gap > 1.7) this.wide = t; if (gap < 1.05 && t - (this.wide || 0) < 900) { this.wide = 0; this.fire('clap'); } }
    this.hold('hug', two && flat(info[0]) && flat(info[1]) && gap > 2.2, t, 900);
    const one = info.find((i) => i.size > .07);
    // a fist that suddenly grows is a punch towards the camera
    const fist = one && !two && !one.f.some(Boolean) ? one : null; if (fist) { this.fists = [...(this.fists || []), { s: fist.size, t }].filter((q) => t - q.t < 480); const a = this.fists[0]; if (this.fists.length > 2 && fist.size > a.s * 1.42 && fist.size > .13) { this.fists = []; this.fire('punch'); } } else this.fists = [];
    // one palm, upright and still
    const still = palm && !two && palm.h[12].y < palm.h[0].y - palm.size && this.trail.length > 2 && this.trail.every((q) => Math.hypot(q.x - palm.c.x, q.y - palm.c.y) < .05); this.hold('raise', !!still && palm.f.every(Boolean), t, 1200);
    this.hold('tomato', !!one && !two && !one.f.some(Boolean) && one.h[4].y > one.h[3].y + .02 && one.h[4].y > one.h[5].y + one.size * .5, t, 500);
    this.hold('rock', !!one && !two && one.f[0] && !one.f[1] && !one.f[2] && one.f[3] && one.h[8].y < one.h[5].y, t, 500);
    this.hold('thumb', !!one && !two && !one.f.some(Boolean) && one.h[4].y < one.h[3].y - .02 && one.h[4].y < one.h[5].y - one.size * .5, t, 500);
    this.hold('peace', !!one && !two && one.f[0] && one.f[1] && !one.f[2] && !one.f[3] && D(one.h[8], one.h[12]) > one.size * .38 && one.h[8].y < one.h[5].y, t, 500);
  }
}
