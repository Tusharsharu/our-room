// Talks to the Tab Remote extension. A web page is never allowed to touch another tab by itself, so this small helper does it.
let on = false, n = 0, tell = () => {}; const wait = new Map();
const ask = (cmd, arg) => new Promise((ok) => { const id = ++n; wait.set(id, ok); postMessage({ app: 'our-room', id, cmd, arg }, location.origin); setTimeout(() => { if (wait.delete(id)) ok(null); }, 2500); });
const up = () => { if (!on) { on = true; tell(); } };
export function init(changed) {
  tell = changed;
  addEventListener('message', (e) => { if (e.source !== window || e.origin !== location.origin || e.data?.ext !== 'our-room') return; if (e.data.hello) return void ask('ping').then((r) => r && up()); wait.get(e.data.id)?.(e.data.res); wait.delete(e.data.id); });
  ask('ping').then((r) => r && up());
}
export const ready = () => on;
export const list = async () => (await ask('tabs')) || [];
export const use = (id) => ask('use', id);
export const state = () => ask('state');
export const run = (cmd) => on && ask('run', cmd);
