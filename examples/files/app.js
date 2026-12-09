/** Files (r386 wrist-native redesign): large icon-grid file browser.
 *
 *  Replaces the phone-style breadcrumb + virtualized row list + three 48px
 *  buttons with the wrist pattern used by app_manager / contacts_list /
 *  contacts_card: a current-directory line, a 2x2 grid of >=96px icon cells,
 *  graphical page dots, swipe paging and three 72px thumb-zone buttons.
 *  NEW is a longpress on OPEN -- a low-frequency entry that keeps the thumb
 *  row to three wide 72px targets (no four-button crowding).
 *
 *  The filesystem access layer (sdOrFs / listDir / readText / removeAt /
 *  mkdirAt / pathExists / isDirPath / loadDir / goUp / openEntry / removeTree /
 *  deleteEntry / makeDir / previewSelected) is preserved verbatim; only the
 *  presentation and interaction paradigm changed. No shell import: inline
 *  status line replaces Toast/Dialog, like the other three wrist references.
 *  Font tiers [20,28,44]; literal padding all 0; ASCII-only; adapts to
 *  466 round / 480 square via lume.ui.wrist.geometry().
 *
 *  r394: geometry, page dots and swipe paging use the optional lume.ui.wrist
 *  components. The 72px thumb row stays inline: each of its three buttons
 *  owns a longpress (UP/DEL page, OPEN mkdir) and thumbBar exposes only its
 *  row View, not the Buttons a gesture could bind to.
 */
import '../../runtime/wrist.js';

var G = lume.ui.wrist.geometry();
var __SW = G.w;
var __SH = G.h;
var __ROUND = G.round;
var PAD = G.pad;
var CW = G.contentW;
var PER_PAGE = 4;                 /* one 2x2 grid per screen */
var MAX_DOTS = 9;                 /* sliding dot window like contacts_list */
var CELL_W = Math.floor((CW - 8) / 2);
var CELL_H = 96;                  /* >= 96px touch target */
var GRID_H = CELL_H * 2;
var BTN_W = Math.floor((CW - 16) / 3);
var PREVIEW_ROWS = 5;
var HEADER_H = 56;

lume.theme.set({
  colors: {
    bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
    text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  },
  radius: 12
});

/* ============ State ============ */
var cwd = signal('/');
var entries = signal([]);
var selected = signal(null);
var preview = signal(null);       /* { name, lines } | null */
var onSd = signal(false);         /* true = browsing TF card root, false = Fs */
var status = signal('');          /* inline feedback line (Toast/Dialog replacement) */
var pendingDelete = signal('');   /* two-stage DEL confirmation */
var cursor = signal(0);           /* index into entries(); drives the visible page */

function notify(message) { status.set(message); }

/* ============ Data layer (semantics preserved from r206) ============ */
var sd = (lume.storage && lume.storage.Sd) || null;
var sdReady = !!(sd && typeof sd.mounted === 'function' && sd.mounted() === true);

function sdOrFs(method, p) {
  var r;
  try { r = sd[method](p); }
  catch (e) { return Fs[method](p); }
  if (typeof r === 'number' && r < 0) return Fs[method](p);
  return r;
}
function pathExists(p) { return onSd() ? sdOrFs('exists', p) : Fs.exists(p); }
function listDir(p) { return onSd() ? sdOrFs('list', p) : Fs.list(p); }
function readText(p) { return onSd() ? sdOrFs('read', p) : Fs.read(p); }
function removeAt(p) { return onSd() ? sdOrFs('remove', p) : Fs.remove(p); }
function mkdirAt(p) { return onSd() ? sdOrFs('mkdir', p) : Fs.mkdir(p); }

function isDirPath(p) {
  try {
    return pathExists(p + '/') === true;
  } catch (e) {
    return false;
  }
}

function trim(text, max) {
  const s = String(text);
  return s.length <= max ? s : s.slice(0, max - 1) + '~';
}

function itemsLabel() {
  if (Fs.mounted() !== true) return 'no fs';
  const n = entries().length;
  return n + (n === 1 ? ' item' : ' items');
}

function cardInfoText() {
  if (!sd || typeof sd.statvfs !== 'function') return '';
  try {
    var stat = sd.statvfs();
    if (stat && typeof stat === 'object') {
      var freeMB = Math.floor(stat.free / 1048576);
      return 'SD ' + freeMB + 'MB FREE';
    }
    return 'NO CARD';
  } catch (e) {
    return 'NO CARD';
  }
}

function statusLabel() {
  return onSd() ? cardInfoText() : itemsLabel();
}

