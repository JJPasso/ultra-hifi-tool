/**
 * FrequencyWaveform — Multi-mode waveform display (Virtual DJ style).
 *
 * Display modes:
 *   'colors'  — colored by frequency (default): red=bass, green=mid, blue=highs
 *   'beats'   — monochrome amplitude waveform with beat indicator strip
 *   'shapes'  — filled solid waveform with beat indicator strip
 *
 * Color schemes (for beats/shapes modes):
 *   'perDeck'    — cyan for deck A, pink for deck B (default)
 *   'monochrome' — white/gray
 *   'neutral'    — light blue
 *   'ultraBlue'  — deep blue
 *   'infraRed'   — deep red
 *
 * Options:
 *   showGridlines — show/hide beat grid lines
 */

// ── Color scheme presets ──
const COLOR_SCHEMES = {
  perDeck:    null, // uses accentColor
  monochrome: { bright: '#cccccc', dim: '#555555' },
  neutral:    { bright: '#88bbdd', dim: '#334455' },
  ultraBlue:  { bright: '#2288ff', dim: '#112244' },
  infraRed:   { bright: '#ff3344', dim: '#441118' },
};

export class FrequencyWaveform {
  constructor(overviewCanvas, detailCanvas) {
    this.oc = overviewCanvas;
    this.octx = overviewCanvas.getContext('2d');
    this.dc = detailCanvas;
    this.dctx = detailCanvas.getContext('2d');

    this.overviewData = null;
    this.hiResData = null;
    this.sampleRate = 44100;
    this.duration = 0;

    // Display settings
    this.mode = 'colors';         // 'colors' | 'beats' | 'shapes'
    this.colorScheme = 'perDeck'; // key of COLOR_SCHEMES
    this.showGridlines = true;

    // Hot cue markers
    this.hotCues = [];

    this._resizeOverview();
    this._resizeDetail();
    window.addEventListener('resize', () => { this._resizeOverview(); this._resizeDetail(); });
  }

  setMode(mode) { this.mode = mode; }
  setColorScheme(scheme) { this.colorScheme = scheme; }
  setGridlines(show) { this.showGridlines = show; }

  /**
   * Set hot cue data for rendering markers on the waveform.
   * @param {Array} hotCues - Array of 8 elements, each null or { padIndex, position, color }
   */
  setHotCues(hotCues) {
    this.hotCues = hotCues || [];
  }

  _resizeOverview() {
    const r = this.oc.getBoundingClientRect();
    const d = window.devicePixelRatio || 1;
    this.oc.width = r.width * d; this.oc.height = r.height * d;
    this.octx.setTransform(d, 0, 0, d, 0, 0);
    this.ow = r.width; this.oh = r.height;
  }

  _resizeDetail() {
    const r = this.dc.getBoundingClientRect();
    const d = window.devicePixelRatio || 1;
    this.dc.width = r.width * d; this.dc.height = r.height * d;
    this.dctx.setTransform(d, 0, 0, d, 0, 0);
    this.dw = r.width; this.dh = r.height;
  }

  // ═══════════════════════════════════════════
  //  ANALYZE
  // ═══════════════════════════════════════════

  analyze(audioBuffer) {
    const ch = audioBuffer.getChannelData(0);
    this.sampleRate = audioBuffer.sampleRate;
    this.duration = audioBuffer.duration;

    const oBuckets = Math.floor(this.ow);
    const sPer = Math.floor(ch.length / oBuckets);
    this.overviewData = new Array(oBuckets);
    for (let i = 0; i < oBuckets; i++)
      this.overviewData[i] = this._analyzeWindow(ch, i * sPer, Math.min(1024, sPer), this.sampleRate);

    const hiInt = Math.floor(this.sampleRate * 0.01);
    const hBuckets = Math.floor(ch.length / hiInt);
    this.hiResData = new Array(hBuckets);
    for (let i = 0; i < hBuckets; i++)
      this.hiResData[i] = this._analyzeWindow(ch, i * hiInt, Math.min(1024, hiInt), this.sampleRate);
  }

