/* r397: gallery thumbnail contract.
 *
 * The nine wrist-native reference apps carry host-rendered thumbnails
 * (`scripts/capture_shots.js` -> tools/simulator). This harness locks the
 * artifact itself, so a stale or hand-edited image cannot slip in:
 *
 *   1. website/assets/shots/manifest.json lists exactly the reference set with
 *      provenance, source hashes and the recorded webp digest;
 *   2. each .webp is a real RIFF/WEBP file whose pixel dimensions and byte size
 *      match the manifest and stay inside the gallery budget;
 *   3. the recorded digest equals the file on disk (no silent replacement);
 *   4. the gallery HTML embeds the shot for every reference app;
 *   5. the older esp32sim shots are still there (this round must not delete
 *      evidence it does not own);
 *   6. every reference shot records a valid host device profile (r399 recaptured
 *      the wrist set on `round466`) and the gallery card declares it.
 *
 * Standalone CommonJS: node tests/gallery_shots.js
 */
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'website', 'assets', 'shots');
const MANIFEST = path.join(SHOTS, 'manifest.json');
const MAX_BYTES = 64 * 1024;
const MIN_COLORS = 16;
const REFERENCE = [
  'app_manager', 'contacts_card', 'contacts_list', 'crypto_check', 'files',
  'inbox_swipe', 'settings', 'wordle', 'wordring',
];
// Older thumbnails produced by the esp32sim firmware pipeline; this round only
// adds/replaces wrist-app shots and must leave them untouched.
const LEGACY = ['counter', 'mobile_motion'];

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

// Minimal VP8 / VP8L / VP8X size reader: enough to prove the file really is a
// webp of the recorded size without pulling an image decoder into the harness.
function webpSize(buf) {
  assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', 'not a RIFF container');
  assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', 'not a WEBP payload');
  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X') {
    return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
  }
  if (chunk === 'VP8 ') {
    return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return { w: 1 + (bits & 0x3fff), h: 1 + ((bits >> 14) & 0x3fff) };
  }
  throw new Error('unsupported webp chunk ' + chunk);
}

// 1. Manifest shape and provenance.
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const ids = Object.keys(manifest).sort();
// r401 widened the manifest beyond the nine wrist reference apps: the
// reference set must still be present and every extra entry must be a valid
// host capture of its own app.
for (const id of REFERENCE) assert.ok(ids.includes(id), `reference shot ${id} missing from manifest`);
assert.ok(ids.length >= REFERENCE.length, `manifest shrank: ${ids.length} < ${REFERENCE.length}`);
for (const id of ids) {
  const rec = manifest[id];
  assert.equal(rec.captured_with, 'tools/simulator', `${id}: wrong provenance ${rec.captured_with}`);
  assert.match(rec.source_sha256, /^[0-9a-f]{64}$/, `${id}: source hash missing`);
  assert.match(rec.webp_sha256, /^[0-9a-f]{64}$/, `${id}: webp digest missing`);
  assert.ok(rec.colors >= MIN_COLORS, `${id}: recorded ${rec.colors} colors, blank-frame floor is ${MIN_COLORS}`);
}
console.log(`PASS manifest lists ${ids.length} host-rendered reference shots with provenance`);

// 2. Each artifact is a real webp inside the gallery budget, and matches its record.
for (const id of ids) {
  const rec = manifest[id];
  const file = path.join(SHOTS, `${id}.webp`);
  assert.ok(fs.existsSync(file), `${id}: ${path.relative(ROOT, file)} missing`);
  const buf = fs.readFileSync(file);
  const size = webpSize(buf);
  assert.equal(size.w, size.h, `${id}: thumbnail must be square (${size.w}x${size.h})`);
  assert.ok(size.w >= 400 && size.w <= 640, `${id}: ${size.w}px outside 400..640`);
  assert.equal(size.w, rec.w, `${id}: width ${size.w} != manifest ${rec.w}`);
  assert.equal(size.h, rec.h, `${id}: height ${size.h} != manifest ${rec.h}`);
  assert.equal(buf.length, rec.bytes, `${id}: ${buf.length} B != manifest ${rec.bytes} B`);
  assert.ok(buf.length <= MAX_BYTES, `${id}: ${buf.length} B over the ${MAX_BYTES} B budget`);
  assert.equal(sha256(buf), rec.webp_sha256, `${id}: thumbnail replaced without updating the manifest`);
}
console.log(`PASS ${ids.length} thumbnails are square webp, <= ${MAX_BYTES} B, digest-locked`);

