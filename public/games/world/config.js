// Every setting of the shared world lives here. Games pass only what they want different.
export const CONFIG = {
  seed: 1207, quality: 'medium', time: 16.6, dayMinutes: 24, // minutes for a full day; 0 keeps the sun still
  sea: 0, beach: 1, waves: 1, wind: { dir: 35, strength: 1 }, clouds: .5, haze: 1,
  roads: { grid: true, spacing: 640, half: 3.6 }, amp: 1, shape: null, offset: [0, 0, 0], pads: [], clear: [], loops: [], trees: 1, grass: 1,
  on: { terrain: true, stream: true, roads: true, splat: true, scatter: true, water: true, wind: true, clouds: true, sky: true, ik: true }
};
export const QUALITY = {
  low: { view: 2400, split: 1.25, grass: 34, trees: 420, cloudScale: .22, cloudSteps: 14, shadow: 1024, samples: 0, water: 90, pixel: 1 },
  medium: { view: 4200, split: 1.6, grass: 58, trees: 700, cloudScale: .3, cloudSteps: 24, shadow: 2048, samples: 2, water: 140, pixel: 1.35 },
  high: { view: 6200, split: 2.1, grass: 88, trees: 1100, cloudScale: .5, cloudSteps: 40, shadow: 3072, samples: 4, water: 200, pixel: 2 }
};
export const settle = (o = {}) => { const c = { ...CONFIG, ...o, wind: { ...CONFIG.wind, ...o.wind }, roads: { ...CONFIG.roads, ...o.roads }, on: { ...CONFIG.on, ...o.on } }; try { const s = JSON.parse(localStorage.getItem('room.world') || '{}'); if (QUALITY[s.quality]) c.quality = s.quality; else if (matchMedia('(pointer:coarse)').matches) c.quality = 'low'; } catch {} return c; };
export const remember = (o) => { try { localStorage.setItem('room.world', JSON.stringify({ ...JSON.parse(localStorage.getItem('room.world') || '{}'), ...o })); } catch {} };
