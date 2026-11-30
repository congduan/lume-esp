// r258 host harness: compile the SAME portable frame codec (lume_frame.c) the
// firmware links and run tests/usb_reliability.c. Node entry so it participates
// in the standard `for t in tests/*.js` regression sweep. No board needed.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-r258-usb-'));
try {
  const cc = process.env.CC || 'cc';
  const bin = path.join(scratch, 'usb_reliability');
  let r = spawnSync(cc, [
    '-std=c11', '-Wall', '-Wextra', '-Werror',
    `-I${path.join(root, 'firmware/components/lume-hotreload/include')}`,
    path.join(__dirname, 'usb_reliability.c'),
    path.join(root, 'firmware/components/lume-hotreload/lume_frame.c'),
    '-o', bin,
  ], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
  r = spawnSync(bin, [], { stdio: 'inherit' });
  process.exitCode = r.status || 0;
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
