// Runs inside a sealed frame. Pictures come in, face and hand points go out.
(async () => {
  const say = (o) => parent.postMessage(o, '*'); let face, hands;
  try {
    const f = new FaceMesh({ locateFile: (n) => '/vendor/face/' + n }), h = new Hands({ locateFile: (n) => '/vendor/hands/' + n });
    f.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: .5, minTrackingConfidence: .5 }); h.setOptions({ maxNumHands: 2, modelComplexity: 0, minDetectionConfidence: .55, minTrackingConfidence: .5 });
    f.onResults((r) => (face = r.multiFaceLandmarks?.[0] || null)); h.onResults((r) => (hands = r.multiHandLandmarks || []));
    await f.initialize(); await h.initialize();
    const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }), x = c.getContext('2d');
    onmessage = async ({ data, source }) => {
      if (source !== parent) return; face = undefined; hands = []; x.drawImage(data.pic, 0, 0); data.pic.close();
      try { await h.send({ image: c }); if (data.face) await f.send({ image: c }); } catch {} say({ hands, face });
    };
    say({ ready: true });
  } catch (e) { say({ error: String(e) }); }
})();
