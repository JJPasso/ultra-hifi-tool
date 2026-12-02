/**
 * MidiMapper — Parses incoming MIDI messages from the DDJ-SB3 and dispatches
 * them as named actions via an event-callback system.
 *
 * Contains the static mapping table for the Pioneer DDJ-SB3-N controller.
 * Handles shift state tracking, 14-bit tempo slider accumulation, and
 * routes pad messages from dedicated pad channels (7/8) to the PadModeManager.
 *
 * DDJ-SB3 channel layout:
 *   Channel 0 — Deck 1 transport / mixer
 *   Channel 1 — Deck 2 transport / mixer
 *   Channel 6 — Crossfader, filter, browse, load
 *   Channel 7 — Deck 1 performance pads
 *   Channel 8 — Deck 2 performance pads
 */

import { mapCC7, mapCC14, jogDelta } from './MidiMapping.js';

// ── Static Mapping Tables ──

/**
 * Note-on mapping: { channel -> { note -> action } }
 * Actions are strings that listeners register for via on().
 */
const NOTE_MAP = {
  // Deck 1 transport (channel 0)
  0: {
    0x0B: 'deck.togglePlay',
    0x0C: 'deck.cue',
    0x58: 'deck.harmonicSync',
    0x3F: 'shift.on',
    0x36: 'jog.touchOn',
    0x54: 'deck.togglePFL',
    0x12: 'deck.loopHalf',
    0x13: 'deck.loopDouble',
    0x14: 'deck.toggleLoop',
    0x46: 'deck.loadSelected',
  },
  // Deck 2 transport (channel 1)
  1: {
    0x0B: 'deck.togglePlay',
    0x0C: 'deck.cue',
    0x58: 'deck.harmonicSync',
    0x3F: 'shift.on',
    0x36: 'jog.touchOn',
    0x54: 'deck.togglePFL',
    0x12: 'deck.loopHalf',
    0x13: 'deck.loopDouble',
    0x14: 'deck.toggleLoop',
    0x46: 'deck.loadSelected',
  },
  // Browse / Load (channel 6)
  6: {
    0x41: 'browser.select',
    0x46: 'deck.loadSelected',
  },
  // DDJ-SB3 Load buttons are on deck channels
  // Load A = note 0x46 on channel 0, Load B = note 0x46 on channel 1
  // Already handled: note 0x46 on channels 0/1 maps to deck.loadSelected
};

/**
 * Note-off mapping: only for controls that need explicit off handling.
 */
const NOTE_OFF_MAP = {
  0: {
    0x3F: 'shift.off',
    0x36: 'jog.touchOff',
  },
  1: {
    0x3F: 'shift.off',
    0x36: 'jog.touchOff',
  },
};

/**
 * CC mapping: { channel -> { cc -> action } }
 */
const CC_MAP = {
  // Deck 1 mixer CCs (channel 0)
  0: {
    0x13: 'deck.setVolume',
    0x07: 'deck.setEQ.hi',
    0x0B: 'deck.setEQ.mid',
    0x0F: 'deck.setEQ.low',
    0x04: 'deck.setTrim',
    0x17: 'deck.setFilterCut',
    0x00: 'tempo.msb',
    0x20: 'tempo.lsb',
    0x22: 'deck.jog',
    0x23: 'deck.jogTouch',
    0x21: 'jog.touch',
  },
  // Deck 2 mixer CCs (channel 1)
  1: {
    0x13: 'deck.setVolume',
    0x07: 'deck.setEQ.hi',
    0x0B: 'deck.setEQ.mid',
    0x0F: 'deck.setEQ.low',
    0x04: 'deck.setTrim',
    0x17: 'deck.setFilterCut',
    0x00: 'tempo.msb',
    0x20: 'tempo.lsb',
    0x22: 'deck.jog',
    0x23: 'deck.jogTouch',
    0x21: 'jog.touch',
  },
  // Global mixer CCs (channel 6)
  6: {
    0x1F: 'mixer.crossfade',
    0x17: 'deck.setFilterCut',
    0x40: 'browser.scroll',
  },
};

/**
 * Pad note ranges on dedicated pad channels.
 * Channel 7 = Deck 1 pads, Channel 8 = Deck 2 pads.
 * Notes 0x00–0x07 = normal pad press
 * Notes 0x08–0x0F = shift+pad press (pad index = note - 0x08)
 */
const PAD_CHANNELS = { 7: 0, 8: 1 }; // channel → deckIndex

