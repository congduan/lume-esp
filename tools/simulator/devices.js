'use strict';
/**
 * Host simulator device profiles.
 *
 * These mirror the firmware board profiles closely enough for the host preview:
 * geometry and panel shape. They are NOT board abstraction - no bezel, no FPC,
 * no touch model. The default stays the 2.16" 480x480 square board so every
 * existing preview, screenshot and harness keeps its current geometry.
 */
const DEVICES = {
  square480: { w: 480, h: 480, shape: 'square' }, // Waveshare 2.16 AMOLED (default board)
  round466: { w: 466, h: 466, shape: 'round' },   // Waveshare 1.75c round AMOLED
};
const DEFAULT_DEVICE = 'square480';
const deviceIds = () => Object.keys(DEVICES);
function resolveDevice(id) {
  return Object.prototype.hasOwnProperty.call(DEVICES, id) ? DEVICES[id] : null;
}
module.exports = { DEVICES, DEFAULT_DEVICE, deviceIds, resolveDevice };