  _analyzeWindow(ch, start, ws, sr) {
    let peak = 0;
    for (let j = start; j < start + ws && j < ch.length; j++) {
      const a = Math.abs(ch[j] || 0);
      if (a > peak) peak = a;
    }
    let lowE = 0, midE = 0, hiE = 0;
    for (const f of [30,45,60,80,100,120,150,180,200,250,300]) lowE += this._goertzel(ch, start, ws, f, sr);
    for (const f of [350,450,600,800,1000,1300,1600,2000,2500,3000,3500,4000]) midE += this._goertzel(ch, start, ws, f, sr);
    for (const f of [4500,5000,6000,7000,8000,9500,11000,13000,15000,17000]) hiE += this._goertzel(ch, start, ws, f, sr);
    lowE = Math.log1p(lowE); midE = Math.log1p(midE) * 1.6; hiE = Math.log1p(hiE) * 3.0;
    const tot = lowE + midE + hiE + 0.0001;
    let lR = lowE/tot, mR = midE/tot, hR = hiE/tot;
    lR = Math.pow(lR,1.5); mR = Math.pow(mR,1.5); hR = Math.pow(hR,1.5);
    const t2 = lR+mR+hR+0.0001; lR/=t2; mR/=t2; hR/=t2;
    return {
      amplitude: peak,
      r: Math.min(255, Math.round(lR*255 + mR*0 + hR*0)),
      g: Math.min(255, Math.round(lR*20 + mR*255 + hR*80)),
      b: Math.min(255, Math.round(lR*0 + mR*30 + hR*255)),
    };
  }

  _goertzel(samples, offset, length, freq, sr) {
    const k = Math.round(freq * length / sr);
    const coeff = 2 * Math.cos((2 * Math.PI * k) / length);
    let s0=0, s1=0, s2=0;
    for (let i=0; i<length; i++) { s0 = (samples[offset+i]||0) + coeff*s1 - s2; s2=s1; s1=s0; }
    return s1*s1 + s2*s2 - coeff*s1*s2;
  }

  /**
   * Get the color for a data point based on current mode and scheme.
   */
  _getColor(d, isPast, accentColor) {
    if (this.mode === 'colors') {
      return isPast ? `rgb(${d.r},${d.g},${d.b})` : `rgba(${d.r},${d.g},${d.b},0.3)`;
    }
    // beats or shapes: use color scheme
    const scheme = COLOR_SCHEMES[this.colorScheme];
    const base = scheme ? scheme.bright : accentColor;
    const dimBase = scheme ? scheme.dim : accentColor;
    if (isPast) return base;
    // Dim version
    if (scheme) return dimBase;
    // perDeck dim: add alpha
    return accentColor + '44';
  }

  // ═══════════════════════════════════════════
  //  DRAW OVERVIEW
  // ═══════════════════════════════════════════

