/**
 * LocalTab — Browse and search the local audio library.
 * Supports sortable columns, search with debounce, add-folder, load-to-deck, and drag & drop.
 */
export class LocalTab {
  /**
   * @param {HTMLElement} containerEl - The #tab-local element
   * @param {function(string, string): void} onLoadToDeck - callback(deckId, filePath)
   */
  constructor(containerEl, onLoadToDeck) {
    this.container = containerEl;
    this.onLoadToDeck = onLoadToDeck;
    this.tracks = [];
    this.filteredTracks = [];
    this.sortField = 'title';
    this.sortAsc = true;
    this.searchQuery = '';
    this._rendered = false;
    this._debounceTimer = null;
    this._selectedIndex = -1; // Currently highlighted row for MIDI browse
  }

  /** Render the full local tab UI. */
  render() {
    this._rendered = true;
    this.container.innerHTML = `
      <div class="local-tab">
        <div class="local-toolbar">
          <input type="text" class="local-search" placeholder="Search library…" />
          <button class="btn-browser" id="btn-add-folder">+ Add Folder</button>
        </div>
        <div class="track-table">
          <table>
            <thead>
              <tr>
                <th data-sort="title">Title <span class="sort-arrow">▲</span></th>
                <th data-sort="artist">Artist</th>
                <th data-sort="bpm">BPM</th>
                <th data-sort="key">Key</th>
                <th data-sort="duration">Duration</th>
                <th></th>
              </tr>
            </thead>
            <tbody class="track-tbody"></tbody>
          </table>
        </div>
      </div>`;

    // Wire search with 300ms debounce
    const searchInput = this.container.querySelector('.local-search');
    searchInput.addEventListener('input', (e) => {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = setTimeout(() => this.search(e.target.value), 300);
    });

    // Wire add folder button
    this.container.querySelector('#btn-add-folder').addEventListener('click', () => this.addFolder());

    // Wire sortable column headers
    this.container.querySelectorAll('th[data-sort]').forEach(th => {
      th.addEventListener('click', () => this.sort(th.dataset.sort));
    });

    // Initial load
    this.refreshTracks();
  }

  /**
   * Filter tracks by search query (client-side for instant feedback).
   * @param {string} query
   */
  search(query) {
    this.searchQuery = (query || '').trim().toLowerCase();
    if (!this.searchQuery) {
      this.filteredTracks = [...this.tracks];
    } else {
      this.filteredTracks = this.tracks.filter(t =>
        (t.title || '').toLowerCase().includes(this.searchQuery) ||
        (t.artist || '').toLowerCase().includes(this.searchQuery) ||
        (t.fileName || '').toLowerCase().includes(this.searchQuery)
      );
    }
    this._renderRows();
  }

  /**
   * Sort tracks by the given field. Toggles direction on repeated clicks.
   * @param {string} field - 'title' | 'artist' | 'bpm' | 'key' | 'duration'
   */
  sort(field) {
    if (this.sortField === field) {
      this.sortAsc = !this.sortAsc;
    } else {
      this.sortField = field;
      this.sortAsc = true;
    }

    // Update header arrows
    this.container.querySelectorAll('th[data-sort]').forEach(th => {
      const arrow = th.querySelector('.sort-arrow');
      if (arrow) arrow.remove();
      if (th.dataset.sort === this.sortField) {
        const span = document.createElement('span');
        span.className = 'sort-arrow';
        span.textContent = this.sortAsc ? '▲' : '▼';
        th.appendChild(span);
      }
    });

    this.filteredTracks.sort((a, b) => {
      let va = a[field] ?? '';
      let vb = b[field] ?? '';
      if (typeof va === 'string') va = va.toLowerCase();
      if (typeof vb === 'string') vb = vb.toLowerCase();
      if (va < vb) return this.sortAsc ? -1 : 1;
      if (va > vb) return this.sortAsc ? 1 : -1;
      return 0;
    });

    this._renderRows();
  }

  /** Open folder dialog and add to library. */
  async addFolder() {
    try {
      const result = await window.api.addLibraryFolder();
      if (result && result.tracks) {
        this.tracks = result.tracks;
        this.search(this.searchQuery);
      }
    } catch (err) {
      console.error('Error adding folder:', err);
    }
  }

  /** Refresh the track list from the main process. */
  async refreshTracks() {
    try {
      const tracks = await window.api.getLibraryTracks(this.sortField, this.sortAsc);
      if (tracks) {
        // Exclude stems — they have their own tab
        this.tracks = tracks.filter(t => t.source !== 'stem');
        this.search(this.searchQuery);
      }
    } catch (err) {
      console.error('Error loading library tracks:', err);
    }
  }

