/*
 * r271 host harness for examples/image_gallery (live data-path coverage gap).
 * Standalone CommonJS: node tests/image_gallery.js
 *
 * tests/sd_gallery.js checks the SD-first source statically and
 * tests/image_mapping.js checks the PNG bytes; this harness runs the real app
 * with injected Sd/Fs/image stubs and asserts the runtime decisions: read
 * fallback, thumbnail decode, grid construction and wrap-around navigation.
 * No board: real TF card / CO5300 pixels stay deferred.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/image_gallery/app.js', 'utf8');
const BOOT = `
globalThis.__sdBytes = new Uint8Array([1,2,3]).buffer;
lume.storage.Sd = {
  mounted: () => true,
  readBinary: p => p === '/gallery/photo.jpg' ? __sdBytes : -3,
  statvfs: () => ({ total: 2 * 1048576, free: 1048576 })
};
lume.image.sizeOf = () => ({ width: 1, height: 1 });
lume.image._setSource = () => 0;
Fs.readBinary = p => p === '/gallery/icon.png' ? new Uint8Array([4,5]).buffer : -2;
`;
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS image_gallery ' + name); }
function app(boot) { return runApp((boot === undefined ? BOOT : boot) + source); }
function tiles(s) { return JSON.parse(JSON.stringify(s.ctx.buildTiles().map(t => ({ name: t.name, meta: t.meta })))); }
function navText(s) {
  return s.messages.filter(m => m[0] === 'attr' && typeof m[3] === 'string' && /^\d\/\d /.test(m[3])).at(-1)[3];
}
function pressTitle(s, title) {
  const id = s.messages.find(m => m[0] === 'attr' && m[3] === title)[1];
  s.press(id);
}

check('readImageBytes prefers a mounted Sd, falls back to Fs, then null', () => {
  const s = app();
  assert.equal(s.ctx.sdReady, true);
  assert.equal(s.ctx.readImageBytes('/gallery/photo.jpg'), s.ctx.__sdBytes);
  assert.equal(s.ctx.readImageBytes('/gallery/icon.png').byteLength, 2, 'Fs fallback');
  assert.equal(s.ctx.readImageBytes('/gallery/absent.png'), null);
});

check('no Sd mounted clears the card path without throwing', () => {
  const s = app(BOOT.replace('mounted: () => true', 'mounted: () => false'));
  assert.equal(s.ctx.sdReady, false);
  assert.equal(s.ctx.readImageBytes('/gallery/icon.png').byteLength, 2, 'Fs still read');
  assert.equal(s.ctx.cardInfoText(), 'SD 2MB TOTAL 1MB FREE', 'HUD reads statvfs directly');
});

check('cardInfoText formats MB and reports NO CARD on a negative result', () => {
  const s = app();
  assert.equal(s.ctx.cardInfoText(), 'SD 2MB TOTAL 1MB FREE');
  const noCard = app(BOOT.replace('statvfs: () => ({ total: 2 * 1048576, free: 1048576 })',
    'statvfs: () => -4'));
  assert.equal(noCard.ctx.cardInfoText(), 'NO CARD');
});

check('buildTiles keeps the PNG probe and decodes both stored images', () => {
  const s = app();
  assert.deepEqual(tiles(s), [
    { name: 'probe.png', meta: '1x1 PNG' },
    { name: 'photo.jpg', meta: '96x76' },
    { name: 'icon.png', meta: '96x76' },
  ]);
  assert.equal(s.ctx.galleryStatus, '3 image(s)');
  assert.ok(s.messages.some(m => m[0] === 'attr' && m[3] === '1/3  probe.png'));
});

check('a decoder failure falls back to a direct Image tile', () => {
  const s = app(BOOT + 'lume.image.decode = () => -2;\n');
  const t = tiles(s);
  assert.equal(t.length, 3);
  assert.deepEqual(t[1], { name: 'photo.jpg', meta: 'IMAGE' });
});

check('two 48px nav buttons wrap the active index in both directions', () => {
  const s = app();
  assert.equal(navText(s), '1/3  probe.png');
  pressTitle(s, '>');
  assert.equal(navText(s), '2/3  photo.jpg');
  pressTitle(s, '>'); pressTitle(s, '>');
  assert.equal(navText(s), '1/3  probe.png', 'forward wraps');
  pressTitle(s, '<');
  assert.equal(navText(s), '3/3  icon.png', 'backward wraps');
});

console.log('ALL IMAGE_GALLERY CASES PASSED (' + cases + ')');
