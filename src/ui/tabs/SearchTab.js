/**
 * SearchTab — Base class for YouTube and SoundCloud search tabs.
 * Handles search, result rendering, download initiation, progress tracking,
 * and disabled state when yt-dlp is not installed.
 */
export class SearchTab {
  /**
   * @param {HTMLElement} containerEl - The tab content element
   * @param {'youtube'|'soundcloud'} source
   * @param {function(string, string): void} onLoadToDeck - callback(deckId, filePath)
   */
  constructor(containerEl, source, onLoadToDeck) {
    this.container = containerEl;
    this.source = source;
    this.onLoadToDeck = onLoadToDeck;
    this.results = [];
    this.isSearching = false;
    this.searchQuery = '';
    this.ytdlpAvailable = null; // null = unknown, true/false
    this._rendered = false;
    this._downloadProgress = new Map(); // resultId -> { percent, status }
  }

  /** Render the search tab UI. */
  render() {
    this._rendered = true;
    this.container.innerHTML = '<div class="search-msg">Checking yt-dlp…</div>';
    this._checkYtdlp();
  }

  /** Check if yt-dlp is available, then render accordingly. */
  async _checkYtdlp() {
    try {
      const available = await window.api.checkYtdlp();
      this.ytdlpAvailable = !!available;
    } catch {
      this.ytdlpAvailable = false;
    }

    if (!this.ytdlpAvailable) {
      this._renderDisabled();
    } else {
      this._renderSearchUI();
    }
  }

  /** Render the disabled state with installation instructions. */
  _renderDisabled() {
    const label = this.source === 'youtube' ? 'YouTube' : 'SoundCloud';
    this.container.innerHTML = `
      <div class="search-disabled">
        <div>⚠️ yt-dlp is not installed</div>
        <div>${label} search and download requires yt-dlp.</div>
        <div>Install it with:</div>
        <code>pip install yt-dlp</code>
        <div>or</div>
        <code>brew install yt-dlp</code>
        <div style="margin-top:4px;">
          <button class="btn-browser" id="btn-recheck-${this.source}">Re-check</button>
        </div>
      </div>`;

    this.container.querySelector(`#btn-recheck-${this.source}`).addEventListener('click', () => {
      this.container.innerHTML = '<div class="search-msg">Checking yt-dlp…</div>';
      this._checkYtdlp();
    });
  }

