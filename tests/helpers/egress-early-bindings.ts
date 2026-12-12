// L08c fix r1 (B2): bindings captured at module scope, i.e. before any trap
// window opens. Every one of them must already be a trap, which holds only if the
// builtin is replaced at module registration (`vi.mock`) rather than patched
// inside the test body. Both import forms are captured: a named export, a bare
// specifier, and the default export object (the CJS `module.exports`, whose
// methods survive a namespace patch untouched).
import childProcess from "node:child_process";
import { execFileSync } from "child_process";
import dns from "node:dns";
import { lookup } from "node:dns";
import workerThreads, { Worker } from "worker_threads";

export const earlyBindings = {
  bareNamedExecFileSync: execFileSync,
  defaultExecFileSync: childProcess.execFileSync,
  defaultSpawn: childProcess.spawn,
  namedLookup: lookup,
  defaultLookup: dns.lookup,
  promiseLookup: dns.promises.lookup,
  namedWorker: Worker,
  defaultWorker: workerThreads.Worker,
} as const;
