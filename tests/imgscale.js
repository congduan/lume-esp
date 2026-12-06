// Compile a host QuickJS runner against the exact firmware imgscale source,
// then run correctness, offset-view, error-code and perf cases in that engine.
const {spawnSync} = require('node:child_process');
const path = require('node:path');
const {buildHostBinary} = require('./lib/qjs_host_build');
const root = path.resolve(__dirname, '..');
const built = buildHostBinary({
  name: 'imgscale_host',
  driverPath: path.join(root, 'tests/imgscale_host.c'),
  sources: [path.join(root, 'firmware/components/lume-engine/lume_imgscale.c')],
  cflags: ['-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char'],
  includeDirs: [path.join(root, 'firmware/components/lume-engine/include')],
  ldflags: ['-lm', '-lpthread', '-ldl'],
});
try {
  const r = spawnSync(built.binPath, [path.join(__dirname, 'lib/imgscale_cases.js')], {stdio: 'inherit'});
  process.exitCode = r.status || 0;
} finally {
  built.cleanup();
}
