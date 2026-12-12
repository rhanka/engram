// L08c fix r1 (B2): bindings captured at module scope, i.e. before any trap
// window opens. Every one of them must already be a trap, which holds only if the
// builtin is replaced at module registration (`vi.mock`) rather than patched
// inside the test body. Both import forms are captured: a named export, a bare
// specifier, and the default export object (the CJS `module.exports`, whose
// methods survive a namespace patch untouched).
//
// L08c fix r2 (B2): the promise resolver is reachable three ways — `dns.promises`
// through the parent module, the `node:dns/promises` entrypoint and its bare
// `dns/promises` spelling — and each one is captured here.
import childProcess from "node:child_process";
import { execFileSync } from "child_process";
import dns from "node:dns";
import { lookup } from "node:dns";
import nodeDnsPromises from "node:dns/promises";
import { lookup as nodeDnsPromisesLookup } from "node:dns/promises";
import bareDnsPromises from "dns/promises";
import workerThreads, { Worker } from "worker_threads";

export const earlyBindings = {
  bareNamedExecFileSync: execFileSync,
  defaultExecFileSync: childProcess.execFileSync,
  defaultSpawn: childProcess.spawn,
  namedLookup: lookup,
  defaultLookup: dns.lookup,
  promiseLookup: dns.promises.lookup,
  promisesEntryNamedLookup: nodeDnsPromisesLookup,
  promisesEntryDefaultLookup: nodeDnsPromises.lookup,
  barePromisesEntryDefaultLookup: bareDnsPromises.lookup,
  namedWorker: Worker,
  defaultWorker: workerThreads.Worker,
} as const;