  /** Render the search UI (enabled state). */
  _renderSearchUI() {
    const label = this.source === 'youtube' ? 'YouTube' : 'SoundCloud';
    this.container.innerHTML = `
      <div class="search-tab">
        <div class="search-toolbar">
          <input type="text" class="search-input" placeholder="Search ${label}…" />
          <button class="btn-browser btn-search">🔍 Search</button>
        </div>
        <div class="search-results">
          <div class="search-msg">Enter a search query to find tracks on ${label}.</div>
        </div>
      </div>`;

    const input = this.container.querySelector('.search-input');
    const searchBtn = this.container.querySelector('.btn-search');

    const doSearch = () => this.search(input.value);
    searchBtn.addEventListener('click', doSearch);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doSearch();
    });

    // Listen for download progress/complete/error to update inline indicators
    this._initProgressListeners();
  }

  /**
   * Execute a search against the service.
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
      let results;
      if (this.source === 'youtube') {
        results = await window.api.searchYouTube(query);
      } else {
        results = await window.api.searchSoundCloud(query);
      }
      this.results = results || [];
      this.renderResults();
    } catch (err) {
      console.error(`Search error (${this.source}):`, err);
      if (resultsEl) resultsEl.innerHTML = `<div class="search-msg">Search failed: ${this._escapeHtml(err.message || 'Unknown error')}</div>`;
    } finally {
      this.isSearching = false;
    }
  }

  /** Render the search results list. */
  renderResults() {
    const resultsEl = this.container.querySelector('.search-results');
    if (!resultsEl) return;

    if (this.results.length === 0) {
      resultsEl.innerHTML = '<div class="search-msg">No results found.</div>';
      return;
    }

    resultsEl.innerHTML = this.results.map((r, i) => {
      const progress = this._downloadProgress.get(r.id);
      const isDownloading = progress && progress.status !== 'complete' && progress.status !== 'error';
      const isComplete = progress && progress.status === 'complete';
      const isError = progress && progress.status === 'error';
      const pct = progress ? Math.round(progress.percent || 0) : 0;

      return `
        <div class="search-result" data-index="${i}">
          ${r.thumbnail ? `<img class="sr-thumb" src="${this._escapeAttr(r.thumbnail)}" alt="" loading="lazy" />` : '<div class="sr-thumb"></div>'}
          <div class="sr-info">
            <div class="sr-title" title="${this._escapeAttr(r.title)}">${this._escapeHtml(r.title)}</div>
            <div class="sr-artist">${this._escapeHtml(r.artist || 'Unknown')}</div>
          </div>
          <span class="sr-duration">${this._formatDuration(r.duration)}</span>
          <div class="sr-actions">
            ${isDownloading ? `
              <div class="sr-progress"><div class="sr-progress-fill" style="width:${pct}%"></div></div>
              <span class="dq-status">${pct}%</span>
            ` : isComplete ? `
              <button class="btn-load-deck deck-a" data-index="${i}" data-deck="a">A</button>
              <button class="btn-load-deck deck-b" data-index="${i}" data-deck="b">B</button>
              <span style="color:var(--green);font-size:0.4rem;">✓</span>
            ` : isError ? `
              <span style="color:var(--red);font-size:0.45rem;">✕ Failed</span>
              <button class="btn-download btn-retry-dl" data-index="${i}">↻</button>
            ` : `
              <button class="btn-download" data-index="${i}">⬇ Download</button>
            `}
          </div>
        </div>`;
    }).join('');

    // Wire download buttons
    resultsEl.querySelectorAll('.btn-download:not(.btn-retry-dl)').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        this.download(this.results[idx]);
      });
    });

    // Wire retry buttons
    resultsEl.querySelectorAll('.btn-retry-dl').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        const r = this.results[idx];
        this._downloadProgress.delete(r.id);
        this.download(r);
      });
    });

    // Wire load-to-deck buttons on completed downloads
    resultsEl.querySelectorAll('.btn-load-deck').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.index, 10);
        const r = this.results[idx];
        const progress = this._downloadProgress.get(r?.id);
        if (progress?.filePath && this.onLoadToDeck) {
          this.onLoadToDeck(btn.dataset.deck, progress.filePath);
        }
      });
    });
  }

  /**
   * Start downloading a search result.
   * @param {object} result - SearchResult
   */
  async download(result) {
    if (!result) return;
    try {
      this._downloadProgress.set(result.id, { percent: 0, status: 'queued' });
      this.renderResults();

      const response = await window.api.startDownload({
        url: result.url,
        source: this.source,
        title: result.title
      });

      const downloadId = response?.id;
      if (!downloadId) {
        throw new Error(response?.error || 'Failed to start download');
      }

      // Map downloadId to result.id for progress tracking
      this._dlIdMap = this._dlIdMap || new Map();
      this._dlIdMap.set(downloadId, result.id);

      // Also notify the BrowserPanel download queue (via a custom event)
      this.container.dispatchEvent(new CustomEvent('download-started', {
        bubbles: true,
        detail: { id: downloadId, title: result.title, source: this.source, url: result.url }
      }));
    } catch (err) {
      console.error('Download start error:', err);
      this._downloadProgress.set(result.id, { percent: 0, status: 'error' });
      this.renderResults();
    }
  }

  /** Set up IPC listeners for download progress updates. */
  _initProgressListeners() {
    if (this._listenersInit) return;
    this._listenersInit = true;
    this._dlIdMap = this._dlIdMap || new Map();

    window.api.onDownloadProgress((data) => {
      const resultId = this._dlIdMap.get(data.id);
      if (resultId) {
        this._downloadProgress.set(resultId, { percent: data.percent, status: data.status || 'downloading' });
        this.renderResults();
      }
    });

    window.api.onDownloadComplete((data) => {
      const resultId = this._dlIdMap.get(data.id);
      if (resultId) {
        this._downloadProgress.set(resultId, { percent: 100, status: 'complete', filePath: data.filePath });
        this.renderResults();
      }
    });

    window.api.onDownloadError((data) => {
      const resultId = this._dlIdMap.get(data.id);
      if (resultId) {
        this._downloadProgress.set(resultId, { percent: 0, status: 'error' });
        this.renderResults();
      }
    });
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
