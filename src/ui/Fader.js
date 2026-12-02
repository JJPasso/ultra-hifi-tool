/**
 * Fader — Canvas-based fader with level tick marks, like a Pioneer mixer.
 *
 * Vertical: volume faders with dB marks (0, -5, -10, -20, -∞)
 * Horizontal: crossfader with center mark and side labels
 */
export class Fader {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {'vertical'|'horizontal'} orientation
   * @param {object} opts
   * @param {number} opts.min
   * @param {number} opts.max
   * @param {number} opts.value
   * @param {string} [opts.color] — accent color for the thumb
   * @param {string[]} [opts.ticks] — tick labels from min to max
   */
  constructor(canvas, orientation, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.orientation = orientation;
    this.min = opts.min ?? 0;
    this.max = opts.max ?? 1;
    this.value = opts.value ?? (orientation === 'horizontal' ? 0.5 : 0.8);
    this.color = opts.color || '#888';
    this.ticks = opts.ticks || null;
    this.onChange = null;

    this.dragging = false;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    this.w = rect.width;
    this.h = rect.height;
    canvas.width = this.w * dpr;
    canvas.height = this.h * dpr;
    this.ctx.scale(dpr, dpr);

    canvas.addEventListener('mousedown', (e) => this._onDown(e));
    document.addEventListener('mousemove', (e) => this._onMove(e));
    document.addEventListener('mouseup', () => this._onUp());

    this.draw();
  }

  setValue(v) {
    this.value = Math.max(this.min, Math.min(this.max, v));
    this.draw();
  }

  _onDown(e) {
    this.dragging = true;
    this._updateFromMouse(e);
  }

  _onMove(e) {
    if (!this.dragging) return;
    this._updateFromMouse(e);
  }

  _onUp() { this.dragging = false; }

  _updateFromMouse(e) {
    const rect = this.canvas.getBoundingClientRect();
    let norm;
    if (this.orientation === 'vertical') {
      // Top = max, bottom = min
      norm = 1 - (e.clientY - rect.top) / rect.height;
    } else {
      norm = (e.clientX - rect.left) / rect.width;
    }
    norm = Math.max(0, Math.min(1, norm));
    const newVal = this.min + norm * (this.max - this.min);
    if (newVal !== this.value) {
      this.value = newVal;
      this.draw();
      this.onChange?.(this.value);
    }
  }

  draw() {
    const c = this.ctx;
    const w = this.w;
    const h = this.h;
    c.clearRect(0, 0, w, h);

    if (this.orientation === 'vertical') {
      this._drawVertical(c, w, h);
    } else {
      this._drawHorizontal(c, w, h);
    }
  }

  _drawVertical(c, w, h) {
    const trackX = w / 2;
    const trackW = 4;
    const thumbW = 18;
    const thumbH = 10;
    const pad = thumbH / 2;
    const trackTop = pad;
    const trackBot = h - pad;
    const trackH = trackBot - trackTop;

    // Track groove
    c.fillStyle = '#0a0a0a';
    c.fillRect(trackX - trackW / 2 - 1, trackTop, trackW + 2, trackH);
    c.fillStyle = '#1a1a1a';
    c.fillRect(trackX - trackW / 2, trackTop, trackW, trackH);
    // Inner shadow
    c.fillStyle = 'rgba(0,0,0,0.4)';
    c.fillRect(trackX - trackW / 2, trackTop, trackW, 3);

    // Tick marks — white, more visible
    // Positions mapped to real dB: 0=silence, 0.9=0dB, 1.0=+5dB
    const tickPositions = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
    const tickLabelsMap = { 0: '-∞', 0.2: '-30', 0.4: '-15', 0.6: '-8', 0.8: '-3', 0.9: '0', 1.0: '+5' };
    for (let i = 0; i < tickPositions.length; i++) {
      const pos = tickPositions[i];
      const y = trackBot - pos * trackH;
      const isZero = Math.abs(pos - 0.9) < 0.01;
      const isMajor = tickLabelsMap[pos] !== undefined;
      const tickLen = isZero ? 8 : (isMajor ? 6 : 3);
      c.strokeStyle = isZero ? '#fff' : (isMajor ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.2)');
      c.lineWidth = isZero ? 1.5 : (isMajor ? 0.8 : 0.5);
      // Left tick
      c.beginPath();
      c.moveTo(trackX - trackW / 2 - tickLen, y);
      c.lineTo(trackX - trackW / 2 - 1, y);
      c.stroke();
      // Right tick
      c.beginPath();
      c.moveTo(trackX + trackW / 2 + 1, y);
      c.lineTo(trackX + trackW / 2 + tickLen, y);
      c.stroke();
      // Label
      const label = tickLabelsMap[pos];
      if (label) {
        c.fillStyle = isZero ? '#fff' : 'rgba(255,255,255,0.5)';
        c.font = `${isZero ? 'bold ' : ''}6px sans-serif`;
        c.textAlign = 'right';
        c.textBaseline = 'middle';
        c.fillText(label, trackX - trackW / 2 - tickLen - 2, y);
      }
    }

    // Thumb position
    const norm = (this.value - this.min) / (this.max - this.min);
    const thumbY = trackBot - norm * trackH;

    // Thumb
    const tx = trackX - thumbW / 2;
    const ty = thumbY - thumbH / 2;
    // Shadow
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.fillRect(tx, ty + 1, thumbW, thumbH);
    // Body
    const grad = c.createLinearGradient(tx, ty, tx, ty + thumbH);
    grad.addColorStop(0, '#666');
    grad.addColorStop(0.3, '#444');
    grad.addColorStop(0.5, '#555');
    grad.addColorStop(0.7, '#333');
    grad.addColorStop(1, '#222');
    c.fillStyle = grad;
    c.fillRect(tx, ty, thumbW, thumbH);
    // Top highlight
    c.fillStyle = 'rgba(255,255,255,0.15)';
    c.fillRect(tx + 1, ty, thumbW - 2, 1);
    // Center groove
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.fillRect(tx + 3, ty + thumbH / 2 - 0.5, thumbW - 6, 1);
    // Border
    c.strokeStyle = '#555';
    c.lineWidth = 0.5;
    c.strokeRect(tx, ty, thumbW, thumbH);
  }

