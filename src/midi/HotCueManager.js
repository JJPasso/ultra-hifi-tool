/**
 * HotCueManager — Manages hot cue points per deck (set, jump, delete).
 *
 * Each deck has 8 hot cue slots (indices 0–7). Each slot is either null
 * (empty) or an object { padIndex, position, color }.
 *
 * Coordinates with LedManager for pad LED feedback and emits events
 * for waveform marker updates and persistence.
 *
 * Color palette (one per pad index):
 *   0=red, 1=orange, 2=yellow, 3=green, 4=cyan, 5=blue, 6=purple, 7=pink
 */

/** Hot cue color palette indexed by pad number */
const COLOR_PALETTE = [
  '#ff0000', // 0 — Red
  '#ff8800', // 1 — Orange
  '#ffff00', // 2 — Yellow
  '#00cc00', // 3 — Green
  '#00ccff', // 4 — Cyan
  '#0066ff', // 5 — Blue
  '#aa00ff', // 6 — Purple
  '#ff44aa', // 7 — Pink
];

/** DDJ-SB3 pad LED channels: deck 0 → channel 7, deck 1 → channel 8 */
const PAD_LED_CHANNELS = { 0: 7, 1: 8 };

/** LED on velocity for the DDJ-SB3 single-color pads */
const LED_ON = 0x7F;

export { COLOR_PALETTE };

export class HotCueManager extends EventTarget {
  /**
   * @param {import('./LedManager.js').LedManager} ledManager
   */
  constructor(ledManager) {
    super();

    /** @type {import('./LedManager.js').LedManager} */
    this._ledManager = ledManager;

    /**
     * Per-deck hot cue arrays. Each is an Array(8) of null or
     * { padIndex: number, position: number, color: string }.
     */
    this.hotCues = {
      0: new Array(8).fill(null),
      1: new Array(8).fill(null),
    };
  }

  /**
   * Set a hot cue at the current playback position.
   * Assigns a color from the palette based on pad index.
   * Updates the pad LED and emits 'hotcueset'.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   * @param {number} positionSeconds - Current playback position in seconds
   */
  setHotCue(deckIndex, padIndex, positionSeconds) {
    const cue = {
      padIndex,
      position: positionSeconds,
      color: COLOR_PALETTE[padIndex] || '#ffffff',
    };

    this.hotCues[deckIndex][padIndex] = cue;

    // Update pad LED
    const channel = PAD_LED_CHANNELS[deckIndex];
    if (this._ledManager && channel !== undefined) {
      this._ledManager.setPadLed(channel, padIndex, LED_ON);
    }

    this.dispatchEvent(new CustomEvent('hotcueset', {
      detail: { deckIndex, padIndex, cue }
    }));
  }

  /**
   * Jump to a stored hot cue position.
   * Returns the position in seconds, or null if the slot is empty.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   * @returns {number|null} Position in seconds, or null
   */
  jumpToHotCue(deckIndex, padIndex) {
    const cue = this.hotCues[deckIndex][padIndex];
    return cue ? cue.position : null;
  }

  /**
   * Delete a hot cue, clearing the slot.
   * Turns off the pad LED and emits 'hotcuedeleted'.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   */
  deleteHotCue(deckIndex, padIndex) {
    this.hotCues[deckIndex][padIndex] = null;

    // Turn off pad LED
    const channel = PAD_LED_CHANNELS[deckIndex];
    if (this._ledManager && channel !== undefined) {
      this._ledManager.clearPadLed(channel, padIndex);
    }

    this.dispatchEvent(new CustomEvent('hotcuedeleted', {
      detail: { deckIndex, padIndex }
    }));
  }

  /**
   * Get all hot cues for a deck.
   * @param {number} deckIndex - 0 or 1
   * @returns {Array} Array of 8 elements (null or cue objects)
   */
  getHotCues(deckIndex) {
    return this.hotCues[deckIndex];
  }

  /**
   * Load hot cues for a track from the HotCueStore (via IPC).
   * Replaces the current hot cues for the deck and refreshes LEDs.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {string} trackId   - Unique track identifier (file path)
   */
  async loadForTrack(deckIndex, trackId) {
    try {
      const result = await window.api.loadHotCues(trackId);
      const loaded = (result && result.hotCues) ? result.hotCues : new Array(8).fill(null);

      // Ensure we always have exactly 8 slots
      this.hotCues[deckIndex] = new Array(8).fill(null);
      for (let i = 0; i < 8 && i < loaded.length; i++) {
        this.hotCues[deckIndex][i] = loaded[i];
      }
    } catch (err) {
      console.warn('[HotCueManager] Failed to load hot cues:', err.message);
      this.hotCues[deckIndex] = new Array(8).fill(null);
    }

    // Refresh LEDs
    this._refreshLeds(deckIndex);

    this.dispatchEvent(new CustomEvent('hotcuesloaded', {
      detail: { deckIndex, hotCues: this.hotCues[deckIndex] }
    }));
  }

  /**
   * Save current hot cues for a track to the HotCueStore (via IPC).
   *
   * @param {number} deckIndex - 0 or 1
   * @param {string} trackId   - Unique track identifier (file path)
   */
  async saveForTrack(deckIndex, trackId) {
    try {
      await window.api.saveHotCues(trackId, this.hotCues[deckIndex]);
    } catch (err) {
      console.warn('[HotCueManager] Failed to save hot cues:', err.message);
    }
  }

  /**
   * Clear all hot cues for a deck (e.g. when unloading a track).
   * @param {number} deckIndex - 0 or 1
   */
  clearDeck(deckIndex) {
    this.hotCues[deckIndex] = new Array(8).fill(null);
    this._refreshLeds(deckIndex);
  }

  /**
   * Pad press handler — called by PadModeManager when in hot cue mode.
   * If the slot is empty, sets a new hot cue. If occupied, jumps to it.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   * @param {number} velocity  - MIDI velocity (unused, but part of interface)
   */
  onPadPress(deckIndex, padIndex, velocity) {
    const cue = this.hotCues[deckIndex][padIndex];
    if (cue) {
      // Slot occupied — emit jump event with velocity (app.js will seek the deck)
      this.dispatchEvent(new CustomEvent('hotcuejump', {
        detail: { deckIndex, padIndex, position: cue.position, velocity: velocity || 127 }
      }));
    } else {
      // Slot empty — emit request to set (app.js will provide the position)
      this.dispatchEvent(new CustomEvent('hotcuerequest', {
        detail: { deckIndex, padIndex }
      }));
    }
  }

  /**
   * Shift+pad press handler — deletes the hot cue at the given pad.
   * Called by PadModeManager when in hot cue mode.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   */
  onShiftPadPress(deckIndex, padIndex) {
    if (this.hotCues[deckIndex][padIndex]) {
      this.deleteHotCue(deckIndex, padIndex);
    }
  }

  // ── Internal ──

  /**
   * Refresh all pad LEDs for a deck based on current hot cue state.
   * @param {number} deckIndex
   */
  _refreshLeds(deckIndex) {
    const channel = PAD_LED_CHANNELS[deckIndex];
    if (!this._ledManager || channel === undefined) return;

    this._ledManager.updateAllPadLeds(channel, this.hotCues[deckIndex], 'hotcue');
  }
}
