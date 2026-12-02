/**
 * PadModeManager — Tracks the current performance pad mode per deck and
 * routes pad presses to the appropriate handler.
 *
 * Mode cycle: Hot Cue → Loop → FX → Sampler → Beat Jump → Slicer → Hot Cue (period 6)
 *
 * Loop beat sizes per pad: [0.25, 0.5, 1, 2, 4, 8, 16, 'toggle']
 * FX types per pad: ['echo','reverb','flanger','phaser','delay','bitcrusher','filter-lp','filter-hp']
 */

/** Ordered mode cycle (6 modes) */
const MODES = ['hotcue', 'loop', 'fx', 'sampler', 'beatjump', 'slicer'];

/** Loop beat sizes mapped to pad indices 0–7 */
const LOOP_SIZES = [0.25, 0.5, 1, 2, 4, 8, 16, 'toggle'];

/** FX types mapped to pad indices 0–7 */
const FX_TYPES = ['echo', 'reverb', 'flanger', 'phaser', 'delay', 'bitcrusher', 'filter-lp', 'filter-hp'];

/** Display labels for each mode */
const MODE_LABELS = {
  hotcue: 'HOT CUE',
  loop: 'LOOP',
  fx: 'FX',
  sampler: 'SAMPLER',
  beatjump: 'BEAT JUMP',
  slicer: 'SLICER',
};

export { LOOP_SIZES, FX_TYPES, MODES, MODE_LABELS };

export class PadModeManager extends EventTarget {
  constructor() {
    super();

    /** Per-deck mode state: deckIndex → mode string */
    this._modes = { 0: 'hotcue', 1: 'hotcue' };

    /** Mode-specific handlers set by the wiring layer */
    this._hotCueHandler = null;
    this._loopHandler = null;
    this._fxHandler = null;
    this._samplerHandler = null;
    this._beatJumpHandler = null;
    this._slicerHandler = null;
  }

  /**
   * Get the current pad mode for a deck.
   * @param {number} deckIndex - 0 or 1
   * @returns {'hotcue'|'loop'|'fx'|'sampler'|'beatjump'|'slicer'}
   */
  getMode(deckIndex) {
    return this._modes[deckIndex] || 'hotcue';
  }

  /**
   * Cycle the pad mode for a deck through all 6 modes.
   * Hot Cue → Loop → FX → Sampler → Beat Jump → Slicer → Hot Cue
   * Emits a 'modechange' event.
   * @param {number} deckIndex - 0 or 1
   */
  cycleMode(deckIndex) {
    const current = this._modes[deckIndex] || 'hotcue';
    const idx = MODES.indexOf(current);
    const next = MODES[(idx + 1) % MODES.length];
    this._modes[deckIndex] = next;

    this.dispatchEvent(new CustomEvent('modechange', {
      detail: { deckIndex, mode: next, previousMode: current }
    }));
  }

  /**
   * Handle a pad press — routes to the current mode's handler.
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   * @param {number} velocity  - MIDI velocity
   */
  handlePadPress(deckIndex, padIndex, velocity) {
    const mode = this.getMode(deckIndex);

    switch (mode) {
      case 'hotcue':
        if (this._hotCueHandler) {
          this._hotCueHandler.onPadPress(deckIndex, padIndex, velocity);
        }
        break;

      case 'loop': {
        if (this._loopHandler) {
          const size = LOOP_SIZES[padIndex];
          this._loopHandler.onLoopPad(deckIndex, padIndex, size);
        }
        break;
      }

      case 'fx': {
        if (this._fxHandler) {
          const fxType = FX_TYPES[padIndex];
          this._fxHandler.onFxPadPress(deckIndex, padIndex, fxType, velocity);
        }
        break;
      }

      case 'sampler': {
        if (this._samplerHandler) {
          this._samplerHandler.triggerSample(deckIndex, padIndex, velocity);
        }
        break;
      }

      case 'beatjump': {
        if (this._beatJumpHandler) {
          this._beatJumpHandler.onPadPress(deckIndex, padIndex, velocity);
        }
        break;
      }

      case 'slicer': {
        if (this._slicerHandler) {
          this._slicerHandler.onPadPress(deckIndex, padIndex, velocity);
        }
        break;
      }
    }
  }

  /**
   * Handle a pad release — relevant for FX mode (momentary effects) and slicer mode.
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   */
  handlePadRelease(deckIndex, padIndex) {
    const mode = this.getMode(deckIndex);

    if (mode === 'fx' && this._fxHandler) {
      const fxType = FX_TYPES[padIndex];
      this._fxHandler.onFxPadRelease(deckIndex, padIndex, fxType);
    }

    if (mode === 'slicer' && this._slicerHandler) {
      this._slicerHandler.onPadRelease(deckIndex, padIndex);
    }
  }

  /**
   * Handle a shift+pad press — used for hot cue deletion and mode cycling.
   * @param {number} deckIndex - 0 or 1
   * @param {number} padIndex  - 0–7
   */
  handleShiftPadPress(deckIndex, padIndex) {
    const mode = this.getMode(deckIndex);

    if (mode === 'hotcue' && this._hotCueHandler) {
      this._hotCueHandler.onShiftPadPress(deckIndex, padIndex);
    }
  }

  // ── Handler registration ──

  /**
   * Register the hot cue handler.
   * Expected interface: { onPadPress(deck, pad, vel), onShiftPadPress(deck, pad) }
   * @param {object} handler
   */
  setHotCueHandler(handler) {
    this._hotCueHandler = handler;
  }

  /**
   * Register the loop handler.
   * Expected interface: { onLoopPad(deck, pad, size) }
   * @param {object} handler
   */
  setLoopHandler(handler) {
    this._loopHandler = handler;
  }

  /**
   * Register the FX handler.
   * Expected interface: { onFxPadPress(deck, pad, fxType, vel), onFxPadRelease(deck, pad, fxType) }
   * @param {object} handler
   */
  setFxHandler(handler) {
    this._fxHandler = handler;
  }

  /**
   * Register the sampler handler.
   * Expected interface: { triggerSample(deck, pad, vel), stopSample(deck, pad) }
   * @param {object} handler
   */
  setSamplerHandler(handler) {
    this._samplerHandler = handler;
  }

  /**
   * Register the beat jump handler.
   * Expected interface: { onPadPress(deck, pad, vel) }
   * @param {object} handler
   */
  setBeatJumpHandler(handler) {
    this._beatJumpHandler = handler;
  }

  /**
   * Register the slicer handler.
   * Expected interface: { onPadPress(deck, pad, vel), onPadRelease(deck, pad) }
   * @param {object} handler
   */
  setSlicerHandler(handler) {
    this._slicerHandler = handler;
  }
}
