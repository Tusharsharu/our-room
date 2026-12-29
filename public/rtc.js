// Direct browser-to-browser calls. Every pair keeps four fixed lanes, so sharing or
// switching a camera only swaps a track and never interrupts the voice.
export const MIC = 0, CAM = 1, SHARE_AUDIO = 2, SHARE_VIDEO = 3;
const KINDS = ['audio', 'video', 'audio', 'video'];

// Music and films need stereo; browsers default to speech settings.
const stereo = (sdp) => {
  const pt = sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1];
  return pt ? sdp.replace(new RegExp(`a=fmtp:${pt} ([^\r\n]*)`, 'g'), (_, v) => `a=fmtp:${pt} ${v.replace(/;?(sprop-stereo|stereo|maxaveragebitrate)=\d+/g, '')};stereo=1;sprop-stereo=1;maxaveragebitrate=192000`) : sdp;
};

export class Mesh {
  constructor({ ice, send, onStream, onQuality, onLink, onData }) {
    Object.assign(this, { ice, send, onStream, onQuality, onLink, onData });
    this.peers = new Map(); this.local = [null, null, null, null]; this.saver = false;
    this.timer = setInterval(() => this.measure(), 3000);
  }

  set(lane, track) {
    this.local[lane] = track || null;
    for (const p of this.peers.values()) p.tx?.[lane]?.sender.replaceTrack(this.local[lane]).catch(() => {});
    this.tune();
  }

  peer(id, caller) {
    const pc = new RTCPeerConnection({ iceServers: this.ice, bundlePolicy: 'max-bundle' });
    const p = { id, pc, caller, chain: Promise.resolve(), cam: new MediaStream(), share: new MediaStream(), early: [] };
    this.peers.set(id, p);
    // a quick side lane for game moves; losing one is fine, the next is already on its way
    p.dc = pc.createDataChannel('g', { negotiated: true, id: 5, ordered: false, maxRetransmits: 0 }); p.dc.onmessage = (e) => { try { this.onData(id, JSON.parse(e.data)); } catch {} };
    pc.onicecandidate = (e) => e.candidate && this.send(id, { ice: e.candidate });
    pc.ontrack = (e) => {
      const lane = pc.getTransceivers().indexOf(e.transceiver); if (lane < 0) return;
      (lane < 2 ? p.cam : p.share).addTrack(e.track); this.onStream(id, p);
    };
    pc.onconnectionstatechange = () => {
      this.onLink?.(id, pc.connectionState);
      if (pc.connectionState === 'connected') this.tune();
      if (pc.connectionState === 'failed' && p.caller) this.offer(p, true);
    };
    return p;
  }

  async call(id) {
    this.drop(id);
    const p = this.peer(id, true);
    p.tx = KINDS.map((k, i) => p.pc.addTransceiver(this.local[i] || k, { direction: 'sendrecv' }));
    await this.offer(p);
  }

  offer(p, restart) {
    return (p.chain = p.chain.then(async () => {
      await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: !!restart }));
      this.send(p.id, { sdp: p.pc.localDescription });
    }).catch((e) => console.warn('offer', e)));
  }

  signal(id, d) {
    let p = this.peers.get(id);
    if (d.sdp?.type === 'offer' && !p) p = this.peer(id, false);
    if (!p) return;
    p.chain = p.chain.then(async () => {
      if (d.sdp) {
        await p.pc.setRemoteDescription({ type: d.sdp.type, sdp: stereo(d.sdp.sdp) });
        for (const c of p.early.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
        if (d.sdp.type === 'offer') {
          p.tx = p.pc.getTransceivers().slice(0, 4);
          await Promise.all(p.tx.map((t, i) => { t.direction = 'sendrecv'; return t.sender.replaceTrack(this.local[i]); }));
          await p.pc.setLocalDescription(await p.pc.createAnswer());
          this.send(id, { sdp: p.pc.localDescription });
        }
      } else if (d.ice) { if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.ice).catch(() => {}); else p.early.push(d.ice); }
    }).catch((e) => console.warn('signal', e));
  }

  // returns the people it could not reach directly
  say(o) { const s = JSON.stringify(o); let miss = 0; for (const p of this.peers.values()) if (p.dc?.readyState === 'open') { if (p.dc.bufferedAmount < 60e3) p.dc.send(s); } else miss++; return miss; }

  drop(id) { const p = this.peers.get(id); if (p) { p.pc.onconnectionstatechange = null; p.pc.close(); this.peers.delete(id); } }
  close() { clearInterval(this.timer); for (const id of [...this.peers.keys()]) this.drop(id); }

  setSaver(on) { this.saver = on; this.tune(); }

  // Voice always goes first. Video gets whatever is left.
  tune() {
    const n = Math.max(1, this.peers.size), low = this.saver;
    const cam = low ? 140e3 : n === 1 ? 2.5e6 : n <= 3 ? 900e3 : 420e3, share = low ? 800e3 : Math.max(1.2e6, 5e6 / n);
    const plan = [{ maxBitrate: 64e3, priority: 'high', networkPriority: 'high' }, { maxBitrate: cam, scaleResolutionDownBy: low ? 3 : n > 3 ? 2 : 1, maxFramerate: low ? 15 : 30 }, { maxBitrate: 192e3, priority: 'medium' }, { maxBitrate: share, maxFramerate: 30 }];
    for (const p of this.peers.values()) p.tx?.forEach((t, i) => {
      const s = t.sender, q = s.getParameters(); if (!q.encodings?.length) return;
      Object.assign(q.encodings[0], plan[i]); s.setParameters(q).catch(() => {});
    });
  }

  async measure() {
    let loss = 0, rtt = 0, room = Infinity, seen = false;
    for (const p of this.peers.values()) {
      if (p.pc.connectionState !== 'connected') continue;
      (await p.pc.getStats()).forEach((s) => {
        if (s.type === 'remote-inbound-rtp') { seen = true; loss = Math.max(loss, s.fractionLost || 0); rtt = Math.max(rtt, s.roundTripTime || 0); }
        if (s.type === 'candidate-pair' && s.nominated && s.availableOutgoingBitrate) room = Math.min(room, s.availableOutgoingBitrate);
      });
    }
    if (seen) this.onQuality({ loss, rtt, room });
  }
}
