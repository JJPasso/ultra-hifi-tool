/**
 * KeyDetector — Detects the musical key of an audio buffer using
 * chromagram analysis + Krumhansl-Schmuckler key-finding algorithm.
 *
 * Returns the key in standard notation (e.g. "C major", "A minor")
 * and the Camelot wheel code (e.g. "8B", "11A") used for harmonic mixing.
 *
 * Camelot Wheel:
 *   Compatible keys are: same number, ±1 number, or A↔B of same number.
 *   Example: 8A is compatible with 7A, 9A, 8B.
 */

// Krumhansl-Kessler key profiles (correlation weights)
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Camelot wheel mapping: [note][mode] → camelot code
// mode: 0 = major (B), 1 = minor (A)
const CAMELOT = {
  'C':  { major: '8B',  minor: '5A'  },
  'C#': { major: '3B',  minor: '12A' },
  'D':  { major: '10B', minor: '7A'  },
  'D#': { major: '5B',  minor: '2A'  },
  'E':  { major: '12B', minor: '9A'  },
  'F':  { major: '7B',  minor: '4A'  },
  'F#': { major: '2B',  minor: '11A' },
  'G':  { major: '9B',  minor: '6A'  },
  'G#': { major: '4B',  minor: '1A'  },
  'A':  { major: '11B', minor: '8A'  },
  'A#': { major: '6B',  minor: '3A'  },
  'B':  { major: '1B',  minor: '10A' },
};

// Semitone shifts for each Camelot code (for pitch shifting to match keys)
const CAMELOT_TO_SEMITONE = {};
(() => {
  for (const note of NOTE_NAMES) {
    for (const mode of ['major', 'minor']) {
      const code = CAMELOT[note][mode];
      const semitone = NOTE_NAMES.indexOf(note);
      CAMELOT_TO_SEMITONE[code] = { semitone, note, mode };
    }
  }
})();

export class KeyDetector {

  /**
   * Detect the musical key of an AudioBuffer.
   * @param {AudioBuffer} buffer
   * @returns {{ key: string, mode: string, camelot: string, semitone: number }}
   */
  static detect(buffer) {
    const chromagram = KeyDetector._computeChromagram(buffer);
    return KeyDetector._findKey(chromagram);
  }

  /**
   * Compute a 12-bin chromagram (pitch class profile) from the audio.
   * Uses the DFT at specific frequencies for each semitone.
   */
  static _computeChromagram(buffer) {
    const data = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const chroma = new Float64Array(12);

    // Analyze multiple segments for robustness
    const segmentDuration = 4; // seconds per segment
    const segmentSamples = Math.floor(sr * segmentDuration);
    const numSegments = Math.min(8, Math.floor(data.length / segmentSamples));

    if (numSegments === 0) return chroma;

    for (let seg = 0; seg < numSegments; seg++) {
      // Pick segments spread across the track (skip first 10% and last 10%)
      const trackStart = Math.floor(data.length * 0.1);
      const trackEnd = Math.floor(data.length * 0.9);
      const range = trackEnd - trackStart - segmentSamples;
      const offset = trackStart + Math.floor((range * seg) / Math.max(1, numSegments - 1));

      // For each pitch class (C, C#, D, ..., B), measure energy across octaves 2-6
      for (let pc = 0; pc < 12; pc++) {
        let energy = 0;
        for (let octave = 2; octave <= 6; octave++) {
          const freq = 440 * Math.pow(2, (pc - 9 + (octave - 4) * 12) / 12);
          if (freq < 60 || freq > sr / 2) continue;
          energy += KeyDetector._goertzelEnergy(data, offset, segmentSamples, freq, sr);
        }
        chroma[pc] += energy;
      }
    }

    // Normalize
    let max = 0;
    for (let i = 0; i < 12; i++) if (chroma[i] > max) max = chroma[i];
    if (max > 0) for (let i = 0; i < 12; i++) chroma[i] /= max;

    return chroma;
  }

  /**
   * Goertzel algorithm for single-frequency energy detection.
   */
  static _goertzelEnergy(samples, offset, length, freq, sr) {
    const windowSize = Math.min(length, Math.floor(sr * 0.5)); // 500ms max
    const k = Math.round(freq * windowSize / sr);
    if (k === 0) return 0;
    const coeff = 2 * Math.cos((2 * Math.PI * k) / windowSize);
    let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < windowSize; i++) {
      s0 = (samples[offset + i] || 0) + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    return (s1 * s1 + s2 * s2 - coeff * s1 * s2) / windowSize;
  }

