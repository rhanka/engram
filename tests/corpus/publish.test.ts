import { fork, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "tsup";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { PUBLISH_DOMAIN, PublishError, publish, type CorpusHead } from "../../src/corpus/publish.js";
import { acquireCorpusHeadFence } from "../../src/storage/publication-fence.js";
import { corpusHeadPath, readCorpusHead } from "../../src/storage/corpus-head.js";

/** Ordered trace of the store's own filesystem calls, plus the one injected durability fault. */
const trace: Array<{ kind: string; path: string }> = [];
const renames: string[] = [];
const fault: { kind?: "mkdir" | "open" | "write" | "sync"; path?: string; after?: string; cleanup?: boolean } = {};
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const fdPaths = new Map<number, string>();
  const asFn = (fn: unknown) => fn as (...args: unknown[]) => unknown;
  const matches = (path: string): boolean => fault.path !== undefined && (path === fault.path || path.startsWith(`${fault.path}/`));
  const inject = (code: string, detail: string) => Object.assign(new Error(`${code}: simulated ${detail}`), { code });
  return {
    ...actual,
    mkdirSync: (...args: unknown[]) => {
      const path = String(args[0]);
      trace.push({ kind: "mkdir", path });
      if (fault.kind === "mkdir" && matches(path)) throw inject("EACCES", "directory creation refusal");
      return asFn(actual.mkdirSync)(...args);
    },
    openSync: (...args: unknown[]) => {
      const path = String(args[0]);
      if (fault.kind === "open" && matches(path)) throw inject("ENOSPC", "temporary open refusal");
      const fd = asFn(actual.openSync)(...args) as number;
      fdPaths.set(fd, path);
      return fd;
    },
    writeFileSync: (...args: unknown[]) => {
      if (fault.kind === "write" && matches(fdPaths.get(Number(args[0])) ?? "")) throw inject("ENOSPC", "write refusal");
      return asFn(actual.writeFileSync)(...args);
    },
    renameSync: (...args: unknown[]) => { renames.push(String(args[1])); return asFn(actual.renameSync)(...args); },
    rmSync: (...args: unknown[]) => {
      if (fault.cleanup === true && matches(String(args[0]))) throw inject("EIO", "cleanup refusal");
      return asFn(actual.rmSync)(...args);
    },
    fsyncSync: (fd: number) => {
      const path = fdPaths.get(fd) ?? "";
      trace.push({ kind: "fsync", path });
      if (fault.kind === "sync" && path === fault.path && (fault.after === undefined || renames.includes(fault.after)))
        throw inject("EIO", "directory sync refusal");
      return asFn(actual.fsyncSync)(fd);
    },
  };
});

const REPO = process.cwd();
const sha = (bytes: string | Buffer): string => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const digest = (seed: string): string => sha(seed);
const RELEASE_A = digest("release-a"), RELEASE_B = digest("release-b"), RELEASE_C = digest("release-c");
const LOGICAL_A = digest("logical-a"), LOGICAL_B = digest("logical-b"), LOGICAL_C = digest("logical-c");
const head = (release_id: string, generation: string): CorpusHead => ({ release_id, generation });

const scratch: string[] = [];
const children: ChildProcess[] = [];
afterEach(() => {
  while (children.length > 0) children.pop()?.kill("SIGKILL");
  while (scratch.length > 0) rmSync(scratch.pop() as string, { recursive: true, force: true });
});

function workdir(): string {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(REPO, ".tmp", "c03-publish-"));
  scratch.push(dir);
  return dir;
}

/** One staged release manifest. Publish binds only its identity fields; staging and verification are the caller's (GC:242). */
function stagedManifest(root: string, name: string, releaseId: string, logical: string, scope = "graphlm", purpose = "pilot"): string {
  const dir = join(root, "releases", name);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "manifest.json");
  writeFileSync(path, `${JSON.stringify({ producer: "@sentropic/engram", release_label: name, release_id: releaseId,
    body: { schema: "engram_corpus_release_v1", scope_ref: scope, purpose_ref: purpose, logical_state_digest: logical } })}\n`);
  return path;
}

