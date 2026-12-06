'use strict';

// Shared QuickJS-NG (+ optional mbedTLS) host-harness object and binary cache.
// Compiles vendored QuickJS-NG (quickjs.c, dtoa.c, libregexp.c, libunicode.c)
// once per (compiler version, compile flags, QuickJS source/header content hash)
// and reuses the resulting .o files across all native host harnesses.
//
// Cache layout under artifacts/host-build/ (gitignored):
//   qjs-<sha256_16>/        shared QuickJS .o files + manifest.json
//   mbedtls-<sha256_16>/    shared mbedTLS .o files per config bucket + manifest.json
//   <name>-<sha256_16>/     linked harness executable + manifest.json
//   scratch/                ephemeral per-run scratch dirs (cleaned in finally)
//
// All keys are derived strictly from file contents, flags, compiler version
// line, and logical target name (never mtime). Publication uses a per-process
// staging directory inside cacheRoot followed by atomic fs.renameSync, plus
// SHA-256 manifest verification. Any cache unavailability or corruption
// automatically falls back to a direct full compilation in os.tmpdir().

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const QJS_DIR = path.join(ROOT, 'firmware', 'components', 'quickjs-ng');
const QJS_SOURCES = ['quickjs.c', 'dtoa.c', 'libregexp.c', 'libunicode.c'];
const DEFAULT_QJS_CFLAGS = [
  '-O2',
  '-std=gnu11',
  '-D_GNU_SOURCE',
  '-DQUICKJS_NG_BUILD',
  '-funsigned-char',
];
const DEFAULT_LDFLAGS = ['-lm', '-lpthread', '-ldl'];
const DEFAULT_CACHE_ROOT = path.join(ROOT, 'artifacts', 'host-build');

const CACHE_SCHEMA = 'qjs-host-build-v1';
const compilerVersionCache = new Map();

function resolveMbedtlsRoot() {
  return process.env.LUME_MBEDTLS_ROOT || '/opt/esp/esp-idf/components/mbedtls/mbedtls';
}

