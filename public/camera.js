// Camera looks: colour filters, auto refine, and background blur or replacement.
// Everything happens on this laptop. With no look chosen, the raw camera goes straight through.
export const FILTERS = {
  none: ['Natural', {}], fresh: ['Fresh', { sat: 1.12, con: 1.05, lift: .02 }], warm: ['Golden', { temp: .09, sat: 1.1, con: 1.04 }], cool: ['Cool', { temp: -.08, sat: .98, con: 1.05 }],
  film: ['Film', { temp: .035, sat: .86, con: 1.1, fade: .07, vig: .35, grain: .05 }], rose: ['Rose', { tint: .06, sat: 1.05, lift: .03, fade: .03 }], drama: ['Drama', { sat: .8, con: 1.28, vig: .5 }], mono: ['Mono', { sat: 0, con: 1.12, vig: .25 }], noir: ['Noir', { sat: 0, con: 1.42, vig: .6, grain: .07 }], candy: ['Candy', { tint: .04, temp: .03, sat: 1.32, lift: .03 }]
};
export const SCENES = { none: 'No change', soft: 'Slight blur', blur: 'Strong blur', silk: 'Silk', dusk: 'Dusk', rose: 'Rose', gold: 'Green and gold', hills: 'Hills', dunes: 'Dunes', night: 'Moonlight' };
const PICS = { silk: '/img/wl.jpg', dusk: '/img/wd.jpg', rose: '/img/w-anniversary.jpg', gold: '/img/w-appreciation.jpg', hills: '/img/bg-hills.jpg', dunes: '/img/bg-dunes.jpg', night: '/img/bg-night.jpg' };
export const sceneUrl = (k) => PICS[k];

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p*.5+.5; uv.y = 1.-uv.y; gl_Position = vec4(p,0,1); }`;
const FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D cam, mask, back; uniform vec2 px; uniform float refine, gain, useBack, temp, tint, sat, con, lift, fade, vig, grain, time;
float luma(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
float skin(vec3 c){ float cb = .5-.169*c.r-.331*c.g+.5*c.b, cr = .5+.5*c.r-.419*c.g-.081*c.b; return smoothstep(.09,.03,distance(vec2(cb,cr),vec2(.42,.60))); }
void main(){
  vec3 c = texture(cam, uv).rgb;
  if (refine > 0.) {
    float s = skin(c); vec3 sum = c; float w = 1.;
    for (int i = 0; i < 20; i++) { float a = float(i)*2.4, r = 1.5+float(i)*.42; vec3 q = texture(cam, uv+vec2(cos(a),sin(a))*r*px).rgb; float k = exp(-dot(q-c,q-c)*90.); sum += q*k; w += k; }
    c = mix(c, sum/w, s*refine*.85); c = c + (c - sum/w)*(1.-s)*.5*refine;
    c = pow(max(c, 0.), vec3(1./mix(1., gain, refine))); c = mix(c, c*c*(3.-2.*c), .12*refine);
  }
  if (useBack > 0.) { float m = smoothstep(.32,.74,texture(mask, uv).r); c = mix(texture(back, uv).rgb, c, m); }
  c.r += temp; c.b -= temp; c.g -= tint*.6; c.r += tint*.5; c.b += tint*.35;
  c = mix(vec3(luma(c)), c, sat); c = (c-.5)*con+.5+lift; c = c*(1.-fade)+fade;
  c *= 1.-vig*smoothstep(.35,.95,distance(uv,vec2(.5)));
  c += (fract(sin(dot(uv*(time+1.),vec2(12.9898,78.233)))*43758.5453)-.5)*grain;
  o = vec4(clamp(c,0.,1.),1);
}`;

const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
export const lib = (() => { const m = {}; return (src) => (m[src] ??= script(src)); })();

