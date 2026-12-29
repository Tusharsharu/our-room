// Lanterns to let go while the room gets ready. Goes in by itself as soon as the server answers.
(() => {
  const $ = (s) => document.querySelector(s), c = $('#sky'), x = c.getContext('2d'), calm = matchMedia('(prefers-reduced-motion:reduce)').matches; let W, H, D, all = [], wind = 0, px = null, sent = 0, last = performance.now(), began = Date.now(), done = false;
  let name = ''; try { name = (JSON.parse(localStorage.getItem('room.name')) || '').split(' ')[0]; } catch {} if (name) $('#title').textContent = `Getting your room ready, ${name}`;
  const size = () => { D = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; c.width = W * D; c.height = H * D; }; size(); addEventListener('resize', size);
  // one lantern drawn once, then stamped
  const art = document.createElement('canvas'); art.width = art.height = 256; { const a = art.getContext('2d'); let g = a.createRadialGradient(128, 132, 6, 128, 132, 126); g.addColorStop(0, 'rgba(255,186,96,.55)'); g.addColorStop(.4, 'rgba(255,150,60,.16)'); g.addColorStop(1, 'rgba(255,140,50,0)'); a.fillStyle = g; a.fillRect(0, 0, 256, 256);
    g = a.createLinearGradient(0, 84, 0, 176); g.addColorStop(0, '#d9742c'); g.addColorStop(.55, '#f7a64a'); g.addColorStop(1, '#ffe7ae'); a.fillStyle = g; a.beginPath(); a.moveTo(98, 100); a.bezierCurveTo(100, 78, 156, 78, 158, 100); a.bezierCurveTo(163, 130, 156, 152, 148, 172); a.lineTo(108, 172); a.bezierCurveTo(100, 152, 93, 130, 98, 100); a.fill();
    a.strokeStyle = 'rgba(120,50,15,.35)'; a.lineWidth = 1.5; for (const k of [114, 128, 142]) { a.beginPath(); a.moveTo(128 + (k - 128) * .9, 84); a.quadraticCurveTo(k + (k - 128) * .5, 128, k, 172); a.stroke(); } a.fillStyle = '#6b3010'; a.fillRect(107, 171, 42, 4); }
  const add = (X, Y, own) => { const z = own ? .75 + Math.random() * .35 : .22 + Math.random() * .4; all.push({ x: X, y: Y, z, vx: 0, vy: own ? -8 : -14 * z, p: Math.random() * 7, own, a: own ? 0 : 1 }); if (all.length > 140) all.splice(all.findIndex((l) => !l.own), 1); };
  for (let i = 0; i < 14; i++) add(Math.random() * W, Math.random() * H * .75);
  const let1 = (X, Y) => { add(X, Y, true); sent++; $('#line').textContent = sent > 2 ? 'Move to make a breeze' : 'Tap anywhere to let a lantern go'; $('#count').textContent = `${sent} ${sent === 1 ? 'lantern' : 'lanterns'} from you`; };
  let held = 0; c.addEventListener('pointerdown', (e) => { let1(e.clientX, e.clientY); clearInterval(held); px = [e.clientX, e.clientY]; held = setInterval(() => px && let1(px[0] + (Math.random() - .5) * 60, px[1]), 260); }); for (const k of ['pointerup', 'pointercancel', 'blur']) addEventListener(k, () => clearInterval(held));
  addEventListener('pointermove', (e) => { if (px) wind = Math.max(-90, Math.min(90, wind + (e.clientX - px[0]) * .35)); px = [e.clientX, e.clientY]; }); c.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) let1(W * (.2 + Math.random() * .6), H * .72); } });
  function draw(now) {
    const dt = Math.min(.05, (now - last) / 1000), t = now / 1000; last = now; wind *= Math.exp(-dt * .9); x.setTransform(D, 0, 0, D, 0, 0); x.clearRect(0, 0, W, H); all.sort((a, b) => a.z - b.z);
    for (const l of all) { l.a = Math.min(1, l.a + dt * 2.5); l.vy += ((calm ? -9 : -26) * l.z - l.vy) * dt * .8; l.vx += (wind * l.z + (calm ? 0 : Math.sin(t * .5 + l.p) * 7) - l.vx) * dt * 1.4; l.x += l.vx * dt; l.y += l.vy * dt; if (l.x < -80) l.x = W + 70; if (l.x > W + 80) l.x = -70;
      if (l.y < -90) { if (l.own) { l.gone = true; continue; } l.y = H + 60; l.x = Math.random() * W; } const s = 150 * l.z; x.save(); x.globalAlpha = l.a * (.86 + Math.sin(t * 5 + l.p * 3) * .07) * Math.min(1, .45 + l.z); x.translate(l.x, l.y); x.rotate(Math.max(-.3, Math.min(.3, l.vx * .006))); x.drawImage(art, -s / 2, -s / 2, s, s); x.restore(); }
    all = all.filter((l) => !l.gone); requestAnimationFrame(draw);
  } requestAnimationFrame(draw);
  async function look() {
    let up = false; try { const r = await fetch('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(9000) }); up = (await r.text()).trim() === 'ok'; } catch {}
    if (up && !done) { done = true; navigator.serviceWorker?.controller?.postMessage('ready'); $('#title').textContent = 'Your room is ready'; $('#line').textContent = 'Going in'; $('#count').textContent = ''; setTimeout(() => document.body.classList.add('bye'), 700); return setTimeout(() => (location.pathname === '/wait.html' ? location.replace('/') : location.reload()), 1400); }
    const s = (Date.now() - began) / 1000; if (!navigator.onLine) $('#line').textContent = 'You are offline. We go in as soon as you are back.'; else if (s > 100) $('#line').textContent = 'This is taking longer than usual. You can stay, or try again in a few minutes.'; setTimeout(look, 2000);
  } setTimeout(look, 800);
})();
