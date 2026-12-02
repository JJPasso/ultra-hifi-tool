/**
 * ScratchEngine — Manages scratch mode per deck, manipulating audio playback
 * in response to jog wheel input when the touch sensor is active.
 *
 * Approach: When scratch is activated, we keep the deck's source node alive
 * but control its playbackRate directly based on jog deltas. Forward deltas
 * set a positive rate, backward deltas set a negative rate (via reverse buffer).
 *
 * Features:
 *   - Touch-activated scratch mode (jog touch on/off)
 *   - Continuous audio scrubbing via playbackRate manipulation
 *   - Vinyl brake effect (gradual slowdown to stop)
 *   - Backspin effect (reverse playback with deceleration)
 */

/** How much playbackRate changes per jog delta unit */
const SCRATCH_RATE_SCALE = 0.15;

/** Duration of each scratch audio chunk in seconds */
const CHUNK_DURATION = 0.12;

/** Default vinyl brake duration in seconds */
const DEFAULT_BRAKE_DURATION = 1.5;

export class ScratchEngine {
  constructor() {
    this._state = {
      0: this._defaultState(),
      1: this._defaultState(),
    };
  }

  _defaultState() {
    return {
      active: false,
      reverseBuffer: null,
      scratchSource: null,
      scratchGain: null,
      lastDelta: 0,
      direction: 0, // 1=forward, -1=backward, 0=stopped
      brakeActive: false,
      brakeTimer: null,
      backspinActive: false,
      backspinSource: null,
      savedPosition: 0,
      wasPlaying: false,
    };
  }

  /**
   * Activate scratch mode for a deck.
   * Pauses normal playback — scratch controls position manually.
   */
  activate(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (state.active) return;
    if (!deck.buffer) return;

    state.active = true;
    state.savedPosition = deck.getCurrentTime();
    state.wasPlaying = deck.isPlaying;

    // Pause the deck — scratch will control audio directly
    if (deck.isPlaying) {
      deck.pause();
    }

    // Pre-compute reversed buffer if needed
    if (!state.reverseBuffer || state.reverseBuffer.length !== deck.buffer.length) {
      state.reverseBuffer = this._createReverseBuffer(deck);
    }
  }

  /**
   * Deactivate scratch mode — resume normal playback from current position.
   */
  deactivate(deck) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (!state.active) return;

    state.active = false;
    this._stopScratchSource(state);

