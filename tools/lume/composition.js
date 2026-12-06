/* r346: App composition and registration integrity gate (pure tools/lume, zero firmware changes).
 *
 * Cross-checks all 6 repository registration points from a single read-only pass:
 *   1. examples/<name>/app.js              (on-disk example apps)
 *   2. tools/playground/build.mjs          (playground manifest `apps` array)
 *   3. website/playground/page.js          (7-tuple display metadata + round/square shape)
 *   4. website/examples.html               (generated gallery cards between markers)
 *   5. tests/design_token_audit.js &       (hardcoded round/square & total count guards)
 *      tests/ws_echo.js
 *   6. tests/lib/r166_guard.js &           (git-diff path allowlist + ALLOWED.length guard)
 *      tests/r166_guard.js
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

/* Documented intentionally non-playground example apps (docs/KNOWN-SIMPLIFICATIONS.md:2487-2488,
 * docs/roadmap.md:3332,3350-3355, docs/build.md:124). Any other examples/<name>/app.js missing
 * from tools/playground/build.mjs is reported as an orphan app problem. */
export const KNOWN_NON_PLAYGROUND_APPS = Object.freeze([
  'launcher',
  'net_check',
  'nettest_open',
  'typewriter_min',
]);

/* Historical retired paths still retained in tests/lib/r166_guard.js ALLOWED for union
 * compatibility (11 embedded lume-render files moved to the lume-render-ext submodule in r296
 * plus docs/r243-report.md archived to docs/archive/). Any other nonexistent ALLOWED entry
 * is reported as a problem. */
export const KNOWN_RETIRED_R166_PATHS = Object.freeze([
  'docs/r243-report.md',
  'firmware/components/lume-render/include/lume_render.h',
  'firmware/components/lume-render/include/lume_render_font.h',
  'firmware/components/lume-render/include/lume_render_layout.h',
  'firmware/components/lume-render/lume_render.c',
  'firmware/components/lume-render/lume_render_font.c',
  'firmware/components/lume-render/lume_render_fonts.c',
  'firmware/components/lume-render/lume_render_layout.c',
  'firmware/components/lume-render/lume_render_text.c',
  'firmware/components/lume-render/gen_fonts.py',
  'firmware/components/lume-render/lume_render_hit.c',
  'firmware/components/lume-render/include/lume_render_hit.h',
]);

const R166_BASE_A = '3514c76';
const R166_BASE_B = '94f5d4e';

/* ------------------------------------------------------------------ */
/* Parsers (pure, deterministic, no eval)                             */
/* ------------------------------------------------------------------ */

export function parseBuildApps(src) {
  const m = src.match(/const apps = \[([\s\S]*?)\];/);
  if (!m) return { apps: [], error: 'tools/playground/build.mjs: cannot locate "const apps = [...];"' };
  const apps = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  return { apps, error: null };
}

/* Structural string-tuple tokenizer matching tools/lume/examples.js (r208),
 * returning all parsed tuples (including duplicates) plus any parse errors so
 * checkComposition can report every issue in one pass. */
export function parsePageTuples(src) {
  const m = src.match(/const examples = \[([\s\S]*?)\n[ \t]*\];/) ||
    src.match(/const examples = \[([\s\S]*?)\];/);
  if (!m) {
    return {
      entries: [],
      error: 'website/playground/page.js: cannot locate "const examples = [...];"',
    };
  }
  const body = m[1];
  const entries = [];
  let i = 0;
  const n = body.length;

  const readSingleQuoted = () => {
    let out = '';
    i++; // skip opening quote
    for (;;) {
      if (i >= n) throw new Error('unterminated string in page.js examples array');
      const c = body[i];
      if (c === '\\') {
        const next = body[i + 1];
        if (next === undefined) throw new Error('bad escape at end of page.js examples array');
        out += next === 'n' ? '\n' : next === 't' ? '\t' : next;
        i += 2;
        continue;
      }
      if (c === "'") { i++; return out; }
      out += c;
      i++;
    }
  };

  try {
    for (;;) {
      while (i < n && /[\s,]/.test(body[i])) i++;
      if (i >= n) break;
      if (body[i] !== '[') {
        throw new Error('non-tuple token in page.js examples array near ' + JSON.stringify(body.slice(i, i + 20)));
      }
      i++;
      const fields = [];
      for (;;) {
        while (i < n && /\s/.test(body[i])) i++;
        if (i >= n) throw new Error('unterminated tuple in page.js examples array');
        if (body[i] === ']') { i++; break; }
        if (body[i] !== "'") {
          throw new Error('non-string field in page.js tuple');
        }
        fields.push(readSingleQuoted());
        while (i < n && /\s/.test(body[i])) i++;
        if (body[i] === ',') { i++; continue; }
        if (body[i] === ']') { i++; break; }
        throw new Error('malformed tuple separator in page.js examples array');
      }
      if (fields.length !== 7 || (fields[6] !== 'round' && fields[6] !== 'square')) {
        throw new Error('page.js entry is not a valid 7-string round/square tuple: ' + JSON.stringify(fields));
      }
      entries.push(fields);
    }
  } catch (err) {
    return { entries, error: `website/playground/page.js: ${err.message}` };
  }

  return { entries, error: null };
}