export class MidiMapper {
  /**
   * @param {ControllerDetector} controllerDetector
   */
  constructor(controllerDetector) {
    /** @type {Map<string, Function[]>} */
    this._listeners = new Map();

    /** Shift state per deck channel */
    this._shiftState = { 0: false, 1: false };

    /** 14-bit tempo MSB accumulator per deck channel */
    this._tempoMSB = { 0: 0, 1: 0 };

    this._onMessage = this._onMessage.bind(this);

    if (controllerDetector) {
      controllerDetector.addEventListener('connected', (e) => {
        const { input } = e.detail;
        if (input) {
          input.onmidimessage = this._onMessage;
        }
      });

      controllerDetector.addEventListener('disconnected', () => {
        // Input port is released by ControllerDetector
      });

      // If already connected, wire up immediately
      const existingInput = controllerDetector.getInput();
      if (existingInput) {
        existingInput.onmidimessage = this._onMessage;
      }
    }
  }

  /**
   * Register a callback for a named action.
   * @param {string}   action   - Action name (e.g. 'deck.togglePlay')
   * @param {Function} callback - Called with { deckIndex, value, channel, ... }
   */
  on(action, callback) {
    if (!this._listeners.has(action)) {
      this._listeners.set(action, []);
    }
    this._listeners.get(action).push(callback);
  }

  /**
   * Remove a callback for a named action.
   * @param {string}   action
   * @param {Function} callback
   */
  off(action, callback) {
    const list = this._listeners.get(action);
    if (!list) return;
    const idx = list.indexOf(callback);
    if (idx !== -1) list.splice(idx, 1);
  }

  /**
   * Get the current shift state for a deck.
   * @param {number} deckIndex - 0 or 1
   * @returns {boolean}
   */
  isShiftHeld(deckIndex) {
    return !!this._shiftState[deckIndex];
  }

  // ── Internal ──

  /**
   * Emit an action to all registered listeners.
   * @param {string} action
   * @param {object} data
   */
  _emit(action, data) {
    const list = this._listeners.get(action);
    if (!list) return;
    for (const cb of list) {
      try {
        cb(data);
      } catch (err) {
        console.warn(`[MidiMapper] Error in handler for '${action}':`, err);
      }
    }
  }

  /**
   * Parse and dispatch an incoming MIDI message.
   * @param {MIDIMessageEvent} event
   */
  _onMessage(event) {
    const data = event.data;
    if (!data || data.length < 2) return;

    const status = data[0];
    const data1 = data[1];
    const data2 = data.length > 2 ? data[2] : 0;

    const type = status & 0xF0;
    const channel = status & 0x0F;

    // Route by message type
    switch (type) {
      case 0x90: // Note On
        this._handleNoteOn(channel, data1, data2);
        break;
      case 0x80: // Note Off
        this._handleNoteOff(channel, data1, data2);
        break;
      case 0xB0: // Control Change
        this._handleCC(channel, data1, data2);
        break;
      default:
        // Ignore other message types (sysex, etc.)
        break;
    }
  }

  /**
   * Handle Note On messages.
   * Note On with velocity 0 is treated as Note Off (standard MIDI convention).
   */
  _handleNoteOn(channel, note, velocity) {
    // Note On with velocity 0 = Note Off
    if (velocity === 0) {
      this._handleNoteOff(channel, note, 0);
      return;
    }

    // ── Pad channels (7 = deck 1, 8 = deck 2) ──
    if (channel in PAD_CHANNELS) {
      const deckIndex = PAD_CHANNELS[channel];
      if (note >= 0x00 && note <= 0x07) {
        // Normal pad press
        this._emit('pad.press', { deckIndex, padIndex: note, velocity });
      } else if (note >= 0x08 && note <= 0x0F) {
        // Shift+pad press
        this._emit('pad.shiftPress', { deckIndex, padIndex: note - 0x08, velocity });
      }
      return;
    }

    // ── Deck / transport / browse channels ──
    const deckIndex = (channel === 6) ? null : channel; // channel 6 is global

    // Shift state tracking
    if (note === 0x3F && (channel === 0 || channel === 1)) {
      this._shiftState[channel] = true;
      this._emit('shift.on', { deckIndex: channel });
      return;
    }

    // Look up in note map
    const channelMap = NOTE_MAP[channel];
    if (channelMap && channelMap[note]) {
      const action = channelMap[note];

      // For load on channel 6, determine deck from data2 or use convention
      // DDJ-SB3 sends load on channel 6 — we need to determine which deck
      // The load button note 0x46 on channel 6 doesn't inherently carry deck info
      // Convention: we'll emit with deckIndex null and let app.js handle it
      this._emit(action, {
        deckIndex,
        channel,
        note,
        velocity,
      });
    }
  }

