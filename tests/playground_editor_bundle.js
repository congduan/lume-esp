/* r396 host harness: the playground editor must bundle apps that import the
 * optional runtime modules (`runtime/wrist.js`, `runtime/shell.js`).
 *
 * Why this exists: `website/playground/page.js` builds the edited source with
 * esbuild-wasm from `stdin` and no resolve directory, so a relative import of
 * `../../runtime/wrist.js` used to fail with "Could not resolve" even though
 * CLI/`lume check`/the committed playground products bundled the same app
 * fine. r396 ships the module sources as `website/playground/modules.js`
 * (`window.LUME_MODULES`) and resolves those specifiers through an esbuild
 * plugin. This harness mirrors that protocol headlessly with the repo's own
 * esbuild, for every app that imports a runtime module, plus the plain-app
 * byte-identity contract and two negative cases.
 *
 * Standalone CommonJS: node tests/playground_editor_bundle.js
 * It never touches the network or writes into the repo.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const requireFromLume = createRequire(path.join(root, 'tools/lume/package.json'));
const { build } = requireFromLume('esbuild');

const MODULE_NAMES = ['wrist', 'shell'];

/* The same resolution contract page.js installs in the browser. */
function runtimeModulePlugin(modules) {
  return {
    name: 'lume-runtime-modules',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /(?:^|\/)runtime\/(?:wrist|shell)\.js$/ }, args => {
        const match = /(?:^|\/)(runtime\/(?:wrist|shell)\.js)$/.exec(args.path);
        return { path: match[1], namespace: 'lume-module' };
      });
      pluginBuild.onLoad({ filter: /.*/, namespace: 'lume-module' }, args => {
        const moduleSource = modules && modules[args.path];
        if (typeof moduleSource !== 'string') {
          return { errors: [{ text: `runtime module unavailable in the editor: ${args.path}` }] };
        }
        return { contents: moduleSource, loader: 'js' };
      });
    },
  };
}

function editorBuildOptions(source, modules) {
  return {
    stdin: { contents: source, sourcefile: 'app.js', loader: 'js' },
    bundle: true, write: false, format: 'iife', platform: 'neutral',
    target: 'es2020', logLevel: 'silent', plugins: [runtimeModulePlugin(modules)],
  };
}

async function bundleEditor(source, modules) {
  const result = await build(editorBuildOptions(source, modules));
  return result.outputFiles[0].text;
}

async function bundleError(source, modules) {
  try {
    await build(editorBuildOptions(source, modules));
  } catch (error) {
    return (error.errors || []).map(item => item.text).join('\n') || String(error);
  }
  throw new Error('expected the editor build to fail');
}

function importsOf(source) {
  const found = [];
  for (const match of source.matchAll(/^\s*import\s+['"]([^'"]+)['"]\s*;?/gm)) found.push(match[1]);
  return found;
}

const cases = [];
function check(name, fn) { cases.push({ name, fn }); }

