/* r248 / rendering backlog #6 closure harness (host, no board).
 *
 * Counts, on the real firmware prelude, what examples/dashboard/app.js submits
 * per canvas repaint. The premise "dashboard still rebuilds geometry every
 * frame" was already falsified in r49: the static grids are retained paths and
 * the live trace lives in a shell.Sparkline overlay. This harness pins the
 * measured shape so the item cannot be silently re-opened or reverted.
 *
 * Message ops (firmware prelude): draw 0=clear 1=fillRect 3=circle 4=text
 * 5=arc 6=fillCircle 7=fillEllipse 8=ellipse; batch = queued line segments;
 * pathDefine = one-time geometry upload; pathDraw = native replay.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const appSource = read('examples/dashboard/app.js');
const shellSource = read('runtime/shell.js');
const source = shellSource + '\n' +
  appSource.replace(/^\s*import\s+[^;]*runtime\/shell\.js[^;]*;\s*$/m, '');

assert.match(appSource, /ctx\.retainSegments\(STATIC_LINES\[p\]/, 'static grids are retained');
assert.match(appSource, /ctx\.drawPath\(ctx\.pagePaths\[p\]\)/, 'grids replay from C');

let clock = 1700000000000;
const session = runApp(source, {
  filename: 'examples/dashboard/app.js',
  imu: { read: () => ({ ax: 1.5, ay: -2.5, az: 9.8, gx: 0, gy: 0, gz: 0 }) },
});
session.lume._nowMs = () => clock;
const evalJs = code => vm.runInContext(code, session.ctx);
const canvasId = evalJs('canvas');
const sparkId = evalJs('traceSpark');
assert.ok(Number.isInteger(canvasId) && Number.isInteger(sparkId));
assert.notEqual(canvasId, sparkId, 'the grid canvas and the live trace overlay differ');

evalJs('start()');
const bootMessages = session.messages.slice(); /* start() already paints GAUGE */
session.messages.length = 0; /* ignore boot attr/create traffic for frame tallies */

/* One 200 ms loop iteration. Returns only the messages emitted by that tick. */
function frame() {
  clock += 200;
  const from = session.messages.length;
  evalJs('__lume_tick()');
  return session.messages.slice(from);
}
function tally(msgs) {
  const dash = msgs.filter(m => m[1] === canvasId);
  const draws = dash.filter(m => m[0] === 'draw');
  const batches = dash.filter(m => m[0] === 'batch');
  const uploads = dash.filter(m => m[0] === 'pathDefine');
  const replays = dash.filter(m => m[0] === 'pathDraw');
  const ops = code => draws.filter(m => m[2] === code).length;
  return {
    uploads,
    uploadSegments: uploads.reduce((n, m) => n + m[3].length / 6, 0),
    replays: replays.length,
    /* Counterfactual: these are the JS line() calls a pre-r49 dashboard would
     * have queued every frame for the same static grid. */
    lineRebuilds: batches.reduce((n, m) => n + m[2].length / 6, 0) +
      draws.filter(m => [3, 5, 6, 7, 8].includes(m[2])).length,
    clear: ops(0),
    fillRect: ops(1),
    text: ops(4),
    paint: draws.length > 0 || replays.length > 0,
  };
}

const perPage = [];
for (const page of [0, 1, 2]) {
  evalJs('go(' + page + ')');
  const frames = [];
  for (let i = 0; i < 9; i++) frames.push(tally(frame()));
  perPage.push({ page, frames });
}

/* Three uploads, once per page; the cached ctx.pagePaths never re-uploads. */
const uploads = bootMessages.concat(session.messages).filter(m => m[0] === 'pathDefine');
assert.equal(uploads.length, 3, 'one retained path per page, uploaded once');
assert.deepEqual(uploads.map(m => m[3].length / 6), [1, 10, 9],
  'GAUGE separator / TRACE grid / SYSTEM separators');
assert.equal(uploads.reduce((n, m) => n + m[3].length / 6, 0), 20);
assert.ok(uploads.every(m => m[1] === canvasId));
assert.ok(uploads.every(m => m[3].length / 6 <= 240), 'per-path segment cap');
assert.ok(uploads.length <= 8, 'retained-path slot cap');

/* Static geometry: zero JS rebuilds on every painted frame, one native replay
 * per frame. Dynamic fillRect (backdrop + three live axis bars on GAUGE) stays
 * in JS; retaining it would require a fresh upload on every IMU sample. */
let painted = 0;
let dynamicRects = 0;
let expectedBefore = 0;
const pageStats = [];
for (const { page, frames } of perPage) {
  const expectedLines = [1, 10, 9][page];
  let pagePainted = 0, pageBefore = 0, pageRects = 0;
  for (const t of frames) {
    assert.equal(t.lineRebuilds, 0, 'page ' + page + ' static geometry rebuilt in JS');
    if (!t.paint) continue;
    painted++;
    pagePainted++;
    assert.equal(t.replays, 1, 'page ' + page + ' one pathDraw replay per repaint');
    assert.equal(t.uploads.length, 0, 'no re-upload on a painted frame');
    assert.equal(t.fillRect, page === 0 ? 4 : 1, 'live geometry stays dynamic');
    pageRects += t.fillRect;
    pageBefore += expectedLines;
  }
  pageStats.push('p' + page + ':' + pagePainted + 'frames/' + expectedLines + 'lines(' + pageBefore + ')');
  dynamicRects += pageRects;
  expectedBefore += pageBefore;
}
assert.ok(painted >= 15, 'enough painted frames sampled: ' + painted);
assert.ok(dynamicRects > 0);

/* The live trace still rebuilds segments every frame in its Sparkline overlay,
 * but it is per-sample data, not static geometry; it is out of #6 scope. */
const sparkBatches = session.messages.filter(m => m[0] === 'batch' && m[1] === sparkId);
assert.ok(sparkBatches.length > 0, 'live series still queued by the Sparkline overlay');
assert.equal(session.messages.some(m => m[0] === 'pathDefine' && m[1] === sparkId), false,
  'live series is never retained (would need a re-upload every frame)');

console.log('PASS r248 dashboard retained paths: 3 uploads / 20 segments / 0 JS static geometry rebuilds per painted frame');
console.log('EVIDENCE r248 before=' + expectedBefore + ' JS line calls per ' + painted +
  ' painted frames [' + pageStats.join(' ') + '] -> after=0; ' +
  dynamicRects + ' live fillRect calls unchanged; ' + sparkBatches.length + ' live Sparkline batches unchanged');