  /**
   * Handle Note Off messages.
   */
  _handleNoteOff(channel, note, velocity) {
    // ── Pad channels ──
    if (channel in PAD_CHANNELS) {
      const deckIndex = PAD_CHANNELS[channel];
      if (note >= 0x00 && note <= 0x07) {
        this._emit('pad.release', { deckIndex, padIndex: note });
      } else if (note >= 0x08 && note <= 0x0F) {
        this._emit('pad.shiftRelease', { deckIndex, padIndex: note - 0x08 });
      }
      return;
    }

    // Shift state tracking
    if (note === 0x3F && (channel === 0 || channel === 1)) {
      this._shiftState[channel] = false;
      this._emit('shift.off', { deckIndex: channel });
      return;
    }

    // Note-off actions
    const channelMap = NOTE_OFF_MAP[channel];
    if (channelMap && channelMap[note]) {
      const action = channelMap[note];
      this._emit(action, {
        deckIndex: (channel === 6) ? null : channel,
        channel,
        note,
        velocity,
      });
    }
  }

  /**
   * Handle Control Change messages.
   * Includes 14-bit tempo slider accumulation and value mapping.
   */
  _handleCC(channel, cc, value) {
    const deckIndex = (channel === 6) ? null : channel;

    // ── 14-bit tempo slider (MSB/LSB) ──
    if (cc === 0x00 && (channel === 0 || channel === 1)) {
      // Accumulate MSB, wait for LSB
      this._tempoMSB[channel] = value;
      return;
    }

    if (cc === 0x20 && (channel === 0 || channel === 1)) {
      // LSB received — combine with stored MSB and dispatch
      const msb = this._tempoMSB[channel];
      const mapped = mapCC14(msb, value, -8, 8);
      this._emit('deck.setPitch', {
        deckIndex: channel,
        value: mapped,
        raw: { msb, lsb: value },
      });
      return;
    }

    // ── Jog wheel (outer ring — pitch bend) ──
    if (cc === 0x22 && (channel === 0 || channel === 1)) {
      const delta = jogDelta(value);
      this._emit('deck.jog', {
        deckIndex: channel,
        value: delta,
        raw: value,
      });
      return;
    }

    // ── Jog wheel platter (touch surface — scratch) ──
    if (cc === 0x23 && (channel === 0 || channel === 1)) {
      const delta = jogDelta(value);
      this._emit('deck.jogTouch', {
        deckIndex: channel,
        value: delta,
        raw: value,
      });
      return;
    }

    // ── Browse encoder (channel 6, CC 0x40) ──
    if (cc === 0x40 && channel === 6) {
      const delta = jogDelta(value); // same signed interpretation
      this._emit('browser.scroll', {
        deckIndex: null,
        value: delta,
        raw: value,
      });
      return;
    }

    // ── Standard CC mapping ──
    const channelCCMap = CC_MAP[channel];
    if (channelCCMap && channelCCMap[cc]) {
      const action = channelCCMap[cc];

      // Map value based on action type
      let mappedValue = value;

      if (action === 'deck.setVolume') {
        mappedValue = mapCC7(value, 0, 1);
      } else if (action === 'mixer.crossfade') {
        mappedValue = mapCC7(value, 0, 1);
      } else if (action === 'deck.setEQ.hi' || action === 'deck.setEQ.mid' || action === 'deck.setEQ.low') {
        // Center-weighted mapping: MIDI 0→-26dB, MIDI 64→0dB, MIDI 127→+6dB
        if (value <= 64) {
          mappedValue = -26 + (value / 64) * 26; // 0→-26, 64→0
        } else {
          mappedValue = ((value - 64) / 63) * 6;  // 64→0, 127→+6
        }
      } else if (action === 'deck.setTrim') {
        mappedValue = mapCC7(value, -12, 12);
      } else if (action === 'deck.setFilterCut') {
        mappedValue = mapCC7(value, 0, 1);
      }

      this._emit(action, {
        deckIndex: (channel === 6) ? null : channel,
        value: mappedValue,
        raw: value,
        channel,
        cc,
      });
    }
  }
}
