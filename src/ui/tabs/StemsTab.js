/**
 * StemsTab — Two sections:
 *   1. Top: Library tracks with a STEM button to start separation
 *   2. Bottom: Saved stems ready to load into decks
 */
export class StemsTab {
  constructor(containerEl, onLoadToDeck) {
    this.container = containerEl;
    this.onLoadToDeck = onLoadToDeck;
    this.libraryTracks = [];
    this.stemTracks = [];
    this.searchQuery = '';
    this._rendered = false;
    this._debounceTimer = null;
    this._processing = new Map(); // filePath -> { percent, status, name }
  }

  render() {
    this._rendered = true;
    this.container.innerHTML = `
      <div class="stems-tab">
        <div class="stems-toolbar">
          <input type="text" class="local-search stems-search" placeholder="Search…" />
          <button class="btn-browser" id="btn-stem-browse">📂 File…</button>
        </div>
        <div class="stems-queue" id="stems-queue"></div>
        <div class="stems-columns">
          <div class="stems-col stems-col-left">
            <div class="stems-section-title">TRACKS — click 🎛 to separate</div>
            <div class="stems-source-list" id="stems-source-list"></div>
          </div>
          <div class="stems-col stems-col-right">
            <div class="stems-section-title">STEMS — load to deck</div>
            <div class="stems-ready-list" id="stems-ready-list"></div>
          </div>
        </div>
      </div>`;

    this.container.querySelector('#btn-stem-browse').addEventListener('click', () => this._browseAndSeparate());
    this.container.querySelector('.stems-search').addEventListener('input', (e) => {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = setTimeout(() => { this.searchQuery = e.target.value; this._renderAll(); }, 300);
    });

    this._initListeners();
    this.refreshTracks();
  }

  async _browseAndSeparate() {
    const filePath = await window.api.openAudioFile();
    if (filePath) this._startSeparation(filePath);
  }

  _startSeparation(filePath) {
    if (this._processing.has(filePath)) return;
    // Check cache first
    window.api.checkStems(filePath).then(cache => {
      if (cache.cached) {
        this.refreshTracks();
        return;
      }
      const name = filePath.split(/[\\/]/).pop();
      this._processing.set(filePath, { percent: 0, status: 'starting', name });
      this._renderQueue();
      window.api.separateStems(filePath).catch(err => {
        const entry = this._processing.get(filePath);
        if (entry) { entry.status = 'error'; entry.error = err.message; }
        this._renderQueue();
      });
    });
  }

  separateFromPath(filePath) { this._startSeparation(filePath); }

  _initListeners() {
    window.api.onStemsProgress((data) => {
      const e = this._processing.get(data.trackPath);
      if (e) { e.percent = data.percent; e.status = data.status; this._renderQueue(); }
    });
    window.api.onStemsComplete((data) => {
      this._processing.delete(data.trackPath);
      this._renderQueue();
      this.refreshTracks();
    });
    window.api.onStemsError((data) => {
      const e = this._processing.get(data.trackPath);
      if (e) { e.status = 'error'; e.error = data.error; this._renderQueue(); }
    });
  }

  async refreshTracks() {
    try {
      const all = await window.api.getLibraryTracks('title', true);
      if (!all) return;
      this.libraryTracks = all.filter(t => t.source !== 'stem');
      this.stemTracks = all.filter(t => t.source === 'stem');
      this._renderAll();
    } catch (err) { console.error(err); }
  }

  _renderAll() {
    this._renderQueue();
    this._renderSourceList();
    this._renderStemList();
  }

  _renderQueue() {
    const el = this.container.querySelector('#stems-queue');
    if (!el || this._processing.size === 0) { if (el) el.innerHTML = ''; return; }

    el.innerHTML = Array.from(this._processing.entries()).map(([fp, info]) => {
      const pct = Math.round(info.percent || 0);
      const isErr = info.status === 'error';
      return `<div class="stem-queue-item">
        <span class="sq-name">${this._h(info.name)}</span>
        ${isErr
          ? `<span class="sq-error">✕ ${this._h(info.error||'Failed')}</span><button class="btn-browser sq-retry" data-p="${this._a(fp)}">Retry</button>`
          : `<div class="sq-bar"><div class="sq-fill" style="width:${pct}%"></div></div><span class="sq-pct">${pct}% ${info.status||''}</span>`}
      </div>`;
    }).join('');

    el.querySelectorAll('.sq-retry').forEach(b => b.addEventListener('click', () => {
      const fp = b.dataset.p; this._processing.delete(fp); this._startSeparation(fp);
    }));
  }

