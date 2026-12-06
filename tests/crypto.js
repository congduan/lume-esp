// Compile a host QuickJS runner against the exact firmware lume_crypto.c
// source plus the IDF mbedTLS minimal closure (sha256/md/aes), then run the
// NIST vectors, offset/error cases and host-only perf sample in that engine.
const {spawnSync} = require('node:child_process');
const path = require('node:path');
const {buildHostBinary, resolveMbedtlsRoot} = require('./lib/qjs_host_build');
const root = path.resolve(__dirname, '..');
// mbedTLS root: prefer LUME_MBEDTLS_ROOT (set by CI to a pinned upstream
// tarball, which has no ESP-IDF checkout), fall back to the local ESP-IDF
// component copy. The r91 minimal-config host build compiles the same five
// library sources from either; see tests.yml "Provision pinned mbedTLS".
const mb = resolveMbedtlsRoot();
const built = buildHostBinary({
  name: 'crypto_host',
  driverPath: path.join(root, 'tests/crypto_host.c'),
  sources: [path.join(root, 'firmware/components/lume-crypto/lume_crypto.c')],
  cflags: ['-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char'],
  mbedtls: {
    root: mb,
    configFile: 'r91_crypto_mbedtls_config.h',
    configIncludeDirs: [path.join(__dirname, 'lib')],
    sources: ['sha256.c', 'md.c', 'aes.c', 'platform_util.c', 'constant_time.c'],
  },
  ldflags: ['-lm', '-lpthread', '-ldl'],
});
try {
  const r = spawnSync(built.binPath, [path.join(__dirname, 'lib/crypto_cases.js')], {stdio: 'inherit'});
  process.exitCode = r.status || 0;
} finally {
  built.cleanup();
}
