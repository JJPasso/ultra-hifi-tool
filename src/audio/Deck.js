/**
 * Deck — Single DJ deck: source, 3-band isolator EQ with kill, filter cut, FX, gain.
 */
import { BeatDetector } from './BeatDetector.js';
import { Effects } from './Effects.js';
import { KeyDetector } from './KeyDetector.js';

export class Deck {
  constructor(engine, id) {
    this.engine = engine;
    this.id = id;
    this.ctx = engine.ctx;

    this.buffer = null;
    this.source = null;
    this.isPlaying = false;
    this.startTime = 0;
    this.pauseOffset = 0;
    this.cuePoint = 0;
    this.playbackRate = 1.0;
    this.trackName = '';

    this.bpm = 0;
    this.originalBPM = 0;
    this.beats = [];
    this.keyInfo = null; // { key, mode, label, camelot, semitone, confidence }
    this.keyShiftSemitones = 0; // accumulated semitone shift from key adjustments

    // ═══════════════════════════════════════════
    //  GAIN (input trim, before EQ)
    // ═══════════════════════════════════════════
    this.inputGain = this.ctx.createGain();
    this.inputGain.gain.value = 1.0;

    // ═══════════════════════════════════════════
    //  3-BAND ISOLATOR EQ (split → gain per band → merge)
    //  This allows full kill (mute) of any band independently
    // ═══════════════════════════════════════════

    // Input node (gain connects here, then splits to 3 bands)
    this.eqInput = this.ctx.createGain();
    this.inputGain.connect(this.eqInput);

    // ── LOW band: cascaded lowpass at 320 Hz (-24dB/oct) ──
    this.eqLowFilter1 = this.ctx.createBiquadFilter();
    this.eqLowFilter1.type = 'lowpass';
    this.eqLowFilter1.frequency.value = 320;
    this.eqLowFilter1.Q.value = 0.707;

    this.eqLowFilter2 = this.ctx.createBiquadFilter();
    this.eqLowFilter2.type = 'lowpass';
    this.eqLowFilter2.frequency.value = 320;
    this.eqLowFilter2.Q.value = 0.707;

    this.eqLowGain = this.ctx.createGain();
    this.eqLowGain.gain.value = 1.0;

    // ── MID band: cascaded bandpass 320-3200 Hz (-24dB/oct each side) ──
    this.eqMidHP1 = this.ctx.createBiquadFilter();
    this.eqMidHP1.type = 'highpass';
    this.eqMidHP1.frequency.value = 320;
    this.eqMidHP1.Q.value = 0.707;

    this.eqMidHP2 = this.ctx.createBiquadFilter();
    this.eqMidHP2.type = 'highpass';
    this.eqMidHP2.frequency.value = 320;
    this.eqMidHP2.Q.value = 0.707;

    this.eqMidLP1 = this.ctx.createBiquadFilter();
    this.eqMidLP1.type = 'lowpass';
    this.eqMidLP1.frequency.value = 3200;
    this.eqMidLP1.Q.value = 0.707;

    this.eqMidLP2 = this.ctx.createBiquadFilter();
    this.eqMidLP2.type = 'lowpass';
    this.eqMidLP2.frequency.value = 3200;
    this.eqMidLP2.Q.value = 0.707;

    this.eqMidGain = this.ctx.createGain();
    this.eqMidGain.gain.value = 1.0;

    // ── HIGH band: cascaded highpass at 3200 Hz (-24dB/oct) ──
    this.eqHighFilter1 = this.ctx.createBiquadFilter();
    this.eqHighFilter1.type = 'highpass';
    this.eqHighFilter1.frequency.value = 3200;
    this.eqHighFilter1.Q.value = 0.707;

    this.eqHighFilter2 = this.ctx.createBiquadFilter();
    this.eqHighFilter2.type = 'highpass';
    this.eqHighFilter2.frequency.value = 3200;
    this.eqHighFilter2.Q.value = 0.707;

    this.eqHighGain = this.ctx.createGain();
    this.eqHighGain.gain.value = 1.0;

    // ── Merge node (all 3 bands sum here) ──
    this.eqMerge = this.ctx.createGain();

    // Wire the 3-band isolator with cascaded filters:
    // LOW:  input → LP1 → LP2 → lowGain → merge
    // MID:  input → HP1 → HP2 → LP1 → LP2 → midGain → merge
    // HIGH: input → HP1 → HP2 → highGain → merge
    this.eqInput.connect(this.eqLowFilter1);
    this.eqLowFilter1.connect(this.eqLowFilter2);
    this.eqLowFilter2.connect(this.eqLowGain);
    this.eqLowGain.connect(this.eqMerge);

    this.eqInput.connect(this.eqMidHP1);
    this.eqMidHP1.connect(this.eqMidHP2);
    this.eqMidHP2.connect(this.eqMidLP1);
    this.eqMidLP1.connect(this.eqMidLP2);
    this.eqMidLP2.connect(this.eqMidGain);
    this.eqMidGain.connect(this.eqMerge);

    this.eqInput.connect(this.eqHighFilter1);
    this.eqHighFilter1.connect(this.eqHighFilter2);
    this.eqHighFilter2.connect(this.eqHighGain);
    this.eqHighGain.connect(this.eqMerge);

    // ═══════════════════════════════════════════
    //  FILTER CUT (sweepable LP/HP)
    // ═══════════════════════════════════════════
    this.filterCutLP = this.ctx.createBiquadFilter();
    this.filterCutLP.type = 'lowpass';
    this.filterCutLP.frequency.value = 20000;
    this.filterCutLP.Q.value = 1.0;

    this.filterCutHP = this.ctx.createBiquadFilter();
    this.filterCutHP.type = 'highpass';
    this.filterCutHP.frequency.value = 20;
    this.filterCutHP.Q.value = 1.0;

    this.filterResonance = 1.0;

    // ═══════════════════════════════════════════
    //  OUTPUT CHAIN
    // ═══════════════════════════════════════════
    this.gainNode = this.ctx.createGain();
    this.gainNode.gain.value = 0.8;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;

    this.crossGain = this.ctx.createGain();

    // Full chain: eqMerge → filterCutHP → filterCutLP → gain → analyser → crossGain → master
    this.eqMerge.connect(this.filterCutHP);
    this.filterCutHP.connect(this.filterCutLP);
    this.filterCutLP.connect(this.gainNode);
    this.gainNode.connect(this.analyser);
    this.analyser.connect(this.crossGain);
    this.crossGain.connect(engine.masterGain);

    // EQ state
    this.eqValues = { hi: 0, mid: 0, low: 0 }; // dB (-26 to +6)
    this.killState = { hi: false, mid: false, low: false };

    // FX
    this.effectNode = null;
    this.fxType = 'none';
    this.fxOn = false;

    // ═══════════════════════════════════════════
    //  LOOP STATE
    // ═══════════════════════════════════════════
    this.loopActive = false;
    this.loopIn = 0;          // seconds
    this.loopOut = 0;         // seconds
    this.loopBeats = 4;       // current loop size in beats
    this.loopRollMode = false;
    this.loopRollReturnPos = 0;
    this.loopCheckInterval = null;
  }

