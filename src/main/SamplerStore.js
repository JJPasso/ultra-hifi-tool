/**
 * SamplerStore — Persists sampler slot configuration to a JSON file.
 *
 * Runs in the Electron main process (CommonJS).
 * Stores file paths for each sample slot so they can be reloaded on startup.
 *
 * File: {userData}/sampler-config.json
 */
const fs = require('fs');
const path = require('path');

class SamplerStore {
  /**
   * @param {string} userDataPath - Electron app.getPath('userData')
   */
  constructor(userDataPath) {
    this._filePath = path.join(userDataPath, 'sampler-config.json');
  }

  /**
   * Save sampler configuration.
   * @param {object} config - { slots: { 0: [{filePath, name}×8], 1: [{filePath, name}×8] } }
   */
  async save(config) {
    try {
      const data = JSON.stringify(config, null, 2);
      fs.writeFileSync(this._filePath, data, 'utf-8');
    } catch (err) {
      console.error('[SamplerStore] Failed to save:', err.message);
      throw err;
    }
  }

  /**
   * Load sampler configuration.
   * @returns {Promise<object>} Config object or default empty config
   */
  async load() {
    const empty = { slots: { 0: new Array(8).fill(null), 1: new Array(8).fill(null) } };

    if (!fs.existsSync(this._filePath)) {
      return empty;
    }

    try {
      const raw = fs.readFileSync(this._filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.slots) {
        console.warn('[SamplerStore] Invalid config file');
        return empty;
      }
      return parsed;
    } catch (err) {
      console.warn('[SamplerStore] Corrupt config file:', err.message);
      return empty;
    }
  }
}

module.exports = { SamplerStore };