  /** Render table rows from filteredTracks. */
  _renderRows() {
    const tbody = this.container.querySelector('.track-tbody');
    if (!tbody) return;

    if (this.filteredTracks.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--txt2);padding:12px;font-size:0.5rem;">
        ${this.tracks.length === 0 ? 'No tracks yet. Click "+ Add Folder" to scan a music folder.' : 'No matching tracks.'}
      </td></tr>`;
      return;
    }

    tbody.innerHTML = this.filteredTracks.map((t, i) => `
      <tr draggable="true" data-index="${i}" data-filepath="${this._escapeAttr(t.filePath)}">
        <td title="${this._escapeAttr(t.title)}">${this._escapeHtml(t.title || t.fileName || 'Unknown')}</td>
        <td>${this._escapeHtml(t.artist || '—')}</td>
        <td>${t.bpm ? t.bpm.toFixed(1) : '—'}</td>
        <td>${this._escapeHtml(t.key || '—')}</td>
        <td>${this._formatDuration(t.duration)}</td>
        <td>
          <div class="track-actions">
            <button class="btn-load-deck deck-a" data-deck="a" data-filepath="${this._escapeAttr(t.filePath)}">A</button>
            <button class="btn-load-deck deck-b" data-deck="b" data-filepath="${this._escapeAttr(t.filePath)}">B</button>
            <button class="btn-delete-track" data-filepath="${this._escapeAttr(t.filePath)}" title="Delete track + stems">✕</button>
          </div>
        </td>
      </tr>
    `).join('');

    // Wire load buttons
    tbody.querySelectorAll('.btn-load-deck').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onLoadToDeck?.(btn.dataset.deck, btn.dataset.filepath);
      });
    });

    // Wire delete buttons
    tbody.querySelectorAll('.btn-delete-track').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const fp = btn.dataset.filepath;
        const row = btn.closest('tr');
        try {
          await window.api.removeLibraryTrack(fp);
          if (row) row.remove();
          this.tracks = this.tracks.filter(t => t.filePath !== fp);
          this.filteredTracks = this.filteredTracks.filter(t => t.filePath !== fp);
        } catch (err) { console.error('Delete error:', err); }
      });
    });

    // Wire drag & drop
    tbody.querySelectorAll('tr[draggable="true"]').forEach(row => {
      row.addEventListener('dragstart', (e) => {
        const fp = row.dataset.filepath;
        e.dataTransfer.setData('text/plain', fp);
        e.dataTransfer.setData('application/x-dj-track', fp);
        e.dataTransfer.effectAllowed = 'copy';
      });
    });
  }

  /**
   * Scroll the track list by delta rows (for MIDI browse encoder).
   * Positive = down, negative = up.
   * @param {number} delta
   */
  scrollBy(delta) {
    if (!this.filteredTracks.length) return;
    this._selectedIndex = Math.max(0, Math.min(
      this.filteredTracks.length - 1,
      this._selectedIndex + delta
    ));
    this._highlightRow(this._selectedIndex);
  }

  /**
   * Select the currently highlighted track (for MIDI browse press).
   * Scrolls the row into view.
   */
  selectCurrent() {
    if (this._selectedIndex < 0 || this._selectedIndex >= this.filteredTracks.length) return;
    this._highlightRow(this._selectedIndex);
  }

  /**
   * Get the file path of the currently selected/highlighted track.
   * @returns {string|null}
   */
  getSelectedTrackPath() {
    if (this._selectedIndex < 0 || this._selectedIndex >= this.filteredTracks.length) {
      // If nothing selected, return the first track
      if (this.filteredTracks.length > 0) return this.filteredTracks[0].filePath;
      return null;
    }
    return this.filteredTracks[this._selectedIndex].filePath;
  }

  /**
   * Highlight a row in the track table and scroll it into view.
   * @param {number} index
   */
  _highlightRow(index) {
    const tbody = this.container.querySelector('.track-tbody');
    if (!tbody) return;
    // Remove previous highlight
    tbody.querySelectorAll('tr.selected').forEach(r => r.classList.remove('selected'));
    // Add highlight to current
    const rows = tbody.querySelectorAll('tr[data-index]');
    if (rows[index]) {
      rows[index].classList.add('selected');
      rows[index].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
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
