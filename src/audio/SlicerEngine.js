/**
 * SlicerEngine — Cuts audio into 8 beat-aligned slices and plays them
 * with the performance pads like an instrument.
 *
 * Each of the 8 pads represents one consecutive beat slice starting from
 * the current playback position. Slices auto-update as the track advances.
 */

export class SlicerEngine {
  /**
   * @param {import('./AudioEngine.js').AudioEngine} audioEngine
   */
  constructor(audioEngine) {
    /** @type {import('./AudioEngine.js').AudioEngine} */
    this._engine = audioEngine;

    /**
     * Per-deck slicer state.
     * @type {{ 0: object|null, 1: object|null }}
     */
    this._state = { 0: null, 1: null };

    /** Deck resolver — set by wiring layer */
    this._getDeck = null;
  }

  /**
   * Set the deck resolver function.
   * @param {Function} fn - (deckIndex) => Deck
   */
  setDeckResolver(fn) {
    this._getDeck = fn;
  }

  /**
   * Calculate 8 slices from the current position.
   * Each slice = 1 beat duration.
   *
   * @param {import('./Deck.js').Deck} deck
   */
  updateSlices(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    if (!deck.buffer || !deck.bpm) {
      this._state[di] = null;
      return;
    }

    const beatDuration = 60 / deck.bpm;
    const basePos = deck.getCurrentTime();
    const slices = [];

    for (let i = 0; i < 8; i++) {
      const start = basePos + i * beatDuration;
      const end = Math.min(start + beatDuration, deck.buffer.duration);
      slices.push({ start, end });
    }

    this._state[di] = {
      slices,
      basePosition: basePos,
      activeSource: null,
      activePad: -1,
    };
  }

  /**
   * Play a specific slice.
   * Creates an AudioBufferSourceNode with offset and duration.
   *
   * @param {import('./Deck.js').Deck} deck
   * @param {number} sliceIndex - 0–7
   */
  playSlice(deck, sliceIndex) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (!state || !state.slices[sliceIndex]) return;
    if (!deck.buffer) return;

    // Stop any currently playing slice
    this._stopActiveSource(state);

    const slice = state.slices[sliceIndex];
    const duration = slice.end - slice.start;
    if (duration <= 0) return;

    const ctx = this._engine.ctx;
    const source = ctx.createBufferSource();
    source.buffer = deck.buffer;
    source.playbackRate.value = deck.playbackRate;
    source.connect(this._engine.masterGain);

    source.onended = () => {
      if (state.activePad === sliceIndex) {
        state.activeSource = null;
        state.activePad = -1;
      }
    };

    try {
      source.start(0, slice.start, duration);
    } catch (e) {
      return;
    }

    state.activeSource = source;
    state.activePad = sliceIndex;
  }

  /**
   * Stop the currently playing slice.
   *
   * @param {import('./Deck.js').Deck} deck
   * @param {number} sliceIndex - 0–7
   */
  stopSlice(deck, sliceIndex) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (!state) return;

    if (state.activePad === sliceIndex) {
      this._stopActiveSource(state);
    }
  }

  /**
   * Pad press handler for PadModeManager.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   * @param {number} velocity  - MIDI velocity (unused)
   */
  onPadPress(deckIndex, padIndex, velocity) {
    const deck = this._getDeck ? this._getDeck(deckIndex) : null;
    if (!deck || !deck.buffer || !deck.bpm) return;

    // Auto-update slices if needed
    const state = this._state[deckIndex];
    if (!state) {
      this.updateSlices(deck);
    }

    this.playSlice(deck, padIndex);
  }

  /**
   * Pad release handler — stops the slice.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   */
  onPadRelease(deckIndex, padIndex) {
    const deck = this._getDeck ? this._getDeck(deckIndex) : null;
    if (!deck) return;

    this.stopSlice(deck, padIndex);
  }

  /**
   * Check if slices need to be recalculated.
   * Called from the render loop when slicer mode is active.
   *
   * @param {import('./Deck.js').Deck} deck
   */
  checkAutoUpdate(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (!state || !deck.buffer || !deck.bpm) return;

    // If playback has advanced past the last slice, recalculate
    const lastSlice = state.slices[7];
    if (lastSlice && deck.getCurrentTime() > lastSlice.end) {
      this.updateSlices(deck);
    }
  }

  /**
   * Get current slice positions for UI visualization.
   * @param {number} deckIndex - 0 or 1
   * @returns {Array|null}
   */
  getSlices(deckIndex) {
    const state = this._state[deckIndex];
    return state ? state.slices : null;
  }

  // ── Internal ──

  /**
   * Stop the active source node.
   * @param {object} state
   */
  _stopActiveSource(state) {
    if (state.activeSource) {
      try { state.activeSource.stop(); } catch (_) {}
      try { state.activeSource.disconnect(); } catch (_) {}
      state.activeSource = null;
      state.activePad = -1;
    }
  }
}