export function parseGalleryCards(html) {
  const startMarker = '<!-- examples-gallery:start -->';
  const endMarker = '<!-- examples-gallery:end -->';
  const start = html.indexOf(startMarker);
  const end = start >= 0 ? html.indexOf(endMarker, start) : -1;
  if (start < 0 || end < 0) {
    return { cards: [], error: 'website/examples.html: missing examples-gallery start/end markers' };
  }
  const region = html.slice(start + startMarker.length, end);
  const cards = [...region.matchAll(/<article\b[^>]*\bdata-app="([^"]+)"/g)].map(m => m[1]);
  return { cards, error: null };
}

export function parseDesignTokenCounts(src) {
  const cat = src.match(/catalog\.length\s*===\s*(\d+)\s*&&\s*roundCount\s*===\s*(\d+)\s*&&\s*squareCount\s*===\s*(\d+)/);
  const aud = src.match(/audited\s*===\s*(\d+)/);
  if (!cat) {
    return {
      total: null, round: null, square: null,
      audited: aud ? Number(aud[1]) : null,
      error: 'tests/design_token_audit.js: cannot parse catalog round/square count assertion',
    };
  }
  return {
    total: Number(cat[1]),
    round: Number(cat[2]),
    square: Number(cat[3]),
    audited: aud ? Number(aud[1]) : null,
    error: null,
  };
}