function loadDir(path) {
  const clean = path.replace(/\/+$/, '') || '/';
  let list;
  try { list = listDir(clean); }
  catch (e) { list = -2; }
  if (typeof list === 'number') {
    entries.set([]);
    cwd.set(clean === '/' ? '/' : clean + '/');
    selected.set(null);
    cursor.set(0);
    closePreview();
    notify('Read failed: ' + list);
    return;
  }
  if (!onSd() && sdReady && clean === '/' && list.indexOf('SD/') < 0) {
    list = list.slice();
    list.push('SD/');
  }
  list.sort(function (a, b) {
    const da = a === 'SD/' ? true : isDirPath(path + a);
    const db = b === 'SD/' ? true : isDirPath(path + b);
    if (da !== db) return da ? -1 : 1;
    return a < b ? -1 : (a > b ? 1 : 0);
  });
  entries.set(list.map(function (name) {
    if (name === 'SD/') return { name: name, isDir: true, sd: true };
    return { name: name, isDir: isDirPath(path + name) };
  }));
  cwd.set(clean === '/' ? '/' : clean + '/');
  selected.set(null);
  cursor.set(0);
  closePreview();
}

function goUp() {
  if (cwd() === '/') {
    if (onSd()) {
      onSd.set(false);
      loadDir('/');
      return;
    }
    notify('Already at root');
    return;
  }
  loadDir(cwd().replace(/[^/]+\/$/, '') || '/');
}

function openEntry(e) {
  if (e.sd) {
    onSd.set(true);
    loadDir('/');
    return;
  }
  if (e.isDir) {
    loadDir(cwd() + e.name + '/');
    return;
  }
  selected.set(e.name);
  notify(e.name + ' selected');
}

function removeTree(path, isDirectory, depth) {
  if (depth > 8) return -1;
  if (!isDirectory) {
    try { return removeAt(path); }
    catch (e) { return -2; }
  }
  let list;
  try { list = listDir(path + '/'); }
  catch (e) { return -2; }
  if (typeof list !== 'number') {
    for (let i = 0; i < list.length; i++) {
      const child = path + '/' + list[i];
      const err = removeTree(child, isDirPath(child), depth + 1);
      if (err !== 0) return err;
    }
  }
  try { return removeAt(path); }
  catch (e) { return -2; }
}

function deleteEntry(name) {
  if (!name) {
    notify('Select an item first');
    return;
  }
  const err = removeTree(cwd() + name, isDirPath(cwd() + name), 0);
  loadDir(cwd());
  if (err === 0) notify('Deleted ' + name);
  else notify('Delete failed ' + err);
}

/* Two-stage DEL: first press arms, second press removes (r206 semantics). */
function askDelete(name) {
  if (!name) {
    notify('Select an item first');
    return;
  }
  if (name === 'SD/') {
    notify('Cannot delete SD entry');
    return;
  }
  if (pendingDelete() === name) {
    pendingDelete.set('');
    deleteEntry(name);
    return;
  }
  pendingDelete.set(name);
  status.set('press DEL again to delete ' + name);
}

function removeSelected() {
  const name = selected();
  if (!name) {
    status.set('select an item, or use the row DEL');
    return;
  }
  askDelete(name);
}

function makeDir() {
  for (let i = 1; i < 100; i++) {
    const candidate = 'folder-' + i;
    let exists;
    try { exists = pathExists(cwd() + candidate); }
    catch (e) { exists = -2; }
    if (exists !== true) {
      let err;
      try { err = mkdirAt(cwd() + candidate); }
      catch (e) { err = -2; }
      if (err === 0) notify('Created ' + candidate);
      else notify('mkdir failed ' + err);
      loadDir(cwd());
      return;
    }
  }
  notify('No free folder name');
}

function closePreview() {
  if (preview() === null) return;
  preview.set(null);
  lume.setAttr(previewPanel, 5, 0);
}

function previewSelected() {
  if (preview() !== null) {
    closePreview();
    return;
  }
  const name = selected();
  if (!name) {
    notify('Select a file first');
    return;
  }
  let text;
  try { text = readText(cwd() + name); }
  catch (e) { text = -2; }
  if (typeof text === 'number') {
    notify('Read failed ' + text);
    return;
  }
  const raw = String(text).replace(/\r/g, '').split('\n');
  const lines = [];
  for (let i = 0; i < raw.length && lines.length < PREVIEW_ROWS; i++) {
    lines.push(raw[i].slice(0, 38));
  }
  preview.set({ name: name, lines: lines });
  lume.setAttr(previewPanel, 5, 1);
}

