// Compile a host QuickJS runner against the exact firmware DSP source, then
// run numerical/contract/offset/perf cases in the same engine (fft.js precedent).
const {spawnSync} = require('node:child_process');
const path = require('node:path');
const {buildHostBinary} = require('./lib/qjs_host_build');
const root = path.resolve(__dirname, '..');
const built = buildHostBinary({
  name: 'dsp_host',
  driverPath: path.join(root, 'tests/dsp_host.c'),
  sources: [path.join(root, 'firmware/components/lume-engine/lume_dsp.c')],
  cflags: ['-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char'],
  extraHeaders: {'sdkconfig.h': '#define CONFIG_LUME_PERF_PROFILE 0\n'},
  ldflags: ['-lm', '-lpthread', '-ldl'],
});
try {
  const r = spawnSync(built.binPath, [path.join(__dirname, 'lib/dsp_cases.js')], {stdio: 'inherit'});
  process.exitCode = r.status || 0;
} finally {
  built.cleanup();
}
