// Terrain on screen: a quadtree of chunks around the camera, one shared grid, and the splat-mapped material.
import * as T from '/vendor/three/three.module.min.js';
const SEG = 64, LEAF = 128, ROOT = 4096;
export const NOISE = `float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}`;
function grid() {
  const n = SEG + 1, p = [], ix = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) p.push(i / SEG, 0, j / SEG); const E = [(i) => [i / SEG, 0], (i) => [i / SEG, 1], (i) => [0, i / SEG], (i) => [1, i / SEG]], S = [(i) => i, (i) => (n - 1) * n + i, (i) => i * n, (i) => i * n + n - 1];
  for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = j * n + i; ix.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); } E.forEach((f, e) => { const b = n * n + e * n; for (let i = 0; i < n; i++) { const [x, z] = f(i); p.push(x, 0, z); if (i < SEG) { const u = S[e](i), v = S[e](i + 1), q = [u, v, b + i, v, b + i + 1, b + i]; ix.push(...(e === 0 || e === 3 ? q : [q[1], q[0], q[2], q[4], q[3], q[5]])); } } });
  return [new T.BufferAttribute(new Float32Array(p), 3), new T.BufferAttribute(new Uint16Array(ix), 1)];
}
export function groundMaterial(U) {
  const m = new T.MeshStandardMaterial({ roughness: .95, metalness: 0 }); m.customProgramCacheKey = () => 'world-ground';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uDet: U.uDet, uSplit: U.uSplit, uCam: U.uCam, uOn: U.uSplatOn, uSea: U.uSea });
    s.vertexShader = 'attribute vec2 aH;attribute vec4 aN;attribute vec4 aS;uniform float uSplit;uniform vec3 uCam;varying vec3 vW;varying vec4 vS;varying float vWet;varying vec3 vN;\n' + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal=normalize(aN.xyz);').replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal=(viewMatrix*vec4(objectNormal,0.)).xyz;').replace('#include <begin_vertex>', `
      float sz=length(modelMatrix[0].xyz);vec3 transformed=vec3(position.x,0.,position.z);vec2 q=(modelMatrix*vec4(transformed,1.)).xz;
      // slide into the coarser shape before the coarser chunk takes over, so nothing pops
      float far=sz*2.*uSplit,md=distance(vec3(q.x,aH.x,q.y),uCam);transformed.y=mix(aH.x,aH.y,smoothstep(far*.6,far*.9,md));
      vW=vec3(q.x,transformed.y,q.y);vS=aS;vWet=aN.w/.787;vN=objectNormal;`);
    s.fragmentShader = `uniform mediump sampler2DArray uDet;uniform vec3 uCam;uniform float uOn,uSea;varying vec3 vW;varying vec4 vS;varying float vWet;varying vec3 vN;float gH;
      // each layer is read at two turned sizes and mixed, so the eye finds no repeat
      vec4 lay(float l,vec2 p,float f){mat2 r=mat2(.8,.6,-.6,.8);vec4 a=texture(uDet,vec3(p*.33,l)),b=texture(uDet,vec3(r*p*.117+.37,l)),c=texture(uDet,vec3(r*r*p*.0103+.71,l));float k=smoothstep(.3,.7,c.a);return mix(mix(a,b,.25+.4*k),mix(b,c,.55),f);}
      vec3 lin(vec3 c){return c*c*(c*.305+.682)+c*.0125;}\n` + s.fragmentShader.replace('#include <map_fragment>', `
      float dist=distance(vW,uCam),far=smoothstep(18.,150.,dist);vec3 n=normalize(vN),w3=pow(abs(n),vec3(5.));w3/=w3.x+w3.y+w3.z;
      vec4 g=lay(0.,vW.xz,far),d=lay(1.,vW.xz,far),s=lay(3.,vW.xz,far),sn=lay(4.,vW.xz,far);vec4 rk=lay(2.,vW.zy,far)*w3.x+lay(2.,vW.xz,far)*w3.y+lay(2.,vW.xy,far)*w3.z; // triplanar on cliffs
      vec4 S=vS;float snow=max(0.,1.-S.x-S.y-S.z-S.w);vec4 e=max(S,0.);
      vec4 hh=vec4(g.a,d.a,rk.a,s.a)+e*1.6;float hs=sn.a+snow*1.6;float mx=max(max(max(hh.x*step(.01,e.x),hh.y*step(.01,e.y)),max(hh.z*step(.01,e.z),hh.w*step(.01,e.w))),hs*step(.01,snow))-.34;
      vec4 b=max(hh-mx,0.)*step(.01,e);float bs=max(hs-mx,0.)*step(.01,snow);float t=b.x+b.y+b.z+b.w+bs+1e-4;b/=t;bs/=t; // the higher grain wins at a border
      vec3 gc=lin(g.rgb)*mix(vec3(1.18,1.04,.72),vec3(.72,.98,.7),smoothstep(-.7,.7,vWet));vec3 col=gc*b.x+lin(d.rgb)*b.y+lin(rk.rgb)*b.z+lin(s.rgb)*b.w+lin(sn.rgb)*bs;gH=(g.a*b.x+d.a*b.y+rk.a*b.z*1.6+s.a*b.w*.5+sn.a*bs*.4)*(1.-far*.8);
      {float big=texture(uDet,vec3(vW.xz*.0021+vW.y*.0013,2.)).a,band=texture(uDet,vec3(vec2(vW.x+vW.z,vW.y*3.5)*.006,2.)).a;col*=mix(1.,.5+big*.55+band*.45,e.z*.8+snow*.12+.18);}
      float wetSand=1.-smoothstep(uSea+.1,uSea+1.1,vW.y);col*=mix(1.,.52,wetSand);diffuseColor.rgb=mix(vec3(.32,.34,.33),col,uOn);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.95,.45,wetSand*.8);').replace('#include <normal_fragment_maps>', `
      {vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition),r1=cross(py,normal),r2=cross(normal,px);float dt=dot(px,r1);float hx=dFdx(gH)*.13*uOn,hy=dFdy(gH)*.13*uOn;vec3 gr=sign(dt)*(hx*r1+hy*r2);normal=normalize(abs(dt)*normal-gr);}`);
  }; return m;
}
export class Ground {
  constructor(c, jobs, U, mat) { this.c = c; this.jobs = jobs; this.U = U; this.mat = mat; this.group = new T.Group(); [this.pos, this.ix] = grid(); this.nodes = new Map(); this.pool = []; this.shown = new Set(); this.freeze = false; this.last = null; this.view = 4000; this.split = 1.6; this.ready = 0; this.queue = []; this.made = 0; }
  node(x, z, s) { const k = s + ':' + x + ':' + z; let n = this.nodes.get(k); if (!n) this.nodes.set(k, (n = { k, x, z, s, st: 0, mesh: null, used: 0 })); n.used = this.tick; return n; }
  want(n, d) { if (n.st) return; n.st = 1; n.d = d; this.queue.push(n); }
  flush() { this.queue.sort((a, b) => a.d - b.d); while (this.queue.length && this.jobs.free('chunk')) { const n = this.queue.shift(); this.jobs.run('chunk', { x0: n.x, z0: n.z, size: n.s }).then((r) => { this.arrived ??= []; this.arrived.push([n, r]); }, () => (n.st = 0)); } }
  build(n, r) { // meshes are reused; only the numbers inside change
    let m = this.pool.pop(); if (!m) { const g = new T.BufferGeometry(); g.setAttribute('position', this.pos); g.setIndex(this.ix); g.setAttribute('aH', new T.BufferAttribute(new Float32Array(r.h.length), 2)); g.setAttribute('aN', new T.BufferAttribute(new Int8Array(r.N.length), 4, true)); g.setAttribute('aS', new T.BufferAttribute(new Uint8Array(r.S.length), 4, true)); g.boundingSphere = new T.Sphere(); m = new T.Mesh(g, this.mat); m.receiveShadow = true; this.group.add(m); this.made++; }
    const g = m.geometry; for (const [k, v] of [['aH', r.h], ['aN', r.N], ['aS', r.S]]) { g.attributes[k].array.set(v); g.attributes[k].needsUpdate = true; } m.position.set(n.x, 0, n.z); m.scale.set(n.s, 1, n.s); const mid = (r.lo + r.hi) / 2; g.boundingSphere.center.set(.5, mid, .5); g.boundingSphere.radius = .7072 + (r.hi - r.lo) / 2 / n.s; m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.updateMatrix(); m.visible = false; n.mesh = m; n.lo = r.lo; n.hi = r.hi; n.st = 2; this.ready++;
  }
  drop(n) { if (n.mesh) { n.mesh.visible = false; this.pool.push(n.mesh); this.ready--; } this.nodes.delete(n.k); }
  update(p) {
    this.tick = (this.tick || 0) + 1; let n = 0; while (this.arrived?.length && n++ < 3) { const [a, r] = this.arrived.shift(); if (this.nodes.has(a.k)) this.build(a, r); } if (this.freeze && this.last) return;
    if (!n && this.last && Math.hypot(p.x - this.last.x, p.z - this.last.z, (p.y - this.last.y) * .5) < 6 && !this.queue.length && this.tick % 20) return; this.last = p.clone(); const show = new Set(), K = this.split, dist = (x, z, s) => Math.hypot(Math.max(x - p.x, 0, p.x - x - s), Math.max(z - p.z, 0, p.z - z - s)); for (const q of this.queue) q.st = 0; this.queue = [];
    const walk = (x, z, s) => { const d = dist(x, z, s); if (d > this.view) return true; const a = this.node(x, z, s); if (s > LEAF && d < s * K) { const h = s / 2, kids = [[x, z], [x + h, z], [x, z + h], [x + h, z + h]], keep = [...show], ok = kids.map(([u, v]) => walk(u, v, h)); if (ok.every(Boolean)) return true; if (a.st === 2) { show.clear(); keep.forEach((v) => show.add(v)); show.add(a); return true; } this.want(a, d - s); return false; } if (a.st === 2) { show.add(a); return true; } this.want(a, d); return this.kids(a, show); };
    const rx = Math.floor(p.x / ROOT), rz = Math.floor(p.z / ROOT); this.full = true; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (!walk((rx + i) * ROOT, (rz + j) * ROOT, ROOT)) this.full = false;
    for (const a of this.shown) if (!show.has(a) && a.mesh) a.mesh.visible = false; for (const a of show) a.mesh.visible = true; this.shown = show; this.flush(); if (this.nodes.size > 420) for (const a of [...this.nodes.values()].sort((a, b) => a.used - b.used).slice(0, 60)) if (!show.has(a) && a.st !== 1 && a.used < this.tick - 30) this.drop(a);
  }
  kids(a, show) { if (a.s <= LEAF) return false; const h = a.s / 2, l = [[0, 0], [h, 0], [0, h], [h, h]].map(([i, j]) => this.nodes.get(h + ':' + (a.x + i) + ':' + (a.z + j))); if (l.every((q) => q?.st === 2)) { l.forEach((q) => { q.used = this.tick; show.add(q); }); return true; } return false; }
  near(p) { for (const a of this.shown) if (a.s === LEAF && p.x >= a.x && p.x <= a.x + a.s && p.z >= a.z && p.z <= a.z + a.s) return true; return false; }
}
/* ---------- roads: one strip per spline piece, with the same samples the ground was shaped by ---------- */
const road = () => { const c = document.createElement('canvas'); c.width = 256; c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#57575a'; x.fillRect(0, 0, 256, 512); for (let i = 0; i < 30000; i++) { const k = 58 + Math.random() * 66; x.fillStyle = `rgba(${k},${k},${k + 2},.42)`; x.fillRect(Math.random() * 256, Math.random() * 512, 1.4, 1.4); } for (const u of [.27, .73]) { const g = x.createLinearGradient((u - .13) * 256, 0, (u + .13) * 256, 0); g.addColorStop(0, 'rgba(24,24,26,0)'); g.addColorStop(.5, 'rgba(24,24,26,.34)'); g.addColorStop(1, 'rgba(24,24,26,0)'); x.fillStyle = g; x.fillRect((u - .13) * 256, 0, 67, 512); } x.fillStyle = '#dedbd0'; x.fillRect(9, 0, 5, 512); x.fillRect(242, 0, 5, 512); x.fillRect(125.500, 0, 5, 220); const t = new T.CanvasTexture(c); t.wrapS = T.ClampToEdgeWrapping; t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 12; return t; };
export class Roads {
  constructor(ter) { this.ter = ter; this.group = new T.Group(); this.live = new Map(); this.mat = new T.MeshStandardMaterial({ map: road(), roughness: .88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); this.disc = new T.MeshStandardMaterial({ color: '#4b4b4e', roughness: .9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }); }
  update(p, R) {
    if (this.at && Math.hypot(p.x - this.at.x, p.z - this.at.z) < 90) return; this.at = p.clone(); const L = this.ter.pieces(p.x, p.z, R), [ox, oy, oz] = this.ter.offset; for (const [k, m] of this.live) if (!L.has(k)) { this.group.remove(m); m.traverse((o) => o.geometry?.dispose()); this.live.delete(k); }
    for (const [k, S] of L) { if (this.live.has(k) || S.bare) continue; const pos = [], nor = [], uv = [], ix = [], len = S.s[S.n - 1], rep = Math.max(1, Math.round(len / 10)) / len; for (let i = 0; i < S.n; i++) { for (const u of [-1, 0, 1]) { const l = u * S.half, y = S.y[i] + l * S.b[i] + .045; pos.push(S.x[i] - S.tz[i] * l - ox, y - oy, S.z[i] + S.tx[i] * l - oz); const q = Math.hypot(1, S.b[i]); nor.push(S.tz[i] * S.b[i] / q, 1 / q, -S.tx[i] * S.b[i] / q); uv.push(u / 2 + .5, S.s[i] * rep); } if (i < S.n - 1) { const a = i * 3; for (const b of [a, a + 1]) ix.push(b, b + 1, b + 3, b + 1, b + 4, b + 3); } }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); const m = new T.Mesh(g, this.mat); this.mat.side = T.DoubleSide; m.receiveShadow = true; const G = new T.Group(); G.add(m); if (S.cross) [0, S.n - 1].forEach((i, q) => { if (!S.cross[q]) return; const d = new T.Mesh(new T.CircleGeometry(S.half * 1.55, 28).rotateX(-Math.PI / 2), this.disc); d.position.set(S.x[i] - ox, S.y[i] - oy + .055, S.z[i] - oz); d.receiveShadow = true; G.add(d); }); this.group.add(G); this.live.set(k, G); }
  }
}
