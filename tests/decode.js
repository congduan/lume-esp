// Compile a host QuickJS runner against the exact firmware decode / imgscale /
// RGB565A8 sources, then run marshalling, chain, error and bit-pattern cases.
// Only the PNG codec is shimmed (see tests/decode_host.c); no third-party dep.
const {spawnSync} = require('node:child_process');
const path = require('node:path');
const {buildHostBinary} = require('./lib/qjs_host_build');
const root = path.resolve(__dirname, '..');
const built = buildHostBinary({
  name: 'decode_host',
  driverPath: path.join(root, 'tests/decode_host.c'),
  sources: [
    path.join(root, 'firmware/components/lume-engine/lume_image_decode.c'),
    path.join(root, 'firmware/components/lume-engine/lume_imgscale.c'),
    path.join(root, 'firmware/components/lume-engine/lume_image_pixels.c'),
  ],
  cflags: ['-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char'],
  includeDirs: [path.join(root, 'firmware/components/lume-engine/include')],
  ldflags: ['-lm', '-lpthread', '-ldl', '-lz'],
});
try {
  const r = spawnSync(built.binPath, [path.join(__dirname, 'lib/decode_cases.js')], {stdio: 'inherit'});
  process.exitCode = r.status || 0;
} finally {
  built.cleanup();
}
