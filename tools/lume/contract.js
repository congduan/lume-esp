/* r347: Bidirectional JS implementation <-> runtime/types/lume.d.ts contract gate
 * (pure tools/lume, zero firmware changes, zero new npm dependencies).
 *
 * Single read-only pass over:
 *   1. runtime/types/lume.d.ts                          (parsed with gen_api_docs.py-aligned state machine)
 *   2. firmware/components/lume-engine/prelude/prelude.js (Group A JS namespaces, loaded in isolated node:vm)
 *   3. runtime/shell.js                                 (lume.ui.shell.* & lume.storage.prefs.*, loaded in node:vm)
 *
 * Checks:
 *   - MISSING_DECLARATION    (problem): JS runtime exports a member missing from lume.d.ts
 *   - MISSING_IMPL           (problem): lume.d.ts declares a Group A value member missing from JS runtime
 *   - DUPLICATE_MEMBER       (problem): duplicate function/const name within the same d.ts namespace
 *   - UNREFERENCED_INTERFACE (warning): lume.ui.shell interface XxxProps never referenced in any function signature
 *   - DTS_SELF_INCONSISTENT  (problem): typeof lume.X.Y references a nonexistent namespace/member in lume.d.ts
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

/* Group B: namespaces registered on the C side via register_bindings() in
 * firmware/components/lume-engine/lume_engine.c:3585-3945 (and component
 * registrars lume_math/fft/dsp/imgscale/crypto/base64/compress/image_decode).
 * This gate does NOT statically parse C for reverse JS<->dts implementation
 * checks; instead these namespaces are explicitly listed here and still
 * undergo d.ts self-consistency checks (DUPLICATE_MEMBER, DTS_SELF_INCONSISTENT).
 * Note: JS-added members on hybrid namespaces (e.g. lume.apps.entries,
 * lume.audio.recordStream/stopStream) are still checked forward (JS -> d.ts). */
export const KNOWN_C_BACKED_NAMESPACES = Object.freeze([
  'lume.image',
  'lume.render',
  'lume.gpio',
  'lume.adc',
  'lume.pmic',
  'lume.imu',
  'lume.storage.kv',
  'lume.storage.Fs',
  'lume.storage.Sd',
  'lume.apps',
  'lume.net',
  'lume.net.http',
  'lume.ota',
  'lume.ble',
  'lume.audio',
  'lume.audio.mp3',
  'lume.math',
  'lume.fft',
  'lume.dsp',
  'lume.imgscale',
  'lume.crypto',
  'lume.base64',
  'lume.compress',
  'lume.raycast',
  'lume.perf',
]);

/* Explicit allowlist of d.ts-only declarations outside Group B that do not
 * exist as runtime properties on the JS `lume` object:
 *   - lume.start: legacy M1 declaration (lume.d.ts:2393); apps run top-level
 *     View() and engine dispatches __lume_start().
 *   - lume.system.warn: declared at lume.d.ts:1182; C binds lume.warn
 *     (lume_engine.c:3686) while prelude.js:570-584 mirrors only lume.log.
 *   - lume.ui.{Arc,View,List,Text,Button,Image,Canvas}: declared inside
 *     `declare namespace lume.ui` (lume.d.ts:196-203) alongside top-level
 *     globals (lume.d.ts:916-960); prelude.js defines them as top-level globals,
 *     not properties on `lume.ui` (which shell.js creates for `lume.ui.shell`). */
export const KNOWN_DTS_ONLY = Object.freeze([
  'lume.start',
  'lume.system.warn',
  'lume.ui.Arc',
  'lume.ui.View',
  'lume.ui.List',
  'lume.ui.Text',
  'lume.ui.Button',
  'lume.ui.Image',
  'lume.ui.Canvas',
]);

/* Low-level C bridge primitives injected onto `lume` before prelude/shell eval
 * so prelude.js and runtime/shell.js load cleanly without side effects. These
 * keys are internal engine glue and are excluded from public JS member walking. */