  _renderSourceList() {
    const el = this.container.querySelector('#stems-source-list');
    if (!el) return;
    const q = (this.searchQuery || '').toLowerCase();
    let tracks = this.libraryTracks;
    if (q) tracks = tracks.filter(t => (t.title||'').toLowerCase().includes(q) || (t.fileName||'').toLowerCase().includes(q));

    if (tracks.length === 0) {
      el.innerHTML = `<div class="stems-empty">No tracks. Add music via the Local tab first.</div>`;
      return;
    }

    el.innerHTML = tracks.slice(0, 50).map(t => {
      const isProcessing = this._processing.has(t.filePath);
      const hasStem = this.stemTracks.some(s => s.title?.startsWith(t.title));
      return `<div class="stems-row">
        <span class="sr-title-s">${this._h(t.title || t.fileName)}</span>
        <span class="sr-artist-s">${this._h(t.artist || '')}</span>
        ${hasStem ? '<span class="sr-badge done">✓</span>'
          : isProcessing ? '<span class="sr-badge proc">⏳</span>'
          : `<button class="btn-stem-start" data-fp="${this._a(t.filePath)}">🎛 STEM</button>`}
      </div>`;
    }).join('');

    el.querySelectorAll('.btn-stem-start').forEach(btn => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); this._startSeparation(btn.dataset.fp); });
    });
  }

  _renderStemList() {
    const el = this.container.querySelector('#stems-ready-list');
    if (!el) return;
    const q = (this.searchQuery || '').toLowerCase();
    let stems = this.stemTracks;
    if (q) stems = stems.filter(t => (t.title||'').toLowerCase().includes(q));

    if (stems.length === 0) {
      el.innerHTML = `<div class="stems-empty">${this.stemTracks.length === 0 ? 'No stems yet.' : 'No match.'}</div>`;
      return;
    }

    // Group by track, deduplicate by stem type
    const groups = new Map();
    for (const s of stems) {
      const match = s.title?.match(/^(.+?)\s*\[(\w+)\]$/);
      const trackName = match ? match[1] : s.title;
      const stemType = match ? match[2] : '?';
      if (!groups.has(trackName)) groups.set(trackName, {});
      // Keep only one per stem type (dedup)
      if (!groups.get(trackName)[stemType]) {
        groups.get(trackName)[stemType] = s.filePath;
      }
    }

    const colors = { VOCALS: '#bb66ff', DRUMS: '#ff8800', BASS: '#00ccff', OTHER: '#00ff88' };
    const labels = { VOCALS: 'VOC', DRUMS: 'DRM', BASS: 'BAS', OTHER: 'INS' };

    el.innerHTML = Array.from(groups.entries()).map(([name, stemMap]) => {
      const btns = ['VOCALS','DRUMS','BASS','OTHER'].map(type => {
        const fp = stemMap[type];
        if (!fp) return '';
        const c = colors[type];
        return `<button class="btn-stem-pick" data-fp="${this._a(fp)}" data-type="${type}" style="color:${c};border-color:${c}">${labels[type]}</button>`;
      }).join('');

      return `<div class="stems-group">
        <span class="sg-name">${this._h(name)}</span>
        <div class="sg-stems">${btns}</div>
        <div class="sg-deck-choice" style="display:none">
          <button class="btn-load-deck deck-a sg-load" data-deck="a">→ Deck A</button>
          <button class="btn-load-deck deck-b sg-load" data-deck="b">→ Deck B</button>
          <button class="sg-cancel">✕</button>
        </div>
      </div>`;
    }).join('');

    // Click stem type → show A/B choice
    el.querySelectorAll('.btn-stem-pick').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const group = btn.closest('.stems-group');
        const choice = group.querySelector('.sg-deck-choice');
        const stemsDiv = group.querySelector('.sg-stems');

        // Hide stems, show deck choice
        stemsDiv.style.display = 'none';
        choice.style.display = 'flex';
        choice.dataset.fp = btn.dataset.fp;

        // Highlight which stem was picked
        choice.querySelector('.sg-load.deck-a').textContent = `${btn.dataset.type} → A`;
        choice.querySelector('.sg-load.deck-b').textContent = `${btn.dataset.type} → B`;
      });
    });

    // Load to deck
    el.querySelectorAll('.sg-load').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const choice = btn.closest('.sg-deck-choice');
        const fp = choice.dataset.fp;
        this.onLoadToDeck?.(btn.dataset.deck, fp);

        // Reset UI
        const group = btn.closest('.stems-group');
        choice.style.display = 'none';
        group.querySelector('.sg-stems').style.display = 'flex';
      });
    });

    // Cancel
    el.querySelectorAll('.sg-cancel').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const group = btn.closest('.stems-group');
        group.querySelector('.sg-deck-choice').style.display = 'none';
        group.querySelector('.sg-stems').style.display = 'flex';
      });
    });
  }

  _a(s) { return (s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  _h(s) { return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
}
