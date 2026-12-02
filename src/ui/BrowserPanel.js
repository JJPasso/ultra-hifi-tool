/**
 * BrowserPanel — Main UI panel for browsing and managing audio sources.
 * Contains tabs for Local, YouTube, SoundCloud, and Spotify.
 */
import { LocalTab } from './tabs/LocalTab.js';
import { SearchTab } from './tabs/SearchTab.js';
import { SpotifyTab } from './tabs/SpotifyTab.js';
import { StemsTab } from './tabs/StemsTab.js';

export class BrowserPanel {
  /**
   * @param {HTMLElement} containerEl - The #browser-panel element
   */
  constructor(containerEl) {
    this.container = containerEl;
    this.activeTab = 'local';
    this.tabs = {};
    this.onLoadToDeck = null;
    this.isCollapsed = false;
    this.downloads = [];
  }

  /** Initialise tabs and wire up event listeners. */
  init() {
    // Create tab instances
    const localEl = this.container.querySelector('#tab-local');
    const youtubeEl = this.container.querySelector('#tab-youtube');
    const soundcloudEl = this.container.querySelector('#tab-soundcloud');
    const spotifyEl = this.container.querySelector('#tab-spotify');

    this.tabs.local = new LocalTab(localEl, (deckId, filePath) => {
      this.onLoadToDeck?.(deckId, filePath);
    });

    this.tabs.youtube = new SearchTab(youtubeEl, 'youtube', (deckId, filePath) => {
      this.onLoadToDeck?.(deckId, filePath);
    });

    this.tabs.soundcloud = new SearchTab(soundcloudEl, 'soundcloud', (deckId, filePath) => {
      this.onLoadToDeck?.(deckId, filePath);
    });

    this.tabs.spotify = new SpotifyTab(spotifyEl, (deckId, filePath) => {
      this.onLoadToDeck?.(deckId, filePath);
    });

    const stemsEl = this.container.querySelector('#tab-stems');
    this.tabs.stems = new StemsTab(stemsEl, (deckId, filePath) => {
      this.onLoadToDeck?.(deckId, filePath);
    });

    // Render the default (local) tab
    this.tabs.local.render();

    // Tab switching
    this.container.querySelectorAll('.browser-tab').forEach(btn => {
      btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
    });

    // Collapse / expand
    const collapseBtn = this.container.querySelector('#browser-collapse');
    if (collapseBtn) {
      collapseBtn.addEventListener('click', () => this.toggleCollapse());
    }

    // Download queue IPC listeners
    this._initDownloadListeners();
  }