  _drawHorizontal(c, w, h) {
    const trackY = h / 2;
    const trackH = 4;
    const thumbW = 24;
    const thumbH = 14;
    const pad = thumbW / 2;
    const trackLeft = pad;
    const trackRight = w - pad;
    const trackW = trackRight - trackLeft;

    // Track groove
    c.fillStyle = '#0a0a0a';
    c.fillRect(trackLeft, trackY - trackH / 2 - 1, trackW, trackH + 2);
    c.fillStyle = '#1a1a1a';
    c.fillRect(trackLeft, trackY - trackH / 2, trackW, trackH);

    // Tick marks — white, visible
    const ticks = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1.0];
    for (const t of ticks) {
      const x = trackLeft + t * trackW;
      const isCenter = Math.abs(t - 0.5) < 0.01;
      const isMajor = Math.abs(t * 4 - Math.round(t * 4)) < 0.01; // every 0.25
      const tickLen = isCenter ? 6 : (isMajor ? 5 : 3);
      c.strokeStyle = isCenter ? '#fff' : (isMajor ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.25)');
      c.lineWidth = isCenter ? 1.5 : (isMajor ? 0.8 : 0.5);
      c.beginPath();
      c.moveTo(x, trackY - trackH / 2 - tickLen);
      c.lineTo(x, trackY - trackH / 2 - 1);
      c.stroke();
      c.beginPath();
      c.moveTo(x, trackY + trackH / 2 + 1);
      c.lineTo(x, trackY + trackH / 2 + tickLen);
      c.stroke();
    }

    // Side color indicators
    c.fillStyle = this.color === '#888' ? 'rgba(0,170,255,0.3)' : 'rgba(0,170,255,0.3)';
    c.fillRect(trackLeft, trackY - trackH / 2, 3, trackH);
    c.fillStyle = 'rgba(255,34,102,0.3)';
    c.fillRect(trackRight - 3, trackY - trackH / 2, 3, trackH);

    // Thumb position
    const norm = (this.value - this.min) / (this.max - this.min);
    const thumbX = trackLeft + norm * trackW;

    // Thumb
    const tx = thumbX - thumbW / 2;
    const ty = trackY - thumbH / 2;
    // Shadow
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.fillRect(tx + 1, ty + 1, thumbW, thumbH);
    // Body
    const grad = c.createLinearGradient(tx, ty, tx, ty + thumbH);
    grad.addColorStop(0, '#777');
    grad.addColorStop(0.3, '#555');
    grad.addColorStop(0.5, '#666');
    grad.addColorStop(0.7, '#444');
    grad.addColorStop(1, '#333');
    c.fillStyle = grad;
    c.fillRect(tx, ty, thumbW, thumbH);
    // Top highlight
    c.fillStyle = 'rgba(255,255,255,0.2)';
    c.fillRect(tx + 1, ty, thumbW - 2, 1);
    // Center groove
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.fillRect(tx + thumbW / 2 - 0.5, ty + 2, 1, thumbH - 4);
    // Border
    c.strokeStyle = '#666';
    c.lineWidth = 0.5;
    c.strokeRect(tx, ty, thumbW, thumbH);
  }
}
