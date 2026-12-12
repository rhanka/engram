// L08c fix r1 (B2): the discrimination controls for the traps themselves. Every
// in-process surface records before it egresses and the restore puts the exact
// original descriptor back; a binding captured at module load — before any trap
// window opens — is already a trap in both import forms (named export and default
// export object) and in both specifier forms (`node:` and bare), including the
// promise resolver reached through `dns.promises` and through its own
// `node:dns/promises` / `dns/promises` module entrypoints (fix r2, B2).
import dgram from "node:dgram";
import net from "node:net";
import { describe, expect, it, vi } from "vitest";
import { earlyBindings } from "./helpers/egress-early-bindings.js";
import { installEgressTraps, resetEgressAttempts } from "./helpers/egress-traps.js";

vi.mock("node:child_process", async (io) => (await import("./helpers/egress-traps.js")).childProcessTrap(await io<typeof import("node:child_process")>()));
vi.mock("child_process", async (io) => (await import("./helpers/egress-traps.js")).childProcessTrap(await io<typeof import("child_process")>()));
vi.mock("node:worker_threads", async (io) => (await import("./helpers/egress-traps.js")).workerThreadsTrap(await io<typeof import("node:worker_threads")>()));
vi.mock("worker_threads", async (io) => (await import("./helpers/egress-traps.js")).workerThreadsTrap(await io<typeof import("worker_threads")>()));
vi.mock("node:dns", async (io) => (await import("./helpers/egress-traps.js")).dnsTrap(await io<typeof import("node:dns")>()));
vi.mock("dns", async (io) => (await import("./helpers/egress-traps.js")).dnsTrap(await io<typeof import("dns")>()));
// The promise resolver is an entrypoint of its own, and Node serves it under both
// spellings; the pair is registered so neither spelling can reach the real resolver,
// whether or not the runner normalizes one to the other.
vi.mock("node:dns/promises", async (io) => (await import("./helpers/egress-traps.js")).dnsPromisesTrap(await io<typeof import("node:dns/promises")>()));
vi.mock("dns/promises", async (io) => (await import("./helpers/egress-traps.js")).dnsPromisesTrap(await io<typeof import("dns/promises")>()));

const probe = "/nonexistent/egress-probe";

describe("eval judge offline zero-egress boundary (L08c, NOTE-D-L08 s4)", () => {
  it("in_process_surfaces_record_before_egress_and_restore_exactly", () => {
    const realFetch = globalThis.fetch;
    const realConnect = net.Socket.prototype.connect;
    const traps = installEgressTraps();
    resetEgressAttempts();
    try {
      // Inside the window the real surfaces are gone; the finally puts them back byte for byte.
      expect(globalThis.fetch).not.toBe(realFetch);
      expect(net.Socket.prototype.connect).not.toBe(realConnect);
      // Loopback and reserved names only: an untrapped path must stay off the network.
      const socket = new net.Socket();
      expect(() => socket.connect({ host: "localhost", port: 9 })).toThrow("egress trap: net.Socket.connect");
      socket.destroy();
      expect(() => new WebSocket("ws://localhost:9/trap")).toThrow("egress trap: WebSocket");
      // A dgram socket with no handle: the trap throws before any datagram is built or sent.
      const udp = Object.create(dgram.Socket.prototype) as dgram.Socket;
      expect(() => udp.send("probe", 9, "localhost")).toThrow("egress trap: dgram.Socket.send");
      expect(() => udp.connect(9)).toThrow("egress trap: dgram.Socket.connect");
      expect(() => fetch("https://judge.invalid/verdict")).toThrow("egress trap: fetch");
      expect(traps.attempts()).toEqual([
        "net.Socket.connect", "WebSocket", "dgram.Socket.send", "dgram.Socket.connect", "fetch",
      ]);
    } finally {
      traps.restore();
    }
    expect(globalThis.fetch).toBe(realFetch);
    expect(net.Socket.prototype.connect).toBe(realConnect);
  });

  it("bindings_captured_before_the_window_are_traps_in_both_import_forms", () => {
    const cases = [
      ["bare named execFileSync", "node:child_process.execFileSync", () => earlyBindings.bareNamedExecFileSync(probe)],
      ["default execFileSync", "node:child_process.execFileSync", () => earlyBindings.defaultExecFileSync(probe)],
      ["default spawn", "node:child_process.spawn", () => earlyBindings.defaultSpawn(probe)],
      ["named lookup", "node:dns.lookup", () => earlyBindings.namedLookup("localhost", () => undefined)],
      ["default lookup", "node:dns.lookup", () => earlyBindings.defaultLookup("localhost", () => undefined)],
      ["promise lookup", "node:dns.promises.lookup", () => {
        void earlyBindings.promiseLookup("localhost").catch(() => undefined);
      }],
      ["promise entry named lookup", "node:dns/promises.lookup", () => {
        void earlyBindings.promisesEntryNamedLookup("localhost").catch(() => undefined);
      }],
      ["promise entry default lookup", "node:dns/promises.lookup", () => {
        void earlyBindings.promisesEntryDefaultLookup("localhost").catch(() => undefined);
      }],
      ["bare promise entry default lookup", "node:dns/promises.lookup", () => {
        void earlyBindings.barePromisesEntryDefaultLookup("localhost").catch(() => undefined);
      }],
      ["named Worker", "node:worker_threads.Worker", () => new earlyBindings.namedWorker("0", { eval: true })],
      ["default Worker", "node:worker_threads.Worker", () => new earlyBindings.defaultWorker("0", { eval: true })],
    ] as const;
    for (const [name, surface, call] of cases) {
      resetEgressAttempts();
      const traps = installEgressTraps();
      try {
        expect(call, name).toThrow(`egress trap: ${surface}`);
        expect(traps.attempts(), name).toEqual([surface]);
      } finally {
        traps.restore();
      }
    }
  });
});
