// L08c (NOTE-D-L08 s4): the offline zero-egress boundary. Every trap records the
// attempt first and throws second, so a production path that swallows a transport
// failure still leaves the attempt in the ledger. In-process surfaces (fetch,
// net.Socket.prototype.connect — the one connect path under http, https and tls,
// dns.lookup) are patched for the duration of a test body; module surfaces
// (node:child_process, node:worker_threads, the scrap mesh host) are replaced by
// the factories below, because only a hoisted `vi.mock` reaches a builtin.
import dns from "node:dns";
import net from "node:net";
import { vi } from "vitest";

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

/** Replace every function export by a recording trap, keeping the module's other exports. */
export function trapFunctions<T extends object>(actual: T, moduleLabel: string): T {
  const copy: Record<string, unknown> = { ...actual };
  for (const [name, value] of Object.entries(copy)) {
    if (typeof value === "function") {
      // A `function` (not an arrow) keeps the export constructible: `new Worker(...)` must
      // reach the trap rather than fail on a non-constructor.
      copy[name] = function trappedSurface(): never {
        return recordEgress(`${moduleLabel}.${name}`);
      };
    }
  }
  return copy as T;
}

/** `vi.mock("node:child_process", ...)` factory: no spawn, no exec, no fork. */
export const childProcessTrap = <T extends object>(actual: T): T => trapFunctions(actual, "node:child_process");

/** `vi.mock("node:worker_threads", ...)` factory: no worker thread. */
export const workerThreadsTrap = <T extends object>(actual: T): T => trapFunctions(actual, "node:worker_threads");

/** `vi.mock("../src/scrap/mesh-host.js", ...)` factory: the judge mesh door records and refuses. */
export function meshDoorTrap(): Record<string, unknown> {
  const door = (surface: string) => (): never => recordEgress(surface);
  return {
    createScrapMeshClient: door("scrap/mesh-host.createScrapMeshClient"),
    preflightMeshAlias: door("scrap/mesh-host.preflightMeshAlias"),
  };
}

function patchMethod(target: object, key: string, surface: string, restores: (() => void)[]): void {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  const trap = (): never => recordEgress(surface);
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: descriptor?.enumerable ?? false,
    writable: true,
    value: trap,
  });
  restores.push(() => {
    if (descriptor === undefined) {
      Reflect.deleteProperty(target, key);
      return;
    }
    Object.defineProperty(target, key, descriptor);
  });
}

/** Trap fetch, every socket connect and every DNS lookup for one test body. */
export function installEgressTraps(): EgressTraps {
  const restores: (() => void)[] = [];
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((() => recordEgress("fetch")) as unknown as typeof fetch);
  restores.push(() => fetchSpy.mockRestore());
  patchMethod(net.Socket.prototype, "connect", "net.Socket.connect", restores);
  patchMethod(dns, "lookup", "dns.lookup", restores);
  patchMethod(dns.promises, "lookup", "dns.promises.lookup", restores);
  return {
    attempts: egressAttempts,
    restore: () => {
      for (const undo of [...restores].reverse()) {
        undo();
      }
    },
  };
}
