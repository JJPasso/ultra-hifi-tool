/**
 * SamplerEngine — 8 sample slots per deck, triggered by performance pads.
 *
 * Each slot stores a decoded AudioBuffer. Samples are played as independent
 * AudioBufferSourceNodes connected to the master bus. Velocity controls volume.
 *
 * Supports retrigger (stop previous instance before starting new one),
 * and persistence of sample file paths via IPC.
 */

export class SamplerEngine extends EventTarget {
  /**
   * @param {import('./AudioEngine.js').AudioEngine} audioEngine
   */
  constructor(audioEngine) {
    super();

    /** @type {import('./AudioEngine.js').AudioEngine} */
    this._engine = audioEngine;

    /**
     * Per-deck sample slots. Each is Array(8) of null or
     * { buffer: AudioBuffer, name: string, filePath: string }
     */
    this.slots = {
      0: new Array(8).fill(null),
      1: new Array(8).fill(null),
    };

    /**
     * Active source nodes for retrigger management.
     * Each is Array(8) of null or { source: AudioBufferSourceNode, gain: GainNode }
     */
    this._activeSources = {
      0: new Array(8).fill(null),
      1: new Array(8).fill(null),
    };
  }

  /**
   * Load an audio file into a sample slot.
   * Reads the file via IPC and decodes to AudioBuffer.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} slotIndex - 0–7
   * @param {string} filePath  - Absolute path to audio file
   */
  async loadSample(deckIndex, slotIndex, filePath) {
    try {
      const result = await window.api.readAudioFile(filePath);
      if (!result || !result.data) {
        this.dispatchEvent(new CustomEvent('sampleerror', {
          detail: { deckIndex, slotIndex, error: 'Could not read file' }
        }));
        return;
      }

      const ab = result.data instanceof ArrayBuffer
        ? result.data
        : result.data.buffer.slice(result.data.byteOffset, result.data.byteOffset + result.data.byteLength);

      const buffer = await this._engine.ctx.decodeAudioData(ab);

      this.slots[deckIndex][slotIndex] = {
        buffer,
        name: result.name || filePath.split(/[\\/]/).pop(),
        filePath,
      };

      this.dispatchEvent(new CustomEvent('sampleloaded', {
        detail: { deckIndex, slotIndex, name: this.slots[deckIndex][slotIndex].name }
      }));
    } catch (err) {
      console.warn('[SamplerEngine] Failed to load sample:', err.message);
      this.dispatchEvent(new CustomEvent('sampleerror', {
        detail: { deckIndex, slotIndex, error: err.message }
      }));
    }
  }

  /**
   * Clear a sample slot, releasing the AudioBuffer.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} slotIndex - 0–7
   */
  clearSlot(deckIndex, slotIndex) {
    this.stopSample(deckIndex, slotIndex);
    this.slots[deckIndex][slotIndex] = null;

    this.dispatchEvent(new CustomEvent('samplecleared', {
      detail: { deckIndex, slotIndex }
    }));
  }

  /**
   * Trigger a sample — play the AudioBuffer in the given slot.
   * Velocity (1–127) controls volume via linear mapping.
   * If the sample is already playing, retrigger (stop + restart).
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} slotIndex - 0–7
   * @param {number} velocity  - MIDI velocity 0–127
   */
  triggerSample(deckIndex, slotIndex, velocity) {
    const slot = this.slots[deckIndex][slotIndex];
    if (!slot || !slot.buffer) return; // Empty slot — ignore

    // Stop previous instance (retrigger)
    this.stopSample(deckIndex, slotIndex);

    const ctx = this._engine.ctx;

    // Create source
    const source = ctx.createBufferSource();
    source.buffer = slot.buffer;

    // Velocity → volume: 1→0.01, 127→1.0
    const volume = 0.01 + ((velocity || 127) / 127) * 0.99;
    const gainNode = ctx.createGain();
    gainNode.gain.value = volume;

    // Connect: source → gain → master
    source.connect(gainNode);
    gainNode.connect(this._engine.masterGain);

    source.onended = () => {
      this._activeSources[deckIndex][slotIndex] = null;
      try { gainNode.disconnect(); } catch (_) {}
    };

    source.start(0);
    this._activeSources[deckIndex][slotIndex] = { source, gain: gainNode };

    this.dispatchEvent(new CustomEvent('sampleplaying', {
      detail: { deckIndex, slotIndex, playing: true }
    }));
  }

  /**
   * Stop a playing sample.
   *
   * @param {number} deckIndex - 0 or 1
   * @param {number} slotIndex - 0–7
   */
  stopSample(deckIndex, slotIndex) {
    const active = this._activeSources[deckIndex][slotIndex];
    if (!active) return;

    try { active.source.stop(); } catch (_) {}
    try { active.source.disconnect(); } catch (_) {}
    try { active.gain.disconnect(); } catch (_) {}
    this._activeSources[deckIndex][slotIndex] = null;
  }

  /**
   * Get slot info for UI display.
   * @param {number} deckIndex - 0 or 1
   * @returns {Array} Array of 8 elements (null or { name, filePath })
   */
  getSlots(deckIndex) {
    return this.slots[deckIndex].map(s => s ? { name: s.name, filePath: s.filePath } : null);
  }

  /**
   * Save sampler configuration to disk via IPC.
   * Stores file paths only (not AudioBuffers).
   */
  async saveConfig() {
    const config = {
      slots: {
        0: this.slots[0].map(s => s ? { filePath: s.filePath, name: s.name } : null),
        1: this.slots[1].map(s => s ? { filePath: s.filePath, name: s.name } : null),
      }
    };

    try {
      await window.api.saveSamplerConfig(config);
    } catch (err) {
      console.warn('[SamplerEngine] Failed to save config:', err.message);
    }
  }

  /**
   * Load sampler configuration from disk and decode all sample files.
   */
  async loadConfig() {
    try {
      const config = await window.api.loadSamplerConfig();
      if (!config || !config.slots) return;

      for (const deckIndex of [0, 1]) {
        const deckSlots = config.slots[deckIndex];
        if (!Array.isArray(deckSlots)) continue;

        for (let i = 0; i < 8 && i < deckSlots.length; i++) {
          const entry = deckSlots[i];
          if (entry && entry.filePath) {
            await this.loadSample(deckIndex, i, entry.filePath);
          }
        }
      }
    } catch (err) {
      console.warn('[SamplerEngine] Failed to load config:', err.message);
    }
  }
}
