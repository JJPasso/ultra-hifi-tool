/**
 * TransitionAssistant — Automatic beat-synced crossfade transitions between decks.
 *
 * Supports configurable transition lengths (4, 8, 16, 32 bars).
 * Volume automation is stepped per beat for musical alignment.
 * Cancels automatically if the DJ moves the crossfader manually.
 *
 * Events: 'transitionstart', 'transitionprogress', 'transitioncomplete', 'transitioncancel'
 */

export class TransitionAssistant extends EventTarget {
  constructor() {
    super();

    this._active = false;
    this._fromDeck = null;
    this._toDeck = null;
    this._bars = 16;
    this._totalBeats = 0;
    this._currentBeat = 0;
    this._progress = 0;
    this._stepInterval = null;
    this._crossfadeCallback = null;
  }

  /**
   * Start an automatic transition.
   *
   * @param {import('./Deck.js').Deck} fromDeck - Deck currently playing (will fade out)
   * @param {import('./Deck.js').Deck} toDeck   - Deck to fade in
   * @param {number} bars - Transition length in bars (4, 8, 16, 32)
   * @param {Function} crossfadeCallback - Called with value 0–1 to update crossfader UI
   */
  start(fromDeck, toDeck, bars, crossfadeCallback) {
    if (this._active) this.cancel();
    if (!fromDeck?.buffer || !toDeck?.buffer) return;
    if (!fromDeck.bpm) return;

    this._active = true;
    this._fromDeck = fromDeck;
    this._toDeck = toDeck;
    this._bars = bars;
    this._totalBeats = bars * 4;
    this._currentBeat = 0;
    this._progress = 0;
    this._crossfadeCallback = crossfadeCallback;

    // Sync toDeck to fromDeck
    toDeck.harmonicSyncTo(fromDeck);

    // Start toDeck if not playing
    if (!toDeck.isPlaying) {
      toDeck.play();
    }

    // Set initial volumes
    fromDeck.setVolume(1.0);
    toDeck.setVolume(0.0);

    // Calculate step timing (one step per beat)
    const beatInterval = 60 / fromDeck.bpm;
    const stepMs = beatInterval * 1000;

    this.dispatchEvent(new CustomEvent('transitionstart', {
      detail: { bars, fromDeckId: fromDeck.id, toDeckId: toDeck.id }
    }));

    // Volume automation per beat
    this._stepInterval = setInterval(() => {
      if (!this._active) return;

      this._currentBeat++;
      this._progress = Math.min(1.0, this._currentBeat / this._totalBeats);

      // Smooth volume curves (equal-power crossfade)
      const fadeOut = Math.cos(this._progress * Math.PI / 2);
      const fadeIn = Math.sin(this._progress * Math.PI / 2);

      this._fromDeck.setVolume(fadeOut);
      this._toDeck.setVolume(fadeIn);

      // Update crossfader position
      if (this._crossfadeCallback) {
        this._crossfadeCallback(this._progress);
      }

      this.dispatchEvent(new CustomEvent('transitionprogress', {
        detail: { progress: this._progress, beat: this._currentBeat, totalBeats: this._totalBeats }
      }));

      if (this._progress >= 1.0) {
        this._complete();
      }
    }, stepMs);
  }

  /**
   * Cancel the current transition.
   */
  cancel() {
    if (!this._active) return;

    this._cleanup();
    this._active = false;

    this.dispatchEvent(new CustomEvent('transitioncancel'));
  }

  /**
   * Check if a transition is active.
   * @returns {boolean}
   */
  isActive() {
    return this._active;
  }

  /**
   * Get current transition progress (0–1).
   * @returns {number}
   */
  getProgress() {
    return this._progress;
  }

  /**
   * Called when crossfader is moved manually — cancels auto transition.
   */
  onManualCrossfade() {
    if (this._active) {
      this.cancel();
    }
  }

  // ── Internal ──

  /**
   * Complete the transition.
   */
  _complete() {
    const fromDeck = this._fromDeck;
    const toDeck = this._toDeck;

    this._cleanup();
    this._active = false;

    // Stop the outgoing deck
    if (fromDeck?.isPlaying) {
      fromDeck.pause();
    }

    // Ensure volumes are at final state
    if (fromDeck) fromDeck.setVolume(0);
    if (toDeck) toDeck.setVolume(1.0);

    // Set crossfader to full toDeck position
    if (this._crossfadeCallback) {
      const toDeckIsB = toDeck?.id === 'b';
      this._crossfadeCallback(toDeckIsB ? 1.0 : 0.0);
    }

    this.dispatchEvent(new CustomEvent('transitioncomplete', {
      detail: { fromDeckId: fromDeck?.id, toDeckId: toDeck?.id }
    }));
  }

  /**
   * Clean up timers and references.
   */
  _cleanup() {
    if (this._stepInterval) {
      clearInterval(this._stepInterval);
      this._stepInterval = null;
    }
    this._fromDeck = null;
    this._toDeck = null;
    this._currentBeat = 0;
    this._progress = 0;
  }
}