function getCompilerVersionLine(cc) {
  if (compilerVersionCache.has(cc)) return compilerVersionCache.get(cc);
  const r = spawnSync(cc, ['--version'], { encoding: 'utf8' });
  const text = ((r.stdout || '') + '\n' + (r.stderr || '')).trim();
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || 'unknown';
  compilerVersionCache.set(cc, firstLine.trim());
  return firstLine.trim();
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function updateHashText(hash, label, text) {
  hash.update(label);
  hash.update('\0');
  hash.update(String(text));
  hash.update('\0');
}

function updateHashBytes(hash, label, buf) {
  hash.update(label);
  hash.update('\0');
  hash.update(String(buf.length));
  hash.update('\0');
  hash.update(buf);
  hash.update('\0');
}

function randomHex(bytes = 6) {
  return crypto.randomBytes(bytes).toString('hex');
}

function sanitizeName(name) {
  const safe = String(name).replace(/[^A-Za-z0-9_.-]/g, '_');
  if (!safe || safe === '.' || safe === '..') {
    throw new Error(`invalid build target name: ${name}`);
  }
  return safe;
}

function extractIncludeDirsFromFlags(flags) {
  const dirs = [];
  for (let i = 0; i < flags.length; i++) {
    const f = flags[i];
    if (f === '-I' && i + 1 < flags.length) {
      dirs.push(flags[++i]);
    } else if (f.startsWith('-I') && f.length > 2) {
      dirs.push(f.slice(2));
    }
  }
  return dirs;
}

function deriveQjsCflags(cflags) {
  const out = [];
  for (let i = 0; i < cflags.length; i++) {
    const f = cflags[i];
    if (f === '-I') {
      i++;
      continue;
    }
    if (f.startsWith('-I')) continue;
    if (f.startsWith('-DMBEDTLS_CONFIG_FILE=')) continue;
    out.push(f);
  }
  return out.length > 0 ? out : DEFAULT_QJS_CFLAGS.slice();
}

// Recursively discover local `#include "..."` dependencies from initial files
// and virtual headers so header edits always invalidate the content hash.
function collectIncludeClosure(initialEntries, searchDirs, virtualFiles) {
  const visited = new Map(); // canonicalKey -> Buffer
  const queue = [];

  function enqueue(key, buf, baseDir) {
    if (visited.has(key)) return;
    visited.set(key, buf);
    queue.push({ key, buf, baseDir });
  }

  for (const entry of initialEntries) {
    if (entry.content != null) {
      const buf = Buffer.isBuffer(entry.content)
        ? entry.content
        : Buffer.from(String(entry.content), 'utf8');
      enqueue(`virtual:${entry.name}`, buf, entry.baseDir || null);
    } else if (entry.filePath) {
      const abs = path.resolve(entry.filePath);
      const buf = fs.readFileSync(abs);
      enqueue(`file:${abs}`, buf, path.dirname(abs));
    }
  }

  const includeRe = /^\s*#\s*include\s+"([^"]+)"/gm;
  while (queue.length > 0) {
    const item = queue.shift();
    const text = item.buf.toString('utf8');
    includeRe.lastIndex = 0;
    let m;
    while ((m = includeRe.exec(text)) !== null) {
      const inc = m[1];
      if (virtualFiles && virtualFiles.has(inc)) {
        const vbuf = Buffer.isBuffer(virtualFiles.get(inc))
          ? virtualFiles.get(inc)
          : Buffer.from(String(virtualFiles.get(inc)), 'utf8');
        enqueue(`virtual:${inc}`, vbuf, null);
        continue;
      }
      const candidates = [];
      if (item.baseDir) candidates.push(path.resolve(item.baseDir, inc));
      for (const dir of searchDirs) {
        candidates.push(path.resolve(dir, inc));
      }
      for (const cand of candidates) {
        try {
          if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            const buf = fs.readFileSync(cand);
            enqueue(`file:${cand}`, buf, path.dirname(cand));
            break;
          }
        } catch (_) {
          // Ignore unreadable candidate and continue searching.
        }
      }
    }
  }

  return Array.from(visited.entries()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

function verifyManifest(dir, expectedFiles) {
  try {
    const manifestPath = path.join(dir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return false;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!manifest || manifest.schema !== CACHE_SCHEMA || typeof manifest.files !== 'object') {
      return false;
    }
    for (const name of expectedFiles) {
      const expectedSha = manifest.files[name];
      if (typeof expectedSha !== 'string' || expectedSha.length !== 64) return false;
      const fp = path.join(dir, name);
      const st = fs.statSync(fp);
      if (!st.isFile() || st.size <= 0) return false;
      if (sha256File(fp) !== expectedSha) return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

function purgeCorruptDir(cacheRoot, targetDir) {
  if (!fs.existsSync(targetDir)) return;
  const trash = path.join(cacheRoot, `.corrupt-${path.basename(targetDir)}-${process.pid}-${randomHex()}`);
  try {
    fs.renameSync(targetDir, trash);
  } catch (_) {
    // Another process may have already removed or renamed it.
  }
  try {
    fs.rmSync(trash, { recursive: true, force: true });
  } catch (_) {
    // Best effort cleanup.
  }
}

// Atomic directory publication: build into a unique staging dir on the same
// filesystem, verify & write manifest.json, then fs.renameSync into targetDir.
function publishCachedDir(cacheRoot, targetDir, expectedFiles, buildFn) {
  if (verifyManifest(targetDir, expectedFiles)) {
    return { dir: targetDir, cached: true };
  }
  if (fs.existsSync(targetDir)) {
    purgeCorruptDir(cacheRoot, targetDir);
  }

  fs.mkdirSync(cacheRoot, { recursive: true });
  const stageDir = path.join(
    cacheRoot,
    `.stage-${path.basename(targetDir)}-${process.pid}-${randomHex()}`
  );
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    buildFn(stageDir);

    const files = {};
    for (const name of expectedFiles) {
      const fp = path.join(stageDir, name);
      const st = fs.statSync(fp);
      if (!st.isFile() || st.size <= 0) {
        throw new Error(`staged build output missing or empty: ${name}`);
      }
      files[name] = sha256File(fp);
    }
    const manifest = {
      schema: CACHE_SCHEMA,
      files,
    };
    fs.writeFileSync(path.join(stageDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

    try {
      fs.renameSync(stageDir, targetDir);
      return { dir: targetDir, cached: false };
    } catch (renameErr) {
      // Another concurrent worker may have published targetDir first.
      if (verifyManifest(targetDir, expectedFiles)) {
        fs.rmSync(stageDir, { recursive: true, force: true });
        return { dir: targetDir, cached: true };
      }
      throw renameErr;
    }
  } catch (err) {
    try {
      fs.rmSync(stageDir, { recursive: true, force: true });
    } catch (_) {
      // Best effort cleanup.
    }
    throw err;
  }
}

function runCompiler(cc, args, stdio) {
  const opts = stdio === 'inherit'
    ? { stdio: 'inherit' }
    : { encoding: 'utf8' };
  const r = spawnSync(cc, args, opts);
  if (r.error) {
    const err = new Error(`compiler spawn failed (${cc}): ${r.error.message}`);
    err.exitCode = 1;
    throw err;
  }
  if (r.status !== 0) {
    const stderr = typeof r.stderr === 'string' ? r.stderr : '';
    const err = new Error(`compile failed (exit ${r.status}): ${cc}${stderr ? '\n' + stderr : ''}`);
    err.exitCode = r.status || 1;
    err.stderr = stderr;
    err.stdout = typeof r.stdout === 'string' ? r.stdout : '';
    throw err;
  }
  return r;
}

function computeQjsKey({ cc, ccVersion, qjsCflags }) {
  const hash = crypto.createHash('sha256');
  updateHashText(hash, 'schema', CACHE_SCHEMA);
  updateHashText(hash, 'kind', 'quickjs-objects');
  updateHashText(hash, 'cc', cc);
  updateHashText(hash, 'ccVersion', ccVersion);
  updateHashText(hash, 'qjsCflags', JSON.stringify(qjsCflags));

  // Hash the 4 compiled QuickJS C files + all headers in quickjs-ng/.
  for (const src of QJS_SOURCES) {
    const fp = path.join(QJS_DIR, src);
    updateHashBytes(hash, `qjs-src:${src}`, fs.readFileSync(fp));
  }
  const headers = fs.readdirSync(QJS_DIR)
    .filter((f) => f.endsWith('.h'))
    .sort();
  for (const hdr of headers) {
    const fp = path.join(QJS_DIR, hdr);
    if (fs.statSync(fp).isFile()) {
      updateHashBytes(hash, `qjs-hdr:${hdr}`, fs.readFileSync(fp));
    }
  }
  return hash.digest('hex').slice(0, 16);
}

function ensureQuickJsObjects({ cc, ccVersion, qjsCflags, cacheRoot, stdio }) {
  const key = computeQjsKey({ cc, ccVersion, qjsCflags });
  const targetDir = path.join(cacheRoot, `qjs-${key}`);
  const expectedObjs = QJS_SOURCES.map((s) => path.basename(s, '.c') + '.o');

  const res = publishCachedDir(cacheRoot, targetDir, expectedObjs, (stageDir) => {
    for (const src of QJS_SOURCES) {
      const srcPath = path.join(QJS_DIR, src);
      const objPath = path.join(stageDir, path.basename(src, '.c') + '.o');
      runCompiler(cc, ['-c', ...qjsCflags, `-I${QJS_DIR}`, srcPath, '-o', objPath], stdio);
    }
  });

  return {
    key,
    dir: res.dir,
    cached: res.cached,
    objPaths: expectedObjs.map((o) => path.join(res.dir, o)),
  };
}

function computeMbedtlsKey({ cc, ccVersion, baseCflags, mbedtls }) {
  const mbRoot = mbedtls.root || resolveMbedtlsRoot();
  const configFile = mbedtls.configFile;
  const configIncludeDirs = mbedtls.configIncludeDirs || [];
  const mbSources = (mbedtls.sources || []).slice();
  const virtualFiles = new Map();
  if (mbedtls.configContent != null) {
    virtualFiles.set(configFile, mbedtls.configContent);
  }

  const searchDirs = [
    ...configIncludeDirs,
    path.join(mbRoot, 'library'),
    path.join(mbRoot, 'include'),
  ];

  const initialEntries = mbSources.map((s) => ({
    filePath: path.isAbsolute(s) ? s : path.join(mbRoot, 'library', s),
  }));

  // Seed configFile explicitly because mbedTLS includes it via macro MBEDTLS_CONFIG_FILE.
  if (mbedtls.configContent != null) {
    initialEntries.push({ name: configFile, content: mbedtls.configContent });
  } else if (configFile) {
    for (const dir of searchDirs) {
      const cand = path.resolve(dir, configFile);
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        initialEntries.push({ filePath: cand });
        break;
      }
    }
  }

  // Also seed mbedtls/build_info.h and mbedtls/version.h if present.
  for (const rel of ['mbedtls/build_info.h', 'mbedtls/version.h']) {
    const cand = path.join(mbRoot, 'include', rel);
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      initialEntries.push({ filePath: cand });
    }
  }

  const closure = collectIncludeClosure(initialEntries, searchDirs, virtualFiles);

  const hash = crypto.createHash('sha256');
  updateHashText(hash, 'schema', CACHE_SCHEMA);
  updateHashText(hash, 'kind', 'mbedtls-objects');
  updateHashText(hash, 'cc', cc);
  updateHashText(hash, 'ccVersion', ccVersion);
  updateHashText(hash, 'baseCflags', JSON.stringify(baseCflags));
  updateHashText(hash, 'configFile', configFile || '');
  updateHashText(hash, 'sources', JSON.stringify(mbSources.map((s) => path.basename(s))));
  for (const [entryKey, buf] of closure) {
    // Use relative/basename-normalized label for virtual vs file content stability.
    const normKey = entryKey.startsWith('file:')
      ? 'file:' + path.relative(ROOT, entryKey.slice(5))
      : entryKey;
    updateHashBytes(hash, normKey, buf);
  }
  return hash.digest('hex').slice(0, 16);
}

function ensureMbedtlsObjects({ cc, ccVersion, baseCflags, mbedtls, cacheRoot, stdio }) {
  const mbRoot = mbedtls.root || resolveMbedtlsRoot();
  const configFile = mbedtls.configFile;
  const configIncludeDirs = mbedtls.configIncludeDirs || [];
  const mbSources = (mbedtls.sources || []).slice();
  const key = computeMbedtlsKey({ cc, ccVersion, baseCflags, mbedtls });
  const targetDir = path.join(cacheRoot, `mbedtls-${key}`);
  const expectedObjs = mbSources.map((s) => path.basename(s, '.c') + '.o');

  const res = publishCachedDir(cacheRoot, targetDir, expectedObjs, (stageDir) => {
    const incArgs = [];
    let cfgDir = null;
    if (mbedtls.configContent != null) {
      cfgDir = path.join(stageDir, '_cfg');
      fs.mkdirSync(cfgDir, { recursive: true });
      fs.writeFileSync(path.join(cfgDir, configFile), mbedtls.configContent);
      incArgs.push(`-I${cfgDir}`);
    }
    for (const d of configIncludeDirs) incArgs.push(`-I${d}`);
    incArgs.push(`-I${path.join(mbRoot, 'include')}`);

    const cfgFlag = configFile ? [`-DMBEDTLS_CONFIG_FILE="${configFile}"`] : [];
    for (const src of mbSources) {
      const srcPath = path.isAbsolute(src) ? src : path.join(mbRoot, 'library', src);
      const objPath = path.join(stageDir, path.basename(src, '.c') + '.o');
      runCompiler(cc, ['-c', ...baseCflags, ...cfgFlag, ...incArgs, srcPath, '-o', objPath], stdio);
    }
    if (cfgDir) {
      fs.rmSync(cfgDir, { recursive: true, force: true });
    }
  });

  return {
    key,
    dir: res.dir,
    cached: res.cached,
    objPaths: expectedObjs.map((o) => path.join(res.dir, o)),
  };
}

function computeBinaryKey({
  name,
  cc,
  ccVersion,
  qjsKey,
  mbedtlsKey,
  cflags,
  ldflags,
  includeDirs,
  extraHeaders,
  driverPath,
  driverSource,
  driverFilename,
  sources,
  mbedtls,
}) {
  const virtualFiles = new Map();
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      virtualFiles.set(k, v);
    }
  }
  if (mbedtls && mbedtls.configContent != null && mbedtls.configFile) {
    virtualFiles.set(mbedtls.configFile, mbedtls.configContent);
  }

  const flagIncludeDirs = extractIncludeDirsFromFlags(cflags);
  const allSearchDirs = [
    ...includeDirs,
    ...flagIncludeDirs,
    ...(mbedtls && mbedtls.configIncludeDirs ? mbedtls.configIncludeDirs : []),
    ...(mbedtls ? [path.join(mbedtls.root || resolveMbedtlsRoot(), 'include')] : []),
    QJS_DIR,
  ];

  const initialEntries = [];
  if (driverSource != null) {
    initialEntries.push({
      name: driverFilename || `${sanitizeName(name)}_driver.c`,
      content: driverSource,
    });
  } else if (driverPath) {
    initialEntries.push({ filePath: driverPath });
  }
  for (const s of sources) {
    initialEntries.push({ filePath: s });
  }
  if (extraHeaders) {
    for (const k of Object.keys(extraHeaders).sort()) {
      initialEntries.push({ name: k, content: extraHeaders[k] });
    }
  }
  if (mbedtls && mbedtls.configFile) {
    if (mbedtls.configContent != null) {
      initialEntries.push({ name: mbedtls.configFile, content: mbedtls.configContent });
    } else {
      for (const d of allSearchDirs) {
        const cand = path.resolve(d, mbedtls.configFile);
        if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
          initialEntries.push({ filePath: cand });
          break;
        }
      }
    }
  }

  const closure = collectIncludeClosure(initialEntries, allSearchDirs, virtualFiles);

  const hash = crypto.createHash('sha256');
  updateHashText(hash, 'schema', CACHE_SCHEMA);
  updateHashText(hash, 'kind', 'host-binary');
  updateHashText(hash, 'name', name);
  updateHashText(hash, 'cc', cc);
  updateHashText(hash, 'ccVersion', ccVersion);
  updateHashText(hash, 'qjsKey', qjsKey);
  updateHashText(hash, 'mbedtlsKey', mbedtlsKey || 'none');
  updateHashText(hash, 'cflags', JSON.stringify(cflags));
  updateHashText(hash, 'ldflags', JSON.stringify(ldflags));
  updateHashText(
    hash,
    'includeDirs',
    JSON.stringify(includeDirs.map((d) => path.relative(ROOT, path.resolve(d))))
  );
  if (mbedtls && mbedtls.configFile) {
    updateHashText(hash, 'mbedtlsConfigFile', mbedtls.configFile);
  }
  for (const [entryKey, buf] of closure) {
    const normKey = entryKey.startsWith('file:')
      ? 'file:' + path.relative(ROOT, entryKey.slice(5))
      : entryKey;
    updateHashBytes(hash, normKey, buf);
  }
  return hash.digest('hex').slice(0, 16);
}

function directFullCompile(opts) {
  const safeName = sanitizeName(opts.name);
  const cc = opts.cc || process.env.CC || 'cc';
  const cflags = opts.cflags ? opts.cflags.slice() : DEFAULT_QJS_CFLAGS.slice();
  const ldflags = opts.ldflags ? opts.ldflags.slice() : DEFAULT_LDFLAGS.slice();
  const includeDirs = opts.includeDirs ? opts.includeDirs.slice() : [];
  const sources = opts.sources ? opts.sources.slice() : [];
  const mbedtls = opts.mbedtls || null;
  const stdio = opts.stdio || 'inherit';

  const fallbackDir = fs.mkdtempSync(path.join(os.tmpdir(), `lume-host-fallback-${safeName}-`));
  try {
    const args = [...cflags];
    const extraIncDir = path.join(fallbackDir, '_inc');
    let needExtraInc = false;

    if (opts.extraHeaders) {
      fs.mkdirSync(extraIncDir, { recursive: true });
      needExtraInc = true;
      for (const [fname, content] of Object.entries(opts.extraHeaders)) {
        fs.writeFileSync(path.join(extraIncDir, fname), content);
      }
    }
    if (mbedtls) {
      if (mbedtls.configFile && !cflags.some((f) => f.startsWith('-DMBEDTLS_CONFIG_FILE='))) {
        args.push(`-DMBEDTLS_CONFIG_FILE="${mbedtls.configFile}"`);
      }
      if (mbedtls.configContent != null && mbedtls.configFile) {
        fs.mkdirSync(extraIncDir, { recursive: true });
        needExtraInc = true;
        fs.writeFileSync(path.join(extraIncDir, mbedtls.configFile), mbedtls.configContent);
      }
    }
    if (needExtraInc) args.push(`-I${extraIncDir}`);
    if (mbedtls && mbedtls.configIncludeDirs) {
      for (const d of mbedtls.configIncludeDirs) args.push(`-I${d}`);
    }
    for (const d of includeDirs) args.push(`-I${d}`);
    args.push(`-I${QJS_DIR}`);
    if (mbedtls) {
      const mbRoot = mbedtls.root || resolveMbedtlsRoot();
      args.push(`-I${path.join(mbRoot, 'include')}`);
    }

    if (opts.driverSource != null) {
      const drvFile = path.join(fallbackDir, opts.driverFilename || `${safeName}_driver.c`);
      fs.writeFileSync(drvFile, opts.driverSource);
      args.push(drvFile);
    } else if (opts.driverPath) {
      args.push(opts.driverPath);
    }

    for (const s of sources) args.push(s);
    if (mbedtls && mbedtls.sources) {
      const mbRoot = mbedtls.root || resolveMbedtlsRoot();
      for (const s of mbedtls.sources) {
        args.push(path.isAbsolute(s) ? s : path.join(mbRoot, 'library', s));
      }
    }
    for (const s of QJS_SOURCES) {
      args.push(path.join(QJS_DIR, s));
    }

    const binPath = path.join(fallbackDir, safeName);
    args.push('-o', binPath, ...ldflags);
    runCompiler(cc, args, stdio);

    return {
      binPath,
      cacheKey: null,
      qjsKey: null,
      mbedtlsKey: null,
      cached: false,
      qjsCached: false,
      mbedtlsCached: false,
      fallback: true,
      cleanup() {
        fs.rmSync(fallbackDir, { recursive: true, force: true });
      },
    };
  } catch (err) {
    fs.rmSync(fallbackDir, { recursive: true, force: true });
    throw err;
  }
}

function buildHostBinary(options) {
  if (!options || !options.name) {
    throw new Error('buildHostBinary requires { name }');
  }
  const safeName = sanitizeName(options.name);
  const cc = options.cc || process.env.CC || 'cc';
  const ccVersion = getCompilerVersionLine(cc);
  const cflags = options.cflags ? options.cflags.slice() : DEFAULT_QJS_CFLAGS.slice();
  const qjsCflags = options.qjsCflags ? options.qjsCflags.slice() : deriveQjsCflags(cflags);
  const ldflags = options.ldflags ? options.ldflags.slice() : DEFAULT_LDFLAGS.slice();
  const includeDirs = options.includeDirs ? options.includeDirs.slice() : [];
  const sources = options.sources ? options.sources.slice() : [];
  const extraHeaders = options.extraHeaders || null;
  const mbedtls = options.mbedtls || null;
  const cacheRoot = options.cacheRoot || process.env.LUME_HOST_BUILD_CACHE || DEFAULT_CACHE_ROOT;
  const stdio = options.stdio || 'inherit';

  try {
    fs.mkdirSync(cacheRoot, { recursive: true });

    const qjsRes = ensureQuickJsObjects({
      cc,
      ccVersion,
      qjsCflags,
      cacheRoot,
      stdio,
    });

    const mbRes = mbedtls
      ? ensureMbedtlsObjects({
          cc,
          ccVersion,
          baseCflags: qjsCflags,
          mbedtls,
          cacheRoot,
          stdio,
        })
      : null;

    const binKey = computeBinaryKey({
      name: safeName,
      cc,
      ccVersion,
      qjsKey: qjsRes.key,
      mbedtlsKey: mbRes ? mbRes.key : null,
      cflags,
      ldflags,
      includeDirs,
      extraHeaders,
      driverPath: options.driverPath,
      driverSource: options.driverSource,
      driverFilename: options.driverFilename,
      sources,
      mbedtls,
    });

    const binDir = path.join(cacheRoot, `${safeName}-${binKey}`);
    const binRes = publishCachedDir(cacheRoot, binDir, [safeName], (stageDir) => {
      const args = [...cflags];
      const incDir = path.join(stageDir, '_inc');
      const srcDir = path.join(stageDir, '_src');
      let needInc = false;

      if (extraHeaders) {
        fs.mkdirSync(incDir, { recursive: true });
        needInc = true;
        for (const [fname, content] of Object.entries(extraHeaders)) {
          fs.writeFileSync(path.join(incDir, fname), content);
        }
      }
      if (mbedtls) {
        if (mbedtls.configFile && !cflags.some((f) => f.startsWith('-DMBEDTLS_CONFIG_FILE='))) {
          args.push(`-DMBEDTLS_CONFIG_FILE="${mbedtls.configFile}"`);
        }
        if (mbedtls.configContent != null && mbedtls.configFile) {
          fs.mkdirSync(incDir, { recursive: true });
          needInc = true;
          fs.writeFileSync(path.join(incDir, mbedtls.configFile), mbedtls.configContent);
        }
      }

      if (needInc) args.push(`-I${incDir}`);
      if (mbedtls && mbedtls.configIncludeDirs) {
        for (const d of mbedtls.configIncludeDirs) args.push(`-I${d}`);
      }
      for (const d of includeDirs) args.push(`-I${d}`);
      args.push(`-I${QJS_DIR}`);
      if (mbedtls) {
        const mbRoot = mbedtls.root || resolveMbedtlsRoot();
        args.push(`-I${path.join(mbRoot, 'include')}`);
      }

      if (options.driverSource != null) {
        fs.mkdirSync(srcDir, { recursive: true });
        const drvFile = path.join(srcDir, options.driverFilename || `${safeName}_driver.c`);
        fs.writeFileSync(drvFile, options.driverSource);
        args.push(drvFile);
      } else if (options.driverPath) {
        args.push(options.driverPath);
      }

      for (const s of sources) args.push(s);
      for (const obj of qjsRes.objPaths) args.push(obj);
      if (mbRes) {
        for (const obj of mbRes.objPaths) args.push(obj);
      }

      args.push('-o', path.join(stageDir, safeName), ...ldflags);
      runCompiler(cc, args, stdio);

      if (needInc) fs.rmSync(incDir, { recursive: true, force: true });
      if (options.driverSource != null) fs.rmSync(srcDir, { recursive: true, force: true });
    });

    return {
      binPath: path.join(binRes.dir, safeName),
      cacheKey: binKey,
      qjsKey: qjsRes.key,
      mbedtlsKey: mbRes ? mbRes.key : null,
      cached: binRes.cached,
      qjsCached: qjsRes.cached,
      mbedtlsCached: mbRes ? mbRes.cached : null,
      fallback: false,
      cleanup() {},
    };
  } catch (cacheErr) {
    // Cache unusable or corrupted: fall back automatically to direct full compile.
    if (process.env.LUME_HOST_BUILD_VERBOSE === '1') {
      process.stderr.write(`[qjs_host_build] cache fallback for ${safeName}: ${cacheErr.message}\n`);
    }
    const res = directFullCompile(options);
    res.fallbackReason = cacheErr.message;
    return res;
  }
}

function createScratchDir(prefix = 'run-', options = {}) {
  const cacheRoot = options.cacheRoot || process.env.LUME_HOST_BUILD_CACHE || DEFAULT_CACHE_ROOT;
  try {
    const scratchBase = path.join(cacheRoot, 'scratch');
    fs.mkdirSync(scratchBase, { recursive: true });
    return fs.mkdtempSync(path.join(scratchBase, prefix));
  } catch (_) {
    return fs.mkdtempSync(path.join(os.tmpdir(), `lume-${prefix}`));
  }
}

module.exports = {
  CACHE_ROOT: DEFAULT_CACHE_ROOT,
  QJS_DIR,
  QJS_SOURCES,
  DEFAULT_QJS_CFLAGS,
  DEFAULT_LDFLAGS,
  resolveMbedtlsRoot,
  getCompilerVersionLine,
  buildHostBinary,
  createScratchDir,
};
