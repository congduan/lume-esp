# r282 task A — SPH viscosity correction

The existing velocity recovery overwrote viscosity impulses. The fix retains
position-delta velocity recovery, because pressure relaxation needs to contribute
to velocity, and accumulates pairwise viscosity in a preallocated flat buffer
before adding it to recovered velocity. The `old` position buffer remains in use.
The approaching-pair sign was also reversed: with the normal from particle j
to i, approaching pairs have negative relative normal speed. The impulse now
reduces that speed and preserves equal and opposite pair changes.

`tests/fluid_sph.js` compares sigma=1 with sigma=0, beta=0 for a deterministic
pair: one step differs in both velocities, and after eight steps under constant
external acceleration the approaching particle has a lower final speed and
relative speed converges. This is a local pair assertion, not a claim that
internal viscosity reduces whole-fluid center-of-mass speed under uniform force.

The first full sweep found the expected checked-in playground source mismatch
(`tests/playground_manifest.js`). `node tools/playground/build.mjs` refreshed
the source map, standalone source and bundle; the manifest check then passed.
The complete rerun raw output is `artifacts/r282/task-a-tests-rerun.txt`;
the initial diagnostic is retained in `artifacts/r282/task-a-tests.txt`.
Hardware behavior remains unverified.
