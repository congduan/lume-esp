/* r380: Playground bundle freshness guard (read-only unless --fix is passed).
 *
 * Verifies every manifest app in tools/playground/build.mjs against its
 * committed website/playground/apps/<name>.js artifact (and optional
 * website/playground/sources/<name>.js copy when the sources directory exists)
 * via deterministic in-memory esbuild output comparison (write: false).
 *
 * Why content comparison instead of mtime-only skipping:
 *   1. `touch`, `git checkout`, `git rebase`, and `git stash pop` refresh
 *      source mtimes without changing contents (mtime-only -> false positive).
 *   2. Fresh checkouts such as CI `actions/checkout` write paths in lexical
 *      order (`examples/` before `website/`), making bundle mtimes >= source
 *      mtimes even for stale artifacts (mtime skip -> false negative).
 *   3. Shared imports (e.g. `runtime/shell.js`, `examples/games/shared.js`)
 *      can change bundled output without touching `examples/<app>/app.js`.
 *
 * Usage:
 *   node tools/playground/stale-check.mjs          # text output, exit 1 on drift
 *   node tools/playground/stale-check.mjs --json   # JSON output, exit 1 on drift
 *   node tools/playground/stale-check.mjs --fix    # rebuild via build.mjs, then re-check
 *   node tools/playground/stale-check.mjs --root <dir>
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { manifestApps } from './build.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(REPO_ROOT, 'tools/lume/package.json'));
const { build } = require('esbuild');

async function discoverExampleApps(examplesDir) {
  if (!existsSync(examplesDir)) return [];
  const entries = await readdir(examplesDir, { withFileTypes: true });
  const names = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('_')) continue;
    if (existsSync(join(examplesDir, entry.name, 'app.js'))) {
      names.push(entry.name);
    }
  }
  names.sort();
  return names;
}

async function resolveManifest(root, explicitApps) {
  if (Array.isArray(explicitApps)) return [...explicitApps];
  if (root === REPO_ROOT) return manifestApps();
  const buildScript = join(root, 'tools/playground/build.mjs');
  if (existsSync(buildScript)) {
    const mod = await import(pathToFileURL(buildScript).href);
    if (typeof mod.manifestApps === 'function') return mod.manifestApps();
  }
  return await discoverExampleApps(join(root, 'examples'));
}

export async function buildExpectedBundle(name, srcPath) {
  const result = await build({
    entryPoints: [srcPath],
    bundle: true,
    format: 'iife',
    platform: 'neutral',
    target: 'es2020',
    minify: true,
    write: false,
    logLevel: 'silent',
    charset: 'utf8',
  });
  const code = result.outputFiles[0].text;
  return `window.LUME_APPS[${JSON.stringify(name)}] = ${JSON.stringify(code)};\n`;
}

async function runPool(items, concurrency, worker) {
  const limit = Math.max(1, Math.min(32, Number(concurrency) || 8));
  let idx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}

/**
 * Pure read-only freshness check for playground bundles.
 * Never writes files.
 *
 * @param {object} [options]
 * @param {string} [options.root] Repository root directory (defaults to this repo).
 * @param {string[]} [options.apps] Optional explicit manifest list.
 * @param {number} [options.concurrency] Max parallel in-memory esbuild jobs (default 8).
 * @returns {Promise<{total:number, ok:number, stale:string[], missing:string[], orphan:string[], unlisted:string[]}>}
 */
export async function checkStale(options = {}) {
  const root = resolve(options.root || REPO_ROOT);
  const examplesDir = join(root, 'examples');
  const appsDir = join(root, 'website/playground/apps');
  const sourcesDir = join(root, 'website/playground/sources');
  const checkSources = existsSync(sourcesDir);

  const manifest = await resolveManifest(root, options.apps);
  const manifestSet = new Set(manifest);

  const stale = [];
  const missing = [];
  const orphanSet = new Set();
  let ok = 0;

  await runPool(manifest, options.concurrency ?? 8, async (name) => {
    const srcPath = join(examplesDir, name, 'app.js');
    const bundlePath = join(appsDir, `${name}.js`);
    const hasSrc = existsSync(srcPath);
    const hasBundle = existsSync(bundlePath);

    if (!hasSrc) {
      if (hasBundle) {
        orphanSet.add(name);
      } else {
        missing.push(name);
      }
      return;
    }

    if (!hasBundle) {
      missing.push(name);
      return;
    }

    try {
      const [expectedBundle, actualBundle] = await Promise.all([
        buildExpectedBundle(name, srcPath),
        readFile(bundlePath, 'utf8'),
      ]);
      if (actualBundle !== expectedBundle) {
        stale.push(name);
        return;
      }

      if (checkSources) {
        const srcCopyPath = join(sourcesDir, `${name}.js`);
        if (!existsSync(srcCopyPath)) {
          stale.push(name);
          return;
        }
        const [rawSrc, copySrc] = await Promise.all([
          readFile(srcPath, 'utf8'),
          readFile(srcCopyPath, 'utf8'),
        ]);
        if (copySrc !== rawSrc) {
          stale.push(name);
          return;
        }
      }

      ok++;
    } catch {
      stale.push(name);
    }
  });

  if (existsSync(appsDir)) {
    const entries = await readdir(appsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
      const name = entry.name.slice(0, -3);
      if (!manifestSet.has(name) || !existsSync(join(examplesDir, name, 'app.js'))) {
        orphanSet.add(name);
      }
    }
  }

  const allExampleApps = await discoverExampleApps(examplesDir);
  const unlisted = allExampleApps.filter((name) => !manifestSet.has(name));

  stale.sort();
  missing.sort();
  const orphan = [...orphanSet].sort();
  unlisted.sort();

  return {
    total: manifest.length,
    ok,
    stale,
    missing,
    orphan,
    unlisted,
  };
}

export function hasViolations(result) {
  return (
    result.stale.length > 0 ||
    result.missing.length > 0 ||
    result.orphan.length > 0
  );
}

export function formatReport(result, { json = false } = {}) {
  if (json) {
    return JSON.stringify(result, null, 2) + '\n';
  }
  const lines = [];
  for (const name of result.stale) lines.push(`stale: ${name}`);
  for (const name of result.missing) lines.push(`missing: ${name}`);
  for (const name of result.orphan) lines.push(`orphan: ${name}`);
  if (result.unlisted.length > 0) {
    lines.push(`unlisted (info): ${result.unlisted.join(', ')}`);
  }
  lines.push(
    `${result.ok} ok, ${result.stale.length} stale, ${result.missing.length} missing, ${result.orphan.length} orphan`,
  );
  return lines.join('\n') + '\n';
}

function parseArgs(argv) {
  const opts = { json: false, fix: false, help: false, root: REPO_ROOT };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--fix') opts.fix = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--root') {
      if (i + 1 >= argv.length) throw new Error('--root requires a directory path');
      opts.root = resolve(argv[++i]);
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  return opts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(
        'Usage: node tools/playground/stale-check.mjs [--json] [--fix] [--root <dir>]\n',
      );
      process.exit(0);
    }
    if (opts.fix) {
      const buildScript = join(opts.root, 'tools/playground/build.mjs');
      execFileSync(process.execPath, [buildScript], {
        cwd: opts.root,
        stdio: opts.json ? 'pipe' : 'inherit',
      });
    }
    const result = await checkStale({ root: opts.root });
    process.stdout.write(formatReport(result, { json: opts.json }));
    process.exit(hasViolations(result) ? 1 : 0);
  } catch (err) {
    process.stderr.write(`stale-check error: ${err.message}\n`);
    process.exit(2);
  }
}
