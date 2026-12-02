/**
 * SpotifyCredentialStore — Persists Spotify API credentials for the app.
 *
 * Runs in the Electron main process (CommonJS).
 * The client secret is encrypted with Electron safeStorage (DPAPI on Windows,
 * Keychain on macOS, libsecret on Linux) and never stored in plain text.
 *
 * File: {userData}/spotify-credentials.json
 */
const fs = require('fs');
const path = require('path');
const { safeStorage } = require('electron');

class SpotifyCredentialStore {
  /**
   * @param {string} userDataPath - Electron app.getPath('userData')
   */
  constructor(userDataPath) {
    this._filePath = path.join(userDataPath, 'spotify-credentials.json');
  }

  /**
   * Load stored credentials.
   * @returns {{clientId: string, clientSecret: string} | null}
   */
  load() {
    if (!fs.existsSync(this._filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this._filePath, 'utf-8'));
      if (!parsed || !parsed.clientId || !parsed.clientSecret) return null;
      if (!safeStorage.isEncryptionAvailable()) return null;
      const clientSecret = safeStorage.decryptString(Buffer.from(parsed.clientSecret, 'base64'));
      return { clientId: parsed.clientId, clientSecret };
    } catch (err) {
      console.warn('[SpotifyCredentialStore] Could not read credentials:', err.message);
      return null;
    }
  }

  /**
   * Save credentials, encrypting the client secret.
   * @param {string} clientId
   * @param {string} clientSecret
   * @throws {Error} If OS-level encryption is not available.
   */
  save(clientId, clientSecret) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Secure storage is not available on this system. Use SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET environment variables instead.');
    }
    const data = {
      clientId,
      clientSecret: safeStorage.encryptString(clientSecret).toString('base64'),
    };
    fs.writeFileSync(this._filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  /** Delete stored credentials. */
  clear() {
    if (fs.existsSync(this._filePath)) fs.unlinkSync(this._filePath);
  }
}

module.exports = { SpotifyCredentialStore };