  // ═══════════════════════════════════════════
  //  LOAD / TRANSPORT
  // ═══════════════════════════════════════════

  async loadFromBuffer(arrayBuffer, fileName) {
    this.stop();
    const ab = arrayBuffer instanceof ArrayBuffer
      ? arrayBuffer
      : arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength);
    this.buffer = await this.ctx.decodeAudioData(ab);
    this.trackName = fileName.replace(/\.[^.]+$/, '');
    this.pauseOffset = 0;
    this.cuePoint = 0;
    this.keyShiftSemitones = 0;
    this.originalBPM = BeatDetector.detectBPM(this.buffer);
    this.bpm = this.originalBPM;
    this.beats = BeatDetector.findBeats(this.buffer, this.bpm);
    this.keyInfo = KeyDetector.detect(this.buffer);
    // Start at the first detected downbeat
    this.pauseOffset = this.beats.length > 0 ? this.beats[0] : 0;
    this.cuePoint = this.pauseOffset;
    return { trackName: this.trackName, bpm: this.bpm, duration: this.buffer.duration, key: this.keyInfo };
  }

  _connectSource() {
    if (!this.source) return;
    if (this.fxOn && this.effectNode) {
      this.source.connect(this.effectNode.input);
      this.effectNode.output.connect(this.inputGain);
    } else {
      this.source.connect(this.inputGain);
    }
  }

  play() {
    if (!this.buffer || this.isPlaying) return;
    this.source = this.ctx.createBufferSource();
    this.source.buffer = this.buffer;
    this.source.playbackRate.value = this.playbackRate;
    this._connectSource();
    this.source.onended = () => { if (this.isPlaying) { this.isPlaying = false; this.pauseOffset = 0; } };
    this.source.start(0, this.pauseOffset);
    this.startTime = this.ctx.currentTime - this.pauseOffset / this.playbackRate;
    this.isPlaying = true;
  }

  pause() {
    if (!this.isPlaying || !this.source) return;
    this.pauseOffset = this.getCurrentTime();
    this.source.onended = null;
    this.source.stop();
    this.source.disconnect();
    this.source = null;
    this.isPlaying = false;
  }

  stop() {
    if (this.source) {
      this.source.onended = null;
      try { this.source.stop(); } catch(e) {}
      this.source.disconnect();
      this.source = null;
    }
    this.isPlaying = false;
    this.pauseOffset = 0;
  }

  togglePlay() { this.isPlaying ? this.pause() : this.play(); return this.isPlaying; }

  cue() {
    if (this.isPlaying) { this.cuePoint = this.getCurrentTime(); this.pause(); this.pauseOffset = this.cuePoint; }
    else { this.pauseOffset = this.cuePoint; }
  }

  getCurrentTime() {
    if (!this.buffer) return 0;
    if (this.isPlaying) return Math.min((this.ctx.currentTime - this.startTime) * this.playbackRate, this.buffer.duration);
    return this.pauseOffset;
  }

  seek(norm) {
    if (!this.buffer) return;
    const was = this.isPlaying;
    if (was) this.pause();
    this.pauseOffset = norm * this.buffer.duration;
    if (was) this.play();
  }

  nudge(sec) {
    if (!this.buffer) return;
    const was = this.isPlaying;
    if (was) this.pause();
    this.pauseOffset = Math.max(0, Math.min(this.pauseOffset + sec, this.buffer.duration));
    if (was) this.play();
  }

  setPitch(pct) {
    this.playbackRate = 1 + pct / 100;
    this.bpm = this.originalBPM * this.playbackRate;
    if (this.source) this.source.playbackRate.setTargetAtTime(this.playbackRate, this.ctx.currentTime, 0.02);
  }

  syncTo(other) {
    if (!this.originalBPM || !other.bpm) return;

    // Match tempo: use other's CURRENT bpm (which may already be pitched)
    const ratio = other.bpm / this.originalBPM;
    this.setPitch((ratio - 1) * 100);

    // Phase-align beats
    this._alignPhase(other);
  }

  /**
   * Harmonic sync: match BPM + align beats.
   * Key compatibility is displayed but NOT applied via pitch,
   * because pitch-shifting for key changes the tempo (no time-stretch in Web Audio).
   */
  harmonicSyncTo(other) {
    const result = { bpmShift: 0, keyShift: 0, compatible: false };
    if (!this.originalBPM || !other.bpm) return result;

    // 1. Check key compatibility (informational only)
    if (this.keyInfo && other.keyInfo) {
      result.keyShift = KeyDetector.harmonicShift(other.keyInfo, this.keyInfo);
      result.compatible = result.keyShift === 0;
    }

    // 2. Match tempo exactly to the other deck's current BPM
    const ratio = other.bpm / this.originalBPM;
    const pitchPercent = (ratio - 1) * 100;
    this.setPitch(pitchPercent);
    result.bpmShift = pitchPercent;

    // 3. Phase-align beats
    this._alignPhase(other);

    return result;
  }

  /**
   * Align this deck's phase so its nearest beat lands on the same moment
   * as the other deck's nearest beat.
   *
   * Approach: find the nearest upcoming beat in the OTHER deck,
   * then find where THIS deck should be so that its nearest beat
   * coincides with that same moment.
   */
  _alignPhase(other) {
    if (!other.buffer || !this.buffer) return;
    if (!other.bpm || !this.bpm) return;

    const otherTime = other.getCurrentTime();
    const myTime = this.getCurrentTime();
    const beatInterval = 60 / other.bpm;

    // 1. Find how far the OTHER deck is from its nearest beat
    //    Use the beat grid: find the closest beat to otherTime
    let otherDistToBeat = 0;
    if (other.beats.length > 1) {
      const otherFirst = other.beats[0];
      // Distance from otherTime to the nearest grid line
      const elapsed = otherTime - otherFirst;
      const beatsElapsed = elapsed / (60 / other.originalBPM);
      const fractional = beatsElapsed - Math.round(beatsElapsed);
      otherDistToBeat = fractional * (60 / other.originalBPM);
    }

    // 2. Find how far THIS deck is from its nearest beat
    let myDistToBeat = 0;
    if (this.beats.length > 1) {
      const myFirst = this.beats[0];
      const elapsed = myTime - myFirst;
      const myOrigInterval = 60 / this.originalBPM;
      const beatsElapsed = elapsed / myOrigInterval;
      const fractional = beatsElapsed - Math.round(beatsElapsed);
      myDistToBeat = fractional * myOrigInterval;
      // Scale to the matched tempo
      myDistToBeat *= (beatInterval / myOrigInterval);
    }

    // 3. The offset: move this deck so its beat-distance matches the other's
    let offset = otherDistToBeat - myDistToBeat;

    // Normalize to [-halfBeat, +halfBeat]
    const half = beatInterval / 2;
    while (offset > half) offset -= beatInterval;
    while (offset < -half) offset += beatInterval;

    // 4. Apply
    if (Math.abs(offset) > 0.003) {
      const newPos = Math.max(0, Math.min(myTime + offset, this.buffer.duration));
      if (this.isPlaying) {
        // Adjust startTime directly to avoid pause/play glitch
        this.startTime += offset / this.playbackRate;
      } else {
        this.pauseOffset = newPos;
      }
    }
  }

  // ═══════════════════════════════════════════
  //  EQ — 3-band isolator with kill
  // ═══════════════════════════════════════════

  /**
   * Set EQ band gain.
   * @param {'hi'|'mid'|'low'} band
   * @param {number} dB — from -26 (near silent) to +6 (boost)
   */
  setEQ(band, dB) {
    if (band === 'gain') {
      const gain = Math.pow(10, dB / 20);
      this.inputGain.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.02);
      return;
    }

    this.eqValues[band] = dB;
    if (this.killState[band]) return;

    // At -26dB or below, set gain to 0 (full kill) for clean silence
    const gain = dB <= -25 ? 0 : Math.pow(10, dB / 20);
    const node = { hi: this.eqHighGain, mid: this.eqMidGain, low: this.eqLowGain }[band];
    node.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.02);
  }

  /**
   * Toggle kill (complete mute) for a band.
   * @returns {boolean} new kill state
   */
  toggleKill(band) {
    this.killState[band] = !this.killState[band];
    const node = { hi: this.eqHighGain, mid: this.eqMidGain, low: this.eqLowGain }[band];

    if (this.killState[band]) {
      node.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
    } else {
      // Restore to current knob value
      const gain = Math.pow(10, this.eqValues[band] / 20);
      node.gain.setTargetAtTime(gain, this.ctx.currentTime, 0.01);
    }
    return this.killState[band];
  }

  // ═══════════════════════════════════════════
  //  FILTER CUT — sweepable LP/HP
  // ═══════════════════════════════════════════

  /**
   * Set filter cut position.
   * @param {number} value — 0 to 1:
   *   0.0 = full LP (only bass)
   *   0.5 = no filter (open)
   *   1.0 = full HP (only highs)
   */
  setFilterCut(value) {
    const t = this.ctx.currentTime;
    if (value < 0.48) {
      // LP mode: map 0→0.48 to 100Hz→20000Hz
      const norm = value / 0.48;
      const freq = 100 * Math.pow(200, norm); // exponential sweep
      this.filterCutLP.frequency.setTargetAtTime(Math.min(freq, 20000), t, 0.02);
      this.filterCutHP.frequency.setTargetAtTime(20, t, 0.02);
      this.filterCutLP.Q.setTargetAtTime(this.filterResonance + (1 - norm) * 6, t, 0.02);
      this.filterCutHP.Q.setTargetAtTime(0.7, t, 0.02);
    } else if (value > 0.52) {
      // HP mode: map 0.52→1 to 20Hz→8000Hz
      const norm = (value - 0.52) / 0.48;
      const freq = 20 * Math.pow(400, norm);
      this.filterCutHP.frequency.setTargetAtTime(Math.min(freq, 18000), t, 0.02);
      this.filterCutLP.frequency.setTargetAtTime(20000, t, 0.02);
      this.filterCutHP.Q.setTargetAtTime(this.filterResonance + norm * 6, t, 0.02);
      this.filterCutLP.Q.setTargetAtTime(0.7, t, 0.02);
    } else {
      // Center dead zone — no filter
      this.filterCutLP.frequency.setTargetAtTime(20000, t, 0.02);
      this.filterCutHP.frequency.setTargetAtTime(20, t, 0.02);
      this.filterCutLP.Q.setTargetAtTime(0.7, t, 0.02);
      this.filterCutHP.Q.setTargetAtTime(0.7, t, 0.02);
    }
  }

  /**
   * Set filter resonance (Q boost at the cutoff point).
   * @param {number} value — 0 to 1
   */
  setFilterResonance(value) {
    this.filterResonance = 0.7 + value * 12;
  }

  // ═══════════════════════════════════════════
  //  VOLUME / CROSSFADER
  // ═══════════════════════════════════════════

  setVolume(v) { this.gainNode.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01); }
  setCross(v) { this.crossGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01); }

  // ═══════════════════════════════════════════
  //  EFFECTS
  // ═══════════════════════════════════════════

  setEffect(type) {
    const was = this.isPlaying, pos = this.getCurrentTime();
    if (this.effectNode) { if (was) { this.pause(); this.pauseOffset = pos; } this.effectNode.destroy(); this.effectNode = null; }
    this.fxType = type;
    if (type !== 'none') this.effectNode = Effects.create(this.ctx, type);
    if (was) this.play();
  }

  toggleFX() {
    this.fxOn = !this.fxOn;
    const was = this.isPlaying, pos = this.getCurrentTime();
    if (was) { this.pause(); this.pauseOffset = pos; }
    if (was) this.play();
    return this.fxOn;
  }

  setFXMix(v) { this.effectNode?.setMix(v); }
  setFXParam(v) { this.effectNode?.setParam(v); }

  // ═══════════════════════════════════════════
  //  LOOPS
  // ═══════════════════════════════════════════

  /**
   * Set loop IN point at current position (snapped to nearest beat).
   */
  setLoopIn() {
    this.loopIn = this._snapToBeat(this.getCurrentTime());
  }

  /**
   * Set loop OUT point and activate loop.
   */
  setLoopOut() {
    const pos = this._snapToBeat(this.getCurrentTime());
    if (pos > this.loopIn) {
      this.loopOut = pos;
      this._activateLoop();
    }
  }

  /**
   * Auto loop: set a loop of N beats from current position.
   * @param {number} beats — loop size (0.125, 0.25, 0.5, 1, 2, 4, 8, 16)
   */
  autoLoop(beats) {
    if (!this.bpm || !this.buffer) return;
    this.loopBeats = beats;
    const beatDuration = 60 / this.bpm;
    const loopDuration = beatDuration * beats;
    this.loopIn = this._snapToBeat(this.getCurrentTime());
    this.loopOut = this.loopIn + loopDuration;
    // Clamp to buffer
    if (this.loopOut > this.buffer.duration) this.loopOut = this.buffer.duration;
    this._activateLoop();
  }

  /**
   * Toggle loop on/off. If off, triggers auto loop at current beat size.
   */
  toggleLoop() {
    if (this.loopActive) {
      this.exitLoop();
    } else {
      this.autoLoop(this.loopBeats);
    }
    return this.loopActive;
  }

  /**
   * Exit the current loop.
   */
  exitLoop() {
    this.loopActive = false;
    if (this.loopCheckInterval) {
      clearInterval(this.loopCheckInterval);
      this.loopCheckInterval = null;
    }
    // If loop roll, jump to where the track would have been
    if (this.loopRollMode && this.loopRollReturnPos > 0) {
      const was = this.isPlaying;
      if (was) this.pause();
      this.pauseOffset = Math.min(this.loopRollReturnPos, this.buffer?.duration || 0);
      if (was) this.play();
      this.loopRollMode = false;
      this.loopRollReturnPos = 0;
    }
  }

  /**
   * Halve the loop size.
   */
  loopHalf() {
    if (!this.loopActive) return;
    this.loopBeats = Math.max(0.125, this.loopBeats / 2);
    const beatDuration = 60 / this.bpm;
    this.loopOut = this.loopIn + beatDuration * this.loopBeats;
    // If playhead is past new loopOut, jump back to loopIn
    if (this.getCurrentTime() >= this.loopOut) {
      this._jumpToLoopIn();
    }
  }

  /**
   * Double the loop size.
   */
  loopDouble() {
    if (!this.loopActive) return;
    this.loopBeats = Math.min(64, this.loopBeats * 2);
    const beatDuration = 60 / this.bpm;
    this.loopOut = Math.min(this.loopIn + beatDuration * this.loopBeats, this.buffer?.duration || 999);
  }

  /**
   * Toggle loop roll mode. When active, exiting the loop returns to
   * where the track would have been without the loop.
   */
  toggleLoopRoll() {
    this.loopRollMode = !this.loopRollMode;
    return this.loopRollMode;
  }

  /**
   * Trigger a loop roll of N beats (press), exit on release.
   */
  loopRollStart(beats) {
    this.loopRollMode = true;
    this.loopRollReturnPos = this.getCurrentTime();
    this.autoLoop(beats);
  }

  loopRollStop() {
    this.exitLoop();
  }

  /**
   * Get loop progress (0-1) for UI display.
   */
  getLoopProgress() {
    if (!this.loopActive || this.loopOut <= this.loopIn) return 0;
    const pos = this.getCurrentTime();
    return Math.max(0, Math.min(1, (pos - this.loopIn) / (this.loopOut - this.loopIn)));
  }

  _activateLoop() {
    this.loopActive = true;
    // Start monitoring loop boundaries
    if (this.loopCheckInterval) clearInterval(this.loopCheckInterval);
    this.loopCheckInterval = setInterval(() => this._checkLoopBounds(), 5);

    // If in roll mode, save return position
    if (this.loopRollMode) {
      this.loopRollReturnPos = this.getCurrentTime();
    }
  }

  _checkLoopBounds() {
    if (!this.loopActive || !this.isPlaying) return;
    const pos = this.getCurrentTime();
    if (pos >= this.loopOut - 0.01) {
      this._jumpToLoopIn();
    }
    // Update roll return position (track keeps "playing" virtually)
    if (this.loopRollMode && this.loopRollReturnPos > 0) {
      this.loopRollReturnPos += 0.005 * this.playbackRate;
    }
  }

  _jumpToLoopIn() {
    const was = this.isPlaying;
    if (was) this.pause();
    this.pauseOffset = this.loopIn;
    if (was) this.play();
  }

  /**
   * Snap a time position to the nearest beat.
   */
  _snapToBeat(time) {
    if (!this.beats.length) return time;
    let closest = this.beats[0];
    let minDist = Math.abs(time - closest);
    for (const b of this.beats) {
      const d = Math.abs(time - b);
      if (d < minDist) { minDist = d; closest = b; }
      if (b > time + 0.5) break;
    }
    return closest;
  }

  // ═══════════════════════════════════════════
  //  ANALYSIS
  // ═══════════════════════════════════════════

  getLevel() {
    if (!this.analyser || !this.isPlaying) return 0;
    const d = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(d);
    let sum = 0;
    for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
    const rms = Math.sqrt(sum / d.length) / 255;
    const level = Math.min(1, rms * 1.4);
    // Cut off very low levels to avoid ghost readings
    return level < 0.02 ? 0 : level;
  }

  isOnBeat(tol = 0.06) {
    if (!this.beats.length || !this.isPlaying) return false;
    const t = this.getCurrentTime();
    for (const b of this.beats) { if (Math.abs(t - b) < tol) return true; if (b > t + tol) break; }
    return false;
  }
}
