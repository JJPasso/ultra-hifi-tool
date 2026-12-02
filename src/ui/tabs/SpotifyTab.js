/**
 * SpotifyTab — Search Spotify catalogue and play 30-second previews.
 * No download capability (Spotify API restriction).
 */
export class SpotifyTab {
  /**
   * @param {HTMLElement} containerEl - The #tab-spotify element
   * @param {function(string, string): void} onLoadToDeck - unused for Spotify, kept for interface consistency
   */
  constructor(containerEl, onLoadToDeck) {
    this.container = containerEl;
    this.onLoadToDeck = onLoadToDeck;
    this.results = [];
    this.isSearching = false;
    this.searchQuery = '';
    this._rendered = false;
    this._previewAudio = null;
    this._playingId = null;
  }

  /** Render the Spotify tab UI. */
  render() {
    this._rendered = true;
    this._renderSearchUI();
  }

  /** Render the search interface. */
  _renderSearchUI() {
    this.container.innerHTML = `
      <div class="search-tab">
        <div class="search-toolbar">
          <input type="text" class="search-input" placeholder="Search Spotify…" />
          <button class="btn-browser btn-search">🔍 Search</button>
        </div>
        <div class="search-results">
          <div class="search-msg">Enter a search query to find tracks on Spotify.</div>
        </div>
        <div class="spotify-notice">🎵 Spotify — Preview only (30s). Full download not available.</div>
      </div>`;

    const input = this.container.querySelector('.search-input');
    const searchBtn = this.container.querySelector('.btn-search');

    const doSearch = () => this.search(input.value);
    searchBtn.addEventListener('click', doSearch);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doSearch();
    });
  }

  /** Render the error state when credentials are not configured. */
  _renderCredentialError(message) {
    const resultsEl = this.container.querySelector('.search-results');
    if (!resultsEl) return;
    resultsEl.innerHTML = `
      <div class="spotify-error">
        <div>⚠️ Spotify credentials not configured</div>
        <div>${this._escapeHtml(message || 'Authentication failed.')}</div>
        <div style="font-size:0.45rem;margin-top:4px;">
          Create an app at developer.spotify.com/dashboard and paste its Client ID and Client Secret.
          They are stored encrypted on this PC. (SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET env vars also work.)
        </div>
        <div class="search-toolbar" style="margin-top:6px;">
          <input type="text" class="search-input" id="spotify-client-id" placeholder="Client ID" autocomplete="off" spellcheck="false" />
          <input type="password" class="search-input" id="spotify-client-secret" placeholder="Client Secret" autocomplete="off" />
          <button class="btn-browser" id="btn-spotify-save">💾 Save</button>
        </div>
        <div class="search-msg" id="spotify-cred-msg"></div>
      </div>`;

    const saveBtn = resultsEl.querySelector('#btn-spotify-save');
    const msgEl = resultsEl.querySelector('#spotify-cred-msg');
    saveBtn?.addEventListener('click', async () => {
      const id = resultsEl.querySelector('#spotify-client-id').value;
      const secret = resultsEl.querySelector('#spotify-client-secret').value;
      saveBtn.disabled = true;
      msgEl.textContent = 'Validating with Spotify…';
      try {
        const res = await window.api.setSpotifyCredentials(id, secret);
        if (res && res.success) {
          msgEl.textContent = 'Saved.';
          this.search(this.searchQuery);
        } else {
          msgEl.textContent = (res && res.error) || 'Could not save credentials.';
        }
      } catch (err) {
        msgEl.textContent = err.message || 'Could not save credentials.';
      } finally {
        saveBtn.disabled = false;
      }
    });
  }

  /**
   * Search the Spotify catalogue.
   * @param {string} query
   */
  async search(query) {
    query = (query || '').trim();
    if (!query || this.isSearching) return;

    this.searchQuery = query;
    this.isSearching = true;
    const resultsEl = this.container.querySelector('.search-results');
    if (resultsEl) resultsEl.innerHTML = '<div class="search-msg">Searching…</div>';

    try {
      const results = await window.api.searchSpotify(query);
      if (results && !Array.isArray(results) && results.error) {
        this.results = [];
        if (results.needsCredentials) {
          this._renderCredentialError(results.error);
        } else if (resultsEl) {
          resultsEl.innerHTML = `<div class="search-msg">Search failed: ${this._escapeHtml(results.error)}</div>`;
        }
        return;
      }
      this.results = Array.isArray(results) ? results : [];
      this.renderResults();
    } catch (err) {
      console.error('Spotify search error:', err);
      const msg = err.message || 'Unknown error';
      if (msg.toLowerCase().includes('credentials') || msg.toLowerCase().includes('auth') || msg.toLowerCase().includes('401')) {
        this._renderCredentialError(msg);
      } else {
        if (resultsEl) resultsEl.innerHTML = `<div class="search-msg">Search failed: ${this._escapeHtml(msg)}</div>`;
      }
    } finally {
      this.isSearching = false;
    }
  }

  /** Render search results with preview buttons (no download). */
  renderResults() {
    const resultsEl = this.container.querySelector('.search-results');
    if (!resultsEl) return;

    if (this.results.length === 0) {
      resultsEl.innerHTML = '<div class="search-msg">No results found.</div>';
      return;
    }

    resultsEl.innerHTML = this.results.map((r, i) => {
      const isPlaying = this._playingId === r.id;
      const hasPreview = !!r.previewUrl;

      return `
        <div class="search-result" data-index="${i}">
          ${r.thumbnail ? `<img class="sr-thumb" src="${this._escapeAttr(r.thumbnail)}" alt="" loading="lazy" />` : '<div class="sr-thumb"></div>'}
          <div class="sr-info">
            <div class="sr-title" title="${this._escapeAttr(r.title)}">${this._escapeHtml(r.title)}</div>
            <div class="sr-artist">${this._escapeHtml(r.artist || 'Unknown')}</div>
          </div>
          <span class="sr-duration">${this._formatDuration(r.duration)}</span>
          <div class="sr-actions">
            <button class="btn-preview ${isPlaying ? 'playing' : ''}" data-index="${i}" ${!hasPreview ? 'disabled title="No preview available"' : ''}>
              ${isPlaying ? '⏹' : '▶'} ${hasPreview ? '30s' : 'N/A'}
            </button>
          </div>
        </div>`;
    }).join('');

    // Wire preview buttons
    resultsEl.querySelectorAll('.btn-preview').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        const result = this.results[idx];
        if (result && result.previewUrl) {
          this._togglePreview(result);
        }
      });
    });
  }

  /**
   * Toggle 30-second preview playback for a result.
   * @param {object} result - SearchResult with previewUrl
   */
  _togglePreview(result) {
    // If already playing this track, stop it
    if (this._playingId === result.id) {
      this._stopPreview();
      return;
    }

    // Stop any current preview
    this._stopPreview();

    // Start new preview
    this._previewAudio = new Audio(result.previewUrl);
    this._playingId = result.id;

    this._previewAudio.addEventListener('ended', () => {
      this._playingId = null;
      this._previewAudio = null;
      this.renderResults();
    });

    this._previewAudio.addEventListener('error', () => {
      this._playingId = null;
      this._previewAudio = null;
      this.renderResults();
    });

    this._previewAudio.play().catch(() => {
      this._playingId = null;
      this._previewAudio = null;
      this.renderResults();
    });

    this.renderResults();
  }

  /** Stop the current preview playback. */
  _stopPreview() {
    if (this._previewAudio) {
      this._previewAudio.pause();
      this._previewAudio.src = '';
      this._previewAudio = null;
    }
    this._playingId = null;
    this.renderResults();
  }

  _formatDuration(sec) {
    if (!sec || isNaN(sec)) return '—';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  _escapeHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  _escapeAttr(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}