  /**
   * Switch the active tab.
   * @param {string} tabName - 'local' | 'youtube' | 'soundcloud' | 'spotify'
   */
  switchTab(tabName) {
    if (tabName === this.activeTab) return;
    this.activeTab = tabName;

    // Update tab button states
    this.container.querySelectorAll('.browser-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    // Show/hide tab content
    this.container.querySelectorAll('.tab-content').forEach(el => {
      el.style.display = 'none';
    });
    const target = this.container.querySelector(`#tab-${tabName}`);
    if (target) target.style.display = '';

    // Lazy-render the tab on first switch
    const tab = this.tabs[tabName];
    if (tab && !tab._rendered) {
      tab.render();
    }
  }

  /** Toggle collapse / expand of the browser panel. */
  toggleCollapse() {
    this.isCollapsed = !this.isCollapsed;
    this.container.classList.toggle('collapsed', this.isCollapsed);
    const btn = this.container.querySelector('#browser-collapse');
    if (btn) btn.textContent = this.isCollapsed ? '▲' : '▼';
  }

  /**
   * Register the callback invoked when a track should be loaded to a deck.
   * @param {function(string, string): void} callback - (deckId, filePath)
   */
  setLoadHandler(callback) {
    this.onLoadToDeck = callback;
  }

  /* ── Download queue ── */

  _initDownloadListeners() {
    const queueEl = this.container.querySelector('#download-queue');
    if (!queueEl) return;

    // Listen for download-started events from SearchTab instances
    this.container.addEventListener('download-started', (e) => {
      const { id, title, source, url } = e.detail;
      this.addDownload({ id, title, source, url });
    });

    window.api.onDownloadProgress((data) => {
      this._updateDownload(data.id, { progress: data.percent, status: data.status || 'downloading' });
    });

    window.api.onDownloadComplete((data) => {
      this._updateDownload(data.id, { progress: 100, status: 'complete' });
      // Refresh local tab so the new track appears
      if (this.tabs.local) this.tabs.local.refreshTracks();
      if (this.tabs.stems) this.tabs.stems.refreshTracks();
    });

    window.api.onDownloadError((data) => {
      this._updateDownload(data.id, { status: 'error', error: data.error || 'Download failed' });
    });

    // Refresh stems tab when stem separation completes
    window.api.onStemsComplete?.(() => {
      if (this.tabs.stems?._rendered) this.tabs.stems.refreshTracks();
    });
  }

  /**
   * Add a download to the visible queue.
   * @param {{ id: string, title: string, source: string, url?: string }} info
   */
  addDownload(info) {
    // Avoid duplicates
    if (this.downloads.find(d => d.id === info.id)) return;
    this.downloads.push({
      id: info.id,
      title: info.title,
      source: info.source,
      url: info.url || '',
      progress: 0,
      status: 'queued',
      error: null
    });
    this._renderDownloadQueue();
  }

  _updateDownload(id, patch) {
    const dl = this.downloads.find(d => d.id === id);
    if (!dl) return;
    Object.assign(dl, patch);
    this._renderDownloadQueue();
  }

  _renderDownloadQueue() {
    const queueEl = this.container.querySelector('#download-queue');
    if (!queueEl) return;

    // Show active (non-complete, non-cancelled) downloads in the header bar
    const active = this.downloads.filter(d => d.status !== 'complete' && d.status !== 'cancelled');
    if (active.length === 0) {
      queueEl.innerHTML = '';
      queueEl.style.display = 'none';
      return;
    }

    queueEl.style.display = 'flex';
    queueEl.innerHTML = active.map(d => {
      const pct = Math.round(d.progress || 0);
      let statusLabel;
      if (d.status === 'error') statusLabel = '❌';
      else if (d.status === 'converting') statusLabel = '🔄';
      else if (d.status === 'queued') statusLabel = '⏳';
      else statusLabel = `${pct}%`;

      return `<div class="dq-item" data-id="${d.id}">
        <span class="dq-title" title="${this._escapeAttr(d.title)}">${this._truncate(d.title, 20)}</span>
        <div class="dq-bar"><div class="dq-fill" style="width:${pct}%"></div></div>
        <span class="dq-status">${statusLabel}</span>
        ${d.status === 'error' ? `<button class="dq-retry" data-id="${d.id}" title="Retry">↻</button>` : ''}
        ${d.status !== 'error' && d.status !== 'complete' ? `<button class="dq-cancel" data-id="${d.id}" title="Cancel">✕</button>` : ''}
      </div>`;
    }).join('');

    // Wire cancel buttons
    queueEl.querySelectorAll('.dq-cancel').forEach(btn => {
      btn.addEventListener('click', () => {
        const dlId = btn.dataset.id;
        window.api.cancelDownload(dlId);
        this._updateDownload(dlId, { status: 'cancelled' });
      });
    });

    // Wire retry buttons
    queueEl.querySelectorAll('.dq-retry').forEach(btn => {
      btn.addEventListener('click', () => {
        const dlId = btn.dataset.id;
        const dl = this.downloads.find(d => d.id === dlId);
        if (!dl || !dl.url) return;
        // Re-start the download
        window.api.startDownload({ url: dl.url, source: dl.source, title: dl.title }).then(newId => {
          // Remove old entry, add new one
          this.downloads = this.downloads.filter(d => d.id !== dlId);
          this.addDownload({ id: newId, title: dl.title, source: dl.source, url: dl.url });
        }).catch(err => {
          console.error('Retry failed:', err);
        });
      });
    });
  }

  _truncate(str, max) {
    return str && str.length > max ? str.slice(0, max) + '…' : (str || '');
  }

  _escapeAttr(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}