(async () => {
  const modules = {};
  for (const moduleName of MODULE_NAMES) {
    modules[`runtime/${moduleName}.js`] = read(`runtime/${moduleName}.js`);
  }

  /* The committed clipboard payload must be exactly what build.mjs emits now,
   * or the browser would ship a stale module copy. */
  check('website/playground/modules.js matches runtime/ sources', () => {
    assert.equal(read('website/playground/modules.js'), `window.LUME_MODULES = ${JSON.stringify(modules)};\n`);
  });

  check('playground index.html loads modules.js before page.js', () => {
    const html = read('website/playground/index.html');
    const modulesTag = html.indexOf('src="modules.js"');
    const pageTag = html.indexOf('src="page.js"');
    assert.ok(modulesTag > 0, 'missing modules.js script tag');
    assert.ok(pageTag > modulesTag, 'modules.js must load before page.js');
  });

  /* Regression guard: the examples panel lists every manifest app, so a
   * missing <script src="apps/<name>.js"> surfaces as "Missing bundle: <name>"
   * only when the browser is driven (r396 found list_swipe and inbox_swipe
   * missing this way, plus a duplicated svg_icon tag). */
  const { manifestApps } = await import(pathToFileURL(path.join(root, 'tools/playground/build.mjs')).href);
  check('index.html loads exactly one bundle script per manifest app', () => {
    const html = read('website/playground/index.html');
    const tags = [...html.matchAll(/src="apps\/([^"]+)\.js"/g)].map(match => match[1]);
    assert.equal(tags.length, new Set(tags).size, `duplicate app script tag in index.html: ${tags.filter((tag, i) => tags.indexOf(tag) !== i).join(', ')}`);
    const apps = manifestApps();
    const missing = apps.filter(name => !tags.includes(name));
    const extra = tags.filter(name => !apps.includes(name));
    assert.deepEqual(missing, [], `manifest apps with no script tag: ${missing.join(', ')}`);
    assert.deepEqual(extra, [], `script tags for unlisted apps: ${extra.join(', ')}`);
  });

  check('page.js installs the runtime-module plugin on the editor build', () => {
    const page = read('website/playground/page.js');
    assert.ok(page.includes("name: 'lume-runtime-modules'"), 'plugin name');
    assert.ok(page.includes('LUME_MODULES'), 'reads window.LUME_MODULES');
    assert.ok(/runtime\\\/\(\?:wrist\|shell\)/.test(page) || page.includes('runtime\\/(?:wrist|shell)\\.js'),
      'resolves only runtime/wrist.js and runtime/shell.js');
    assert.ok(page.includes('plugins: [runtimeModulePlugin()]'), 'plugin attached to the editor build');
  });

  /* Discover the apps the editor actually has to support: every example whose
   * source imports a runtime module. Shell imports are the long tail (50+). */
  const examplesDir = path.join(root, 'examples');
  const apps = fs.readdirSync(examplesDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && fs.existsSync(path.join(examplesDir, entry.name, 'app.js')))
    .map(entry => entry.name)
    .sort();
  const runtimeApps = [];
  const wristApps = [];
  const shellApps = [];
  for (const name of apps) {
    const source = read(`examples/${name}/app.js`);
    const imports = importsOf(source).filter(spec => /(?:^|\/)runtime\/(?:wrist|shell)\.js$/.test(spec));
    if (!imports.length) continue;
    runtimeApps.push({ name, imports });
    if (imports.some(spec => spec.endsWith('runtime/wrist.js'))) wristApps.push(name);
    if (imports.some(spec => spec.endsWith('runtime/shell.js'))) shellApps.push(name);
  }

  check('at least the r392-r395 wrist apps import a runtime module', () => {
    for (const name of ['contacts_card', 'contacts_list', 'app_manager', 'inbox_swipe', 'files', 'wordle', 'wordring']) {
      assert.ok(runtimeApps.some(app => app.name === name), `missing runtime import in ${name}`);
    }
    assert.ok(shellApps.length >= 40, `expected the shell-importing long tail, got ${shellApps.length}`);
  });

  /* Every importing app bundles through the editor protocol, with the module
   * body inlined and no import statement left behind. */
  check(`editor bundle: ${runtimeApps.length} runtime-importing apps`, async () => {
    for (const { name, imports } of runtimeApps) {
      const source = read(`examples/${name}/app.js`);
      const code = await bundleEditor(source, modules);
      assert.ok(!/(^|\n)\s*import\s*[{('"*]/.test(code), `${name}: import survived the bundle`);
      for (const spec of imports) {
        const marker = spec.endsWith('runtime/wrist.js') ? 'lume.ui.wrist' : 'lume.ui.shell';
        assert.ok(code.includes(marker), `${name}: bundled output lacks ${marker}`);
      }
      assert.ok(Buffer.byteLength(code) > 0, `${name}: empty bundle`);
    }
  });

  /* Byte-identity for a plain app: the plugin must not change the output of a
   * source with no runtime import, and two runs must be deterministic. */
  const counter = read('examples/counter/app.js');
  check('plain app (counter) editor output is deterministic and plugin-neutral', async () => {
    const first = await bundleEditor(counter, modules);
    const second = await bundleEditor(counter, modules);
    const withoutPlugin = await build({
      stdin: { contents: counter, sourcefile: 'app.js', loader: 'js' },
      bundle: true, write: false, format: 'iife', platform: 'neutral', target: 'es2020', logLevel: 'silent',
    });
    assert.equal(first, second, 'non-deterministic editor output');
    assert.equal(first, withoutPlugin.outputFiles[0].text, 'plugin changed a plain app bundle');
  });

  /* The committed product is built from the file path with minify+utf8; the
   * editor path must still produce the same bytes for a plain app. */
  check('plain app (counter) editor output matches the committed playground product', async () => {
    const sandbox = { window: { LUME_APPS: {} } };
    vm.runInNewContext(read('website/playground/apps/counter.js'), sandbox);
    const committed = sandbox.window.LUME_APPS.counter;
    assert.equal(typeof committed, 'string', 'missing committed counter product');
    const editor = await build({
      stdin: { contents: counter, sourcefile: 'app.js', loader: 'js' },
      bundle: true, write: false, format: 'iife', platform: 'neutral', target: 'es2020',
      minify: true, charset: 'utf8', logLevel: 'silent', plugins: [runtimeModulePlugin(modules)],
    });
    assert.equal(editor.outputFiles[0].text, committed, 'editor and build.mjs disagree on counter');
  });

  /* Negative: an unknown runtime module must fail loudly, not silently fall
   * back to an unresolved or empty module. */
  check('negative: unknown runtime module still errors', async () => {
    const source = "import '../../runtime/nope.js';\n";
    const message = await bundleError(source, modules);
    assert.match(message, /runtime\/nope\.js/, `unexpected error: ${message}`);
  });

  check('negative: missing LUME_MODULES reports the module path', async () => {
    const message = await bundleError("import '../../runtime/wrist.js';\n", {});
    assert.match(message, /runtime module unavailable in the editor: runtime\/wrist\.js/, message);
  });

  check('negative: unrelated missing local import still errors', async () => {
    const message = await bundleError("import './not-here.js';\n", modules);
    assert.match(message, /not-here\.js/, `unexpected error: ${message}`);
  });

  let failed = 0;
  for (const item of cases) {
    try {
      await item.fn();
      console.log(`PASS ${item.name}`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${item.name}`);
      console.log(`     ${String(error && error.message || error).split('\n').join('\n     ')}`);
    }
  }
  console.log(`\n${cases.length - failed}/${cases.length} passed`);
  console.log(`runtime-importing apps: ${runtimeApps.length} (wrist ${wristApps.length}: ${wristApps.join(', ')}; shell ${shellApps.length})`);
  process.exit(failed ? 1 : 0);
})().catch(error => {
  console.error(error);
  process.exit(1);
});