  /**
   * Find the best matching key using Krumhansl-Schmuckler algorithm.
   * Correlates the chromagram against all 24 major/minor key profiles.
   */
  static _findKey(chroma) {
    let bestCorr = -Infinity;
    let bestNote = 0;
    let bestMode = 'major';

    for (let root = 0; root < 12; root++) {
      // Rotate chromagram so root is at index 0
      const rotated = new Float64Array(12);
      for (let i = 0; i < 12; i++) rotated[i] = chroma[(i + root) % 12];

      // Correlate with major profile
      const corrMajor = KeyDetector._correlate(rotated, MAJOR_PROFILE);
      if (corrMajor > bestCorr) {
        bestCorr = corrMajor;
        bestNote = root;
        bestMode = 'major';
      }

      // Correlate with minor profile
      const corrMinor = KeyDetector._correlate(rotated, MINOR_PROFILE);
      if (corrMinor > bestCorr) {
        bestCorr = corrMinor;
        bestNote = root;
        bestMode = 'minor';
      }
    }

    const noteName = NOTE_NAMES[bestNote];
    const camelot = CAMELOT[noteName][bestMode];

    return {
      key: noteName,
      mode: bestMode,
      label: `${noteName} ${bestMode}`,
      camelot,
      semitone: bestNote,
      confidence: bestCorr
    };
  }

  /**
   * Pearson correlation between two arrays.
   */
  static _correlate(a, b) {
    const n = a.length;
    let sumA = 0, sumB = 0, sumAB = 0, sumA2 = 0, sumB2 = 0;
    for (let i = 0; i < n; i++) {
      sumA += a[i]; sumB += b[i];
      sumAB += a[i] * b[i];
      sumA2 += a[i] * a[i];
      sumB2 += b[i] * b[i];
    }
    const num = n * sumAB - sumA * sumB;
    const den = Math.sqrt((n * sumA2 - sumA * sumA) * (n * sumB2 - sumB * sumB));
    return den === 0 ? 0 : num / den;
  }

  /**
   * Calculate the semitone shift needed to make keyB compatible with keyA.
   * Uses the Camelot wheel: compatible = same number, ±1, or A↔B swap.
   * Returns 0 if already compatible, or the smallest shift (in semitones).
   *
   * @param {{ camelot: string, semitone: number }} keyA — the playing track
   * @param {{ camelot: string, semitone: number }} keyB — the new track
   * @returns {number} semitones to shift keyB (-6 to +6)
   */
  static harmonicShift(keyA, keyB) {
    if (!keyA || !keyB) return 0;

    const cA = keyA.camelot;
    const cB = keyB.camelot;

    // Parse camelot codes
    const numA = parseInt(cA);
    const modeA = cA.slice(-1); // 'A' or 'B'
    const numB = parseInt(cB);
    const modeB = cB.slice(-1);

    // Check if already compatible (same number ±1, or A↔B of same)
    const numDiff = Math.abs(numA - numB);
    const wrapDiff = Math.min(numDiff, 12 - numDiff);

    if (wrapDiff <= 1 && modeA === modeB) return 0; // same mode, adjacent numbers
    if (wrapDiff === 0 && modeA !== modeB) return 0; // same number, different mode (relative major/minor)

    // Find the closest compatible Camelot code and calculate semitone shift
    // Compatible targets: numA-1, numA, numA+1 in same mode, or numA in opposite mode
    const targets = [
      { num: numA, mode: modeA },
      { num: ((numA - 2 + 12) % 12) + 1, mode: modeA },
      { num: (numA % 12) + 1, mode: modeA },
      { num: numA, mode: modeA === 'A' ? 'B' : 'A' },
    ];

    let bestShift = 0;
    let bestDist = Infinity;

    for (const target of targets) {
      const targetCode = `${target.num}${target.mode}`;
      const targetInfo = CAMELOT_TO_SEMITONE[targetCode];
      if (!targetInfo) continue;

      let shift = targetInfo.semitone - keyB.semitone;
      // Normalize to -6..+6
      while (shift > 6) shift -= 12;
      while (shift < -6) shift += 12;

      if (Math.abs(shift) < bestDist) {
        bestDist = Math.abs(shift);
        bestShift = shift;
      }
    }

    return bestShift;
  }

  /**
   * Convert semitone shift to pitch percentage.
   * @param {number} semitones
   * @returns {number} pitch percent (e.g., +2 semitones ≈ +12.25%)
   */
  static semitonesToPitchPercent(semitones) {
    return (Math.pow(2, semitones / 12) - 1) * 100;
  }

  /**
   * Calculate the new key after shifting by N semitones.
   * @param {{ key: string, mode: string, semitone: number }} originalKey
   * @param {number} semitones — shift amount (positive = up, negative = down)
   * @returns {{ key: string, mode: string, label: string, camelot: string, semitone: number }}
   */
  static shiftedKey(originalKey, semitones) {
    if (!originalKey) return null;
    const newSemitone = ((originalKey.semitone + semitones) % 12 + 12) % 12;
    const newNote = NOTE_NAMES[newSemitone];
    const mode = originalKey.mode;
    const camelot = CAMELOT[newNote][mode];
    return {
      key: newNote,
      mode,
      label: `${newNote} ${mode}`,
      camelot,
      semitone: newSemitone,
    };
  }
}