/* ============ Paging / cursor (presentation only) ============ */
function pageCount() { return Math.max(1, Math.ceil(entries().length / PER_PAGE)); }
function page() {
  var n = pageCount();
  if (cursor() < 0 || cursor() >= entries().length) return 0;
  return Math.max(0, Math.min(Math.floor(cursor() / PER_PAGE), n - 1));
}
function pageStart() { return page() * PER_PAGE; }
function cellAt(i) { return entries()[pageStart() + i] || null; }
function isSelected(i) { var e = cellAt(i); return !!e && selected() === e.name; }
function glyph(e) {
  if (!e) return '';
  if (e.sd) return 'SD';
  var s = e.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  return s || '##';
}

function gotoPage(d) {
  var n = pageCount();
  if (n < 2) return;
  var next = page() + d;
  if (next < 0) next = n - 1;
  if (next >= n) next = 0;
  cursor.set(next * PER_PAGE);
  pendingDelete.set('');
  status.set('');
}

function selectAt(i) {
  var e = cellAt(i);
  if (!e) return;
  cursor.set(pageStart() + i);
  selected.set(e.name);
  pendingDelete.set('');
  status.set(e.isDir ? e.name + '/' : e.name);
}

function openSelected() {
  var e = cellAt(cursor() - pageStart());
  if (!e) { notify('Select an item first'); return; }
  openEntry(e);
}

function dotStart() {
  var maxStart = Math.max(0, pageCount() - MAX_DOTS);
  return Math.max(0, Math.min(page() - 4, maxStart));
}

/* ============ UI ============ */
/* The directory can grow after boot (loadDir / onResume / the host seed), so
 * the always-nine dot row is fixed and the app feeds wrist.dots() the cursor
 * already offset by its own window start. dotStart() stays the exported
 * window math; wrist.dots() only renders one active 8px indicator. */
var dotsRow = lume.ui.wrist.dots({
  count: MAX_DOTS, index: function () { return page() - dotStart(); },
  maxDots: MAX_DOTS, activeColor: 'accent', idleColor: 'surfaceAlt'
});

var cells = [];
var root = View({
  style: {
    width: '100%', height: '100%', background: 'bg', scroll: 'none',
    padding: PAD, display: 'flex', flexDirection: 'column',
    justifyContent: 'space-between', alignItems: 'center'
  }
}, [
  /* current-directory line + one-line card/storage status */
  View({
    style: {
      width: CW, height: HEADER_H, display: 'flex', flexDirection: 'column',
      justifyContent: 'center', alignItems: 'center', gap: 0, padding: 0, scroll: 'none'
    }
  }, [
    Text({
      text: function () { return (onSd() ? 'SD:' : '') + trim(cwd(), 18); },
      style: { width: CW, height: 32, fontSize: 28, color: 'text', textAlign: 'center', longMode: 'dots', borderRadius: 0 }
    }),
    Text({
      text: function () { return status() ? status() : statusLabel(); },
      style: { width: CW, height: 24, fontSize: 20, color: 'accent', textAlign: 'center', longMode: 'dots', borderRadius: 0 }
    })
  ]),

  /* graphical paging: sliding window of MAX_DOTS dots (wrist.dots) */
  dotsRow,

  /* 2x2 icon grid -- exactly 4 fixed cells, re-bound on page change */
  View({
    style: {
      width: CW, height: GRID_H, display: 'flex', flexDirection: 'column',
      gap: 0, padding: 0, scroll: 'none'
    }
  }, [
    View({ style: {
      width: CW, height: CELL_H, display: 'flex', flexDirection: 'row',
      gap: 8, padding: 0, scroll: 'none'
    } }, [makeCell(0), makeCell(1)]),
    View({ style: {
      width: CW, height: CELL_H, display: 'flex', flexDirection: 'row',
      gap: 8, padding: 0, scroll: 'none'
    } }, [makeCell(2), makeCell(3)])
  ]),

  /* thumb zone: three wide 72px actions; NEW = longpress OPEN */
  View({
    style: {
      width: CW, height: 72, display: 'flex', flexDirection: 'row',
      justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: 0, scroll: 'none'
    }
  }, [
    (function () {
      var b = Button({
        title: 'UP',
        onPress: goUp,
        style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
      });
      /* Tap = parent directory; hold = previous icon-grid page. */
      lume.gesture.on(b, 'longpress', function () { gotoPage(-1); });
      return b;
    })(),
    (function () {
      var b = Button({
        title: 'OPEN',
        onPress: openSelected,
        style: { width: BTN_W, height: 72, borderRadius: 12, background: 'accent', fontSize: 20 }
      });
      /* Tap = open selection; hold = NEW directory (low-frequency entry). */
      lume.gesture.on(b, 'longpress', function () { makeDir(); });
      return b;
    })(),
    (function () {
      var b = Button({
        title: 'DEL',
        onPress: removeSelected,
        style: { width: BTN_W, height: 72, borderRadius: 12, background: 'danger', fontSize: 20 }
      });
      /* Tap = two-stage delete; hold = next icon-grid page. */
      lume.gesture.on(b, 'longpress', function () { gotoPage(1); });
      return b;
    })()
  ])
]);

