// Places with a designed form. Each returns [height, 0..1], where 1 means the endless world has taken over.
import { sm, clamp, lerp } from './noise.js';
export const pathX = (z) => 13 * Math.sin(z * .034) + 5 * Math.sin(z * .083 + 1), RIVER = 40, TOP = -104;
const vb = (z) => 2 + (1 - sm(-8, 26, z)) * 8 + (1 - sm(-62, -36, z)) * 6 + (1 - sm(-98, -72, z)) * 11;
export const SHAPES = {
  // the valley of The Long Way Home
  valley: (N) => (x, z) => {
    const d = Math.abs(x - pathX(z)), top = 1 - sm(-98, -86, z), wide = 17 + top * 12 + (N(z * .05, 3) * .5 + .5) * 7; let y = vb(z) + N.fbm(x * .05, z * .05, 4) * 3.2 * sm(2, 9, d) * (1 - top * .8); y += sm(wide, wide + 34, d) * (24 + (N.fbm(x * .03 + 5, z * .03, 4) + .5) * 26) * (1 - top * .75);
    y -= Math.exp(-(((z - RIVER - Math.sin(x * .06) * 3) / 6.5) ** 2)) * (3.6 + sm(wide, wide + 30, d) * 38); if (z > 112) y += sm(112, 135, z) * 30; const north = 1 - sm(-215, -114, z), side = sm(70, 190, Math.abs(x)); y = lerp(y, -9 + N.fbm(x / 90, z / 90, 3) * 5, north); const k = Math.max(sm(128, 260, z), lerp(side, sm(900, 1700, Math.hypot(x, z + 114)), 1 - sm(-150, -100, z))); return [y, k];
  },
  // the bay of Coast Run: sea to the south, hills to the north
  coast: (N) => (x, z) => { const cz = z - 14 - (N(x * .012, 5) * .5 + .5) * 26, sea = sm(0, 62, cz), hill = (N.fbm(x * .0052 + 9, z * .0052, 5) + .42) * 105 * clamp((-z + 22) / 190, .07, 1.5); return [lerp(6 + hill, -9, sea), sm(420, 900, Math.hypot(x - 60, (z + 130) * 1.05))]; },
  // a green shelf above the sea, for the tables and the courts
  terrace: (N) => (x, z) => { const d = Math.hypot(x, z), n = N.fbm(x / 60, z / 60, 4), front = sm(34, 190, -z + x * .35); let y = 46 + n * 9 * sm(14, 60, d) - front * (58 + n * 10); y += sm(40, 260, z) * 70 * (.6 + N.ridged(x / 420, z / 420, 4)); return [y, sm(420, 900, d)]; }
};
export const SHAPE_PATH = { valley: (x, z) => 1 - sm(.7, 2.3, Math.abs(x - pathX(z) - Math.sin(z * .3) * .4)) * 1 };
