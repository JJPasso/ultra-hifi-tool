/**
 * RotaryKnob — Canvas-based rotary knob control.
 * Dark circle with subtle border and white indicator line.
 * Drag up/down to change value. Double-click to reset.
 *
 * Usage:
 *   const knob = new RotaryKnob(canvas, { min: -26, max: 6, value: 0, step: 0.5 });
 *   knob.onChange = (value) => { ... };
 */
export class RotaryKnob {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} opts
   * @param {number} opts.min
   * @param {number} opts.max
   * @param {number} opts.value — initial value
   * @param {number} opts.step
   * @param {number} [opts.defaultValue] — value on double-click reset
   * @param {string} [opts.accentColor] — color for the arc trail
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.min = opts.min ?? 0;
    this.max = opts.max ?? 1;
    this.value = opts.value ?? (this.min + this.max) / 2;
    this.step = opts.step ?? 0.01;
    this.defaultValue = opts.defaultValue ?? this.value;
    this.accent = opts.accentColor || '#00ccff';
    this.onChange = null;

    this.dragging = false;
    this.dragStartY = 0;
    this.dragStartValue = 0;

    // Size
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    this.size = rect.width;
    canvas.width = this.size * dpr;
    canvas.height = this.size * dpr;
    this.ctx.scale(dpr, dpr);

    // Events
    canvas.addEventListener('mousedown', (e) => this._onMouseDown(e));
    document.addEventListener('mousemove', (e) => this._onMouseMove(e));
    document.addEventListener('mouseup', () => this._onMouseUp());
    canvas.addEventListener('dblclick', () => this._onReset());
    canvas.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });

    this.draw();
  }

  setValue(v) {
    this.value = Math.max(this.min, Math.min(this.max, v));
    this.draw();
  }

  _onMouseDown(e) {
    this.dragging = true;
    this.dragStartY = e.clientY;
    this.dragStartValue = this.value;
    e.preventDefault();
  }

  _onMouseMove(e) {
    if (!this.dragging) return;
    const dy = this.dragStartY - e.clientY; // up = positive
    const range = this.max - this.min;
    const sensitivity = range / 120; // 120px drag = full range
    let newVal = this.dragStartValue + dy * sensitivity;
    newVal = Math.round(newVal / this.step) * this.step;
    newVal = Math.max(this.min, Math.min(this.max, newVal));
    if (newVal !== this.value) {
      this.value = newVal;
      this.draw();
      if (this.onChange) this.onChange(this.value);
    }
  }

  _onMouseUp() {
    this.dragging = false;
  }

  _onReset() {
    this.value = this.defaultValue;
    this.draw();
    if (this.onChange) this.onChange(this.value);
  }

  _onWheel(e) {
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    let newVal = this.value + dir * this.step * 2;
    newVal = Math.round(newVal / this.step) * this.step;
    newVal = Math.max(this.min, Math.min(this.max, newVal));
    if (newVal !== this.value) {
      this.value = newVal;
      this.draw();
      if (this.onChange) this.onChange(this.value);
    }
  }

  draw() {
    const ctx = this.ctx;
    const s = this.size;
    const cx = s / 2;
    const cy = s / 2;
    const r = s * 0.32;
    const ir = s * 0.24;

    ctx.clearRect(0, 0, s, s);

    // ── Shadow ring ──
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = '#080808';
    ctx.fill();

    // ── Outer ring (metallic) ──
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // ── Knob body (dark metal) ──
    const grad = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.2, r * 0.05, cx, cy, r);
    grad.addColorStop(0, '#2e2e30');
    grad.addColorStop(0.5, '#222224');
    grad.addColorStop(1, '#141416');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    // Subtle edge highlight
    ctx.beginPath();
    ctx.arc(cx, cy, r - 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 0.5;
    ctx.stroke();

    // ── Arc track (background) ──
    const startAngle = Math.PI * 0.75;
    const endAngle = Math.PI * 2.25;
    const arcR = r + 4;

    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startAngle, endAngle);
    ctx.strokeStyle = '#0a0a0a';
    ctx.lineWidth = 3;

    // ── Tick marks around the knob (like a real console) ──
    const tickR = arcR + 2;
    const numTicks = 11;
    for (let i = 0; i <= numTicks - 1; i++) {
      const t = i / (numTicks - 1);
      const angle = startAngle + t * (endAngle - startAngle);
      const isCenter = Math.abs(t - 0.5) < 0.06;
      const isMajor = i % 2 === 0;
      const innerR = arcR + 1;
      const outerR = isMajor ? tickR + 1 : tickR;

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
      ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR);
      ctx.strokeStyle = isCenter ? 'rgba(255,255,255,0.7)' : (isMajor ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.15)');
      ctx.lineWidth = isCenter ? 1.2 : (isMajor ? 0.8 : 0.5);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    ctx.stroke();

    // ── Arc trail (accent color, shows value) ──
    // Map so that defaultValue always points to 12 o'clock (center of arc)
    const midAngle = (startAngle + endAngle) / 2; // 12 o'clock = center
    const halfArc = (endAngle - startAngle) / 2;
    const defNorm = (this.defaultValue - this.min) / (this.max - this.min);

    // Value normalized 0-1
    const norm = (this.value - this.min) / (this.max - this.min);

    // Remap: defaultValue → midAngle, min → startAngle, max → endAngle
    let valueAngle;
    if (norm <= defNorm) {
      // Left half: min..default → startAngle..midAngle
      const t = defNorm > 0 ? norm / defNorm : 0;
      valueAngle = startAngle + t * halfArc;
    } else {
      // Right half: default..max → midAngle..endAngle
      const t = (1 - defNorm) > 0 ? (norm - defNorm) / (1 - defNorm) : 0;
      valueAngle = midAngle + t * halfArc;
    }

    // Arc trail from center
    ctx.beginPath();
    if (valueAngle > midAngle) ctx.arc(cx, cy, arcR, midAngle, valueAngle);
    else ctx.arc(cx, cy, arcR, valueAngle, midAngle);
    ctx.strokeStyle = this.accent;
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.shadowBlur = 0;

    // ── Indicator line ──
    const x1 = cx + Math.cos(valueAngle) * (ir * 0.3);
    const y1 = cy + Math.sin(valueAngle) * (ir * 0.3);
    const x2 = cx + Math.cos(valueAngle) * (r * 0.85);
    const y2 = cy + Math.sin(valueAngle) * (r * 0.85);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = '#dddde8';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}
