// Runs only on the one site you connected.
if (!window.__roomBridge) {
  window.__roomBridge = true;
  addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.app !== 'our-room') return;
    let res = null; try { res = await chrome.runtime.sendMessage({ cmd: e.data.cmd, arg: e.data.arg }); } catch {}
    postMessage({ ext: 'our-room', id: e.data.id, res }, location.origin);
  });
  postMessage({ ext: 'our-room', hello: true }, location.origin);
}
