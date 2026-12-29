(async () => {
  const t = document.getElementById('t'), q = new URLSearchParams(location.search), s = JSON.parse(localStorage.getItem('room.spotify.v') || 'null'); localStorage.removeItem('room.spotify.v');
  if (!q.get('code') || !s || q.get('state') !== s.state) return void (t.textContent = 'Spotify was not connected. Close this window and try again.');
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: location.origin + '/spotify.html', client_id: s.id, code_verifier: s.v }) });
  if (!r.ok) return void (t.textContent = 'Spotify refused the connection. Check the redirect address in your Spotify app.');
  const j = await r.json(); localStorage.setItem('room.spotify', JSON.stringify({ a: j.access_token, r: j.refresh_token, until: Date.now() + j.expires_in * 1000 })); t.textContent = 'Spotify is connected. You can close this window.'; setTimeout(() => close(), 900);
})();
