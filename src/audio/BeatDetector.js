/**
 * BeatDetector — BPM detection + downbeat-aligned beat grid.
 *
 * Key improvement: finds the first DOWNBEAT (beat 1 of a bar) by:
 *   1. Filtering to low frequencies only (kicks, not snares/hats)
 *   2. Building an onset function from the bass energy
 *   3. Testing multiple phase candidates and picking the one where
 *      every 4th beat has the strongest accent (= downbeat pattern)
 */
export class BeatDetector {

  static detectBPM(buffer) {
    const ch = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const ds = 8;
    const down = [];
    for (let i = 0; i < ch.length; i += ds) down.push(Math.abs(ch[i]));
    const esr = sr / ds;
    const ws = Math.floor(esr * 0.02);
    const env = [];
    for (let i = 0; i < down.length - ws; i += ws) {
      let e = 0;
      for (let j = 0; j < ws; j++) e += down[i + j] ** 2;
      env.push(e / ws);
    }
    const diff = [];
    for (let i = 1; i < env.length; i++) diff.push(Math.max(0, env[i] - env[i - 1]));
    const er = esr / ws;
    const minL = Math.floor(er * 60 / 180);
    const maxL = Math.floor(er * 60 / 60);
    let bestL = minL, bestC = -Infinity;
    for (let lag = minL; lag <= maxL && lag < diff.length; lag++) {
      let c = 0;
      const n = Math.min(diff.length - lag, 2000);
      for (let i = 0; i < n; i++) c += diff[i] * diff[i + lag];
      if (c > bestC) { bestC = c; bestL = lag; }
    }
    let bpm = (er * 60) / bestL;
    while (bpm < 80) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    return Math.round(bpm * 10) / 10;
  }

