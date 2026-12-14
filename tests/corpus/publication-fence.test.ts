import { fork, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { build } from "tsup";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  acquireCorpusHeadFence,
  CORPUS_HEAD_TICKETS,
  CorpusFenceRefusal,
  isCorpusHeadPath,
  withCorpusHeadFence,
  type CorpusHeadFence,
} from "../../src/storage/publication-fence.js";

/**
 * The identity fault injector. A permissions fault on `/proc/<pid>/stat` (EACCES, the
 * `hidepid` case) cannot be produced without root, so it is injected at the read: when
 * `pid` is set, that one stat file fails to read and every other read is the real one.
 */
const unreadable = vi.hoisted(() => ({ pid: 0 }));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const readFileSync = ((file: unknown, options?: unknown) => {
    if (unreadable.pid !== 0 && String(file) === `/proc/${unreadable.pid}/stat`) {
      throw Object.assign(new Error(`EACCES: permission denied, open '${String(file)}'`), { code: "EACCES" });
    }
    return (actual.readFileSync as (path: unknown, settings?: unknown) => unknown)(file, options);
  }) as typeof actual.readFileSync;
  return { ...actual, readFileSync };
});

const REPO = process.cwd();

/** The corpus head path of one (scope, purpose): the only path the fence accepts. */
function headPath(root: string, scope = "graphlm", purpose = "pilot"): string {
  return join(root, "corpus", "heads", scope, purpose, "head.json");
}

/** The ticket directory the fence keeps beside the head it protects. */
function ticketsOf(path: string): string {
  return `${path}${CORPUS_HEAD_TICKETS}`;
}

/** Live tickets, i.e. the `.json` files a holder publishes. */
function tickets(path: string): string[] {
  const dir = ticketsOf(path);
  return existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".json")) : [];
}

/** The Linux process birth identity of one pid, read outside the module under test. */
function birthOfPid(pid: number): string {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
}

/** The published ticket of one pid, parsed: the unit of every acquisition assertion. */
function ticketOf(path: string, pid: number | undefined): { choosing: boolean; number: number } {
  const file = tickets(path).find((name) => name.startsWith(`${pid}-`));
  if (file === undefined) throw new Error(`no ticket of pid ${pid} at ${path}`);
  return JSON.parse(readFileSync(join(ticketsOf(path), file), "utf8"));
}

const scratch: string[] = [];
const children: ChildProcess[] = [];
afterEach(() => {
  unreadable.pid = 0;
  while (children.length > 0) children.pop()?.kill("SIGKILL");
  while (scratch.length > 0) rmSync(scratch.pop() as string, { recursive: true, force: true });
});

function workdir(): string {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(REPO, ".tmp", "c00-fence-"));
  scratch.push(dir);
  return dir;
}

/**
 * Two real OS processes contend at the same head path. Each holder publishes a marker
 * inside its critical section and samples the marker directory until it releases, so an
 * overlap is observed by both holders instead of being inferred from the elapsed time.
 */
const WORKER = `
import { appendFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { acquireCorpusHeadFence } from "./fence.mjs";

const [mode, headPath, id, markers, report] = process.argv.slice(2);
const go = new Promise((done) => process.once("message", (message) => { if (message === "go") done(); }));
process.send("ready");
await go;
const fence = await acquireCorpusHeadFence(headPath, { timeoutMs: 20000 });
if (mode === "hold") {
  process.send("held");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
} else {
  mkdirSync(markers, { recursive: true });
  const mine = join(markers, id + ".holder");
  writeFileSync(mine, String(process.pid));
  let peak = 1;
  const until = Date.now() + 40;
  while (Date.now() < until) {
    peak = Math.max(peak, readdirSync(markers).filter((file) => file.endsWith(".holder")).length);
  }
  rmSync(mine, { force: true });
  fence.release();
  appendFileSync(report, JSON.stringify({ id: id, peak: peak }) + "\\n");
}
process.disconnect();
process.exit(0);
`;

let bundle = "";

beforeAll(async () => {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  bundle = mkdtempSync(join(REPO, ".tmp", "c00-fence-worker-"));
  await build({
    entry: { fence: join(REPO, "src/storage/publication-fence.ts") },
    outDir: bundle,
    config: false,
    bundle: true,
    format: ["esm"],
    platform: "node",
    silent: true,
    dts: false,
    outExtension: () => ({ js: ".mjs" }),
  });
  writeFileSync(join(bundle, "worker.mjs"), WORKER);
}, 120_000);

afterAll(() => {
  rmSync(bundle, { recursive: true, force: true });
});

/**
 * Fork the worker. `ready` resolves once the child waits at the barrier; `holding` resolves
 * only on the child's own `held` report, sent once its ticket is fully acquired — a ticket
 * that is still `choosing` is published by a process that holds nothing yet.
 */