export class Camera {
  constructor(onTrack) { this.onTrack = onTrack; this.o = { filter: 'none', refine: 0, scene: 'none', own: null }; this.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true }); }
  get busy() { return this.o.filter !== 'none' || this.o.refine > 0 || this.o.scene !== 'none'; }

  attach(raw) { this.raw = raw; this.video.srcObject = raw ? new MediaStream([raw]) : null; if (raw) this.video.play().catch(() => {}); return this.choose(); }
  set(o) { Object.assign(this.o, o); this.pic = null; return this.choose(); }
  detach() { this.raw?.stop(); this.raw = null; this.halt(); this.video.srcObject = null; }
  halt() { this.tick?.terminate(); this.tick = null; this.out?.stop(); this.out = null; }

  async choose() {
    if (!this.raw) return;
    if (!this.busy) { this.halt(); return this.onTrack(this.raw); }
    if (!this.gl) this.build();
    if (this.o.scene !== 'none') this.segment();
    const k = this.o.scene, src = k === 'own' ? this.o.own : PICS[k];
    if (src) { const i = new Image(); i.onload = () => (this.pic = i); i.src = src; }
    if (!this.tick) {
      this.stream = this.canvas.captureStream(30); this.out = this.stream.getVideoTracks()[0];
      // a worker keeps time, so the picture keeps moving while you are in another tab
      this.tick = new Worker('/ticker.js'); this.tick.onmessage = () => this.draw(); this.draw(); this.onTrack(this.out);
    }
  }

  build() {
    const c = (this.canvas = document.createElement('canvas')); c.width = 1280; c.height = 720;
    const gl = (this.gl = c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' }));
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const pr = (this.pr = gl.createProgram()); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const l = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    this.tex = ['cam', 'mask', 'back'].map((n, i) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); gl.uniform1i(gl.getUniformLocation(pr, n), i); return t; });
    this.u = (n) => (this.us ??= {})[n] ?? (this.us[n] = gl.getUniformLocation(pr, n));
    const cv = (w, h) => { const k = document.createElement('canvas'); k.width = w; k.height = h; return k.getContext('2d', { willReadFrequently: w < 80 }); };
    this.frame = cv(1280, 720); this.maskC = cv(256, 144); this.backC = cv(640, 360); this.tiny = cv(32, 18); this.gain = 1; this.n = 0;
  }

  async segment() {
    if (this.seg) return; this.seg = 'loading';
    try {
      await lib('/vendor/seg/selfie_segmentation.js'); const s = new window.SelfieSegmentation({ locateFile: (f) => '/vendor/seg/' + f });
      s.setOptions({ modelSelection: 1, selfieMode: false });
      s.onResults((r) => { const m = this.maskC; m.globalAlpha = .7; m.globalCompositeOperation = 'source-over'; m.fillStyle = '#000'; m.fillRect(0, 0, 256, 144); m.filter = 'blur(1.5px)'; m.drawImage(r.segmentationMask, 0, 0, 256, 144); m.filter = 'none'; this.masked = true; });
      await s.initialize(); this.seg = s;
    } catch (e) { console.warn('background', e); this.seg = null; this.onError?.('Background change could not start on this laptop.'); }
  }

  draw() {
    const v = this.video, gl = this.gl; if (!v.videoWidth || v.readyState < 2) return; const t0 = performance.now();
    // a slow laptop gets fewer frames instead of a growing queue of them
    if (this.fence) { if (gl.clientWaitSync(this.fence, 0, 0) === gl.TIMEOUT_EXPIRED) return; gl.deleteSync(this.fence); this.fence = null; const took = t0 - this.began; this.rest = took > 70 ? t0 + took : 0; }
    if (t0 < this.rest) return; this.began = t0; this.n++;
    const W = 1280, H = 720, up1 = v.videoHeight > v.videoWidth, k = Math[up1 ? 'min' : 'max'](W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k, f = this.frame;
    if (up1) { f.fillStyle = '#141a28'; f.fillRect(0, 0, W, H); } // a phone held upright: all of it, not a slice
    f.drawImage(v, (W - w) / 2, (H - h) / 2, w, h);
    const up = (i, src) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
    up(0, f.canvas);
    if (this.o.refine && this.n % 15 === 1) { const t = this.tiny; t.drawImage(f.canvas, 0, 0, 32, 18); const d = t.getImageData(8, 2, 16, 14).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; const y = s / (d.length / 4) / 255; this.gain += (Math.min(1.7, Math.max(.9, Math.log(Math.max(.05, y)) / Math.log(.5))) - this.gain) * .3; }
    const sc = this.o.scene, useBack = sc !== 'none' && !!this.seg; // until the outline is ready only the new background shows, never the real room
    if (sc !== 'none' && this.seg?.send && !this.segBusy && this.n % 2 && t0 > (this.segRest || 0)) { this.segBusy = true; this.seg.send({ image: f.canvas }).catch(() => {}).finally(() => { this.segBusy = false; const e = performance.now(); if (e - t0 > 60) this.segRest = e + (e - t0); }); }
    if (useBack) {
      const b = this.backC;
      if (this.pic) { const q = Math.max(640 / this.pic.width, 360 / this.pic.height); b.filter = 'none'; b.drawImage(this.pic, (640 - this.pic.width * q) / 2, (360 - this.pic.height * q) / 2, this.pic.width * q, this.pic.height * q); }
      else if (sc === 'soft' || sc === 'blur') { b.filter = `blur(${sc === 'soft' ? 6 : 18}px)`; b.drawImage(f.canvas, -20, -12, 680, 384); }
      up(1, this.maskC.canvas); up(2, b.canvas);
    }
    const g = { temp: 0, tint: 0, sat: 1, con: 1, lift: 0, fade: 0, vig: 0, grain: 0, ...FILTERS[this.o.filter]?.[1] };
    for (const n in g) gl.uniform1f(this.u(n), g[n]);
    gl.uniform1f(this.u('refine'), this.o.refine); gl.uniform1f(this.u('gain'), this.gain); gl.uniform1f(this.u('useBack'), useBack ? 1 : 0); gl.uniform1f(this.u('time'), this.n % 97); gl.uniform2f(this.u('px'), 1 / W, 1 / H);
    gl.viewport(0, 0, W, H); gl.drawArrays(gl.TRIANGLES, 0, 3); this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  }
}
