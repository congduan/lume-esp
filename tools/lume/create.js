import { mkdir, writeFile, access } from 'node:fs/promises';
import { basename, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const cliPath = resolve(repoRoot, 'tools/lume/lume.js');
const simulatorPath = resolve(repoRoot, 'tools/simulator/sim.js');
const typesPath = resolve(repoRoot, 'runtime/types/lume.d.ts');

/* JSON paths and shell command lines both prefer forward slashes on every host. */
const posix = p => p.split('\\').join('/');

const appTs = `// Lume injects these globals after its prelude loads. Types come from
// runtime/types/lume.d.ts in the Lume repo checkout (see README.md).
const taps = signal<number>(0);
const doubled = (): number => taps() * 2;

View(
  {
    style: {
      display: 'flex', flexDirection: 'column',
      justifyContent: 'center', alignItems: 'center',
      width: '100%', height: '100%', gap: 16,
      background: '#0B1E3F',
    },
  },
  [
    Text({ text: () => 'Taps: ' + taps(), style: { fontSize: 32 } }),
    Text({ text: () => 'Doubled: ' + doubled(), style: { fontSize: 20 } }),
    Button({ title: '+1', onPress: () => taps.set(taps() + 1) }),
    Button({ title: 'Reset', onPress: () => taps.set(0) }),
  ],
);
`;

const appReadme = (cli, types) => `# Your first Lume app

Created by \`lume create\`. The entry point is \`app.ts\`: plain TypeScript,
bundled by esbuild and rendered by the Lume runtime. No C toolchain and no
rebuild-and-flash cycle for UI changes.

Lume injects \`signal\`, \`View\`, \`Text\`, \`Button\` (and the \`lume.*\` namespaces)
as globals after its embedded prelude loads. You do not import them.

## Before you start

From the Lume repository checkout, once:

\`\`\`bash
npm ci --prefix tools/lume
\`\`\`

Node.js 18+ is required. Every command below runs from this folder.

## 1. Verify without a board

\`\`\`bash
npm run check
\`\`\`

This is a bundle-only check: it compiles \`app.ts\` and reports the byte count.
It needs no board and no emulator images. For the full check (emulator eval,
layout assertions and perf), run \`node "${cli}" check .\` from the repo checkout.

## 2. Preview in the browser

\`\`\`bash
npm run sim
\`\`\`

Open http://localhost:8765 . Saving \`app.ts\` reloads the page automatically:
the simulator watches the entry file. Edits in imported modules need a restart.

The online Playground Editor accepts JavaScript. To paste this \`app.ts\` there,
change \`signal<number>(0)\` to \`signal(0)\` and \`(): number =>\` to \`() =>\`,
then click Run. Keep \`app.ts\` for the CLI and local simulator.

## 3. Iterate on a board (requires a board already flashed with Lume firmware)

\`\`\`bash
node "${cli}" dev .
\`\`\`

Every save pushes a fresh bundle over USB Serial/JTAG. Interactive keys:
\`p\` pause, \`r\` resume, \`b\` back, \`Ctrl+C\` exit. Use
\`--port /dev/ttyACM0\` if the port is not detected automatically.

## 4. Push once

\`\`\`bash
node "${cli}" deploy .
\`\`\`

Installs the app on the board and launches it. Hot reload from \`dev\` only
touches memory, so an explicit \`deploy\` is what persists a change.

## Where do the types come from?

\`tsconfig.json\` includes \`${types}\`, the repository's public API contract.
It declares \`signal<T>\`, \`View\`, \`Text\`, \`Button\` and the \`lume.*\` namespaces
as globals. VS Code and other editors with a built-in TypeScript language
service pick it up automatically when this folder is opened.

\`npm ci --prefix tools/lume\` installs the CLI (esbuild, serialport, ...), **not**
TypeScript. To run \`tsc --noEmit\` from a terminal you need TypeScript installed
separately. \`skipLibCheck\` is enabled and the DOM lib is excluded because the
declaration file uses namespace names that newer TypeScript versions flag when
lib checking is on (this does not affect esbuild bundling or editor hints).

If the repository checkout moves, update the \`include\` path in
\`tsconfig.json\`; it is stored relative to this folder.

## Next steps

- \`docs/build.md\` - CLI, frame protocol, simulator and firmware build details.
- \`docs/for-react-devs.md\` - Lume concepts mapped to React.
- \`docs/agent-guide.md\` and \`docs/agent-prompts.md\` - build apps with an AI agent.
`;

export function template(dir) {
  const root = resolve(dir);
  return {
    'app.ts': appTs,
    'README.md': appReadme(posix(cliPath), posix(typesPath)),
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2020', module: 'ESNext', moduleResolution: 'Bundler',
        strict: true, noEmit: true, skipLibCheck: true, lib: ['ES2020'],
      },
      include: ['app.ts', posix(relative(root, typesPath))],
    }, null, 2) + '\n',
    '.gitignore': 'node_modules/\ndist/\n',
  };
}

export async function create(dir) {
  const root = resolve(dir);
  try { await access(root); throw new Error(`destination already exists: ${root}`); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  await mkdir(root, { recursive: true });
  const name = basename(root).toLowerCase().replace(/[^a-z0-9._-]/g, '-') || 'lume-app';
  const files = {
    ...template(root),
    'package.json': JSON.stringify({
      name, version: '0.1.0', private: true, type: 'module',
      scripts: {
        check: `node "${posix(cliPath)}" check . --no-emu`,
        sim: `node "${posix(simulatorPath)}" app.ts`,
      },
      lume: { entry: 'app.ts' },
    }, null, 2) + '\n',
  };
  await Promise.all(Object.entries(files).map(([file, data]) => writeFile(resolve(root, file), data, { flag: 'wx' })));
  return root;
}