export function parseWsEchoCount(src) {
  const m = src.match(/assert\.equal\(\s*apps\.length\s*,\s*(\d+)/);
  if (!m) {
    return { count: null, error: 'tests/ws_echo.js: cannot parse apps.length assertion' };
  }
  return { count: Number(m[1]), error: null };
}

export function parseR166GuardLength(src) {
  const m = src.match(/assert\.equal\(\s*ALLOWED\.length\s*,\s*(\d+)\s*\)/);
  if (!m) {
    return { length: null, error: 'tests/r166_guard.js: cannot parse ALLOWED.length assertion' };
  }
  return { length: Number(m[1]), error: null };
}

/* ------------------------------------------------------------------ */
/* Default real-filesystem I/O                                        */
/* ------------------------------------------------------------------ */

function defaultListExamples(root) {
  const exDir = join(root, 'examples');
  return readdirSync(exDir, { withFileTypes: true })
    .filter(e => e.isDirectory() && existsSync(join(exDir, e.name, 'app.js')))
    .map(e => e.name)
    .sort();
}

function defaultLoadR166Module(root) {
  const req = createRequire(import.meta.url);
  const modPath = join(root, 'tests/lib/r166_guard.js');
  try { delete req.cache[req.resolve(modPath)]; } catch { /* ignore */ }
  return req(modPath);
}

function defaultLoadR166Changed(root) {
  try {
    const mod = defaultLoadR166Module(root);
    const a = mod.gitChanged(R166_BASE_A, ['firmware/', 'runtime/']);
    const b = mod.gitChanged(R166_BASE_B, ['firmware/', 'runtime/', 'tools/lume/']);
    return [...new Set([...a, ...b])].sort();
  } catch {
    return null;
  }
}

function findDuplicates(list) {
  const seen = new Set();
  const dups = [];
  for (const item of list) {
    if (seen.has(item)) {
      if (!dups.includes(item)) dups.push(item);
    } else {
      seen.add(item);
    }
  }
  return dups;
}

/* ------------------------------------------------------------------ */
/* Main checker                                                       */
/* ------------------------------------------------------------------ */

export function checkComposition(io = {}) {
  const root = io.root ?? ROOT;
  const readText = io.readFile ?? (rel => readFileSync(join(root, rel), 'utf8'));
  const exists = io.exists ?? (rel => existsSync(join(root, rel)));
  const listExamples = io.listExamples ?? (() => defaultListExamples(root));
  const loadR166Allowed = io.loadR166Allowed ?? (() => [...defaultLoadR166Module(root).ALLOWED]);
  const loadR166Changed = io.loadR166Changed ?? (() => defaultLoadR166Changed(root));
  const nonPlaygroundSet = new Set(io.nonPlaygroundApps ?? KNOWN_NON_PLAYGROUND_APPS);
  const retiredR166Set = new Set(io.retiredR166Paths ?? KNOWN_RETIRED_R166_PATHS);

  const problems = [];
  const perAppProblems = new Map();
  const addAppProblem = (name, msg) => {
    if (!perAppProblems.has(name)) perAppProblems.set(name, []);
    perAppProblems.get(name).push(msg);
    problems.push(msg);
  };

  /* Load all 6 registration sources */
  const diskApps = [...listExamples()].sort();
  const buildParsed = parseBuildApps(readText('tools/playground/build.mjs'));
  const pageParsed = parsePageTuples(readText('website/playground/page.js'));
  const galleryParsed = parseGalleryCards(readText('website/examples.html'));
  const tokensParsed = parseDesignTokenCounts(readText('tests/design_token_audit.js'));
  const wsEchoParsed = parseWsEchoCount(readText('tests/ws_echo.js'));
  const r166GuardParsed = parseR166GuardLength(readText('tests/r166_guard.js'));
  const r166Allowed = loadR166Allowed();
  const r166Changed = loadR166Changed();

  for (const err of [
    buildParsed.error,
    pageParsed.error,
    galleryParsed.error,
    tokensParsed.error,
    wsEchoParsed.error,
    r166GuardParsed.error,
  ]) {
    if (err) problems.push(err);
  }

  const buildApps = buildParsed.apps;
  const pageNames = pageParsed.entries.map(e => e[0]);
  const galleryApps = galleryParsed.cards;

  const diskSet = new Set(diskApps);
  const buildSet = new Set(buildApps);
  const pageSet = new Set(pageNames);
  const gallerySet = new Set(galleryApps);

  /* Check 7: duplicate names and case collisions */
  for (const dup of findDuplicates(buildApps)) {
    addAppProblem(dup, `duplicate app "${dup}" in tools/playground/build.mjs`);
  }
  for (const dup of findDuplicates(pageNames)) {
    addAppProblem(dup, `duplicate app "${dup}" in website/playground/page.js`);
  }
  for (const dup of findDuplicates(galleryApps)) {
    addAppProblem(dup, `duplicate gallery card "${dup}" in website/examples.html`);
  }
  const diskByLower = new Map();
  for (const d of diskApps) diskByLower.set(d.toLowerCase(), d);
  for (const p of pageSet) {
    const match = diskByLower.get(p.toLowerCase());
    if (match && match !== p) {
      addAppProblem(p, `name conflict between examples/${match} and website/playground/page.js "${p}"`);
    }
  }

  /* Check 1: orphan apps (examples/<name>/app.js exists, absent from build.mjs) */
  for (const name of diskApps) {
    if (nonPlaygroundSet.has(name)) {
      if (buildSet.has(name)) {
        addAppProblem(name, `non-playground allowlist entry "${name}" is registered in tools/playground/build.mjs`);
      }
      continue;
    }
    if (!buildSet.has(name) && !pageSet.has(name)) {
      const missing = ['tools/playground/build.mjs', 'website/playground/page.js'];
      if (!gallerySet.has(name)) missing.push('website/examples.html');
      addAppProblem(
        name,
        `orphan app "${name}": examples/${name}/app.js exists but missing from ${missing.join(', ')}`,
      );
    }
  }

  /* Check 2: ghost apps (registered in build.mjs or page.js, no examples/<name>/app.js) */
  const registeredUnion = [...new Set([...buildApps, ...pageNames])];
  for (const name of registeredUnion) {
    if (!diskSet.has(name)) {
      const sources = [];
      if (buildSet.has(name)) sources.push('tools/playground/build.mjs');
      if (pageSet.has(name)) sources.push('website/playground/page.js');
      if (gallerySet.has(name)) sources.push('website/examples.html');
      addAppProblem(
        name,
        `ghost app "${name}": registered in ${sources.join(', ')} but examples/${name}/app.js does not exist`,
      );
    }
  }

  /* Check 3: bidirectional diff between build.mjs and page.js */
  for (const name of buildSet) {
    if (!pageSet.has(name)) {
      addAppProblem(
        name,
        `registration drift "${name}": present in tools/playground/build.mjs but missing from website/playground/page.js`,
      );
    }
  }
  for (const name of pageSet) {
    if (!buildSet.has(name)) {
      addAppProblem(
        name,
        `registration drift "${name}": present in website/playground/page.js but missing from tools/playground/build.mjs`,
      );
    }
  }

  /* Check 4: round/square grouping computed live from page.js vs count guards */
  const shapeByApp = new Map();
  for (const entry of pageParsed.entries) {
    if (!shapeByApp.has(entry[0])) shapeByApp.set(entry[0], entry[6]);
  }
  let roundCount = 0;
  let squareCount = 0;
  for (const shape of shapeByApp.values()) {
    if (shape === 'round') roundCount++;
    else if (shape === 'square') squareCount++;
  }
  const liveTotal = roundCount + squareCount;

  let tokensOk = !tokensParsed.error;
  if (!tokensParsed.error) {
    if (
      tokensParsed.total !== liveTotal ||
      tokensParsed.round !== roundCount ||
      tokensParsed.square !== squareCount
    ) {
      tokensOk = false;
      problems.push(
        `tests/design_token_audit.js: round/square count mismatch ` +
        `(computed ${roundCount} round + ${squareCount} square = ${liveTotal} from page.js ` +
        `vs guard ${tokensParsed.round} round + ${tokensParsed.square} square = ${tokensParsed.total}; ` +
        `update guard to ${roundCount} round + ${squareCount} square)`,
      );
    }
    if (tokensParsed.audited !== null && tokensParsed.audited !== liveTotal) {
      tokensOk = false;
      problems.push(
        `tests/design_token_audit.js: audited count mismatch ` +
        `(computed ${liveTotal} = ${roundCount} round + ${squareCount} square from page.js ` +
        `vs guard audited === ${tokensParsed.audited}; update guard to ${liveTotal})`,
      );
    }
  }

  let wsEchoOk = !wsEchoParsed.error;
  if (!wsEchoParsed.error) {
    if (wsEchoParsed.count !== buildSet.size || wsEchoParsed.count !== liveTotal) {
      wsEchoOk = false;
      problems.push(
        `tests/ws_echo.js: manifest count mismatch ` +
        `(computed ${roundCount} round + ${squareCount} square = ${liveTotal} / build.mjs ${buildSet.size} ` +
        `vs guard ${wsEchoParsed.count}; update guard to ${buildSet.size})`,
      );
    }
  }

  /* Check 5: r166_guard allowlist integrity (duplicates, length pin, deleted paths, unallowlisted diffs) */
  let guardOk = !r166GuardParsed.error;
  const r166AllowedSet = new Set(r166Allowed);
  for (const dup of findDuplicates(r166Allowed)) {
    guardOk = false;
    problems.push(`tests/lib/r166_guard.js: duplicate ALLOWED entry "${dup}"`);
  }
  if (!r166GuardParsed.error && r166Allowed.length !== r166GuardParsed.length) {
    guardOk = false;
    problems.push(
      `tests/r166_guard.js: ALLOWED.length mismatch ` +
      `(actual ${r166Allowed.length} vs guard ${r166GuardParsed.length}; update guard to ${r166Allowed.length})`,
    );
  }
  for (const p of r166AllowedSet) {
    if (!retiredR166Set.has(p) && !exists(p)) {
      guardOk = false;
      problems.push(`tests/lib/r166_guard.js: ALLOWED entry "${p}" does not exist on disk`);
    }
  }
  if (Array.isArray(r166Changed)) {
    for (const p of r166Changed) {
      if (!r166AllowedSet.has(p)) {
        guardOk = false;
        problems.push(`tests/lib/r166_guard.js: changed path "${p}" is not registered in ALLOWED`);
      }
    }
  }

  /* Check 6: gallery cards in website/examples.html match playground set (gen_examples_gallery.py source) */
  if (!galleryParsed.error) {
    for (const name of buildSet) {
      if (!gallerySet.has(name)) {
        addAppProblem(
          name,
          `gallery card missing "${name}": registered in tools/playground/build.mjs but missing from website/examples.html`,
        );
      }
    }
    for (const name of gallerySet) {
      if (!buildSet.has(name)) {
        addAppProblem(
          name,
          `gallery card extra "${name}": present in website/examples.html but not in tools/playground/build.mjs`,
        );
      }
    }
  }

  /* Assemble per-app status records */
  const allAppNames = [...new Set([...diskApps, ...buildApps, ...pageNames, ...galleryApps])].sort();
  const apps = allAppNames.map(name => ({
    name,
    registered: {
      build: buildSet.has(name),
      page: pageSet.has(name),
      gallery: gallerySet.has(name),
      tokens: pageSet.has(name) && tokensOk,
      wsEcho: buildSet.has(name) && wsEchoOk,
      guard: guardOk,
    },
    ...(nonPlaygroundSet.has(name) && !buildSet.has(name) ? { nonPlayground: true } : {}),
    problems: perAppProblems.get(name) ?? [],
  }));

  const stats = {
    examples: diskApps.length,
    playground: buildSet.size,
    nonPlayground: diskApps.filter(n => !buildSet.has(n) && nonPlaygroundSet.has(n)).length,
    round: roundCount,
    square: squareCount,
    gallery: gallerySet.size,
    r166Allowed: r166Allowed.length,
  };

  return {
    ok: problems.length === 0,
    apps,
    problems,
    stats,
  };
}

export function renderComposition(result, { json = false } = {}) {
  if (json) return JSON.stringify(result, null, 2) + '\n';
  const lines = [];
  for (const p of result.problems) lines.push(p);
  lines.push(`composition: ${result.problems.length} problem(s) across ${result.stats.playground} apps`);
  return lines.join('\n') + '\n';
}
