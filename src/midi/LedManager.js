/**
 * LedManager — Sends MIDI output messages to the DDJ-SB3 for LED feedback.
 *
 * Controls pad LEDs (hot cue / mode indicators) and transport button LEDs
 * (play, cue, sync). The DDJ-SB3 has single-color pad LEDs — velocity 0x7F
 * means on, velocity 0x00 (note-off) means off.
 *
 * Pad LED notes mirror input pad notes: 0x00–0x07 on channels 7 (deck 1)
 * and 8 (deck 2) for hot cue mode.
 */

/** Full-brightness velocity for the DDJ-SB3 single-color LEDs */
const LED_ON_VELOCITY = 0x7F;

export class LedManager {
  /**
   * @param {MIDIOutput|null} midiOutput - The DDJ-SB3 MIDI output port
   */
  constructor(midiOutput = null) {
    /** @type {MIDIOutput|null} */
    this._output = midiOutput;
  }

  /**
   * Update the MIDI output port (e.g. after reconnection).
   * @param {MIDIOutput|null} output
   */
  setOutput(output) {
    this._output = output;
  }

  /**
   * Light a pad LED with a given velocity.
   * Sends Note On on the specified channel.
   *
   * @param {number} channel  - MIDI channel (7 for deck 1, 8 for deck 2)
   * @param {number} padIndex - Pad index 0–7 (maps to note 0x00–0x07)
   * @param {number} velocity - LED brightness / color velocity (typically 0x7F)
   */
  setPadLed(channel, padIndex, velocity = LED_ON_VELOCITY) {
    this._sendNoteOn(channel, padIndex, velocity);
  }

  /**
   * Turn off a pad LED.
   * Sends Note Off on the specified channel.
   *
   * @param {number} channel  - MIDI channel (7 for deck 1, 8 for deck 2)
   * @param {number} padIndex - Pad index 0–7
   */
  clearPadLed(channel, padIndex) {
    this._sendNoteOff(channel, padIndex);
  }

  /**
   * Set a transport button LED (play, cue, sync) on or off.
   *
   * @param {number} channel - MIDI channel (0 for deck 1, 1 for deck 2)
   * @param {number} note    - Button note number (0x0B play, 0x0C cue, 0x58 sync)
   * @param {boolean} on     - true = LED on, false = LED off
   */
  setButtonLed(channel, note, on) {
    if (on) {
      this._sendNoteOn(channel, note, LED_ON_VELOCITY);
    } else {
      this._sendNoteOff(channel, note);
    }
  }

  /**
   * Refresh all 8 pad LEDs for a given channel based on hot cue state and mode.
   *
   * @param {number} channel  - MIDI channel (7 for deck 1, 8 for deck 2)
   * @param {Array}  hotCues  - Array of 8 hot cue objects (or null for empty slots)
   * @param {string} mode     - Current pad mode: 'hotcue', 'loop', or 'fx'
   */
  updateAllPadLeds(channel, hotCues, mode) {
    for (let i = 0; i < 8; i++) {
      if (mode === 'hotcue') {
        if (hotCues[i]) {
          this.setPadLed(channel, i, LED_ON_VELOCITY);
        } else {
          this.clearPadLed(channel, i);
        }
      } else {
        // In loop/fx modes, light all pads to indicate active mode
        this.setPadLed(channel, i, LED_ON_VELOCITY);
      }
    }
  }

  // ── Internal MIDI send helpers ──

  /**
   * Pulse all pad LEDs briefly on a beat (50ms on, then off).
   * @param {number} channel - MIDI channel (7 for deck 1, 8 for deck 2)
   */
  pulseBeat(channel) {
    for (let i = 0; i < 8; i++) {
      this._sendNoteOn(channel, i, LED_ON_VELOCITY);
    }
    setTimeout(() => {
      for (let i = 0; i < 8; i++) {
        this._sendNoteOff(channel, i);
      }
    }, 50);
  }