function makeCell(i) {
  var c = View({
    style: {
      width: CELL_W, height: CELL_H, borderRadius: 12, padding: 0, scroll: 'none',
      background: function () { return isSelected(i) ? 'surfaceAlt' : 'surface'; },
      borderColor: function () { return isSelected(i) ? 'accent' : 'surfaceAlt'; },
      borderWidth: 1,
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', gap: 8
    },
    onPress: function () { selectAt(i); }
  }, [
    View({
      style: {
        width: 64, height: 64, borderRadius: 32, padding: 0, scroll: 'none',
        background: function () { var e = cellAt(i); return e && e.isDir ? 'accent' : 'surfaceAlt'; },
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center'
      }
    }, [
      Text({
        text: function () { return glyph(cellAt(i)); },
        style: {
          fontSize: 44,
          color: function () { var e = cellAt(i); return e && e.isDir ? 'bg' : 'text'; },
          borderRadius: 0
        }
      })
    ]),
    Text({
      text: function () {
        var e = cellAt(i);
        return e ? trim(e.name, 16) : (i === 0 && !entries().length ? 'No files' : '');
      },
      style: {
        width: CELL_W - 16, height: 24, fontSize: 20, color: 'text',
        textAlign: 'center', longMode: 'dots', borderRadius: 0
      }
    })
  ]);
  cells[i] = c;
  return c;
}

/* Text preview overlay -- one 28px title + 20px lines only (no 12px stack). */
var previewPanel = View({
  visible: false,
  style: {
    width: CW, height: CW, background: 'surface', borderColor: 'surfaceAlt',
    borderWidth: 1, borderRadius: 12, padding: 0, scroll: 'none',
    display: 'flex', flexDirection: 'column', alignItems: 'center',
    justifyContent: 'center', gap: 8
  },
  onPress: closePreview
}, [
  Text({
    text: function () { var p = preview(); return p ? trim(p.name, 20) : ''; },
    style: { width: CW - 32, height: 32, fontSize: 28, color: 'accent', textAlign: 'center', longMode: 'dots', borderRadius: 0 }
  })
]);
function makePreviewLine(i) {
  Text({
    parent: previewPanel,
    text: function () { var p = preview(); return p && p.lines[i] ? p.lines[i] : ''; },
    style: { width: CW - 32, height: 24, fontSize: 20, color: 'text', longMode: 'dots', borderRadius: 0 }
  });
}
for (var pi = 0; pi < PREVIEW_ROWS; pi++) makePreviewLine(pi);
Text({
  parent: previewPanel,
  text: 'TAP TO CLOSE',
  style: { width: CW - 32, height: 24, fontSize: 20, color: 'textDim', textAlign: 'center', borderRadius: 0 }
});

/* wrist.pager maps right -> onPrev, everything else -> onNext. The old
 * "any swipe closes a preview first" guard stays inside both callbacks. */
lume.ui.wrist.pager({
  onPrev: function () {
    if (preview() !== null) { closePreview(); return; }
    gotoPage(-1);
  },
  onNext: function () {
    if (preview() !== null) { closePreview(); return; }
    gotoPage(1);
  }
}).attach(root);

lume.app.onBack(function () {
  if (preview() !== null) { closePreview(); return true; }
  if (cwd() === '/' && !onSd()) return false;
  goUp();
  return true;
});

lume.app.onResume(function () { loadDir(cwd()); });

function seedTestEntries() {
  const test = [];
  for (let i = 0; i < 1000; i++) test.push({ name: 'dir-' + i, isDir: true });
  entries.set(test);
  cursor.set(0);
}

globalThis.__r386Files = {
  root: root, cells: cells, previewPanel: previewPanel,
  cwd: cwd, entries: entries, selected: selected, preview: preview, onSd: onSd,
  status: status, pendingDelete: pendingDelete, cursor: cursor,
  page: page, pageCount: pageCount, pageStart: pageStart, dotStart: dotStart,
  gotoPage: gotoPage, selectAt: selectAt, cellAt: cellAt, isSelected: isSelected,
  openSelected: openSelected, askDelete: askDelete, removeSelected: removeSelected,
  makeDir: makeDir, openEntry: openEntry, goUp: goUp, loadDir: loadDir,
  previewSelected: previewSelected, closePreview: closePreview,
  statusLabel: statusLabel, seedTestEntries: seedTestEntries
};
globalThis.__r386AskDelete = askDelete;
globalThis.__r386Seed = seedTestEntries;

loadDir('/');