  /**
   * Find beat positions aligned to the downbeat (beat 1).
   *
   * Strategy:
   *   1. Compute a low-frequency energy envelope (bass only, < 200Hz)
   *   2. Find onset peaks in the bass envelope
   *   3. For each candidate first-beat, build a grid and score it:
   *      - Every beat should have an onset nearby
   *      - Every 4th beat (downbeat) should have a STRONGER onset
   *   4. Pick the candidate with the best downbeat-accent score
   */
  static findBeats(buffer, bpm) {
    const ch = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const dur = buffer.duration;
    const interval = 60 / bpm;

    // ── Step 1: Compute bass energy envelope ──
    // Use Goertzel at low frequencies to isolate kick energy
    const windowMs = 10; // 10ms windows
    const windowSamples = Math.floor(sr * windowMs / 1000);
    const numWindows = Math.floor(ch.length / windowSamples);
    const bassEnv = new Float32Array(numWindows);

    for (let w = 0; w < numWindows; w++) {
      const offset = w * windowSamples;
      let energy = 0;
      // Measure energy at kick frequencies (40-150 Hz)
      for (const freq of [40, 60, 80, 100, 120, 150]) {
        energy += BeatDetector._goertzel(ch, offset, windowSamples, freq, sr);
      }
      bassEnv[w] = energy;
    }

    // ── Step 2: Find onset peaks (positive energy jumps) ──
    const onsets = new Float32Array(numWindows);
    for (let i = 1; i < numWindows; i++) {
      onsets[i] = Math.max(0, bassEnv[i] - bassEnv[i - 1]);
    }

    // ── Step 3: Search for the best first-beat position ──
    // Search within the first 8 beats of the track
    const searchBeats = 8;
    const searchTime = interval * searchBeats;
    const searchWindows = Math.floor(searchTime / (windowMs / 1000));

    // Tolerance: how close an onset must be to a grid line (in windows)
    const tolWindows = Math.floor((interval * 0.15) / (windowMs / 1000)); // 15% of a beat

    let bestOffset = 0;
    let bestScore = -Infinity;

    // Try each window in the search range as a potential first beat
    const stepWindows = Math.max(1, Math.floor(1 / (windowMs / 1000))); // step by ~1ms
    for (let startW = 0; startW < searchWindows; startW += stepWindows) {
      const startTime = startW * windowMs / 1000;

      let score = 0;
      let beatCount = 0;

      // Score this candidate across the whole track (sample up to 200 beats)
      for (let b = 0; b < 200; b++) {
        const beatTime = startTime + b * interval;
        if (beatTime >= dur) break;

        const beatWindow = Math.floor(beatTime / (windowMs / 1000));
        if (beatWindow >= numWindows) break;

        // Find the max onset near this beat position
        let maxOnset = 0;
        for (let d = -tolWindows; d <= tolWindows; d++) {
          const idx = beatWindow + d;
          if (idx >= 0 && idx < numWindows && onsets[idx] > maxOnset) {
            maxOnset = onsets[idx];
          }
        }

        // Downbeat bonus: every 4th beat (beat 1 of bar) gets 3x weight
        const isDownbeat = b % 4 === 0;
        score += maxOnset * (isDownbeat ? 3.0 : 1.0);
        beatCount++;
      }

      if (beatCount > 0) score /= beatCount;

      if (score > bestScore) {
        bestScore = score;
        bestOffset = startW * windowMs / 1000;
      }
    }

    // ── Step 4: Verify downbeat alignment ──
    // Check if shifting by 1, 2, or 3 beats gives a better downbeat accent
    let finalOffset = bestOffset;
    let bestDownbeatScore = -Infinity;

    for (let shift = 0; shift < 4; shift++) {
      const candidateOffset = bestOffset + shift * interval;
      let downbeatEnergy = 0;
      let offbeatEnergy = 0;
      let dbCount = 0;
      let obCount = 0;

      for (let b = 0; b < 100; b++) {
        const beatTime = candidateOffset + b * interval;
        if (beatTime >= dur) break;

        const beatWindow = Math.floor(beatTime / (windowMs / 1000));
        if (beatWindow >= numWindows) break;

        let maxOnset = 0;
        for (let d = -tolWindows; d <= tolWindows; d++) {
          const idx = beatWindow + d;
          if (idx >= 0 && idx < numWindows && onsets[idx] > maxOnset) {
            maxOnset = onsets[idx];
          }
        }

        if (b % 4 === 0) { downbeatEnergy += maxOnset; dbCount++; }
        else { offbeatEnergy += maxOnset; obCount++; }
      }

      // Score: ratio of downbeat energy to offbeat energy
      const avgDb = dbCount > 0 ? downbeatEnergy / dbCount : 0;
      const avgOb = obCount > 0 ? offbeatEnergy / obCount : 0;
      const ratio = avgDb / (avgOb + 0.0001);

      if (ratio > bestDownbeatScore) {
        bestDownbeatScore = ratio;
        finalOffset = candidateOffset;
      }
    }

    // ── Step 5: Build the beat grid ──
    const beats = [];
    for (let t = finalOffset; t < dur; t += interval) {
      beats.push(t);
    }

    return beats;
  }

  /**
   * Goertzel algorithm for single-frequency energy.
   */
  static _goertzel(samples, offset, length, freq, sr) {
    const k = Math.round(freq * length / sr);
    if (k === 0) return 0;
    const coeff = 2 * Math.cos((2 * Math.PI * k) / length);
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < length; i++) {
      s0 = (samples[offset + i] || 0) + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    return s1 * s1 + s2 * s2 - coeff * s1 * s2;
  }

  static phaseOffset(beatsA, beatsB, tA, tB) {
    if (!beatsA.length || !beatsB.length) return 0;
    const interval = beatsA.length > 1 ? beatsA[1] - beatsA[0] : 0.5;
    const nearest = (beats, t) => beats.reduce((a, b) => Math.abs(b - t) < Math.abs(a - t) ? b : a);
    const pA = (tA - nearest(beatsA, tA)) % interval;
    const pB = (tB - nearest(beatsB, tB)) % interval;
    return pA - pB;
  }
}