  /**
   * Set LED pattern based on current pad mode.
   * @param {number} channel  - MIDI channel (7 for deck 1, 8 for deck 2)
   * @param {string} mode     - Current pad mode
   * @param {Array}  [hotCues] - Hot cue array (for hotcue mode)
   */
  setModePattern(channel, mode, hotCues) {
    switch (mode) {
      case 'hotcue':
        // Only light pads with assigned hot cues
        for (let i = 0; i < 8; i++) {
          if (hotCues && hotCues[i]) {
            this.setPadLed(channel, i, LED_ON_VELOCITY);
          } else {
            this.clearPadLed(channel, i);
          }
        }
        break;
      case 'loop':
        // All pads on
        for (let i = 0; i < 8; i++) this.setPadLed(channel, i, LED_ON_VELOCITY);
        break;
      case 'fx':
        // Sequential blink (chase) — light one at a time
        this._chasePattern(channel);
        break;
      case 'sampler':
        // Alternating even/odd
        for (let i = 0; i < 8; i++) {
          if (i % 2 === 0) this.setPadLed(channel, i, LED_ON_VELOCITY);
          else this.clearPadLed(channel, i);
        }
        break;
      case 'beatjump':
        // Top half (0-3) bright, bottom half (4-7) dim
        for (let i = 0; i < 4; i++) this.setPadLed(channel, i, LED_ON_VELOCITY);
        for (let i = 4; i < 8; i++) this.setPadLed(channel, i, 0x40);
        break;
      case 'slicer':
        // Progressive chase
        this._chasePattern(channel);
        break;
      default:
        for (let i = 0; i < 8; i++) this.clearPadLed(channel, i);
    }
  }

  /**
   * Start transition chase animation.
   * @param {number} channel
   */
  startTransitionChase(channel) {
    // Clear all first
    for (let i = 0; i < 8; i++) this.clearPadLed(channel, i);
  }

  /**
   * Update transition chase based on progress.
   * @param {number} channel
   * @param {number} progress - 0.0 to 1.0
   */
  updateTransitionChase(channel, progress) {
    const litCount = Math.floor(progress * 8);
    for (let i = 0; i < 8; i++) {
      if (i < litCount) {
        this.setPadLed(channel, i, LED_ON_VELOCITY);
      } else {
        this.clearPadLed(channel, i);
      }
    }
  }

  /**
   * Stop transition chase.
   * @param {number} channel
   */
  stopTransitionChase(channel) {
    for (let i = 0; i < 8; i++) this.clearPadLed(channel, i);
  }

  /**
   * Flash all pads on then off.
   * @param {number} channel
   * @param {number} [durationMs=200]
   */
  flashAll(channel, durationMs = 200) {
    for (let i = 0; i < 8; i++) this.setPadLed(channel, i, LED_ON_VELOCITY);
    setTimeout(() => {
      for (let i = 0; i < 8; i++) this.clearPadLed(channel, i);
    }, durationMs);
  }

  /**
   * Simple chase pattern — lights pads sequentially.
   * @param {number} channel
   */
  _chasePattern(channel) {
    for (let i = 0; i < 8; i++) this.clearPadLed(channel, i);
    let idx = 0;
    const step = () => {
      if (idx > 0) this.clearPadLed(channel, idx - 1);
      if (idx < 8) {
        this.setPadLed(channel, idx, LED_ON_VELOCITY);
        idx++;
        setTimeout(step, 80);
      }
    };
    step();
  }

  /**
   * Send a Note On message.
   * @param {number} channel  - MIDI channel 0–15
   * @param {number} note     - Note number 0–127
   * @param {number} velocity - Velocity 0–127
   */
  _sendNoteOn(channel, note, velocity) {
    if (!this._output) return;
    try {
      const status = 0x90 | (channel & 0x0F);
      this._output.send([status, note & 0x7F, velocity & 0x7F]);
    } catch (err) {
      console.warn('[LedManager] MIDI send error:', err.message);
    }
  }

  /**
   * Send a Note Off message.
   * @param {number} channel - MIDI channel 0–15
   * @param {number} note    - Note number 0–127
   */
  _sendNoteOff(channel, note) {
    if (!this._output) return;
    try {
      const status = 0x80 | (channel & 0x0F);
      this._output.send([status, note & 0x7F, 0x00]);
    } catch (err) {
      console.warn('[LedManager] MIDI send error:', err.message);
    }
  }
}
