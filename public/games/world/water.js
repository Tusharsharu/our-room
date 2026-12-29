// Water drawn after everything else, so it can bend and colour what lies under it.
import * as T from '/vendor/three/three.module.min.js';
import { LOOK, TONE, FOG } from './sky.js';
export function water(U, sea, amp) {
  const g = new T.BufferGeometry(), p = [0, 0, 0], ix = [], A = 128, R = []; for (let r = .6; r < 9000; r *= r < 40 ? 1.045 : r < 400 ? 1.055 : 1.18) R.push(r); R.forEach((r, k) => { for (let a = 0; a < A; a++) { const t = a / A * 6.2831853; p.push(Math.cos(t) * r, 0, Math.sin(t) * r); const b = 1 + k * A + a, c = 1 + k * A + (a + 1) % A; if (!k) ix.push(0, c, b); else { const d = b - A, e = c - A; ix.push(d, e, b, e, c, b); } } }); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix);
  const m = new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { ...U, uAmp: { value: amp }, uSea: U.uSea }, vertexShader: `uniform float uTime,uAmp,uSea,uWindK;uniform vec2 uWindD;uniform vec3 uCam;varying vec3 vW;varying vec3 vN;varying float vC;
    // four Gerstner waves: points move in circles, so crests sharpen
    void wave(vec2 q,float ang,float len,float a,float st,inout vec3 o,inout vec3 n){float c=cos(ang),s=sin(ang);vec2 d=vec2(uWindD.x*c-uWindD.y*s,uWindD.x*s+uWindD.y*c);float k=6.2831853/len,w=sqrt(9.8*k),f=k*dot(d,q)-w*uTime,S=sin(f),C=cos(f);o+=vec3(d.x*a*st*C,a*S,d.y*a*st*C);n-=vec3(d.x*k*a*C,st*k*a*S,d.y*k*a*C);}
    void main(){vec2 q=position.xz+uCam.xz;float r=length(position.xz),A=uAmp*(.45+.55*uWindK);vec3 o=vec3(0.),n=vec3(0.,1.,0.);wave(q,.0,31.,.24*A*exp(-r*.0012),.8,o,n);wave(q,.75,17.,.13*A*exp(-r*.003),.85,o,n);wave(q,-.6,9.3,.075*A*exp(-r*.007),.9,o,n);wave(q,1.9,4.7,.035*A*exp(-r*.015),.9,o,n);vW=vec3(q.x+o.x,uSea+o.y,q.y+o.z);vN=n;vC=o.y/max(.001,A);gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}`,
  fragmentShader: `uniform sampler2D tCol,tDep,uGust;uniform mat4 uInv;uniform vec3 uCam,uLit,uLitC,uAmb;uniform vec2 uRes,uWindD;uniform float uTime,uAmp,uWindK;varying vec3 vW;varying vec3 vN;varying float vC;${LOOK}${TONE}${FOG}
    vec3 back(vec2 u){vec4 f=uInv*vec4(vec3(u,texture2D(tDep,u).r)*2.-1.,1.);return f.xyz/f.w;}
    float rip(vec2 p){return texture2D(uGust,p*.13+uWindD*uTime*-.035).r+texture2D(uGust,p*.31+vec2(.3,-.2)*uTime*.05).r*.6+texture2D(uGust,p*.83-vec2(-.2,.3)*uTime*.07).r*.32;}
    void main(){vec2 u=gl_FragCoord.xy/uRes;vec3 V=vW-uCam;float r=length(V);V/=r;vec3 B=back(u);float br=distance(B,uCam);if(br<r-.02-r*.0008)discard;
      float k=exp(-r*.006)*(.35+.65*min(1.,uAmp)),e=.05;float a=rip(vW.xz),x=rip(vW.xz+vec2(e,0.))-a,z=rip(vW.xz+vec2(0.,e))-a;vec3 n=normalize(normalize(vN)+vec3(-x,0.,-z)*(1.5*k*(.5+.5*uWindK)));if(dot(n,-V)<.02)n=normalize(n-V*(.03-dot(n,V)));
      float th=max(0.,br-r);vec2 u2=u+n.xz*min(th*.05,.035)*vec2(1.,1.);u2=clamp(u2,.001,.999);vec3 B2=back(u2);if(distance(B2,uCam)<r)u2=u;else th=max(0.,distance(B2,uCam)-r); // refraction
      float dep=max(0.,vW.y-B.y);vec3 under=texture2D(tCol,u2).rgb,ab=exp(-vec3(.42,.085,.062)*min(th,60.)),sc=(uAmb*vec3(.10,.42,.48)+uLitC*vec3(.012,.075,.075)*max(uLit.y,.05)*2.)*.9;vec3 body=under*ab+sc*(1.-ab);body+=uLitC*vec3(.01,.1,.075)*max(0.,vC)*.35*max(0.,dot(V,uLit)); // depth colour
      vec3 R=reflect(V,n);R.y=abs(R.y)+.005;R=normalize(R);float F=.02+.98*pow(1.-max(0.,dot(n,-V)),5.);vec3 c=mix(body,sky(R),F); // Fresnel
      vec3 H=normalize(uLit-V);float nh=max(0.,dot(n,H)),g=pow(nh,420.)*7.+pow(nh,60.)*.12;c+=uLitC*g*(.5+a*.5)*3.; // sun glints
      float fn=texture2D(uGust,vW.xz*.45+uWindD*uTime*.03).r*texture2D(uGust,vW.xz*1.3-uWindD*uTime*.05).r*3.2,edge=1.-smoothstep(0.,.75,dep),wv=.5+.5*sin(dep*9.+uTime*1.6);float fo=smoothstep(.42,.9,fn+edge*.75*wv+edge*edge*.5)*edge*smoothstep(0.,.03,dep)+smoothstep(.26,.44,vC)*smoothstep(.7,1.15,fn)*.5*min(1.,uAmp)*k; // foam on the shore and the crests
      c=mix(c,(uLitC*.75*max(.15,uLit.y)+uAmb*1.1)*.95,clamp(fo,0.,1.)*.85);c=mix(texture2D(tCol,u).rgb,c,smoothstep(0.,.07,dep));gl_FragColor=vec4(tone(fog(c,V,r)),1.);}` });
  const o = new T.Mesh(g, m); o.frustumCulled = false; return o;
}
/* the same waves for things that float */
export const swell = (x, z, t, D, k, amp) => { let y = 0; for (const [g, l, a] of [[0, 31, .24], [.75, 17, .13], [-.6, 9.3, .075]]) { const c = Math.cos(g), s = Math.sin(g), dx = D.x * c - D.y * s, dz = D.x * s + D.y * c, q = 6.2831853 / l; y += a * amp * (.45 + .55 * k) * Math.sin(q * (dx * x + dz * z) - Math.sqrt(9.8 * q) * t); } return y; };
