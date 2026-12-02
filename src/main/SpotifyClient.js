/**
 * SpotifyClient - Client for the Spotify Web API.
 *
 * Uses the Client Credentials Flow (OAuth2) for authentication.
 * Provides catalog search returning SearchResult[] with isDownloadable=false.
 *
 * Spotify API docs: https://developer.spotify.com/documentation/web-api
 */

class SpotifyClient {
  /**
   * @param {string} clientId     - Spotify application client ID
   * @param {string} clientSecret - Spotify application client secret
   */
  constructor(clientId, clientSecret) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.accessToken = null;
    this.tokenExpiry = 0; // epoch ms when the current token expires
  }

  // ── Authentication ──────────────────────────────────────────────

  /**
   * Authenticate with Spotify using the Client Credentials Flow.
   * Stores the access token and its expiry time.
   *
   * @throws {Error} If credentials are missing or the request fails.
   */
  async authenticate() {
    if (!this.clientId || !this.clientSecret) {
      throw new Error('Spotify credentials are not configured');
    }

    const basicAuth = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');

    const response = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      throw new Error(
        `Spotify authentication failed (${response.status}): ${errorBody || response.statusText}`
      );
    }

    const data = await response.json();

    this.accessToken = data.access_token;
    // Expire 60 s early to avoid edge-case clock drift
    this.tokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
  }

  /**
   * Ensure we have a valid (non-expired) access token.
   * Automatically re-authenticates when the token is missing or expired.
   */
  async _ensureAuthenticated() {
    if (!this.accessToken || Date.now() >= this.tokenExpiry) {
      await this.authenticate();
    }
  }

  // ── Search ──────────────────────────────────────────────────────

  /**
   * Search the Spotify catalog for tracks.
   *
   * @param {string} query - Search text
   * @param {number} [limit=10] - Max results (1-10; Spotify capped Development Mode apps at 10 in Feb 2026)
   * @returns {Promise<SearchResult[]>} Results with isDownloadable=false
   * @throws {Error} On auth failure, rate limiting, or network errors
   */
  async searchTracks(query, limit = 10) {
    if (!query || typeof query !== 'string' || !query.trim()) {
      return [];
    }

    await this._ensureAuthenticated();

    const url =
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query.trim())}&type=track&limit=${limit}`;

    const response = await fetch(url, {
      headers: { 'Authorization': `Bearer ${this.accessToken}` },
    });

    // ── Rate limiting (429) ──
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After') || '?';
      throw new Error(
        `Spotify rate limit exceeded. Retry after ${retryAfter} seconds.`
      );
    }

    // ── Token expired mid-flight (401) – retry once ──
    if (response.status === 401) {
      this.accessToken = null;
      this.tokenExpiry = 0;
      await this.authenticate();

      const retryResponse = await fetch(url, {
        headers: { 'Authorization': `Bearer ${this.accessToken}` },
      });

      if (!retryResponse.ok) {
        throw new Error(
          `Spotify search failed after re-auth (${retryResponse.status})`
        );
      }

      return this._parseSearchResponse(await retryResponse.json());
    }

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      throw new Error(
        `Spotify search failed (${response.status}): ${errorBody || response.statusText}`
      );
    }

    return this._parseSearchResponse(await response.json());
  }

  // ── Helpers ─────────────────────────────────────────────────────

  /**
   * Parse the raw Spotify search API response into SearchResult[].
   *
   * @param {Object} data - Parsed JSON from the Spotify /v1/search endpoint
   * @returns {SearchResult[]}
   */
  _parseSearchResponse(data) {
    if (!data || !data.tracks || !Array.isArray(data.tracks.items)) {
      return [];
    }

    return data.tracks.items.map((track) => ({
      id: track.id,
      title: track.name,
      artist: track.artists.map((a) => a.name).join(', '),
      duration: Math.round(track.duration_ms / 1000),
      thumbnail: (track.album && track.album.images && track.album.images[0]?.url) || '',
      url: (track.external_urls && track.external_urls.spotify) || '',
      source: 'spotify',
      previewUrl: track.preview_url || null,
      isDownloadable: false, // Spotify does not allow full downloads
    }));
  }
}

module.exports = { SpotifyClient };