const seed = (root: string) => ({
  a: stagedManifest(root, "a", RELEASE_A, LOGICAL_A),
  b: stagedManifest(root, "b", RELEASE_B, LOGICAL_B),
  c: stagedManifest(root, "c", RELEASE_C, LOGICAL_C),
});
const headPathOf = (root: string) => corpusHeadPath(root, "graphlm", "pilot");
const operationPath = (root: string, op: string) => join(root, "heads", "graphlm", "pilot", "operations", `${op}.json`);
const payloadOf = (path: string): string => sha(readFileSync(path));

/** Independently recompute D(domain, body) the way identity.ts:5 defines it. */
function expectedReceiptDigest(body: unknown): string {
  return sha(Buffer.from(`${PUBLISH_DOMAIN}${String.fromCharCode(0)}${canonicalBytes(body)}`, "utf8"));
}

describe("corpus file-set head publish (C03)", () => {
  it("publishes a genesis head and its GC:238 replay receipt", async () => {
    const root = workdir(); const { a } = seed(root);
    const receipt = await publish(a, null, "op-a1", { headsRoot: root, authority: "test-conductor" });
    expect(Object.keys(receipt.body).sort()).toEqual(["authority", "committed_head", "expected_head", "operation_id",
      "payload_digest", "purpose_ref", "schema", "scope_ref", "status", "target_logical_digest"]);
    expect(receipt.body).toMatchObject({ schema: "engram_corpus_publish_receipt_v1", authority: "test-conductor",
      scope_ref: "graphlm", purpose_ref: "pilot", operation_id: "op-a1", payload_digest: payloadOf(a),
      expected_head: null, committed_head: head(RELEASE_A, "1"), target_logical_digest: LOGICAL_A, status: "published" });
    expect(receipt.receipt_digest).toBe(expectedReceiptDigest(receipt.body));
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_A, generation: "1",
      operation_id: "op-a1", payload_digest: payloadOf(a) });
    expect(JSON.parse(readFileSync(operationPath(root, "op-a1"), "utf8"))).toEqual(receipt);
  });

  it("returns the original receipt on exact retry after a lost acknowledgment and after a later advance", async () => {
    const root = workdir(); const { a, b } = seed(root);
    const first = await publish(a, null, "op-a1", { headsRoot: root });
    // The acknowledgment is lost: the caller retries the identical call.
    expect(await publish(a, null, "op-a1", { headsRoot: root })).toEqual(first);
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_A, generation: "1" });
    const second = await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    expect(second.body.committed_head).toEqual(head(RELEASE_B, "2"));
    // Even after the head advanced, the exact retry returns the durable original receipt and moves nothing.
    expect(await publish(a, null, "op-a1", { headsRoot: root })).toEqual(first);
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_B, generation: "2" });
  });

  it("recovers the receipt when the head commit survived but its receipt was lost", async () => {
    const root = workdir(); const { a, b } = seed(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const committed = await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    // Crash window: the head rename landed, the operation receipt did not (GC:242, lost acknowledgment).
    rmSync(operationPath(root, "op-b2"));
    const recovered = await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    expect(recovered).toEqual(committed);
    expect(existsSync(operationPath(root, "op-b2"))).toBe(true);
    expect(JSON.parse(readFileSync(operationPath(root, "op-b2"), "utf8"))).toEqual(committed);
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_B, generation: "2" });
  });

  it("refuses a reused operation id with a different payload", async () => {
    const root = workdir(); const { a, b } = seed(root);
    const first = await publish(a, null, "op-shared", { headsRoot: root });
    const conflict = await publish(b, null, "op-shared", { headsRoot: root });
    expect(conflict.body).toMatchObject({ operation_id: "op-shared", payload_digest: payloadOf(b),
      committed_head: null, target_logical_digest: LOGICAL_B, status: "conflict" });
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_A, generation: "1" });
    expect(await publish(a, null, "op-shared", { headsRoot: root })).toEqual(first);
  });

  it("conflicts a stale expectation on digest or generation and stores nothing", async () => {
    const root = workdir(); const { a, b } = seed(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    for (const [op, expected] of [["op-stale-absent", null], ["op-stale-digest", head(RELEASE_B, "1")],
      ["op-stale-gen", head(RELEASE_A, "7")]] as Array<[string, CorpusHead | null]>) {
      const conflict = await publish(b, expected, op, { headsRoot: root });
      expect(conflict.body).toMatchObject({ operation_id: op, committed_head: null, status: "conflict",
        expected_head: expected, target_logical_digest: LOGICAL_B });
      expect(conflict.receipt_digest).toBe(expectedReceiptDigest(conflict.body));
      expect(existsSync(operationPath(root, op))).toBe(false);
    }
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_A, generation: "1" });
  });

  it("recovers an A→B→A pointer cycle by generation, not by digest", async () => {
    const root = workdir(); const { a, b, c } = seed(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    const rollback = await publish(a, head(RELEASE_B, "2"), "op-a3", { headsRoot: root });
    expect(rollback.body.committed_head).toEqual(head(RELEASE_A, "3"));
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_A, generation: "3" });
    // The digest matches the current head again, but its generation is stale: still a conflict.
    const stale = await publish(c, head(RELEASE_A, "1"), "op-c-stale", { headsRoot: root });
    expect(stale.body).toMatchObject({ status: "conflict", committed_head: null });
    const next = await publish(c, head(RELEASE_A, "3"), "op-c4", { headsRoot: root });
    expect(next.body.committed_head).toEqual(head(RELEASE_C, "4"));
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_C, generation: "4" });
  });

  it("serializes on the namespaced storage fence: a held ticket refuses the publication", async () => {
    const root = workdir(); const { a } = seed(root);
    const held = await acquireCorpusHeadFence(headPathOf(root), { timeoutMs: 5_000 });
    try {
      await expect(publish(a, null, "op-held", { headsRoot: root, timeoutMs: 150 }))
        .rejects.toMatchObject({ code: "FENCE_TIMEOUT", name: "CorpusFenceRefusal" });
    } finally { held.release(); }
    expect(existsSync(headPathOf(root))).toBe(false);
    expect(existsSync(operationPath(root, "op-held"))).toBe(false);
    // The same call publishes once the holder is gone: the fence, not a private lock, serialized it.
    const receipt = await publish(a, null, "op-held", { headsRoot: root });
    expect(receipt.body.committed_head).toEqual(head(RELEASE_A, "1"));
  });

  it("persists a complete generation: no temporary left, a torn head refused rather than reset", async () => {
    const root = workdir(); const { a, b } = seed(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const dir = join(root, "heads", "graphlm", "pilot");
    // A killed writer may strand its temporary; a temporary is never a head.
    const stale = "head.json.999999.stale.tmp";
    writeFileSync(join(dir, stale), '{"release_id":"sha256:');
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_A, generation: "1" });
    const second = await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    expect(second.body.committed_head).toEqual(head(RELEASE_B, "2"));
    // The acknowledgment the caller sees is already durable, and the publish left no temporary of its own.
    expect(JSON.parse(readFileSync(operationPath(root, "op-b2"), "utf8"))).toEqual(second);
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([stale]);
    // A torn head is a corrupt store: refused, never read as genesis, never overwritten.
    const torn = '{"release_id":"sha256:00';
    writeFileSync(headPathOf(root), torn);
    await expect(publish(b, head(RELEASE_B, "2"), "op-c3", { headsRoot: root }))
      .rejects.toMatchObject({ code: "corpus-head-corrupt" });
    expect(readFileSync(headPathOf(root), "utf8")).toBe(torn);
    expect(existsSync(operationPath(root, "op-c3"))).toBe(false);
  });

  it("refuses malformed manifests, segments, operation ids and expectations without touching the head", async () => {
    const root = workdir(); const { a } = seed(root);
    const corrupt = join(root, "releases", "corrupt"); mkdirSync(corrupt, { recursive: true });
    const corruptPath = join(corrupt, "manifest.json");
    writeFileSync(corruptPath, JSON.stringify({ release_id: RELEASE_B, body: { scope_ref: "graphlm", purpose_ref: "pilot" } }));
    await expect(publish(corruptPath, null, "op-x", { headsRoot: root })).rejects.toBeInstanceOf(PublishError);
    await expect(publish(join(root, "releases", "missing", "manifest.json"), null, "op-x", { headsRoot: root }))
      .rejects.toBeInstanceOf(PublishError);
    const escaping = stagedManifest(root, "esc", RELEASE_B, LOGICAL_B, "../outside");
    await expect(publish(escaping, null, "op-x", { headsRoot: root })).rejects.toBeInstanceOf(PublishError);
    for (const bad of ["../op", "a/b", "", ".op"]) {
      await expect(publish(a, null, bad, { headsRoot: root })).rejects.toBeInstanceOf(PublishError);
    }
    await expect(publish(a, { release_id: RELEASE_A, generation: "01" }, "op-x", { headsRoot: root }))
      .rejects.toBeInstanceOf(PublishError);
    await expect(publish(a, { release_id: "nope", generation: "1" }, "op-x", { headsRoot: root }))
      .rejects.toBeInstanceOf(PublishError);
    expect(existsSync(headPathOf(root))).toBe(false);
  });

  it("publishes through the public corpus entry", async () => {
    const root = workdir(); const { a } = seed(root);
    const entry = await import("../../src/corpus/index.js");
    expect(typeof entry.publish).toBe("function");
    const receipt = await entry.publish(a, null, "op-entry", { headsRoot: root });
    expect(receipt.body).toMatchObject({ status: "published", committed_head: head(RELEASE_A, "1") });
  });

  it("serializes two racing OS processes: exactly one publishes", async () => {
    const root = workdir(); const { a, b } = seed(root);
    const report = join(root, "reports.ndjson");
    const run = (manifest: string, op: string) => {
      const child = fork(join(bundle, "worker.mjs"), [manifest, root, op, report], {
        stdio: ["ignore", "ignore", "pipe", "ipc"],
      });
      children.push(child);
      let stderr = ""; child.stderr?.on("data", (data) => { stderr += String(data); });
      const ready = new Promise<void>((done) => { child.once("message", () => done()); });
      const exited = new Promise<number | null>((done, reject) => {
        child.once("error", reject);
        child.once("exit", (code) => code === 0 ? done(code) : reject(new Error(`worker ${op} exited ${code}: ${stderr}`)));
      });
      return { ready, exited, go: () => child.send("go") };
    };
    const wa = run(a, "race-a"), wb = run(b, "race-b");
    await Promise.all([wa.ready, wb.ready]);
    wa.go(); wb.go();
    await Promise.all([wa.exited, wb.exited]);
    const reports = readFileSync(report, "utf8").trim().split("\n").map((line) => JSON.parse(line) as {
      op: string; status: string; release_id: string; committed: CorpusHead | null;
    });
    expect(reports.map((r) => r.status).sort()).toEqual(["conflict", "published"]);
    const winner = reports.find((r) => r.status === "published") as NonNullable<typeof reports[number]>;
    expect(winner.committed).toEqual(head(winner.release_id, "1"));
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: winner.release_id, generation: "1" });
    const loser = reports.find((r) => r.status === "conflict") as NonNullable<typeof reports[number]>;
    expect(loser.committed).toBeNull();
    expect(existsSync(operationPath(root, winner.op))).toBe(true);
    expect(existsSync(operationPath(root, loser.op))).toBe(false);
  }, 60_000);

  it("recovers the receipt of a crashed publication after a later advance", async () => {
    const root = workdir(); const { a, b } = seed(root);
    const first = await publish(a, null, "op-a1", { headsRoot: root });
    // Crash window: the head commit landed, the operation receipt did not.
    rmSync(operationPath(root, "op-a1"));
    const second = await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    expect(second.body.committed_head).toEqual(head(RELEASE_B, "2"));
    // The advancement completes the pending receipt under the fence instead of losing it.
    expect(JSON.parse(readFileSync(operationPath(root, "op-a1"), "utf8"))).toEqual(first);
    // The exact retry of the crashed publication returns its original receipt and moves nothing.
    expect(await publish(a, null, "op-a1", { headsRoot: root })).toEqual(first);
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_B, generation: "2" });
  });

  it("refuses a retry whose persisted expectation differs at the same generation", async () => {
    const root = workdir(); const { a, b, c } = seed(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const committed = await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root });
    rmSync(operationPath(root, "op-b2"));
    // The same operation and generation, a release digest it never expected.
    const lying = await publish(b, head(RELEASE_C, "1"), "op-b2", { headsRoot: root });
    expect(lying.body).toMatchObject({ status: "conflict", committed_head: null, expected_head: head(RELEASE_C, "1") });
    expect(lying.receipt_digest).toBe(expectedReceiptDigest(lying.body));
    // No receipt with an expectation the authority never made is ever durable.
    expect(JSON.parse(readFileSync(operationPath(root, "op-b2"), "utf8"))).toEqual(committed);
    expect(await publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root })).toEqual(committed);
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_B, generation: "2" });
  });

  it("refuses a retry that changes the authority of a lost receipt", async () => {
    const root = workdir(); const { a } = seed(root);
    const first = await publish(a, null, "op-a1", { headsRoot: root, authority: "conductor-one" });
    rmSync(operationPath(root, "op-a1"));
    const foreign = await publish(a, null, "op-a1", { headsRoot: root, authority: "conductor-two" });
    expect(foreign.body).toMatchObject({ status: "conflict", committed_head: null, authority: "conductor-two" });
    expect(JSON.parse(readFileSync(operationPath(root, "op-a1"), "utf8"))).toEqual(first);
    expect(await publish(a, null, "op-a1", { headsRoot: root, authority: "conductor-one" })).toEqual(first);
  });

  it("classifies the store's own failures and never lets cleanup mask them", async () => {
    const root = workdir(); const { a } = seed(root);
    const requests = join(root, "heads", "graphlm", "pilot", "requests");
    const cases: Array<[string, Partial<typeof fault>]> = [
      ["mkdir", { kind: "mkdir", path: requests }],
      ["open", { kind: "open", path: requests }],
      ["write", { kind: "write", path: requests, cleanup: true }],
    ];
    for (const [label, injected] of cases) {
      Object.assign(fault, { kind: undefined, path: undefined, cleanup: false }, injected);
      try {
        await expect(publish(a, null, `op-${label}`, { headsRoot: root }), label)
          .rejects.toMatchObject({ name: "CorpusHeadError", code: "corpus-head-unwritable" });
      } finally { fault.kind = undefined; fault.path = undefined; fault.cleanup = false; }
      expect(existsSync(headPathOf(root)), label).toBe(false);
      expect(existsSync(operationPath(root, `op-${label}`)), label).toBe(false);
    }
  });

  it("classifies a directory sync failure after the head rename as an uncertain outcome", async () => {
    const root = workdir(); const { a } = seed(root);
    fault.kind = "sync";
    fault.path = join(root, "heads", "graphlm", "pilot");
    fault.after = headPathOf(root);
    try {
      await expect(publish(a, null, "op-uncertain", { headsRoot: root }))
        .rejects.toMatchObject({ name: "CorpusHeadError", code: "corpus-head-uncertain" });
    } finally { fault.kind = undefined; fault.path = undefined; fault.after = undefined; }
    // The rename landed: the generation is durable even though its acknowledgment is not.
    expect(readCorpusHead(headPathOf(root))).toMatchObject({ release_id: RELEASE_A, generation: "1", operation_id: "op-uncertain" });
    expect(existsSync(operationPath(root, "op-uncertain"))).toBe(false);
    // The next exact call completes the receipt the failed acknowledgment left behind.
    const recovered = await publish(a, null, "op-uncertain", { headsRoot: root });
    expect(recovered.body).toMatchObject({ status: "published", committed_head: head(RELEASE_A, "1") });
    expect(JSON.parse(readFileSync(operationPath(root, "op-uncertain"), "utf8"))).toEqual(recovered);
  });

  it("synchronizes a new directory entry in its parent before acknowledging", async () => {
    const root = workdir(); const { a } = seed(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const operations = join(root, "heads", "graphlm", "pilot", "operations");
    const created = trace.findIndex((event) => event.kind === "mkdir" && event.path === operations);
    const parentSynced = trace.findIndex((event, index) => index > created && event.kind === "fsync" && event.path === join(root, "heads", "graphlm", "pilot"));
    expect(created).toBeGreaterThan(-1);
    expect(parentSynced).toBeGreaterThan(created);
  });

  it("refuses a stored document that repeats a key instead of reading the last one", async () => {
    const root = workdir(); const { a, b } = seed(root);
    await publish(a, null, "op-a1", { headsRoot: root });
    const genuine = readCorpusHead(headPathOf(root)) as { operation_id: string; payload_digest: string };
    const doubled = `{"release_id":${JSON.stringify(RELEASE_B)},"release_id":${JSON.stringify(RELEASE_A)},"generation":"1",`
      + `"operation_id":${JSON.stringify(genuine.operation_id)},"payload_digest":${JSON.stringify(genuine.payload_digest)}}\n`;
    writeFileSync(headPathOf(root), doubled);
    await expect(publish(b, head(RELEASE_A, "1"), "op-b2", { headsRoot: root }))
      .rejects.toMatchObject({ name: "CorpusHeadError", code: "corpus-head-corrupt" });
    expect(readFileSync(headPathOf(root), "utf8")).toBe(doubled);
    expect(existsSync(operationPath(root, "op-b2"))).toBe(false);
  });
});

