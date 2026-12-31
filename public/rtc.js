// Direct browser-to-browser calls. Every pair keeps four fixed lanes, so sharing or
// switching a camera only swaps a track and never interrupts the voice.
export const MIC = 0, CAM = 1, SHARE_AUDIO = 2, SHARE_VIDEO = 3;
const KINDS = ['audio', 'video', 'audio', 'video'];

// Music and films need stereo; browsers default to speech settings.
const stereo = (sdp) => {
  const pt = sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1];
  return pt ? sdp.replace(new RegExp(`a=fmtp:${pt} ([^\r\n]*)`, 'g'), (_, v) => `a=fmtp:${pt} ${v.replace(/;?(sprop-stereo|stereo|maxaveragebitrate)=\d+/g, '')};stereo=1;sprop-stereo=1;maxaveragebitrate=192000`) : sdp;
};

// How sharp a shared tab or film goes out: height, and the upload it wants. It climbs while the connection has room.
export const RUNGS = [[540, 1.8e6], [720, 3.5e6], [1080, 8e6], [1440, 14e6], [2160, 26e6]];
// VP9 keeps far more detail than the default at the same speed; others stay as a fallback
const sharp = (t) => { try { const all = RTCRtpReceiver.getCapabilities('video').codecs, vp9 = all.filter((c) => /vp9/i.test(c.mimeType) && !/profile-id=[1-9]/.test(c.sdpFmtpLine || '')); if (vp9.length) t.setCodecPreferences([...vp9, ...all.filter((c) => !vp9.includes(c))]); } catch {} };

export class Mesh {
  constructor({ ice, send, onStream, onQuality, onLink, onData }) {
    Object.assign(this, { ice, send, onStream, onQuality, onLink, onData });
    this.peers = new Map(); this.local = [null, null, null, null]; this.saver = false; this.want = 'auto';
    this.timer = setInterval(() => this.measure(), 3000);
  }

  set(lane, track) {
    this.local[lane] = track || null; if (lane === SHARE_VIDEO) for (const p of this.peers.values()) p.rung = p.up = p.down = p.hold = undefined;
    for (const p of this.peers.values()) p.tx?.[lane]?.sender.replaceTrack(this.local[lane]).catch(() => {});
    this.tune();
  }

  peer(id, caller) {
    const pc = new RTCPeerConnection({ iceServers: this.ice, bundlePolicy: 'max-bundle' });
    const p = { id, pc, caller, chain: Promise.resolve(), cam: new MediaStream(), share: new MediaStream(), early: [] };
    this.peers.set(id, p);
    // a quick side lane for game moves; losing one is fine, the next is already on its way
    p.dc = pc.createDataChannel('g', { negotiated: true, id: 5, ordered: false, maxRetransmits: 0 }); p.dc.onmessage = (e) => { try { this.onData(id, JSON.parse(e.data)); } catch {} };
    p.dc.onclose = () => { if (this.peers.get(id) === p) this.onLink?.(id, 'closed'); }; // the other page let go of the call
    pc.onicecandidate = (e) => e.candidate && this.send(id, { ice: e.candidate });
    pc.ontrack = (e) => {
      const lane = pc.getTransceivers().indexOf(e.transceiver); if (lane < 0) return;
      if (lane > 1) try { e.receiver.jitterBufferTarget = 200; } catch {} // a film may arrive a blink later if that keeps it smooth
      (lane < 2 ? p.cam : p.share).addTrack(e.track); this.onStream(id, p);
    };
    pc.onconnectionstatechange = () => {
      this.onLink?.(id, pc.connectionState);
      if (pc.connectionState === 'connected') this.tune();
      if (pc.connectionState === 'failed' && p.caller) this.offer(p, true);
    };
    return p;
  }

  live(id) { return this.peers.get(id)?.pc.connectionState === 'connected'; }
  // start one pair afresh. Only one side may call, so the other one asks for it
  renew(id, mine) { if (mine) this.call(id, true); else this.send(id, { again: true }); }

  async call(id, fresh) {
    this.drop(id);
    const p = this.peer(id, true);
    p.tx = KINDS.map((k, i) => p.pc.addTransceiver(this.local[i] || k, { direction: 'sendrecv' })); sharp(p.tx[SHARE_VIDEO]);
    await this.offer(p, false, fresh);
  }