const INTERNAL_LUME_STUB_KEYS = new Set([
  'createNode', 'setAttr', 'removeChild', 'setPressEvent', 'setGestureEvent',
  'canvasDraw', 'canvasBatch', 'canvasPathDefine', 'canvasPathDraw',
  'canvasSpriteDefine', 'canvasSpriteDraw', 'canvasInvalidate',
  'nativeAnimate', 'nativeAnimateCancel',
  '_nowMs', '_systemTime', '_systemBoard', '_systemSetTimeNtp', '_systemReboot',
  'log', 'warn',
]);

/* ------------------------------------------------------------------ */
/* Pure comment stripper and .d.ts parser (aligned with gen_api_docs) */
/* ------------------------------------------------------------------ */

/* Strip /* ... *\/ and // ... comments while preserving line count and string
 * literals (so URLs like 'https://...' or JSDoc code examples never confuse
 * type-query or interface-reference scans). */
export function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = src[i];
        out += c;
        if (c === '\\' && i + 1 < n) {
          out += src[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n) {
        if (src[i] === '*' && src[i + 1] === '/') {
          i += 2;
          break;
        }
        if (src[i] === '\n') out += '\n';
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function countChar(str, ch) {
  let c = 0;
  for (let i = 0; i < str.length; i++) if (str[i] === ch) c++;
  return c;
}

function finishSig(lines) {
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

/* Exact JS equivalent of scripts/gen_api_docs.py:48-53 complete(text). */
function isCompleteSig(text) {
  const delta =
    countChar(text, '{') - countChar(text, '}') +
    countChar(text, '(') - countChar(text, ')');
  return delta === 0 && text.trimEnd().endsWith(';');
}

function addNamespacePrefixes(ns, prefixSet) {
  const parts = ns.split('.');
  for (let i = 1; i <= parts.length; i++) {
    prefixSet.add(parts.slice(0, i).join('.'));
  }
}

/* Equivalent JS rewrite of scripts/gen_api_docs.py:34-97 collect(source),
 * extended to also capture const declarations, typeof re-export aliases,
 * interfaces (for UNREFERENCED_INTERFACE), and typeof lume.* queries (for
 * DTS_SELF_INCONSISTENT) using the exact same brace-depth state machine. */
export function parseDts(source) {
  const cleanSource = stripComments(source);
  const rawLines = source.split(/\r?\n/);
  const cleanLines = cleanSource.split(/\r?\n/);

  const namespaces = new Set();
  const namespacePrefixes = new Set();
  const functions = [];
  const consts = [];
  const interfaces = [];
  const globals = [];
  const typeofRefs = [];

  let namespace = null; // current `declare namespace lume...`
  let nested = [];      // [{ name, depth }] matching gen_api_docs.py:41
  let depth = 0;        // brace depth relative to declare namespace opener
  let pending = null;   // { qual, ns, name, line, isGlobal, lines }
  let ifaceOpen = null; // { index, depth } for the interface currently being read

  for (let idx = 0; idx < cleanLines.length; idx++) {
    const lineNo = idx + 1;
    const line = cleanLines[idx];

    /* Collect typeof lume.X.Y type queries from comment-stripped code. */
    for (const m of line.matchAll(/\btypeof\s+(lume(?:\.[A-Za-z_$][\w$]*)*)\b/g)) {
      typeofRefs.push({ target: m[1], line: lineNo });
    }

    if (pending !== null) {
      pending.lines.push(line.trim());
      const text = pending.lines.join(' ');
      if (isCompleteSig(text)) {
        const sig = finishSig(pending.lines);
        if (pending.isGlobal) {
          globals.push({ name: pending.name, sig, line: pending.line });
        } else {
          functions.push({
            ns: pending.ns,
            name: pending.name,
            qual: pending.qual,
            sig,
            line: pending.line,
          });
        }
        pending = null;
      }
      if (namespace !== null) {
        depth += countChar(line, '{') - countChar(line, '}');
        nested = nested.filter(n => depth > n.depth);
        if (depth <= 0) {
          namespace = null;
          nested = [];
          depth = 0;
        }
      }
      continue;
    }

    if (namespace === null) {
      const gm = line.match(/^\s*declare function (\w+)(?:<[^>]*>)?\s*\(/);
      if (gm) {
        if (line.includes(';')) {
          globals.push({ name: gm[1], sig: finishSig([line]), line: lineNo });
        } else {
          pending = {
            qual: gm[1], ns: null, name: gm[1], line: lineNo,
            isGlobal: true, lines: [line.trim()],
          };
        }
        continue;
      }
      const dm = line.match(/^\s*declare namespace (lume(?:\.\w+)*)\s*\{/);
      if (dm) {
        namespace = dm[1];
        depth = 1;
        nested = [];
        namespaces.add(namespace);
        addNamespacePrefixes(namespace, namespacePrefixes);
      }
      continue;
    }

    const expectedDepth = 1 + nested.length;
    const currentNs = [namespace, ...nested.map(n => n.name)].join('.');

    const nm = line.match(/^\s*namespace (\w+)\s*\{/);
    if (nm && depth === expectedDepth) {
      nested.push({ name: nm[1], depth });
      const nestedNs = [namespace, ...nested.map(n => n.name)].join('.');
      namespaces.add(nestedNs);
      addNamespacePrefixes(nestedNs, namespacePrefixes);
    }

    if (ifaceOpen !== null && depth >= ifaceOpen.depth) {
      /* r382: member line inside the current interface block (depth is deeper
       * than the namespace, so this must run outside the expectedDepth guard). */
      const pm = line.match(/^\s{2,}([A-Za-z_$][\w$]*)(\?)?\s*:\s*(.*)$/);
      if (pm && !/^(readonly|\[|[A-Za-z_$][\w$]*\s*\()/.test(line.trim())) {
        interfaces[ifaceOpen.index].props.push({
          name: pm[1],
          optional: pm[2] === '?',
          line: lineNo,
          isMethod: false,
        });
      }
    }

    if (depth === expectedDepth) {
      const fm = line.match(/^\s*function (\w+)(?:<[^>]*>)?\s*\(/);
      if (fm) {
        const name = fm[1];
        const qual = `${currentNs}.${name}`;
        if (isCompleteSig(line)) {
          functions.push({
            ns: currentNs,
            name,
            qual,
            sig: finishSig([line.trim()]),
            line: lineNo,
          });
        } else {
          pending = {
            qual, ns: currentNs, name, line: lineNo,
            isGlobal: false, lines: [line.trim()],
          };
        }
      } else {
        const cm = line.match(/^\s*const (\w+)\s*:\s*(.*)$/);
        if (cm) {
          const name = cm[1];
          const qual = `${currentNs}.${name}`;
          const typeExpr = cm[2].trim();
          const aliasMatch = typeExpr.match(/^typeof\s+(lume(?:\.[A-Za-z_$][\w$]*)*)(?:\s*\|\s*undefined)?\s*;?$/);
          consts.push({
            ns: currentNs,
            name,
            qual,
            typeExpr,
            isTypeofAlias: Boolean(aliasMatch),
            typeofTarget: aliasMatch ? aliasMatch[1] : null,
            line: lineNo,
          });
        } else {
          const im = line.match(/^\s*interface (\w+)\b/);
          if (im) {
            interfaces.push({
              ns: currentNs,
              name: im[1],
              line: lineNo,
              isProps: im[1].endsWith('Props'),
              props: [],
            });
            /* Track the newest interface block: record (index, depth) so member
             * lines can be attributed without disturbing the `nested` stack. */
            ifaceOpen = { index: interfaces.length - 1, depth: depth + 1 };
          }
        }
      }
    }

    depth += countChar(line, '{') - countChar(line, '}');
    nested = nested.filter(n => depth > n.depth);
    if (ifaceOpen !== null && depth < ifaceOpen.depth) ifaceOpen = null;
    if (depth <= 0) {
      namespace = null;
      nested = [];
      depth = 0;
    }
  }

  return {
    namespaces,
    namespacePrefixes,
    functions,
    consts,
    interfaces,
    globals,
    typeofRefs,
    lineCount: rawLines.length,
  };
}

/* ------------------------------------------------------------------ */
/* Isolated node:vm loader for Group A JS sources                     */
/* ------------------------------------------------------------------ */

function containsFunction(obj, seen = new Set()) {
  if (!obj || typeof obj !== 'object' || seen.has(obj)) return false;
  seen.add(obj);
  for (const key of Object.keys(obj)) {
    if (key.startsWith('_')) continue;
    let val;
    try { val = obj[key]; } catch { continue; }
    if (typeof val === 'function') return true;
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      if (containsFunction(val, seen)) return true;
    }
  }
  return false;
}

function createMinimalLumeStub() {
  return {
    createNode: () => 1,
    setAttr: () => {},
    removeChild: () => {},
    setPressEvent: () => {},
    setGestureEvent: () => {},
    canvasDraw: () => {},
    canvasBatch: () => {},
    canvasPathDefine: () => {},
    canvasPathDraw: () => {},
    canvasSpriteDefine: () => {},
    canvasSpriteDraw: () => {},
    canvasInvalidate: () => {},
    nativeAnimate: () => 1,
    nativeAnimateCancel: () => {},
    _nowMs: () => 0,
    _systemTime: () => 0,
    _systemBoard: () => 'contract-stub',
    _systemSetTimeNtp: () => -3,
    _systemReboot: () => {},
    log: () => {},
    warn: () => {},
    /* Internal _-prefixed C hooks that prelude.js wraps into public JS APIs. */
    power: { _sleepNow: () => 0, _wake: () => 0 },
    net: {
      ws: { _connect: () => -3, _send: () => -1, _close: () => -1 },
      web: { _start: () => 0, _stop: () => 0, _url: () => null },
    },
    audio: { _recordStream: () => -3, _stopStream: () => -3 },
  };
}

export function extractJsMembers({ preludeSrc = null, shellSrc = null, wristSrc = null, dtsNamespaces = new Set() } = {}) {
  const lume = createMinimalLumeStub();
  const noop = () => {};
  const ctx = vm.createContext({
    lume,
    console: { log: noop, warn: noop, error: noop },
    setTimeout: () => 0,
    clearTimeout: noop,
    ArrayBuffer,
    DataView,
    Uint8Array,
    Uint16Array,
    Float32Array,
    Float64Array,
    Uint32Array,
    __lumeScreen: { w: 480, h: 480 },
  });

  try {
    if (typeof preludeSrc === 'string' && preludeSrc.length > 0) {
      vm.runInContext(preludeSrc, ctx, { filename: 'prelude.js' });
    }
    if (typeof shellSrc === 'string' && shellSrc.length > 0) {
      vm.runInContext(shellSrc, ctx, { filename: 'shell.js' });
    }
    /* r392: the optional wrist library is another IIFE module in the same
     * loading model as shell.js; contract-check its lume.ui.wrist members. */
    if (typeof wristSrc === 'string' && wristSrc.length > 0) {
      vm.runInContext(wristSrc, ctx, { filename: 'wrist.js' });
    }
  } catch (err) {
    return {
      members: new Map(),
      namespaces: new Set(),
      error: `JS load error: ${err.message}`,
    };
  }

  const members = new Map();
  const namespaces = new Set();

  function walkObject(obj, nsPath, isRoot = false) {
    const keys = Object.keys(obj);
    let recordedAny = false;

    for (const key of keys) {
      if (key.startsWith('_')) continue;
      if (isRoot && INTERNAL_LUME_STUB_KEYS.has(key)) continue;

      const fullPath = `${nsPath}.${key}`;
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      let val;
      if (desc && typeof desc.get === 'function') {
        try { val = obj[key]; } catch { val = undefined; }
      } else {
        val = obj[key];
      }

      if (typeof val === 'function') {
        members.set(fullPath, { ns: nsPath, name: key, qual: fullPath, kind: 'function' });
        recordedAny = true;
        /* Check static properties attached to functions (e.g. SwipeRow.closeAll). */
        const staticKeys = Object.keys(val).filter(sk => !sk.startsWith('_'));
        if (staticKeys.length > 0) {
          namespaces.add(fullPath);
          walkObject(val, fullPath, false);
        }
      } else if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
        const publicKeys = Object.keys(val).filter(k => !k.startsWith('_'));
        if (publicKeys.length === 0) continue;
        const isContainer = isRoot || dtsNamespaces.has(fullPath) || containsFunction(val);
        if (isContainer) {
          const childHasMembers = walkObject(val, fullPath, false);
          if (childHasMembers) {
            namespaces.add(fullPath);
            recordedAny = true;
          }
        } else {
          /* Plain config/constant object (e.g. lume.gesture.tuning). */
          members.set(fullPath, { ns: nsPath, name: key, qual: fullPath, kind: 'const' });
          recordedAny = true;
        }
      } else if (val !== undefined || (desc && typeof desc.get === 'function')) {
        members.set(fullPath, { ns: nsPath, name: key, qual: fullPath, kind: 'const' });
        recordedAny = true;
      }
    }

    return recordedAny;
  }

  walkObject(ctx.lume, 'lume', true);
  return { members, namespaces, error: null };
}

/* ------------------------------------------------------------------ */
/* r382: props-level drift extraction for lume.ui.shell components    */
/* ------------------------------------------------------------------ */

/**
 * Locate the brace-balanced body of `function <name>(<arg>) { ... }` in a JS
 * source string and return every property read of the argument (direct
 * `arg.foo` plus transitive aliases such as `var p = props;` or
 * `var p = isObj ? props : null;`).
 *
 * Pure textual analysis -- no evaluation -- so it works on any shell.js
 * snapshot without trusting the vm stub.
 */
export function extractFunctionPropReads(source, fnName) {
  const head = new RegExp(`function\\s+${fnName}\\s*\\(\\s*([A-Za-z_$][\\w$]*)\\s*\\)\\s*\\{`);
  const m = head.exec(source);
  if (!m) return null;
  const arg = m[1];
  let i = m.index + m[0].length;
  let depth = 1;
  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    i += 1;
  }
  const body = source.slice(m.index + m[0].length, Math.max(i - 1, 0));

  /* Collect aliases: `var x = arg;` / `var x = arg ? ... : ...` / `x = arg` */
  const aliases = new Set([arg]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const al of Array.from(aliases)) {
      const reAssign = new RegExp(
        `(?:var|let|const)?\\s*([A-Za-z_$][\\w$]*)\\s*=\\s*[^;\\n]*\\b${al}\\b(?!\\s*[.\\[])`,
        'g',
      );
      for (const am of body.matchAll(reAssign)) {
        const alias = am[1];
        if (alias !== al && !aliases.has(alias)) {
          aliases.add(alias);
          grew = true;
        }
      }
    }
  }

  const reads = new Set();
  let forwardsAll = /\b(?:Object\.assign\s*\(\s*[^,)]*,\s*(?:props|p)\b|\.\.\.\s*(?:props|p)\b)/.test(body);
  for (const al of aliases) {
    const reRead = new RegExp(`\\b${al}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, 'g');
    for (const rm of body.matchAll(reRead)) reads.add(rm[1]);
    /* Bracket string access: arg['foo'] */
    const reIndex = new RegExp(`\\b${al}\\s*\\[\\s*['"]([A-Za-z_$][\\w$]*)['"]\\s*\\]`, 'g');
    for (const rm of body.matchAll(reIndex)) reads.add(rm[1]);
    /* Whole-object forwarding into a helper: `helper(al)` / `helper(x, al)` --
     * the helper reads the remaining props, so property-level analysis cannot
     * decide drift for this component. */
    const reForward = new RegExp(`[A-Za-z_$][\\w$.]*\\s*\\([^()\\n]*\\b${al}\\s*[,)]`, 'g');
    if (reForward.test(body)) forwardsAll = true;
  }

  return { arg, aliases: Array.from(aliases), reads: Array.from(reads).sort(), forwardsAll, bodyStart: m.index };
}


export function checkContract(input = ROOT) {
  const opts = typeof input === 'string' ? { root: input } : (input || {});
  const root = opts.root ?? ROOT;

  const cBackedSet = new Set(opts.cBackedNamespaces ?? KNOWN_C_BACKED_NAMESPACES);
  const dtsOnlySet = new Set(opts.dtsOnlyMembers ?? KNOWN_DTS_ONLY);

  const problems = [];
  const warnings = [];

  const dtsPath = join(root, 'runtime/types/lume.d.ts');
  const preludePath = join(root, 'firmware/components/lume-engine/prelude/prelude.js');
  const shellPath = join(root, 'runtime/shell.js');
  const wristPath = join(root, 'runtime/wrist.js');

  let dtsText = opts.dtsText;
  if (dtsText === undefined) {
    if (!existsSync(dtsPath)) {
      problems.push({
        code: 'PARSE_ERROR',
        path: 'runtime/types/lume.d.ts',
        detail: `file not found at ${dtsPath}`,
      });
      return {
        ok: false,
        problems,
        warnings,
        summary: {
          namespaces: 0,
          jsNamespaces: 0,
          cBackedNamespaces: 0,
          jsMembers: 0,
          dtsMembers: 0,
          dtsFunctions: 0,
          dtsConsts: 0,
          dtsOnlySkipped: 0,
          propsDrift: [],
          problems: problems.length,
          warnings: warnings.length,
        },
      };
    }
    dtsText = readFileSync(dtsPath, 'utf8');
  }

  let preludeSrc = opts.preludeSrc;
  if (preludeSrc === undefined && existsSync(preludePath)) {
    preludeSrc = readFileSync(preludePath, 'utf8');
  }

  let shellSrc = opts.shellSrc;
  if (shellSrc === undefined && existsSync(shellPath)) {
    shellSrc = readFileSync(shellPath, 'utf8');
  }

  let wristSrc = opts.wristSrc;
  if (wristSrc === undefined && existsSync(wristPath)) {
    wristSrc = readFileSync(wristPath, 'utf8');
  }

  const dts = parseDts(dtsText);
  const js = extractJsMembers({
    preludeSrc: preludeSrc ?? null,
    shellSrc: shellSrc ?? null,
    wristSrc: wristSrc ?? null,
    dtsNamespaces: dts.namespaces,
  });

  if (js.error) {
    problems.push({
      code: 'PARSE_ERROR',
      path: 'runtime/shell.js',
      detail: js.error,
    });
  }

  /* Build declared value-member lookup and run Check 3 (DUPLICATE_MEMBER). */
  const dtsValueMembers = new Map(); // qual -> { ns, name, qual, kind, isTypeofAlias, line }
  const seenInNs = new Map();        // qual -> { kind, line }

  for (const fn of dts.functions) {
    const prev = seenInNs.get(fn.qual);
    if (prev) {
      problems.push({
        code: 'DUPLICATE_MEMBER',
        path: fn.qual,
        detail: `duplicate declaration in ${fn.ns} (lines ${prev.line} and ${fn.line})`,
      });
    } else {
      seenInNs.set(fn.qual, { kind: 'function', line: fn.line });
      dtsValueMembers.set(fn.qual, {
        ns: fn.ns,
        name: fn.name,
        qual: fn.qual,
        kind: 'function',
        isTypeofAlias: false,
        line: fn.line,
      });
    }
  }

  for (const c of dts.consts) {
    const prev = seenInNs.get(c.qual);
    if (prev) {
      problems.push({
        code: 'DUPLICATE_MEMBER',
        path: c.qual,
        detail: `duplicate declaration in ${c.ns} (lines ${prev.line} and ${c.line})`,
      });
    } else {
      seenInNs.set(c.qual, { kind: 'const', line: c.line });
      dtsValueMembers.set(c.qual, {
        ns: c.ns,
        name: c.name,
        qual: c.qual,
        kind: 'const',
        isTypeofAlias: c.isTypeofAlias,
        line: c.line,
      });
    }
  }

  /* Check 1: MISSING_DECLARATION (JS runtime has member, d.ts does not). */
  for (const [qual, entry] of js.members) {
    if (!dtsValueMembers.has(qual)) {
      problems.push({
        code: 'MISSING_DECLARATION',
        path: qual,
        detail: `present in JS runtime (${entry.kind}) but missing from runtime/types/lume.d.ts`,
      });
    }
  }

  /* Check 2: MISSING_IMPL (d.ts declares Group A value member, JS runtime does not). */
  let dtsOnlySkipped = 0;
  for (const [qual, entry] of dtsValueMembers) {
    if (entry.isTypeofAlias) continue; // `const x: typeof lume.y` re-export alias
    if (cBackedSet.has(entry.ns)) continue; // Group B: C-side register_bindings()
    if (dtsOnlySet.has(qual)) {
      dtsOnlySkipped++;
      continue;
    }
    if (!js.members.has(qual)) {
      problems.push({
        code: 'MISSING_IMPL',
        path: qual,
        detail: `declared in runtime/types/lume.d.ts:${entry.line} (${entry.kind}) but missing from JS runtime`,
      });
    }
  }

  /* Check 4: UNREFERENCED_INTERFACE (warn-only) for `interface XxxProps` in lume.ui.shell. */
  const shellSigs = dts.functions
    .filter(fn => fn.ns === 'lume.ui.shell' || fn.ns.startsWith('lume.ui.shell.'))
    .map(fn => fn.sig)
    .join('\n');

  for (const iface of dts.interfaces) {
    if (iface.ns !== 'lume.ui.shell' || !iface.isProps) continue;
    const re = new RegExp(`\\b${iface.name}\\b`);
    if (!re.test(shellSigs)) {
      warnings.push({
        code: 'UNREFERENCED_INTERFACE',
        path: `lume.ui.shell.${iface.name}`,
        detail: `interface ${iface.name} (lume.d.ts:${iface.line}) is not referenced by any function signature in lume.ui.shell`,
      });
    }
  }

  /* Check 5: DTS_SELF_INCONSISTENT (`typeof lume.X.Y` references nonexistent symbol). */
  for (const ref of dts.typeofRefs) {
    const target = ref.target;
    const exists =
      dts.namespaces.has(target) ||
      dts.namespacePrefixes.has(target) ||
      dtsValueMembers.has(target);
    if (!exists) {
      problems.push({
        code: 'DTS_SELF_INCONSISTENT',
        path: target,
        detail: `typeof ${target} (lume.d.ts:${ref.line}) references a nonexistent namespace or member`,
      });
    }
  }

  /* Check 6 (r382): PROPS_DRIFT -- `interface XxxProps` members vs the
   * properties actually read by `function Xxx(props)` in runtime/shell.js.
   * Only lume.ui.shell components that are declared as plain functions are
   * considered; factory helpers, aliases and C-backed namespaces are skipped.
   * MISSING_IMPL for a props member means the d.ts promises an option the
   * implementation never looks at -- a silent typings/behaviour divergence. */
  const propsDrift = [];
  if (typeof shellSrc === 'string' && shellSrc.length > 0) {
    for (const iface of dts.interfaces) {
      if (iface.ns !== 'lume.ui.shell' || !iface.isProps) continue;
      const compName = iface.name.replace(/Props$/, '');
      if (!compName) continue;
      /* Only check components that exist as `function Comp(arg) {...}`. */
      const fnName = new RegExp(`function\\s+${compName}\\s*\\(`);
      if (!fnName.test(shellSrc)) continue;
      const info = extractFunctionPropReads(shellSrc, compName);
      if (!info || info.reads.length === 0) continue;
      const readSet = new Set(info.reads);
      const declared = iface.props || [];
      const notRead = declared.filter(p => !p.isMethod && !readSet.has(p.name));

      /* Skip components that spread/forward the whole props object to helpers. */
      const forwardsAll = info.forwardsAll === true;

      propsDrift.push({
        component: compName,
        interface: iface.name,
        declared: declared.map(p => p.name),
        read: info.reads,
        notRead: notRead.map(p => ({ name: p.name, line: p.line, optional: p.optional })),
        forwardsAll,
      });

      if (!forwardsAll) {
        for (const p of notRead) {
          warnings.push({
            code: 'PROPS_DRIFT',
            path: `lume.ui.shell.${compName}(props.${p.name})`,
            detail: `${iface.name}.${p.name} (lume.d.ts:${p.line}` +
              `${p.optional ? ', optional' : ''}) is never read by function ${compName} in runtime/shell.js`,
          });
        }
      }
    }
  }

  const cBackedInDts = [...dts.namespaces].filter(n => cBackedSet.has(n)).length;

  return {
    ok: problems.length === 0,
    problems,
    warnings,
    summary: {
      namespaces: dts.namespaces.size,
      jsNamespaces: js.namespaces.size,
      cBackedNamespaces: cBackedInDts,
      jsMembers: js.members.size,
      dtsMembers: dtsValueMembers.size,
      dtsFunctions: dts.functions.length,
      dtsConsts: dts.consts.length,
      dtsOnlySkipped,
      propsDrift,
      problems: problems.length,
      warnings: warnings.length,
    },
  };
}

export function filterAppContractProblems(problems, sources) {
  const code = (sources || []).map(s => stripComments(s.text || '')).join('\n');
  const referencedPaths = new Set();
  for (const m of code.matchAll(/\blume(?:\.[A-Za-z_$][\w$]*)+\b/g)) {
    const parts = m[0].split('.');
    for (let i = 2; i <= parts.length; i++) {
      referencedPaths.add(parts.slice(0, i).join('.'));
    }
  }
  const importsShell = /import\s+['"][^'"]*shell\.js['"]/.test(code);

  const ownProblems = [];
  const otherProblems = [];
  for (const p of problems || []) {
    const target = p.path || '';
    let matches = false;
    if (target) {
      if (referencedPaths.has(target)) {
        matches = true;
      } else {
        for (const ref of referencedPaths) {
          if (ref.startsWith(target + '.')) { matches = true; break; }
        }
      }
      if (!matches) {
        const dot = target.lastIndexOf('.');
        if (dot > 0) {
          const parentNs = target.slice(0, dot);
          const member = target.slice(dot + 1);
          const parentUsed =
            referencedPaths.has(parentNs) ||
            (importsShell && (parentNs === 'lume.ui.shell' || parentNs.startsWith('lume.ui.shell.')));
          if (parentUsed && new RegExp(`\\b${member}\\b`).test(code)) {
            matches = true;
          }
        }
      }
    }
    if (matches) ownProblems.push(p);
    else otherProblems.push(p);
  }
  return { ownProblems, otherProblems };
}

export function renderContract(result, { json = false } = {}) {
  if (json) return JSON.stringify(result, null, 2) + '\n';
  const lines = [];
  for (const p of result.problems) {
    lines.push(`${p.code} ${p.path}: ${p.detail}`);
  }
  for (const w of result.warnings) {
    lines.push(`WARN ${w.code} ${w.path}: ${w.detail}`);
  }
  const s = result.summary;
  lines.push(
    `contract: ${result.problems.length} problem(s) across ${s.namespaces} namespaces ` +
    `(${s.jsMembers} JS, ${s.dtsMembers} d.ts, ${result.warnings.length} warning(s))`,
  );
  if (Array.isArray(s.propsDrift) && s.propsDrift.length > 0) {
    const analysed = s.propsDrift.length;
    const forwarded = s.propsDrift.filter(c => c.forwardsAll).length;
    const drifted = s.propsDrift.filter(c => !c.forwardsAll && c.notRead.length).length;
    lines.push(
      `props-drift (r382): ${analysed} shell component(s) checked ` +
      `(${forwarded} forward whole props to helpers and are skipped), ${drifted} with declared-unread props`,
    );
  }
  return lines.join('\n') + '\n';
}
