const s = document.getElementById('s'), b = document.getElementById('b');
(async () => {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true }), { origins = [] } = await chrome.storage.local.get('origins');
  let here = null; try { const u = new URL(t.url); if (/^https?:$/.test(u.protocol)) here = u.origin; } catch {}
  const act = (off) => async () => { await chrome.runtime.sendMessage({ setup: { origin: here, off } }); close(); };
  if (here && origins.includes(here)) { s.textContent = 'On for this room. Share a tab and its controls appear in the room.'; b.textContent = 'Turn off here'; b.onclick = act(true); }
  else if (here) { s.textContent = `Is this your room? Then ${here} may control the tab you share. Do not turn this on for other sites.`; b.textContent = 'Turn on for this room'; b.onclick = act(false); }
  else { s.textContent = origins.length ? 'On for ' + origins.join(', ') : 'Open your room, then press this icon again.'; b.hidden = true; }
})();