    // Resume playback if it was playing before scratch
    if (state.wasPlaying) {
      deck.play();
    }
  }

  /**
   * Process a jog wheel delta while scratch is active.
   * Each delta triggers a short audio chunk at the appropriate speed and direction.
   */
  processJogDelta(deck, delta) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];
    if (!state.active || !deck.buffer) return;

    state.lastDelta = delta;

    // Move the position based on delta — DDJ-SB3 sends small deltas (±1 per tick)
    // Each tick moves ~20ms of audio
    const movement = delta * 0.02;
    deck.pauseOffset = Math.max(0, Math.min(
      deck.pauseOffset + movement,
      deck.buffer.duration
    ));

    // Stop previous chunk
    this._stopScratchSource(state);

    const ctx = deck.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0.9; // near full volume for audible scratch
    gain.connect(deck.engine.masterGain);

    // Play a 150ms chunk at the new position
    const chunkDuration = 0.15;

    if (delta > 0) {
      // Forward scratch
      const source = ctx.createBufferSource();
      source.buffer = deck.buffer;
      source.playbackRate.value = 1.0;
      source.connect(gain);
      try {
        source.start(0, Math.max(0, deck.pauseOffset), chunkDuration);
      } catch (_) { return; }
      state.scratchSource = source;
      state.scratchGain = gain;
    } else if (delta < 0 && state.reverseBuffer) {
      // Backward scratch
      const source = ctx.createBufferSource();
      source.buffer = state.reverseBuffer;
      source.playbackRate.value = 1.0;
      source.connect(gain);
      const reversePos = Math.max(0, deck.buffer.duration - deck.pauseOffset);
      try {
        source.start(0, reversePos, chunkDuration);
      } catch (_) { return; }
      state.scratchSource = source;
      state.scratchGain = gain;
    }
  }

  /**
   * Trigger vinyl brake effect — gradual slowdown to stop.
   */
  vinylBrake(deck, duration = DEFAULT_BRAKE_DURATION) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];

    if (!deck.isPlaying || !deck.source) return;
    if (state.brakeActive) return;

    state.brakeActive = true;
    duration = Math.max(0.5, Math.min(3.0, duration));

    const currentRate = deck.playbackRate;
    const ctx = deck.ctx;

    // Ramp playbackRate to near-zero
    deck.source.playbackRate.cancelScheduledValues(ctx.currentTime);
    deck.source.playbackRate.setValueAtTime(currentRate, ctx.currentTime);
    deck.source.playbackRate.linearRampToValueAtTime(0.01, ctx.currentTime + duration);

    // Timer to pause when brake completes
    state.brakeTimer = setTimeout(() => {
      if (state.brakeActive) {
        deck.pause();
        deck.playbackRate = currentRate;
        state.brakeActive = false;
      }
    }, duration * 1000 + 50);
  }

  /**
   * Trigger backspin effect — reverse playback with exponential deceleration.
   */
  backspin(deck, initialSpeed = 2.0) {
    const di = deck.id === 'a' ? 0 : 1;
    const state = this._state[di];

    if (!deck.buffer) return;
    if (state.backspinActive) return;
    if (!state.reverseBuffer) {
      state.reverseBuffer = this._createReverseBuffer(deck);
    }

    state.backspinActive = true;

    const currentPos = deck.getCurrentTime();
    if (deck.isPlaying) deck.pause();

    const ctx = deck.ctx;
    const source = ctx.createBufferSource();
    source.buffer = state.reverseBuffer;

    const reverseOffset = deck.buffer.duration - currentPos;
    source.connect(deck.engine.masterGain);

    source.playbackRate.setValueAtTime(initialSpeed, ctx.currentTime);
    source.playbackRate.exponentialRampToValueAtTime(0.01, ctx.currentTime + 2.0);

    source.onended = () => {
      state.backspinActive = false;
      state.backspinSource = null;
    };

    try {
      source.start(0, Math.max(0, reverseOffset));
    } catch (e) {
      state.backspinActive = false;
      return;
    }

    state.backspinSource = source;

    setTimeout(() => {
      if (state.backspinActive && state.backspinSource) {
        try { state.backspinSource.stop(); } catch (_) {}
        state.backspinSource = null;
        state.backspinActive = false;
      }
    }, 2200);
  }

  isActive(deckIndex) {
    return this._state[deckIndex]?.active || false;
  }

  isBrakeActive(deckIndex) {
    return this._state[deckIndex]?.brakeActive || false;
  }

  // ── Internal ──

  _stopScratchSource(state) {
    if (state.scratchSource) {
      try { state.scratchSource.stop(); } catch (_) {}
      try { state.scratchSource.disconnect(); } catch (_) {}
      state.scratchSource = null;
    }
    if (state.scratchGain) {
      try { state.scratchGain.disconnect(); } catch (_) {}
      state.scratchGain = null;
    }
  }

  _createReverseBuffer(deck) {
    const original = deck.buffer;
    const reversed = new AudioBuffer({
      length: original.length,
      numberOfChannels: original.numberOfChannels,
      sampleRate: original.sampleRate,
    });

    for (let ch = 0; ch < original.numberOfChannels; ch++) {
      const src = original.getChannelData(ch);
      const dst = reversed.getChannelData(ch);
      for (let i = 0; i < src.length; i++) {
        dst[i] = src[src.length - 1 - i];
      }
    }

    return reversed;
  }
}
