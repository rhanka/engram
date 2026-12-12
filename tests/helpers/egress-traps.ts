// L08c (NOTE-D-L08 s4): the offline zero-egress boundary. Every trap records the
// attempt first and throws second, so a production path that swallows a transport
// failure still leaves the attempt in the ledger.
//
// Two layers, chosen by what can capture a surface early (L08c fix r1, B2):
// module surfaces (`node:child_process`, `node:worker_threads`, `node:dns` and the
// separate `node:dns/promises` entrypoint) are replaced at module registration by
// the `vi.mock` factories below, so the named export, the default export object
// (the CJS `module.exports`, whose methods a patch of the namespace never reaches)
// and any binding acquired at module load are traps; prototype surfaces
// (`net.Socket.prototype.connect`, the one connect path under net, tls, http,
// https and http2, and `dgram.Socket`) are patched on the shared prototype for one
// test body, so an instance created during the window cannot reach the real method
// through any module binding.
import dgram from "node:dgram";
import net from "node:net";

const attempts: string[] = [];

/** Record one egress or spawn attempt, then throw. */
export function recordEgress(surface: string): never {
  attempts.push(surface);
  throw new Error(`egress trap: ${surface}`);
}

/** Every attempt recorded so far, in order. */
export const egressAttempts = (): readonly string[] => [...attempts];

/** Forget recorded attempts; installed traps stay installed. */
export function resetEgressAttempts(): void {
  attempts.length = 0;
}

export interface EgressTraps {
  readonly attempts: () => readonly string[];
  readonly restore: () => void;
}

/** A `function` (not an arrow) keeps the trap constructible: `new Worker(...)` must reach it. */
const trapAt = (surface: string): (() => never) =>
  function trappedSurface(): never {
    return recordEgress(surface);
  };

/** A namespace, a CJS `module.exports` object or a nested API object (`dns.promises`). */
const isModuleObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === null || prototype === Object.prototype;
};

/** Trap every function member, recursing one level into nested API objects. */
function trapMembers(actual: Record<string, unknown>, moduleLabel: string): Record<string, unknown> {
  const trapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(actual)) {
    const surface = `${moduleLabel}.${name}`;
    if (typeof value === "function") {
      trapped[name] = trapAt(surface);
    } else if (isModuleObject(value)) {
      trapped[name] = trapMembers(value, surface);
    } else {
      trapped[name] = value;
    }
  }
  return trapped;
}

/**
 * `vi.mock` factory body for a builtin: the namespace, its default export object
 * and one level of nested API objects all carry recording traps. The factory runs
 * when the module graph loads, so a binding captured at module scope — before any
 * trap window opens — is already a trap.
 */
export function trapModule<T extends object>(actual: T, moduleLabel: string): T {
  const namespace = actual as Record<string, unknown>;
  const moduleExports = isModuleObject(namespace.default) ? namespace.default : namespace;
  const trapped = trapMembers(namespace, moduleLabel);
  trapped.default = trapMembers(moduleExports, moduleLabel);
  return trapped as T;
}

/** `vi.mock("node:child_process", ...)` factory: no spawn, no exec, no fork, named or default. */
export const childProcessTrap = <T extends object>(actual: T): T => trapModule(actual, "node:child_process");

/** `vi.mock("node:worker_threads", ...)` factory: no worker thread, named or default. */
export const workerThreadsTrap = <T extends object>(actual: T): T => trapModule(actual, "node:worker_threads");

/** `vi.mock("node:dns", ...)` factory: no resolver, no `lookup`, named or default. */
export const dnsTrap = <T extends object>(actual: T): T => trapModule(actual, "node:dns");

/**
 * `vi.mock("node:dns/promises", ...)` factory (L08c fix r2, B2): the promise
 * resolver is its own module entrypoint as well as a property of `node:dns`, so a
 * transitive `import { lookup } from "node:dns/promises"` — or the bare
 * `dns/promises` — would otherwise reach the real resolver. Both entrypoints
 * share one label: Node serves one module under both spellings.
 */
export const dnsPromisesTrap = <T extends object>(actual: T): T => trapModule(actual, "node:dns/promises");

/** `vi.mock("../src/scrap/mesh-host.js", ...)` factory: the judge mesh door records and refuses. */
export function meshDoorTrap(): Record<string, unknown> {
  return {
    createScrapMeshClient: trapAt("scrap/mesh-host.createScrapMeshClient"),
    preflightMeshAlias: trapAt("scrap/mesh-host.preflightMeshAlias"),
  };
}

/** Replace one property by a recording trap and keep the exact descriptor for the restore. */
function patchValue(target: object, key: string, surface: string, restores: (() => void)[]): void {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: descriptor?.enumerable ?? false,
    writable: true,
    value: trapAt(surface),
  });
  restores.push(() => {
    if (descriptor === undefined) {
      Reflect.deleteProperty(target, key);
      return;
    }
    Object.defineProperty(target, key, descriptor);
  });
}

/** Trap every in-process egress surface for one test body, and restore the exact descriptors. */
export function installEgressTraps(): EgressTraps {
  const restores: (() => void)[] = [];
  patchValue(globalThis, "fetch", "fetch", restores);
  patchValue(globalThis, "WebSocket", "WebSocket", restores);
  patchValue(net.Socket.prototype, "connect", "net.Socket.connect", restores);
  patchValue(dgram.Socket.prototype, "send", "dgram.Socket.send", restores);
  patchValue(dgram.Socket.prototype, "connect", "dgram.Socket.connect", restores);
  return {
    attempts: egressAttempts,
    restore: () => {
      for (const undo of [...restores].reverse()) {
        undo();
      }
    },
  };
}
