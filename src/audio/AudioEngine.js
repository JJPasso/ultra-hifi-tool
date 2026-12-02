/**
 * AudioEngine — Core Web Audio context, master bus, and analyser.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.analyser = null;
    this.ready = false;
  }

  async init() {
    if (this.ready) return;
    this.ctx = new AudioContext({ sampleRate: 48000 });
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.85;
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
    this.ready = true;
  }

  setMasterVolume(v) {
    this.masterGain?.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01);
  }

  getMasterLevel() {
    if (!this.analyser) return 0;
    const d = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(d);
    let sum = 0;
    for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
    const rms = Math.sqrt(sum / d.length) / 255;
    return Math.min(1, rms * 1.4);
  }
}