  drawOverview(progress, beats, duration, accentColor, loopInfo) {
    const c = this.octx, w = this.ow, h = this.oh;
    const beatStripH = (this.mode !== 'colors') ? 6 : 0;
    const waveH = h - beatStripH;
    const mid = waveH / 2;

    c.clearRect(0, 0, w, h);
    c.fillStyle = '#050510';
    c.fillRect(0, 0, w, h);

    if (!this.overviewData) {
      c.fillStyle = '#333'; c.font = '10px sans-serif'; c.textAlign = 'center';
      c.fillText('Carga una pista', w/2, mid);
      return;
    }

    const playX = progress * w;
    const accent = accentColor || '#00ccff';

    // Gridlines
    if (this.showGridlines && beats && duration) {
      c.strokeStyle = 'rgba(255,255,255,0.05)'; c.lineWidth = 1;
      for (const beat of beats) {
        const x = (beat/duration)*w;
        if (x >= 0 && x <= w) { c.beginPath(); c.moveTo(x,0); c.lineTo(x,waveH); c.stroke(); }
      }
    }

    // Waveform
    for (let i = 0; i < this.overviewData.length; i++) {
      const d = this.overviewData[i];
      const barH = d.amplitude * mid * 0.9;
      const isPast = i <= playX;
      const color = this._getColor(d, isPast, accent);

      if (this.mode === 'shapes') {
        // Filled shape: solid fill from bottom
        c.fillStyle = color;
        c.fillRect(i, mid - barH, 1, barH * 2);
        // Fill below with dimmer version
        if (isPast) {
          c.fillStyle = color;
          c.globalAlpha = 0.15;
          c.fillRect(i, 0, 1, waveH);
          c.globalAlpha = 1;
        }
      } else {
        // Beats or Colors: standard bars
        c.fillStyle = color;
        if (isPast && this.mode === 'colors') {
          c.shadowColor = color; c.shadowBlur = 2;
        } else { c.shadowBlur = 0; }
        c.fillRect(i, mid - barH, 1, barH * 2);
      }
    }
    c.shadowBlur = 0;

    // Center line
    c.strokeStyle = 'rgba(255,255,255,0.06)'; c.lineWidth = 0.5;
    c.beginPath(); c.moveTo(0, mid); c.lineTo(w, mid); c.stroke();

    // ── Loop region overlay ──
    if (loopInfo && loopInfo.active && duration > 0) {
      const loopStartX = (loopInfo.loopIn / duration) * w;
      const loopEndX = (loopInfo.loopOut / duration) * w;
      const loopW = loopEndX - loopStartX;
      // Semi-transparent fill
      c.fillStyle = 'rgba(0, 221, 85, 0.12)';
      c.fillRect(loopStartX, 0, loopW, waveH);
      // Left border (loop in)
      c.strokeStyle = '#00dd55';
      c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(loopStartX, 0); c.lineTo(loopStartX, waveH); c.stroke();
      // Right border (loop out)
      c.beginPath(); c.moveTo(loopEndX, 0); c.lineTo(loopEndX, waveH); c.stroke();
      // Top bar
      c.fillStyle = 'rgba(0, 221, 85, 0.3)';
      c.fillRect(loopStartX, 0, loopW, 2);
    }

    // ── Hot cue markers (overview) ──
    this._drawHotCueMarkers(c, w, waveH, duration, null);

    // Beat indicator strip (for beats/shapes modes)
    if (beatStripH > 0 && beats && duration) {
      const bpm = beats.length > 1 ? 60 / (beats[1] - beats[0]) : 120;
      const beatInterval = 60 / bpm;
      for (const beat of beats) {
        const x = (beat/duration)*w;
        if (x < 0 || x > w) continue;
        const nextX = ((beat+beatInterval)/duration)*w;
        const bw = nextX - x;
        const beatIdx = Math.round(beat / beatInterval);
        const isDown = beatIdx % 4 === 0;
        const isPast = beat/duration <= progress;
        c.fillStyle = isPast ? accent : (isDown ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.06)');
        c.globalAlpha = isPast ? (isDown ? 0.7 : 0.35) : 1;
        c.fillRect(x+0.5, waveH + (isDown ? 0 : 2), bw-1, beatStripH - (isDown ? 0 : 4));
      }
      c.globalAlpha = 1;
    }
  }

  // ═══════════════════════════════════════════
  //  DRAW DETAIL (Rhythm Wave)
  // ═══════════════════════════════════════════

