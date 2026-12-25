/** Everything is synthesised, so the game ships with no audio files. */
export class Audio {
  ctx: AudioContext | null = null; master!: GainNode; crowd!: GainNode; noise!: AudioBuffer; volume = 0.8; voice = true;
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const c = this.ctx; this.master = c.createGain(); this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor(); this.master.connect(comp); comp.connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = c.createBufferSource(); n.buffer = this.noise; n.loop = true; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 480; f.Q.value = 0.5;
    this.crowd = c.createGain(); this.crowd.gain.value = 0.012; n.connect(f); f.connect(this.crowd); this.crowd.connect(this.master); n.start();
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
  private tone(f: number, dur: number, g: number, pan: number, type: OscillatorType = 'sine', drop = 0.9) {
    const c = this.ctx; if (!c) return; const t = c.currentTime, o = c.createOscillator(), a = c.createGain(), p = c.createStereoPanner(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * drop, t + dur);
    a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.0008); a.gain.exponentialRampToValueAtTime(0.0001, t + dur); p.pan.value = pan; o.connect(a); a.connect(p); p.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  private burst(f: number, q: number, dur: number, g: number, pan: number, type: BiquadFilterType = 'bandpass') {
    const c = this.ctx; if (!c) return; const t = c.currentTime, s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain(), p = c.createStereoPanner(); s.buffer = this.noise; b.type = type; b.frequency.value = f; b.Q.value = q;
    a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0001, t + dur); p.pan.value = pan; s.connect(b); b.connect(a); a.connect(p); p.connect(this.master); s.start(t, Math.random() * 1.5, dur + 0.02);
  }
  hit(speed: number, spin: number, pan: number, far: boolean) {
    const g = (far ? 0.55 : 0.9) * Math.min(1, 0.22 + speed / 22), brush = Math.min(1, spin / 110);
    this.tone(620 + speed * 11, 0.055, g * (0.55 - brush * 0.25), pan, 'triangle', 0.7); this.tone(1480 + speed * 16, 0.022, g * 0.3, pan); this.burst(2100, 0.9, 0.02 + brush * 0.03, g * (0.25 + brush * 0.3), pan);
  }
  bounce(vn: number, pan: number, far: boolean, edge: boolean) { const g = (far ? 0.5 : 0.75) * Math.min(1, 0.2 + vn / 6); this.tone(edge ? 1750 : 1080, 0.05, g * 0.5, pan, 'sine', 0.92); this.tone(2350, 0.018, g * 0.22, pan); this.burst(900, 1.2, 0.02, g * 0.25, pan); }
  net(speed: number, cord: boolean) { this.burst(cord ? 1500 : 420, 1, cord ? 0.05 : 0.12, Math.min(0.5, 0.1 + speed / 40), 0); if (cord) this.tone(320, 0.07, 0.2, 0, 'triangle'); }
  floor(vn: number, pan: number) { this.tone(690, 0.05, Math.min(0.3, 0.06 + vn / 20), pan, 'sine', 0.85); }
  squeak(pan: number) { const c = this.ctx; if (!c) return; this.tone(1900 + Math.random() * 900, 0.07, 0.018, pan, 'sawtooth', 1.25); }
  cheer(v: number) {
    const c = this.ctx; if (!c) return; const t = c.currentTime; this.crowd.gain.cancelScheduledValues(t); this.crowd.gain.setTargetAtTime(0.02 + 0.075 * v, t, 0.12); this.crowd.gain.setTargetAtTime(0.012, t + 0.8 + v * 1.4, 0.7);
    const k = Math.round(60 * v); for (let i = 0; i < k; i++) setTimeout(() => this.burst(1100 + Math.random() * 1300, 1.4, 0.022, 0.03 + Math.random() * 0.035, Math.random() * 1.6 - 0.8), 60 + Math.random() * (900 + v * 1500));
  }
  say(text: string) { if (!this.voice || this.volume < 0.01 || !('speechSynthesis' in window)) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.02; u.pitch = 0.9; u.volume = Math.min(1, this.volume * 0.8); speechSynthesis.speak(u); } catch { /* no voice installed */ } }
}
