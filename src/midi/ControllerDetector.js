/**
 * ControllerDetector — Detects the Pioneer DDJ-SB3 via the Web MIDI API.
 *
 * Scans for a MIDI device whose name contains "DDJ-SB3" (case-insensitive),
 * opens input/output ports, and emits 'connected' / 'disconnected' events.
 * Handles hot-plug via the statechange event.
 */
export class ControllerDetector extends EventTarget {
  constructor() {
    super();
    /** @type {MIDIAccess|null} */
    this._midiAccess = null;
    /** @type {MIDIInput|null} */
    this._input = null;
    /** @type {MIDIOutput|null} */
    this._output = null;
    this._connected = false;
    this._onStateChange = this._onStateChange.bind(this);
  }

  /**
   * Request MIDI access and scan for the DDJ-SB3.
   * Listens for future connect/disconnect via statechange.
   */
  async init() {
    if (!navigator.requestMIDIAccess) {
      console.warn('[ControllerDetector] Web MIDI API not available');
      this.dispatchEvent(new CustomEvent('error', {
        detail: { message: 'MIDI not available in this browser' }
      }));
      return;
    }

    try {
      this._midiAccess = await navigator.requestMIDIAccess({ sysex: false });
    } catch (err) {
      console.warn('[ControllerDetector] MIDI access denied:', err.message);
      this.dispatchEvent(new CustomEvent('error', {
        detail: { message: 'MIDI access denied' }
      }));
      return;
    }

    this._midiAccess.addEventListener('statechange', this._onStateChange);
    this._scanPorts();
  }

  /** @returns {MIDIInput|null} Current MIDI input port */
  getInput() {
    return this._input;
  }

  /** @returns {MIDIOutput|null} Current MIDI output port */
  getOutput() {
    return this._output;
  }

  /** @returns {boolean} Whether the DDJ-SB3 is currently connected */
  isConnected() {
    return this._connected;
  }

  /** Clean up listeners and release ports */
  destroy() {
    if (this._midiAccess) {
      this._midiAccess.removeEventListener('statechange', this._onStateChange);
    }
    this._releasePorts();
    this._midiAccess = null;
  }

  // ── Internal ──

  /**
   * Handle MIDI port state changes (connect / disconnect).
   * @param {MIDIConnectionEvent} event
   */
  _onStateChange(event) {
    const port = event.port;
    const name = (port.name || '').toLowerCase();

    if (!name.includes('ddj-sb3')) return;

    if (port.state === 'connected') {
      this._scanPorts();
    } else if (port.state === 'disconnected') {
      if (this._connected) {
        this._releasePorts();
        this._connected = false;
        this.dispatchEvent(new CustomEvent('disconnected'));
      }
    }
  }

  /**
   * Scan all MIDI ports for a DDJ-SB3 device.
   * Opens the first matching input and output.
   */
  _scanPorts() {
    if (!this._midiAccess) return;

    let foundInput = null;
    let foundOutput = null;

    for (const input of this._midiAccess.inputs.values()) {
      if ((input.name || '').toLowerCase().includes('ddj-sb3')) {
        foundInput = input;
        break;
      }
    }

    for (const output of this._midiAccess.outputs.values()) {
      if ((output.name || '').toLowerCase().includes('ddj-sb3')) {
        foundOutput = output;
        break;
      }
    }

    if (foundInput && foundOutput && !this._connected) {
      this._input = foundInput;
      this._output = foundOutput;
      this._connected = true;

      // Open ports (some implementations require explicit open)
      if (this._input.open) this._input.open();
      if (this._output.open) this._output.open();

      this.dispatchEvent(new CustomEvent('connected', {
        detail: { input: this._input, output: this._output }
      }));
    }
  }

  /** Release held ports */
  _releasePorts() {
    if (this._input && this._input.close) {
      try { this._input.close(); } catch (_) { /* ignore */ }
    }
    if (this._output && this._output.close) {
      try { this._output.close(); } catch (_) { /* ignore */ }
    }
    this._input = null;
    this._output = null;
  }
}