  drawDetail(progress, bpm, beats, duration, accentColor, loopInfo) {
    const c = this.dctx, w = this.dw, h = this.dh;
    const color = accentColor || '#00ccff';

    c.clearRect(0, 0, w, h);
    c.fillStyle = '#030308';
    c.fillRect(0, 0, w, h);

    if (!this.hiResData || !duration || !bpm) {
      c.fillStyle = '#222'; c.font = '10px sans-serif'; c.textAlign = 'center';
      c.fillText('Rhythm Wave', w/2, h/2);
      return;
    }

    const cbgH = 12;
    const waveTop = 0;
    const waveBottom = h - cbgH;
    const waveH = waveBottom - waveTop;
    const waveMid = waveTop + waveH / 2;

    const beatsPerBar = 4, barsToShow = 4;
    const beatInterval = 60 / bpm;
    const windowSeconds = beatInterval * beatsPerBar * barsToShow;
    const currentTime = progress * duration;
    const startTime = currentTime - windowSeconds / 2;
    const endTime = currentTime + windowSeconds / 2;

    const hiResPerSec = this.hiResData.length / duration;
    const startIdx = Math.floor(Math.max(0, startTime) * hiResPerSec);
    const endIdx = Math.ceil(Math.min(duration, endTime) * hiResPerSec);
    if (endIdx - startIdx <= 0) return;

    const pxPerSample = w / (windowSeconds * hiResPerSec);
    const timeToX = (t) => ((t - startTime) / windowSeconds) * w;

    // ── 1. BEAT GRID LINES ──
    if (this.showGridlines && beats.length > 0) {
      for (const beat of beats) {
        if (beat < startTime - beatInterval || beat > endTime + beatInterval) continue;
        const x = timeToX(beat);
        if (x < -2 || x > w+2) continue;
        const beatIdx = Math.round(beat / beatInterval);
        const isDown = beatIdx % beatsPerBar === 0;
        c.strokeStyle = isDown ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)';
        c.lineWidth = isDown ? 1.5 : 0.5;
        c.beginPath(); c.moveTo(x, waveTop); c.lineTo(x, waveBottom); c.stroke();
      }
    }

    // ── 3. WAVEFORM ──
    for (let i = startIdx; i < endIdx && i < this.hiResData.length; i++) {
      const d = this.hiResData[i];
      const x = (i - startIdx) * pxPerSample;
      const barW = Math.max(1, Math.ceil(pxPerSample));
      const barH = d.amplitude * (waveH / 2) * 0.9;
      const sampleTime = i / hiResPerSec;
      const isPast = sampleTime <= currentTime;
      const clr = this._getColor(d, isPast, color);

      if (this.mode === 'shapes') {
        c.fillStyle = clr;
        c.fillRect(x, waveMid - barH, barW, barH * 2);
        if (isPast) { c.globalAlpha = 0.08; c.fillRect(x, waveTop, barW, waveH); c.globalAlpha = 1; }
      } else {
        c.fillStyle = clr;
        if (isPast && this.mode === 'colors') { c.shadowColor = clr; c.shadowBlur = 2; } else { c.shadowBlur = 0; }
        c.fillRect(x, waveMid - barH, barW, barH * 2);
      }
    }
    c.shadowBlur = 0;

    // Center line
    c.strokeStyle = 'rgba(255,255,255,0.04)'; c.lineWidth = 0.5;
    c.beginPath(); c.moveTo(0, waveMid); c.lineTo(w, waveMid); c.stroke();

    // ── 4. CBG ──
    const cbgTop = waveBottom;
    if (beats.length > 0) {
      for (const beat of beats) {
        if (beat < startTime - beatInterval*2 || beat > endTime + beatInterval) continue;
        const x = timeToX(beat);
        const nextX = timeToX(beat + beatInterval);
        const blockW = nextX - x;
        if (x+blockW < 0 || x > w) continue;
        const beatIdx = Math.round(beat / beatInterval);
        const isDown = beatIdx % beatsPerBar === 0;
        const isPast = beat <= currentTime;
        c.fillStyle = isPast ? color : (isDown ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.08)');
        c.globalAlpha = isPast ? (isDown ? 0.8 : 0.4) : 1;
        c.fillRect(x+0.5, cbgTop + (isDown?1:4), blockW-1, cbgH - (isDown?2:8));
      }
      c.globalAlpha = 1;
      c.strokeStyle = 'rgba(255,255,255,0.1)'; c.lineWidth = 0.5;
      c.beginPath(); c.moveTo(0, cbgTop); c.lineTo(w, cbgTop); c.stroke();
    }

