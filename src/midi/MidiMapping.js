/**
 * MidiMapping — Pure value-mapping utility functions for MIDI data.
 *
 * These are stateless, side-effect-free functions used by MidiMapper
 * and other modules to convert raw MIDI values into application ranges.
 */

/**
 * Map a 7-bit CC value (0–127) to a target range using linear interpolation.
 * Formula: min + (value / 127) * (max - min)
 *
 * @param {number} value - CC value in 0–127
 * @param {number} min   - Target range minimum
 * @param {number} max   - Target range maximum
 * @returns {number} Mapped value within [min, max]
 */
export function mapCC7(value, min, max) {
  const clamped = Math.max(0, Math.min(127, value));
  return min + (clamped / 127) * (max - min);
}

/**
 * Map a 14-bit CC value (MSB + LSB) to a target range using linear interpolation.
 * Combined value = (msb << 7) | lsb  →  0–16383
 * Formula: min + (combined / 16383) * (max - min)
 *
 * @param {number} msb - Most significant byte (0–127)
 * @param {number} lsb - Least significant byte (0–127)
 * @param {number} min - Target range minimum
 * @param {number} max - Target range maximum
 * @returns {number} Mapped value within [min, max]
 */
export function mapCC14(msb, lsb, min, max) {
  const clampedMSB = Math.max(0, Math.min(127, msb));
  const clampedLSB = Math.max(0, Math.min(127, lsb));
  const combined = (clampedMSB << 7) | clampedLSB;
  return min + (combined / 16383) * (max - min);
}

/**
 * Interpret a jog wheel CC value as a signed delta.
 * Values 1–63  → positive (forward rotation)
 * Values 65–127 → negative (backward rotation, computed as value - 128)
 * Value 0       → 0 (no movement)
 * Value 64      → 64 (edge case, treated as positive)
 *
 * @param {number} value - Raw CC value 0–127
 * @returns {number} Signed delta
 */
export function jogDelta(value) {
  if (value === 0) return 0;
  if (value < 64) return value;
  if (value === 64) return value;
  return value - 128;
}