  offer(p, restart, fresh) {
    return (p.chain = p.chain.then(async () => {
      await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: !!restart }));
      this.send(p.id, { sdp: p.pc.localDescription, fresh });
    }).catch((e) => console.warn('offer', e)));
  }

  signal(id, d) {
    if (d.again) return void this.call(id, true);
    if (d.fresh) this.drop(id);
    let p = this.peers.get(id);
    if (d.sdp?.type === 'offer' && !p) p = this.peer(id, false);
    if (!p) return;
    p.chain = p.chain.then(async () => {
      if (d.sdp) {
        await p.pc.setRemoteDescription({ type: d.sdp.type, sdp: stereo(d.sdp.sdp) });
        for (const c of p.early.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
        if (d.sdp.type === 'offer') {
          p.tx = p.pc.getTransceivers().slice(0, 4); if (p.tx[SHARE_VIDEO]) sharp(p.tx[SHARE_VIDEO]);
          await Promise.all(p.tx.map((t, i) => { t.direction = 'sendrecv'; return t.sender.replaceTrack(this.local[i]); }));
          await p.pc.setLocalDescription(await p.pc.createAnswer());
          this.send(id, { sdp: p.pc.localDescription });
        }
      } else if (d.ice) { if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.ice).catch(() => {}); else p.early.push(d.ice); }
    }).catch((e) => console.warn('signal', e));
  }

  // returns the people it could not reach directly
  say(o) { const s = JSON.stringify(o); let miss = 0; for (const p of this.peers.values()) if (p.dc?.readyState === 'open') { if (p.dc.bufferedAmount < 60e3) p.dc.send(s); } else miss++; return miss; }

  drop(id) { const p = this.peers.get(id); if (p) { p.pc.onconnectionstatechange = p.dc.onclose = null; this.peers.delete(id); p.pc.close(); } }
  close() { clearInterval(this.timer); for (const id of [...this.peers.keys()]) this.drop(id); }

  setSaver(on) { this.saver = on; this.tune(); }

  setShare(want) { this.want = want; for (const p of this.peers.values()) p.rung = undefined; this.tune(); }
  // the best step worth sending: never more than the tab itself has, never more than was asked for
  top() { const h = this.local[SHARE_VIDEO]?.getSettings?.().height || 1080, cap = this.want === 'auto' || this.want === '4k' ? 2160 : +this.want, i = RUNGS.findIndex(([r]) => r >= Math.min(h, cap)); return i < 0 ? RUNGS.length - 1 : i; }

  // Voice always goes first, then a shared film, then faces.
  tune() {
    const n = Math.max(1, this.peers.size), low = this.saver, film = this.local[SHARE_VIDEO], h = film?.getSettings?.().height || 1080, top = film ? this.top() : 0;
    const cam = low ? 140e3 : film ? (n === 1 ? 1.2e6 : 400e3) : n === 1 ? 2.5e6 : n <= 3 ? 900e3 : 420e3;
    for (const p of this.peers.values()) {
      const at = low ? 0 : this.want !== 'auto' ? top : Math.min(top, p.rung ?? Math.min(top, n === 1 ? 2 : 1)); p.rung = low ? p.rung : at;
      const plan = [{ maxBitrate: 64e3, priority: 'high', networkPriority: 'high' }, { maxBitrate: cam, scaleResolutionDownBy: low ? 3 : n > 3 || (film && n > 1) ? 2 : 1, maxFramerate: low ? 15 : 30 }, { maxBitrate: 192e3, priority: 'medium' }, { maxBitrate: RUNGS[at][1], scaleResolutionDownBy: Math.max(1, h / RUNGS[at][0]), maxFramerate: 30, priority: 'medium' }];
      p.tx?.forEach((t, i) => {
        const s = t.sender, q = s.getParameters(); if (!q.encodings?.length) return;
        // the steps above choose the size, so the browser must not quietly blur the film on its own
        if (i === SHARE_VIDEO) q.degradationPreference = 'maintain-resolution';
        Object.assign(q.encodings[0], plan[i]); s.setParameters(q).catch(() => {});
      });
    }
  }
  // up one step when there is clearly room, down one when frames start to suffer
  climb(p, room, fps, src, why) {
    if (!this.local[SHARE_VIDEO] || this.want !== 'auto' || this.saver || p.rung === undefined) return false; const next = RUNGS[p.rung + 1], poor = room < RUNGS[p.rung][1] * .4 || (src >= 15 && fps < src * .6);
    if (poor && p.rung > 0) { p.up = 0; if ((p.down = (p.down || 0) + 1) >= 2) { p.rung--; p.down = 0; p.hold = Date.now() + (why === 'cpu' ? 180e3 : 30e3); return true; } return false; } p.down = 0;
    if (next && p.rung < this.top() && Date.now() > (p.hold || 0) && room > next[1] * .75 && why !== 'cpu') { if ((p.up = (p.up || 0) + 1) >= 2) { p.rung++; p.up = 0; p.hold = Date.now() + 6e3; return true; } } else p.up = 0; return false;
  }

  async measure() {
    let loss = 0, rtt = 0, room = Infinity, seen = false, moved = false;
    for (const p of this.peers.values()) {
      if (p.pc.connectionState !== 'connected') continue;
      let mine = 0, fps = 0, src = 0, why = 'none'; const film = this.local[SHARE_VIDEO]?.id && p.tx?.[SHARE_VIDEO]?.mid;
      (await p.pc.getStats()).forEach((s) => {
        if (s.type === 'remote-inbound-rtp') { seen = true; loss = Math.max(loss, s.fractionLost || 0); rtt = Math.max(rtt, s.roundTripTime || 0); }
        if (s.type === 'candidate-pair' && s.nominated && s.availableOutgoingBitrate) { mine = s.availableOutgoingBitrate; room = Math.min(room, mine); }
        if (s.type === 'media-source' && s.trackIdentifier === this.local[SHARE_VIDEO]?.id) src = s.framesPerSecond || 0;
        if (s.type === 'outbound-rtp' && s.kind === 'video' && s.mid === film) { fps = s.framesPerSecond || 0; why = s.qualityLimitationReason || 'none'; p.sent = { w: s.frameWidth, h: s.frameHeight, fps, why }; }
      });
      if (mine && this.climb(p, mine, fps, src, why)) moved = true;
    }
    if (moved) this.tune();
    if (seen) this.onQuality({ loss, rtt, room });
  }
}