    // ── LOOP REGION (in detail view) ──
    if (loopInfo && loopInfo.active && duration > 0) {
      const loopStartX = timeToX(loopInfo.loopIn);
      const loopEndX = timeToX(loopInfo.loopOut);
      const loopW = loopEndX - loopStartX;

      if (loopEndX > 0 && loopStartX < w) {
        // Green semi-transparent overlay
        c.fillStyle = 'rgba(0, 221, 85, 0.1)';
        c.fillRect(Math.max(0, loopStartX), waveTop, Math.min(loopW, w), waveH);

        // Loop IN marker (left edge)
        if (loopStartX >= 0 && loopStartX <= w) {
          c.strokeStyle = '#00dd55';
          c.lineWidth = 2;
          c.beginPath(); c.moveTo(loopStartX, waveTop); c.lineTo(loopStartX, waveBottom); c.stroke();
          // Triangle marker at top
          c.fillStyle = '#00dd55';
          c.beginPath();
          c.moveTo(loopStartX, waveTop);
          c.lineTo(loopStartX + 5, waveTop);
          c.lineTo(loopStartX, waveTop + 5);
          c.fill();
        }

        // Loop OUT marker (right edge)
        if (loopEndX >= 0 && loopEndX <= w) {
          c.strokeStyle = '#00dd55';
          c.lineWidth = 2;
          c.beginPath(); c.moveTo(loopEndX, waveTop); c.lineTo(loopEndX, waveBottom); c.stroke();
          // Triangle marker at top (pointing left)
          c.fillStyle = '#00dd55';
          c.beginPath();
          c.moveTo(loopEndX, waveTop);
          c.lineTo(loopEndX - 5, waveTop);
          c.lineTo(loopEndX, waveTop + 5);
          c.fill();
        }

        // Top bar connecting IN and OUT
        c.fillStyle = 'rgba(0, 221, 85, 0.5)';
        c.fillRect(Math.max(0, loopStartX), waveTop, Math.min(loopW, w), 2);
      }
    }

    // ── Hot cue markers (detail) ──
    this._drawHotCueMarkers(c, w, waveH, duration, timeToX, waveTop);

    // ── 5. POSITION MARKER ──
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1.5;
    c.shadowColor = '#fff'; c.shadowBlur = 6;
    c.beginPath(); c.moveTo(w/2, 0); c.lineTo(w/2, h); c.stroke();
    c.shadowBlur = 0;
  }

  // ═══════════════════════════════════════════
  //  HOT CUE MARKERS
  // ═══════════════════════════════════════════

  /**
   * Draw hot cue markers as colored vertical lines with pad number labels.
   *
   * @param {CanvasRenderingContext2D} c - Canvas context
   * @param {number} w - Canvas width
   * @param {number} h - Waveform height (excluding beat strip)
   * @param {number} duration - Track duration in seconds
   * @param {Function|null} timeToX - Time-to-pixel converter (detail view), or null (overview)
   * @param {number} [top=0] - Top offset for the waveform area
   */
  _drawHotCueMarkers(c, w, h, duration, timeToX, top = 0) {
    if (!this.hotCues || !duration) return;

    for (let i = 0; i < this.hotCues.length; i++) {
      const cue = this.hotCues[i];
      if (!cue) continue;

      const x = timeToX
        ? timeToX(cue.position)
        : (cue.position / duration) * w;

      // Skip markers outside visible area
      if (x < -2 || x > w + 2) continue;

      const color = cue.color || '#ffffff';

      // Vertical line
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.globalAlpha = 0.85;
      c.beginPath();
      c.moveTo(x, top);
      c.lineTo(x, top + h);
      c.stroke();
      c.globalAlpha = 1;

      // Label background
      const label = String(cue.padIndex + 1);
      const labelW = 10;
      const labelH = 10;
      c.fillStyle = color;
      c.fillRect(x - 1, top, labelW, labelH);

      // Label text
      c.fillStyle = '#000';
      c.font = 'bold 8px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(label, x - 1 + labelW / 2, top + labelH / 2);
    }

    // Reset text alignment
    c.textAlign = 'start';
    c.textBaseline = 'alphabetic';
  }
}
