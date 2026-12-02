/**
 * VUMeter — Canvas-based segmented VU meter.
 *
 * Vivid traffic-light colors with clear segment gaps:
 *   Green  (0-55%)   — #00cc44 lit, #0a2a10 off
 *   Yellow (55-80%)  — #ccaa00 lit, #2a2508 off
 *   Red    (80-100%) — #ee1133 lit, #2a0810 off
 *
 * Includes peak hold indicator.
 */
export class VUMeter {
  constructor(canvas, orientation = 'vertical') {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.orientation = orientation;
    this.peak = 0;
    this.peakHold = 0;
    this.smooth = 0;
    this.segments = orientation === 'vertical' ? 24 : 28;
    this.gap = 2;
  }

  draw(level) {
    // Attack fast (instant on hits), release fast but smooth
    if (level > this.smooth) {
      this.smooth = level; // instant attack
    } else {
      this.smooth += (level - this.smooth) * 0.55; // fast release
    }
    if (level < 0.01 && this.smooth < 0.02) this.smooth = 0;
    const lv = this.smooth;

    // Peak hold
    if (lv > this.peak) { this.peak = lv; this.peakHold = 20; }
    else if (this.peakHold > 0) { this.peakHold--; }
    else { this.peak = Math.max(0, this.peak - 0.025); }

    const c = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    c.clearRect(0, 0, w, h);

    // Background
    c.fillStyle = '#06060c';
    c.fillRect(0, 0, w, h);

    const n = this.segments;
    const gap = this.gap;

    if (this.orientation === 'vertical') {
      const segH = (h - gap * (n - 1)) / n;

      for (let i = 0; i < n; i++) {
        const segIdx = n - 1 - i; // bottom=0, top=n-1
        const ratio = segIdx / n;
        const y = i * (segH + gap);
        const threshold = segIdx / n;
        const lit = lv > threshold;
        const isPeak = Math.abs(this.peak - (segIdx + 1) / n) < (1 / n) && this.peak > 0.03;

        let color;
        if (ratio >= 0.75) {
          // Red zone (top 25%)
          color = lit ? '#ee1133' : (isPeak ? '#ee1133' : '#1a0608');
        } else if (ratio >= 0.45) {
          // Yellow zone (middle 30%)
          // Yellow zone
          color = lit ? '#ccaa00' : (isPeak ? '#ccaa00' : '#141008');
        } else {
          // Green zone
          color = lit ? '#00cc44' : (isPeak ? '#00cc44' : '#061408');
        }

        c.fillStyle = color;

        // Rounded segment
        const rx = 1;
        const ry = y;
        const rw = w - 2;
        const rh = segH;
        const rad = 2;
        c.beginPath();
        c.moveTo(rx + rad, ry);
        c.lineTo(rx + rw - rad, ry);
        c.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
        c.lineTo(rx + rw, ry + rh - rad);
        c.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
        c.lineTo(rx + rad, ry + rh);
        c.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
        c.lineTo(rx, ry + rad);
        c.quadraticCurveTo(rx, ry, rx + rad, ry);
        c.fill();

        // Glow on lit segments
        if (lit && lv > 0.03) {
          c.shadowColor = color;
          c.shadowBlur = 4;
          c.fill();
          c.shadowBlur = 0;
        }
      }
    } else {
      // Horizontal
      const segW = (w - gap * (n - 1)) / n;

      for (let i = 0; i < n; i++) {
        const ratio = i / n;
        const x = i * (segW + gap);
        const threshold = i / n;
        const lit = lv > threshold;
        const isPeak = Math.abs(this.peak - (i + 1) / n) < (1 / n) && this.peak > 0.03;

        let color;
        if (ratio >= 0.75) {
          color = lit ? '#ee1133' : (isPeak ? '#ee1133' : '#1a0608');
        } else if (ratio >= 0.45) {
          color = lit ? '#ccaa00' : (isPeak ? '#ccaa00' : '#141008');
        } else {
          color = lit ? '#00cc44' : (isPeak ? '#00cc44' : '#061408');
        }

        c.fillStyle = color;
        const rx = x;
        const ry = 1;
        const rw = segW;
        const rh = h - 2;
        const rad = 2;
        c.beginPath();
        c.moveTo(rx + rad, ry);
        c.lineTo(rx + rw - rad, ry);
        c.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
        c.lineTo(rx + rw, ry + rh - rad);
        c.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
        c.lineTo(rx + rad, ry + rh);
        c.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
        c.lineTo(rx, ry + rad);
        c.quadraticCurveTo(rx, ry, rx + rad, ry);
        c.fill();

        if (lit && lv > 0.03) {
          c.shadowColor = color;
          c.shadowBlur = 3;
          c.fill();
          c.shadowBlur = 0;
        }
      }
    }
  }
}
