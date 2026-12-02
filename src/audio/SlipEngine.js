/**
 * SlipEngine — Maintains a virtual playback position that advances in the
 * background while the DJ performs temporary actions (scratch, loop, hot cue jump).
 *
 * When the temporary action ends, playback snaps back to where it would have
 * been without the interruption.
 *
 * Toggle via Shift+Play. The Play LED blinks to indicate slip is active.
 */

export class SlipEngine {
  constructor() {
    /**
     * Per-deck slip state.
     * @type {{ 0: object, 1: object }}
     */
    this._state = {
      0: this._defaultState(),
      1: this._defaultState(),
    };
  }

  _defaultState() {
    return {
      active: false,
      startRealTime: 0,       // AudioContext.currentTime when slip was activated
      startVirtualPos: 0,     // Deck position (seconds) when slip was activated
      playbackRate: 1.0,      // playbackRate at activation
    };
  }

  /**
   * Activate slip mode for a deck.
   * Starts tracking a virtual position from the current playback position.
   *
   * @param {import('./Deck.js').Deck} deck
   */
  activate(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (state.active) return;

    state.active = true;
    state.startRealTime = deck.ctx.currentTime;
    state.startVirtualPos = deck.getCurrentTime();
    state.playbackRate = deck.playbackRate;
  }

  /**
   * Deactivate slip mode.
   * Does NOT snap back — keeps the current real position.
   *
   * @param {import('./Deck.js').Deck} deck
   */
  deactivate(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    this._state[di] = this._defaultState();
  }

  /**
   * Toggle slip mode on/off.
   * @param {import('./Deck.js').Deck} deck
   * @returns {boolean} New active state
   */
  toggle(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    if (this._state[di].active) {
      this.deactivate(deck);
      return false;
    } else {
      this.activate(deck);
      return true;
    }
  }

  /**
   * Snap back to the virtual position.
   * Called when a temporary action (scratch, loop exit, hot cue jump) ends.
   *
   * @param {import('./Deck.js').Deck} deck
   */
  snapBack(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (!state.active) return;

    const virtualPos = this.getVirtualPosition(deck);
    if (!deck.buffer) return;

    const clampedPos = Math.max(0, Math.min(virtualPos, deck.buffer.duration));

    if (deck.isPlaying) {
      // Adjust startTime directly to avoid pause/play glitch
      const currentPos = deck.getCurrentTime();
      const offset = clampedPos - currentPos;
      deck.startTime -= offset / deck.playbackRate;
    } else {
      deck.pauseOffset = clampedPos;
    }

    // Reset the virtual position tracking from the new position
    state.startRealTime = deck.ctx.currentTime;
    state.startVirtualPos = clampedPos;
    state.playbackRate = deck.playbackRate;
  }

  /**
   * Get the current virtual position.
   * Advances based on elapsed real time × playbackRate.
   *
   * @param {import('./Deck.js').Deck} deck
   * @returns {number} Virtual position in seconds
   */
  getVirtualPosition(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (!state.active) return deck.getCurrentTime();

    const elapsed = deck.ctx.currentTime - state.startRealTime;
    return state.startVirtualPos + elapsed * state.playbackRate;
  }

  /**
   * Check if slip mode is active for a deck.
   * @param {number} deckIndex - 0 or 1
   * @returns {boolean}
   */
  isActive(deckIndex) {
    return this._state[deckIndex]?.active || false;
  }

  /**
   * Update virtual position tracking.
   * Called in the render loop. Checks if virtual position exceeds track duration
   * and auto-deactivates if so.
   *
   * @param {import('./Deck.js').Deck} deck
   */
  update(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (!state.active || !deck.buffer) return;

    const virtualPos = this.getVirtualPosition(deck);
    if (virtualPos >= deck.buffer.duration) {
      // Virtual position exceeded track duration — auto-deactivate
      state.startVirtualPos = deck.buffer.duration;
      this.deactivate(deck);
    }

    // Track playbackRate changes
    if (deck.playbackRate !== state.playbackRate) {
      // Recalculate from current virtual position with new rate
      state.startVirtualPos = this.getVirtualPosition(deck);
      state.startRealTime = deck.ctx.currentTime;
      state.playbackRate = deck.playbackRate;
    }
  }
}
