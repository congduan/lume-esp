// r329: firmware image freshness guard for browser/wasm firmware manifest
// (website/wasm/fw/lume.json, synced by .github/workflows/fw-sync.yml).
// Pure host-side helper with injectable git execution for deterministic tests.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

export const DEFAULT_MANIFEST_REL = 'website/wasm/fw/lume.json';

// Matches fw-sync.yml:94:
//   "_note": "Lume real firmware (Build firmware run ..., base commit $SHA). ..."
export const BASE_COMMIT_RE = /\bbase commit\s+([0-9a-fA-F]{7,40})\b/;

// Only paths that affect the compiled firmware runtime behavior.
// Excludes examples/, website/, tools/, tests/, docs/.
export const RUNTIME_PATHS = Object.freeze([
  'firmware/components/lume-engine/prelude/',
  'firmware/components/lume-engine/*.c',
  'firmware/components/lume-engine/*.h',
  'firmware/components/lume-engine/include/',
  'firmware/components/lume-ui-bridge/',
  'firmware/components/lume-render/',
  'firmware/components/lume-render-ext/',
]);

function defaultExecGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function loadManifest(imageManifest, cwd) {
  if (imageManifest && typeof imageManifest === 'object') {
    return imageManifest;
  }
  const manifestPath = typeof imageManifest === 'string'
    ? imageManifest
    : join(cwd, DEFAULT_MANIFEST_REL);
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    return null;
  }
}

export function parseImageBase(manifest) {
  if (!manifest || typeof manifest !== 'object') return null;
  if (typeof manifest._note !== 'string') return null;
  const m = manifest._note.match(BASE_COMMIT_RE);
  return m ? m[1] : null;
}

function isGitInfraError(err) {
  if (!err || typeof err !== 'object') return false;
  return err.code === 'ENOENT' || err.code === 'ETIMEDOUT' || err.killed === true;
}

/**
 * Determine whether the hosted firmware image manifest is stale relative to
 * runtime sources at HEAD.
 *
 * Returns:
 *   {
 *     stale: boolean | null,   // null when git is unavailable (warn, do not fail)
 *     reason: string,
 *     imageBase: string | null,
 *     head: string | null,
 *     preludeChangedSinceImage: string[],
 *   }
 */
export function imageFreshness({ imageManifest, repoRoot, execGit } = {}) {
  const cwd = repoRoot ? resolve(repoRoot) : ROOT;
  const runGit = execGit ?? defaultExecGit;

  const manifest = loadManifest(imageManifest, cwd);
  const imageBase = parseImageBase(manifest);
  if (!imageBase) {
    return {
      stale: true,
      reason: 'image base commit unparseable',
      imageBase: null,
      head: null,
      preludeChangedSinceImage: [],
    };
  }

  let head = null;
  try {
    head = String(runGit(['rev-parse', '--short', 'HEAD'], cwd)).trim() || null;
  } catch {
    return {
      stale: null,
      reason: 'git unavailable',
      imageBase,
      head: null,
      preludeChangedSinceImage: [],
    };
  }

  try {
    runGit(['cat-file', '-e', `${imageBase}^{commit}`], cwd);
  } catch (err) {
    if (isGitInfraError(err)) {
      return {
        stale: null,
        reason: 'git unavailable',
        imageBase,
        head,
        preludeChangedSinceImage: [],
      };
    }
    return {
      stale: true,
      reason: 'image base commit not in history',
      imageBase,
      head,
      preludeChangedSinceImage: [],
    };
  }

  let diffOut = '';
  try {
    diffOut = String(runGit(['diff', '--name-only', imageBase, 'HEAD', '--', ...RUNTIME_PATHS], cwd));
  } catch {
    return {
      stale: null,
      reason: 'git unavailable',
      imageBase,
      head,
      preludeChangedSinceImage: [],
    };
  }

  const changed = diffOut
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(Boolean);

  if (changed.length > 0) {
    return {
      stale: true,
      reason: `runtime sources changed since image: ${changed.join(', ')}`,
      imageBase,
      head,
      preludeChangedSinceImage: changed,
    };
  }

  return {
    stale: false,
    reason: 'ok',
    imageBase,
    head,
    preludeChangedSinceImage: [],
  };
}

export function formatFreshnessWarning(fw) {
  if (!fw || fw.stale === false) return null;
  if (fw.stale === null) {
    return `[WARN] firmware image freshness unknown: ${fw.reason}`;
  }
  const files = Array.isArray(fw.preludeChangedSinceImage) ? fw.preludeChangedSinceImage : [];
  if (files.length > 0) {
    return `[WARN] firmware image is stale (base ${fw.imageBase}): ${files.length} runtime file(s) changed since; layout checks test the OLD runtime`;
  }
  const baseTag = fw.imageBase ? ` (base ${fw.imageBase})` : '';
  return `[WARN] firmware image is stale${baseTag}: ${fw.reason}; layout checks test the OLD runtime`;
}