const WORKER = `
import { appendFileSync, readFileSync } from "node:fs";
import { publish } from "./publish.mjs";
const [manifest, headsRoot, op, report] = process.argv.slice(2);
const go = new Promise((done) => process.once("message", (message) => { if (message === "go") done(); }));
process.send("ready");
await go;
const receipt = await publish(manifest, null, op, { headsRoot, authority: "race-test", timeoutMs: 20000 });
const release_id = JSON.parse(readFileSync(manifest, "utf8")).release_id;
appendFileSync(report, JSON.stringify({ op, status: receipt.body.status, release_id,
  committed: receipt.body.committed_head, digest: receipt.receipt_digest }) + "\\n");
process.disconnect();
process.exit(0);
`;

let bundle = "";
beforeAll(async () => {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  // The bundle outlives every case: it is built once and removed by afterAll, not by the
  // per-case scratch sweep, which would delete the worker before the race starts.
  bundle = mkdtempSync(join(REPO, ".tmp", "c03-publish-worker-"));
  await build({
    entry: { publish: join(REPO, "src/corpus/publish.ts") },
    outDir: bundle, config: false, bundle: true, format: ["esm"], platform: "node",
    silent: true, dts: false, outExtension: () => ({ js: ".mjs" }),
  });
  writeFileSync(join(bundle, "worker.mjs"), WORKER);
}, 120_000);

afterAll(() => { rmSync(bundle, { recursive: true, force: true }); });