// 3. Source freshness: the recorded hashes must still describe the app sources.
const run = cmd => require('node:child_process').execFileSync('node',
  [path.join(ROOT, 'scripts', 'capture_shots.js'), '--check'], { encoding: 'utf8' });
assert.doesNotThrow(() => run(), 'scripts/capture_shots.js --check reports stale thumbnails');
console.log('PASS capture_shots --check confirms every shot is newer than its sources');

// 4. Gallery HTML embeds one image per reference app inside the gallery region.
const html = fs.readFileSync(path.join(ROOT, 'website', 'examples.html'), 'utf8');
const start = html.indexOf('<!-- examples-gallery:start -->');
const end = html.indexOf('<!-- examples-gallery:end -->');
assert.ok(start > 0 && end > start, 'gallery markers missing from website/examples.html');
const region = html.slice(start, end);
for (const id of ids) {
  const tag = `src="assets/shots/${id}.webp"`;
  assert.equal(region.split(tag).length - 1, 1, `${id}: expected exactly one ${tag} in the gallery`);
}
console.log(`PASS gallery embeds ${ids.length} reference thumbnails`);

// 5. Legacy esp32sim shots survived.
for (const id of LEGACY) {
  const file = path.join(SHOTS, `${id}.webp`);
  assert.ok(fs.existsSync(file), `${id}: legacy esp32sim shot must not be deleted`);
  const size = webpSize(fs.readFileSync(file));
  assert.equal(size.w, size.h, `${id}: legacy shot must stay square`);
  assert.ok(size.w >= 280, `${id}: legacy shot shrank below 280px`);
}
console.log(`PASS ${LEGACY.length} legacy esp32sim shots preserved`);

// 6. Device profile provenance: r399 moved the wrist set to the round panel;
//    r401 added the square coverage wave on the default profile.
const { deviceIds } = require('../tools/simulator/devices');
const validDevices = deviceIds();
for (const id of ids) {
  const device = manifest[id].device;
  assert.ok(validDevices.includes(device), `${id}: unknown device '${device}' (valid: ${validDevices.join(', ')})`);
  const expected = REFERENCE.includes(id) ? 'round466' : 'square480';
  assert.equal(device, expected, `${id}: expected device '${expected}', got '${device}'`);
}
const cardFor = appId => {
  const at = region.indexOf(`src="assets/shots/${appId}.webp"`);
  assert.ok(at > 0, `gallery card for ${appId} not found`);
  return region.slice(region.lastIndexOf('<article', at), region.indexOf('</article>', at));
};
const roundCard = cardFor('wordle');
assert.match(roundCard, /data-shot-device="round466"/, 'round card does not declare the round device profile');
assert.match(roundCard, /host sim 466 round/, 'round tag does not name the round device profile');
const squareIds = ids.filter(id => !REFERENCE.includes(id));
assert.ok(squareIds.length > 0, 'r401 square coverage wave is empty');
const squareCard = cardFor(squareIds[0]);
assert.match(squareCard, /data-shot-device="square480"/, 'square card does not declare the square device profile');
assert.match(squareCard, /host sim 480 square/, 'square tag does not name the square device profile');
console.log(`PASS ${REFERENCE.length} round + ${squareIds.length} square shots record their device and the gallery card declares it`);

console.log('ALL GALLERY_SHOTS TESTS PASSED');
