/**
 * HotCueStore — Persists hot cue data per track to JSON files on disk.
 *
 * Runs in the Electron main process (CommonJS). Each track's hot cues are
 * stored in a separate JSON file under {userData}/hotcues/, keyed by a
 * filesystem-safe hash of the track's file path.
 *
 * File format:
 *   { "trackId": "/path/to/track.mp3", "hotCues": [ ...8 elements... ] }
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class HotCueStore {
  /**
   * @param {string} userDataPath - Electron app.getPath('userData')
   */
  constructor(userDataPath) {
    this._dir = path.join(userDataPath, 'hotcues');
    this._ensureDir();
  }

  /**
   * Save hot cue data for a track.
   * @param {string} trackId  - Track identifier (typically the file path)
   * @param {Array}  hotCues  - Array of 8 elements (null or cue objects)
   */
  async save(trackId, hotCues) {
    const filePath = this._filePath(trackId);
    const data = JSON.stringify({ trackId, hotCues }, null, 2);

    try {
      fs.writeFileSync(filePath, data, 'utf-8');
    } catch (err) {
      console.error('[HotCueStore] Failed to save:', err.message);
      throw err;
    }
  }

  /**
   * Load hot cue data for a track.
   * Returns { hotCues: [...] } or { hotCues: [null x 8] } on error/missing.
   *
   * @param {string} trackId - Track identifier
   * @returns {Promise<{ hotCues: Array }>}
   */
  async load(trackId) {
    const filePath = this._filePath(trackId);
    const empty = { hotCues: new Array(8).fill(null) };

    if (!fs.existsSync(filePath)) {
      return empty;
    }

    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);

      if (!parsed || !Array.isArray(parsed.hotCues)) {
        console.warn('[HotCueStore] Invalid data in', filePath);
        return empty;
      }

      return { hotCues: parsed.hotCues };
    } catch (err) {
      console.warn('[HotCueStore] Corrupt or unreadable file:', filePath, err.message);
      return empty;
    }
  }

  // ── Internal ──

  /**
   * Derive a filesystem-safe filename from a track ID using SHA-256 hash.
   * @param {string} trackId
   * @returns {string} Full path to the JSON file
   */
  _filePath(trackId) {
    const hash = crypto.createHash('sha256').update(trackId || '').digest('hex');
    return path.join(this._dir, `${hash}.json`);
  }

  /**
   * Ensure the hotcues directory exists.
   */
  _ensureDir() {
    if (!fs.existsSync(this._dir)) {
      fs.mkdirSync(this._dir, { recursive: true });
    }
  }
}

module.exports = { HotCueStore };