function start(mode: "race" | "hold", path: string, id: string, markers: string, report: string) {
  const child = fork(join(bundle, "worker.mjs"), [mode, path, id, markers, report], {
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  children.push(child);
  let stderr = "";
  child.stderr?.on("data", (data) => { stderr += String(data); });
  const ready = new Promise<void>((done) => {
    child.on("message", (message) => { if (message === "ready") done(); });
  });
  const holding = new Promise<void>((done) => {
    child.on("message", (message) => { if (message === "held") done(); });
  });
  const exited = new Promise<number | null>((done, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => {
      if (code !== 0 && code !== null) reject(new Error(`worker ${id} exited ${code}: ${stderr}`));
      else done(code);
    });
  });
  return { child, ready, holding, exited, go: () => child.send("go") };
}

async function settle(milliseconds: number): Promise<void> {
  await new Promise((done) => setTimeout(done, milliseconds));
}

describe("corpus publication fence", () => {
  it("is a fence for corpus head paths only", async () => {
    const root = workdir();
    const accepted = headPath(root);
    expect(isCorpusHeadPath(accepted)).toBe(true);
    expect(isCorpusHeadPath(join(".tmp", "c00-fence", "heads", "graphlm", "pilot", "head.json"))).toBe(true);

    for (const refused of [
      join(root, "corpus", "heads", "graphlm", "pilot", "manifest.json"),
      join(root, "corpus", "heads", "graphlm", "head.json"),
      join(root, "corpus", "heads", "graphlm", "pilot", "audit", "head.json"),
      join(root, "corpus", "manifests", "graphlm", "pilot.json"),
      join(root, "corpus", "heads", "graphlm", "pilot"),
      ticketsOf(accepted),
    ]) expect(isCorpusHeadPath(refused)).toBe(false);

    await expect(acquireCorpusHeadFence(join(root, "corpus", "manifests", "pilot.json")))
      .rejects.toMatchObject({ code: "NOT_A_CORPUS_HEAD_PATH" });
    await expect(acquireCorpusHeadFence(join(root, "corpus", "heads", "graphlm", "pilot")))
      .rejects.toBeInstanceOf(CorpusFenceRefusal);
    expect(existsSync(ticketsOf(join(root, "corpus", "manifests", "pilot.json")))).toBe(false);

    const fence = await acquireCorpusHeadFence(accepted);
    expect(fence.headPath).toBe(resolve(accepted));
    expect(tickets(accepted)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    fence.release();
    expect(tickets(accepted)).toEqual([]);
  });

  it("serializes two OS processes that race at one head path", async () => {
    const root = workdir();
    const path = headPath(root);
    const markers = join(root, "markers");
    const report = join(root, "reports.ndjson");
    const a = start("race", path, "a", markers, report);
    const b = start("race", path, "b", markers, report);
    await Promise.all([a.ready, b.ready]);
    a.go();
    b.go();
    expect(await Promise.all([a.exited, b.exited])).toEqual([0, 0]);

    const reports = readFileSync(report, "utf8").trim().split("\n")
      .map((line): { id: string; peak: number } => JSON.parse(line));
    expect(reports.map((entry) => entry.id).sort()).toEqual(["a", "b"]);
    // Both holders entered, and neither ever saw the other inside the fence with it.
    expect(reports.map((entry) => entry.peak)).toEqual([1, 1]);
    expect(readdirSync(markers)).toEqual([]);
    expect(tickets(path)).toEqual([]);
  });

  it("lets independent head paths make progress", async () => {
    const root = workdir();
    const heldPath = headPath(root, "graphlm", "pilot");
    const other = headPath(root, "graphlm", "audit");
    const third = headPath(root, "engram", "pilot");
    const holder = start("hold", heldPath, "holder", join(root, "markers"), join(root, "reports.ndjson"));
    await holder.ready;
    holder.go();
    try {
      // The barrier is a completed acquisition, not any published ticket.
      await holder.holding;
      expect(ticketOf(heldPath, holder.child.pid)).toMatchObject({ choosing: false });
      // A live holder of one head path never blocks another head path, in this process...
      const started = Date.now();
      const fence: CorpusHeadFence = await acquireCorpusHeadFence(other, { timeoutMs: 2000 });
      expect(Date.now() - started).toBeLessThan(1000);
      // ...nor in another: a second, independent path is acquired while the first is held.
      await withCorpusHeadFence(third, async () => { expect(tickets(third)).toHaveLength(1); }, { timeoutMs: 2000 });
      expect(tickets(third)).toEqual([]);
      expect(tickets(heldPath)).toHaveLength(1);
      fence.release();
      expect(tickets(other)).toEqual([]);
    } finally {
      holder.child.kill("SIGKILL");
    }
  });

  it("recovers a killed ticket holder", async () => {
    const root = workdir();
    const path = headPath(root);
    const holder = start("hold", path, "doomed", join(root, "markers"), join(root, "reports.ndjson"));
    await holder.ready;
    holder.go();
    try {
      // Only a holder that reports its own completed acquisition is killed below.
      await holder.holding;
      const doomed = ticketOf(path, holder.child.pid);
      expect(doomed.choosing).toBe(false);
      let settled = false;
      const waiting = acquireCorpusHeadFence(path, { timeoutMs: 15_000 });
      void waiting.then(() => { settled = true; });
      await settle(80);
      expect(settled).toBe(false);
      expect(tickets(path)).toHaveLength(2);

      holder.child.kill("SIGKILL");
      await holder.exited;
      const fence = await waiting;
      expect(settled).toBe(true);
      expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
      fence.release();
      expect(tickets(path)).toEqual([]);
    } finally {
      holder.child.kill("SIGKILL");
    }
  });

  it("disregards a ticket whose Linux process identity no longer matches", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });
    // A live pid whose birth identity is foreign: the pid was reused, the holder is gone.
    writeFileSync(join(dir, `${process.pid}-reused.json`), JSON.stringify({ pid: process.pid, birth: "1", choosing: false, number: 0 }));
    // A ticket nobody can read is dead by definition.
    writeFileSync(join(dir, "truncated.json"), "{");

    const started = Date.now();
    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("refuses a ticket whose process identity cannot be read instead of evicting its holder", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });
    // A live holder of another user under hidepid: its pid exists, its stat file is EACCES.
    const live = process.ppid;
    const name = `${live}-holder.json`;
    writeFileSync(join(dir, name), JSON.stringify({ pid: live, birth: birthOfPid(live), choosing: false, number: 1 }));

    unreadable.pid = live;
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
      .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
    // Uncertainty is never death: the live holder keeps its ticket and no ticket of ours stays.
    expect(tickets(path)).toEqual([name]);

    unreadable.pid = 0;
    rmSync(join(dir, name), { force: true });
    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("refuses a malformed live ticket instead of admitting it into the bakery order", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });
    // The counter-example: a live pid with its true birth and no `number`, so a bakery
    // maximum is NaN and every ordering comparison against a real holder is false.
    const name = `${process.pid}-malformed.json`;
    writeFileSync(join(dir, name), JSON.stringify({ pid: process.pid, birth: birthOfPid(process.pid), choosing: false }));

    await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
      .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
    // Exclusion is preserved: the unorderable ticket is neither admitted nor evicted.
    expect(tickets(path)).toEqual([name]);

    // The same defect as a non-finite bound: `1e999` parses to Infinity and never orders.
    const unbounded = `${process.pid}-unbounded.json`;
    writeFileSync(join(dir, unbounded), `{"pid":${process.pid},"birth":${JSON.stringify(birthOfPid(process.pid))},"choosing":false,"number":1e999}`);
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
      .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
    expect(tickets(path).sort()).toEqual([name, unbounded]);

    for (const stale of [name, unbounded]) rmSync(join(dir, stale), { force: true });
    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
  });

  it("blocks on a live ticket that is still choosing, which is no acquisition", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });
    // A published ticket of a live process that has not finished choosing: it is visible,
    // it must block contenders, and it is not a holder.
    const name = `${process.pid}-choosing.json`;
    writeFileSync(join(dir, name), JSON.stringify({ pid: process.pid, birth: birthOfPid(process.pid), choosing: true, number: 0 }));

    expect(tickets(path)).toEqual([name]);
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 60 }))
      .rejects.toMatchObject({ code: "FENCE_TIMEOUT" });

    rmSync(join(dir, name), { force: true });
    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("refuses options that cannot bound the wait", async () => {
    const root = workdir();
    const path = headPath(root);
    for (const options of [
      { timeoutMs: Number.NaN },
      { timeoutMs: Number.POSITIVE_INFINITY },
      { timeoutMs: -1 },
      { pollMs: 0 },
      { pollMs: Number.NaN },
    ]) {
      await expect(acquireCorpusHeadFence(path, options)).rejects.toBeInstanceOf(CorpusFenceRefusal);
      await expect(acquireCorpusHeadFence(path, options)).rejects.toMatchObject({ code: "FENCE_OPTIONS_INVALID" });
    }
    // A refused option publishes no ticket, so no directory is even created.
    expect(existsSync(ticketsOf(path))).toBe(false);

    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 0, pollMs: 1 });
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("bounds the wait on a held head path and releases the ticket after a throw", async () => {
    const root = workdir();
    const path = headPath(root);
    const fence = await acquireCorpusHeadFence(path);
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 60 }))
      .rejects.toMatchObject({ code: "FENCE_TIMEOUT" });
    fence.release();
    expect(tickets(path)).toEqual([]);

    await expect(withCorpusHeadFence(path, async () => {
      expect(tickets(path)).toHaveLength(1);
      throw new Error("work failed");
    })).rejects.toThrow("work failed");
    expect(tickets(path)).toEqual([]);

    const again = await acquireCorpusHeadFence(path, { timeoutMs: 500 });
    expect(tickets(path)).toHaveLength(1);
    again.release();
  });
});
