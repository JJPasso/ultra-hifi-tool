/**
 * BeatJumpEngine — Navigates by exact beat counts without interrupting playback.
 *
 * Pad mapping in beatjump mode:
 *   Pads 0–3: jump forward by 1, 2, 4, 8 beats
 *   Pads 4–7: jump backward by 1, 2, 4, 8 beats
 *
 * Shift+Jog: jump 16 beats forward / 32 beats backward per tick.
 */

/** Forward jump sizes mapped to pad indices 0–3 */
const FORWARD_SIZES = [1, 2, 4, 8];

/** Backward jump sizes mapped to pad indices 4–7 (same magnitudes) */
const BACKWARD_SIZES = [1, 2, 4, 8];

export { FORWARD_SIZES, BACKWARD_SIZES };

export class BeatJumpEngine {
  constructor() {
    /** Reference to deck resolver — set by wiring layer */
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
   * Execute a beat jump on a deck.
   * Positive beats = forward, negative = backward.
   * Adjusts startTime directly when playing to avoid pause/play glitch.
   *
   * @param {import('./Deck.js').Deck} deck - The deck to jump
   * @param {number} beats - Number of beats (positive=forward, negative=backward)
   */
  jump(deck, beats) {
    if (!deck || !deck.buffer || !deck.bpm) return;

    const beatDuration = 60 / deck.bpm;
    const jumpSeconds = beatDuration * beats;
    const currentPos = deck.getCurrentTime();
    const newPos = Math.max(0, Math.min(currentPos + jumpSeconds, deck.buffer.duration));

    if (deck.isPlaying) {
      // Adjust startTime directly to avoid pause/play glitch
      // Same pattern used in Deck._alignPhase
      const offset = newPos - currentPos;
      deck.startTime -= offset / deck.playbackRate;
    } else {
      deck.pauseOffset = newPos;
    }
  }

  /**
   * Pad press handler — called by PadModeManager in beatjump mode.
   * Pads 0–3 jump forward, pads 4–7 jump backward.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   * @param {number} velocity  - MIDI velocity (unused)
   */
  onPadPress(deckIndex, padIndex, velocity) {
    const deck = this._getDeck ? this._getDeck(deckIndex) : null;
    if (!deck) return;

    if (padIndex >= 0 && padIndex <= 3) {
      // Forward jump
      this.jump(deck, FORWARD_SIZES[padIndex]);
    } else if (padIndex >= 4 && padIndex <= 7) {
      // Backward jump
      this.jump(deck, -BACKWARD_SIZES[padIndex - 4]);
    }
  }

  /**
   * Shift+Jog handler for large jumps.
   * Forward tick = 16 beats, backward tick = 32 beats.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} delta     - Signed jog delta (positive=forward, negative=backward)
   */
  onShiftJog(deckIndex, delta) {
    const deck = this._getDeck ? this._getDeck(deckIndex) : null;
    if (!deck) return;

    if (delta > 0) {
      this.jump(deck, 16);
    } else if (delta < 0) {
      this.jump(deck, -32);
    }
  }
}
