import { fork, spawnSync, type ChildProcess } from "node:child_process";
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
 * The identity fault injector. Neither an unreadable `/proc/<pid>/stat` (EACCES, the
 * `hidepid` restrictions of another user's process) nor its absence (ENOENT, `hidepid=2`)
 * can be produced without root, so it is injected at the read: when `pid` is set, that one
 * stat file fails with `code` and every other read is the real one.
 */
const unreadable = vi.hoisted(() => ({ pid: 0, code: "EACCES" }));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const readFileSync = ((file: unknown, options?: unknown) => {
    if (unreadable.pid !== 0 && String(file) === `/proc/${unreadable.pid}/stat`) {
      throw Object.assign(new Error(`${unreadable.code}: cannot read, open '${String(file)}'`), { code: unreadable.code });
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
  unreadable.code = "EACCES";
  vi.restoreAllMocks();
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

  it("confirms `/proc` absence with the kill probe instead of reading ENOENT as death", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });

    // A holder the kernel reports as gone for good: `/proc` answers ENOENT and the probe
    // answers ESRCH, which is the only proof of death the fence accepts.
    const reaped = spawnSync(process.execPath, ["-e", ""]);
    expect(reaped.pid).toBeTypeOf("number");
    writeFileSync(join(dir, `${reaped.pid}-reaped.json`),
      JSON.stringify({ pid: reaped.pid, birth: "1", choosing: false, number: 0 }));
    const first = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(tickets(path)).toEqual([basename(first.ticketPath)]);
    first.release();

    // A live holder hidden by `hidepid=2`: the same ENOENT, but the probe answers alive. Its
    // ticket is neither purged nor overtaken, so the acquisition refuses on the deadline.
    const live = process.ppid;
    const name = `${live}-hidden.json`;
    writeFileSync(join(dir, name),
      JSON.stringify({ pid: live, birth: birthOfPid(live), choosing: false, number: 1 }));
    unreadable.pid = live;
    unreadable.code = "ENOENT";
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 120 }))
      .rejects.toMatchObject({ code: "FENCE_TIMEOUT" });
    expect(tickets(path)).toEqual([name]);

    // EPERM is the other alive answer: the pid exists, only its identity is out of reach.
    const probe = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
    });
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 120 }))
      .rejects.toMatchObject({ code: "FENCE_TIMEOUT" });
    expect(tickets(path)).toEqual([name]);

    // Any other outcome is no verdict at all: no acquisition, and no eviction either.
    probe.mockImplementation(() => {
      throw Object.assign(new Error("EINVAL: invalid argument"), { code: "EINVAL" });
    });
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 120 }))
      .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
    expect(tickets(path)).toEqual([name]);
    probe.mockRestore();

    unreadable.pid = 0;
    rmSync(join(dir, name), { force: true });
    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("refuses a live ticket numbered outside the safe integers", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });
    const birth = JSON.stringify(birthOfPid(process.pid));

    // Two live holders of one pid whose number survives the parse: `1e999` is Infinity and
    // never orders, `2^53` is exact but has no successor, so a contender reuses its number.
    for (const number of ["1e999", "9007199254740992"]) {
      const name = `${process.pid}-${number}.json`;
      writeFileSync(join(dir, name), `{"pid":${process.pid},"birth":${birth},"choosing":false,"number":${number}}`);
      await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
        .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
      // Exclusion is preserved: the unbounded ticket is neither admitted nor evicted.
      expect(tickets(path)).toEqual([name]);
      rmSync(join(dir, name), { force: true });
    }

    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("refuses a successor past the safe integers instead of reusing the holder's number", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });
    // A well-formed holder at the ceiling: its successor is 2^53, which no bakery order can
    // advance from, so the acquisition refuses rather than mint the holder's own number.
    const name = `${process.pid}-ceiling.json`;
    writeFileSync(join(dir, name), JSON.stringify({
      pid: process.pid, birth: birthOfPid(process.pid), choosing: false, number: Number.MAX_SAFE_INTEGER,
    }));
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
      .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
    expect(tickets(path)).toEqual([name]);

    rmSync(join(dir, name), { force: true });
    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("rejects a malformed birth field before evicting on a birth mismatch", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });
    // Births that can match no identity: a mismatch eviction would purge a live holder, so
    // the ticket is refused as malformed before any birth comparison happens.
    for (const [label, birth] of [["number", "0"], ["empty", "\"\""]] as const) {
      const name = `${process.pid}-birth-${label}.json`;
      writeFileSync(join(dir, name), `{"pid":${process.pid},"birth":${birth},"choosing":false,"number":0}`);
      await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
        .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
      expect(tickets(path)).toEqual([name]);
      rmSync(join(dir, name), { force: true });
    }

    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("r3_b2 refuses a noncanonical birth string instead of evicting a live holder", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    mkdirSync(dir, { recursive: true });
    // The counter-example: `"invalid"` is a nonempty string, so it passed validation, then
    // mismatched the live holder's own identity and evicted the holder of a live pid.
    for (const [index, birth] of ["invalid", "12 ", " 12", "1e5", "+1", "-1", "0x1f", "007"].entries()) {
      const name = `${process.pid}-birth-${index}.json`;
      writeFileSync(join(dir, name), JSON.stringify({ pid: process.pid, birth, choosing: false, number: 0 }));
      await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
        .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
      // Exclusion is preserved: a birth no identity can equal is never read as a mismatch.
      expect(tickets(path)).toEqual([name]);
      rmSync(join(dir, name), { force: true });
    }

    const fence = await acquireCorpusHeadFence(path, { timeoutMs: 2000 });
    expect(tickets(path)).toEqual([basename(fence.ticketPath)]);
    fence.release();
    expect(tickets(path)).toEqual([]);
  });

  it("r3_closed refuses an unreadable ticket entry instead of throwing out of the fence", async () => {
    const root = workdir();
    const path = headPath(root);
    const dir = ticketsOf(path);
    // A hostile entry passes the `.json` filter and cannot be read as a ticket at all.
    const name = `${process.pid}-unreadable.json`;
    mkdirSync(join(dir, name, "nested"), { recursive: true });
    await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
      .rejects.toMatchObject({ code: "FENCE_UNAVAILABLE" });
    // A closed result: no raw `EISDIR` escapes, and no ticket of ours is left behind.
    expect(readdirSync(dir)).toEqual([name]);

    // A payload that is no ticket object at all is refused the same way, never thrown.
    rmSync(join(dir, name), { recursive: true, force: true });
    for (const [index, payload] of ["null", "[]", "\"x\"", "{}"].entries()) {
      const file = `${process.pid}-payload-${index}.json`;
      writeFileSync(join(dir, file), payload);
      await expect(acquireCorpusHeadFence(path, { timeoutMs: 2000 }))
        .rejects.toBeInstanceOf(CorpusFenceRefusal);
      expect(readdirSync(dir)).toEqual([file]);
      rmSync(join(dir, file), { force: true });
    }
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

    rmSync(join(dir, name), { force: true });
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
