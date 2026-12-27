import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import * as memory from "../engram-memory/dist/index.js";
import type {
  SessionFrontFrameCommitV1,
  SessionFrontStoreV1,
} from "../engram-memory/session-front-engine.js";
import { loadSqliteEngine } from "./helpers/multi-links-sqlite.js";

const { commitSessionFrontFrameV1, createSqliteSessionFrontJournalV1 } = memory;

const digest = (hex: string) => `sha256:${hex.repeat(64)}` as const;
const frame = {
  tenantId: "tenant", workspaceId: "workspace", worktreeId: "worktree",
  sessionRef: "session", mandateDigest: digest("a"), taskId: "task", branchId: "branch",
};
const genesis = { operationId: "genesis", inputDigest: digest("1"), expectedParent: null };
const next = { operationId: "next", inputDigest: digest("2"), expectedParent: digest("a") };
const genesisBytes = Uint8Array.of(0x00, 0xff, 0x0a);
const successor = () => ({ root: digest("b"), receiptBytes: Uint8Array.of(0x42) });

function journal(supportsFrames = true, commits: SessionFrontFrameCommitV1[] = []) {
  const reads: string[] = [];
  let tail = Promise.resolve();
  const store: SessionFrontStoreV1 = {
    transact(scope, apply) {
      expect(scope).toEqual({ tenantId: frame.tenantId, workspaceId: frame.workspaceId });
      const completion = tail.then(async () => {
        const staged: SessionFrontFrameCommitV1[] = [];
        const result = await apply({
          cursor: String(commits.length + 1),
          async readReplay() { return undefined; },
          async readEvent() { return undefined; },
          async write() { throw new Error("unexpected ordinary journal write"); },
          frames: supportsFrames ? {
            async readReplay(address, operationId) {
              reads.push("replay");
              return commits.find((commit) =>
                JSON.stringify(commit.scope) === JSON.stringify(address) &&
                commit.operationId === operationId);
            },
            async readHead(address) {
              reads.push("head");
              return [...commits].reverse().find((commit) =>
                JSON.stringify(commit.scope) === JSON.stringify(address))?.root ?? null;
            },
            async write(commit) {
              staged.push(structuredClone(commit));
            },
          } : undefined,
        });
        if (result.ok) commits.push(...staged);
        return result;
      });
      tail = completion.then(() => undefined, () => undefined);
      return completion;
    },
  };
  return { store, commits, reads };
}

describe("session-front frame commitment", () => {
  it("looks up replay before comparing the parent and refuses a changed retry", async () => {
    const { store, reads, commits } = journal();
    const result = await commitSessionFrontFrameV1(store, frame, genesis, (cursor) => {
      expect(cursor).toBe("1");
      return { root: digest("a"), receiptBytes: genesisBytes };
    });
    expect(result).toEqual({ ok: true, value: { status: "committed", receiptBytes: genesisBytes } });
    expect(reads).toEqual(["replay", "head"]);
    reads.length = 0;
    const changed = await commitSessionFrontFrameV1(
      store, frame, { ...genesis, inputDigest: digest("3") }, () => {
        throw new Error("changed retry must not prepare a receipt");
      },
    );
    expect(changed).toMatchObject({ ok: false, error: { code: "DIGEST_CONFLICT", retryable: false } });
    expect(reads).toEqual(["replay"]);
    expect(commits).toHaveLength(1);
  });

  it("commits one successor when two writers share the expected parent", async () => {
    const { store, commits } = journal();
    await commitSessionFrontFrameV1(store, frame, genesis, () =>
      ({ root: digest("a"), receiptBytes: genesisBytes }));
    const other = { ...next, operationId: "other", inputDigest: digest("4") };
    const race = await Promise.all([
      commitSessionFrontFrameV1(store, frame, next, successor),
      commitSessionFrontFrameV1(store, frame, other, successor),
    ]);
    expect(race).toEqual([
      { ok: true, value: { status: "committed", receiptBytes: Uint8Array.of(0x42) } },
      { ok: true, value: { status: "conflict" } },
    ]);
    expect(commits).toHaveLength(2);
    expect(commits[1]).toMatchObject({
      ...next, inputDigest: memory.receiptDigest("session-frame-input", { scope: frame, ...next }),
      root: digest("b"), cursor: "2",
    });
  });

  it("returns the original bytes after a head advance using the persisted journal alone", async () => {
    const { store, commits } = journal();
    const first = await commitSessionFrontFrameV1(store, frame, genesis, () =>
      ({ root: digest("a"), receiptBytes: genesisBytes }));
    if (!first.ok || first.value.status !== "committed") throw new Error("expected genesis");
    first.value.receiptBytes.fill(0);
    await commitSessionFrontFrameV1(store, frame, next, successor);
    const reopened = journal(true, structuredClone(commits));
    const retry = await commitSessionFrontFrameV1(reopened.store, frame, genesis, () => {
      throw new Error("exact retry must not prepare a receipt");
    });
    expect(retry).toEqual({ ok: true, value: { status: "committed", receiptBytes: genesisBytes } });
    expect(reopened.reads).toEqual(["replay"]);
    expect(reopened.commits).toHaveLength(2);
  });

  it("refuses a journal transaction without the frame capability", async () => {
    const { store, commits } = journal(false);
    const result = await commitSessionFrontFrameV1(store, frame, genesis, successor);
    expect(result).toMatchObject({ ok: false, error: { code: "CAPABILITY_UNAVAILABLE" } });
    expect(commits).toHaveLength(0);
  });
});

const directories: string[] = [];
const children = new Set<ChildProcess>();
afterEach(() => {
  for (const child of children) child.kill("SIGKILL");
  children.clear();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function diskJournal() {
  const tempRoot = process.env.TMPDIR ?? ".tmp/tmpdir";
  mkdirSync(tempRoot, { recursive: true });
  const directory = mkdtempSync(join(tempRoot, "j1-journal-"));
  directories.push(directory);
  const path = join(directory, "journal.sqlite");
  return { path, store: createSqliteSessionFrontJournalV1(path) };
}

const firstFrame = () => ({ root: digest("a"), receiptBytes: genesisBytes });
const unexpectedPrepare = () => { throw new Error("must not prepare"); };

type FrameReply = Awaited<ReturnType<typeof commitSessionFrontFrameV1>>;

function writer(path: string, operationId: string, root: ReturnType<typeof digest>, byte: number, crash?: "before" | "after") {
  const operation = { ...next, operationId };
  const prepare = () => ({ root, receiptBytes: Uint8Array.of(byte) });
  const engineUrl = new URL("../engram-memory/dist/index.js", import.meta.url).href;
  const script = `
    const { createSqliteSessionFrontJournalV1, commitSessionFrontFrameV1 } = await import(process.argv[1]);
    const { path, frame, operation, root, byte, crash } = JSON.parse(process.argv[2]);
    const store = createSqliteSessionFrontJournalV1(path);
    const target = crash === "before" ? {
      transact: (scope, apply) => store.transact(scope, async (tx) => {
        const result = await apply(tx);
        if (result.ok && result.value.status === "committed") process.kill(process.pid, "SIGKILL");
        return result;
      }),
    } : store;
    process.once("message", async () => {
      const result = await commitSessionFrontFrameV1(target, frame, operation, () => ({
        root, receiptBytes: Uint8Array.of(byte),
      }));
      if (crash === "after" && result.ok && result.value.status === "committed") process.kill(process.pid, "SIGKILL");
      process.send(result, () => process.disconnect());
    });
    process.send("ready");
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script, engineUrl, JSON.stringify({
    path, frame, operation, root, byte, crash,
  })], { stdio: ["ignore", "ignore", "inherit", "ipc"], serialization: "advanced" });
  children.add(child);
  child.once("exit", () => children.delete(child));
  const ready = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.once("exit", (code, signal) => reject(new Error(`Writer exited before ready (${code ?? signal})`)));
    child.once("message", (message) => message === "ready" ? resolve() : reject(new Error("Missing ready")));
  });
  const exited = once(child, "exit");
  const replies: FrameReply[] = [];
  child.on("message", (message) => { if (message !== "ready") replies.push(message as FrameReply); });
  return { child, ready, exited, replies, operation, prepare };
}

describe("SQLite session-front journal", () => {
  it.each([
    ["serializes distinct successors from independent processes and reopens their exact receipts", false],
    ["retries the exact losing successor after a reader blocks its commit", true],
  ])("%s", async (_name, blockCommit) => {
    const { path, store } = diskJournal();
    expect(await commitSessionFrontFrameV1(store, frame, genesis, firstFrame)).toMatchObject({ ok: true });
    const left = writer(path, "left", digest("b"), 0x42);
    const right = writer(path, "right", digest("c"), 0x43);
    const writers = [left, right];
    await Promise.all(writers.map(({ ready }) => ready));
    if (blockCommit) {
      const Sqlite = await loadSqliteEngine();
      const reader = new Sqlite(path);
      try {
        reader.exec("PRAGMA journal_mode = DELETE; BEGIN");
        reader.prepare("SELECT sequence FROM session_front_journal_v1").get();
        // The read lock allows BEGIN IMMEDIATE and staging the successor, but blocks COMMIT.
        left.child.send("go");
        expect(await left.exited).toEqual([0, null]);
        expect(left.replies).toMatchObject([{ ok: false, error: { code: "STORE_UNAVAILABLE", retryable: true } }]);
      } finally {
        reader.close();
      }
      right.child.send("go");
    } else {
      for (const { child } of writers) child.send("go");
    }
    expect(await Promise.all(writers.map(({ exited }) => exited))).toEqual([[0, null], [0, null]]);
    expect(left.replies).toHaveLength(1);
    expect(right.replies).toHaveLength(1);
    const leftReply = left.replies[0]!;
    const [winner, loser] = leftReply.ok && leftReply.value.status === "committed" ? [left, right] : [right, left];
    const winningReply = winner.replies[0]!;
    const losingReply = loser.replies[0]!;
    const reopened = createSqliteSessionFrontJournalV1(path);
    const { root, receiptBytes } = winner.prepare();
    expect(winningReply).toEqual({ ok: true, value: { status: "committed", receiptBytes } });
    const conflict = losingReply.ok === false && losingReply.error.code === "STORE_UNAVAILABLE" && losingReply.error.retryable === true
      ? await commitSessionFrontFrameV1(reopened, frame, loser.operation, loser.prepare)
      : losingReply;
    expect(conflict).toEqual({ ok: true, value: { status: "conflict" } });
    expect(await commitSessionFrontFrameV1(reopened, frame, winner.operation, unexpectedPrepare)).toEqual(winningReply);
    expect(await commitSessionFrontFrameV1(reopened, frame, genesis, unexpectedPrepare)).toEqual({
      ok: true, value: { status: "committed", receiptBytes: genesisBytes },
    });
    expect(await commitSessionFrontFrameV1(reopened, frame, { ...winner.operation, expectedParent: null }, unexpectedPrepare))
      .toMatchObject({ ok: false, error: { code: "DIGEST_CONFLICT" } });
    expect(await commitSessionFrontFrameV1(reopened, frame, {
      operationId: "after", inputDigest: digest("4"), expectedParent: root,
    }, (cursor) => {
      expect(cursor).toBe("3");
      return { root: digest("d"), receiptBytes: Uint8Array.of(0x44) };
    })).toMatchObject({ ok: true, value: { status: "committed" } });
  });

  it.each(["before", "after"] as const)("recovers after a writer is killed %s publication", async (when) => {
    const { path, store } = diskJournal();
    await commitSessionFrontFrameV1(store, frame, genesis, firstFrame);
    const { child, ready, exited, replies } = writer(path, next.operationId, digest("b"), 0xaa, when);
    await ready;
    child.send("go");
    expect(await exited).toEqual([null, "SIGKILL"]);
    expect(replies).toEqual([]);
    const reopened = createSqliteSessionFrontJournalV1(path);
    const result = await commitSessionFrontFrameV1(reopened, frame, next, when === "before" ? successor : unexpectedPrepare);
    expect(result).toEqual({
      ok: true, value: { status: "committed", receiptBytes: Uint8Array.of(when === "before" ? 0x42 : 0xaa) },
    });
    expect(await reopened.transact(frame, async ({ cursor }) => ({ ok: true, value: cursor }))).toEqual({ ok: true, value: "3" });
  });

  it("preserves event and extraction replay and shares their cursor with frame commits", async () => {
    const { path, store } = diskJournal();
    const event = {
      scope: { tenantId: frame.tenantId, workspaceId: frame.workspaceId },
      idempotencyKey: genesis.operationId, worktreeId: frame.worktreeId, sessionRef: frame.sessionRef,
      purposeRef: "purpose", retention: { derivative_rule: "retain" } as const, actorRef: "actor", cloneId: "clone",
      assignmentDigest: null, occurredAt: "2026-12-27T00:00:00.000Z", payload: { kind: "test" }, queueExtraction: false,
    };
    const local = { syncState: "local-only" } as const;
    const first = await memory.createSessionFrontEngineV1(store).recordEvent(event, local);
    expect(first).toMatchObject({ ok: true, value: { status: "recorded", cursor: "1" } });
    if (!first.ok) throw new Error("Expected an event record");
    const eventId = first.value.eventRecordId;
    const extraction = {
      scope: event.scope, idempotencyKey: genesis.operationId, worktreeId: event.worktreeId, sessionRef: event.sessionRef,
      purposeRef: event.purposeRef, retention: event.retention, sourceEventRecordIds: [eventId], extractor: {}, candidates: [],
    };
    const reopened = createSqliteSessionFrontJournalV1(path);
    const engine = memory.createSessionFrontEngineV1(reopened);
    const screen = () => ({ ok: true, value: "allow" } as const);
    expect(await engine.recordExtraction(extraction, screen))
      .toMatchObject({ ok: true, value: { status: "committed", batchCursor: "2", sourceDispositions: { [eventId]: "empty_verified" } } });
    expect(await commitSessionFrontFrameV1(reopened, frame, genesis, (cursor) => {
      expect(cursor).toBe("3");
      return firstFrame();
    })).toMatchObject({ ok: true, value: { status: "committed" } });
    expect(await engine.recordEvent(event, local))
      .toMatchObject({ ok: true, value: { status: "duplicate_exact", cursor: "1" } });
    expect(await engine.recordExtraction(extraction, screen))
      .toMatchObject({ ok: true, value: { status: "duplicate_exact", batchCursor: "2" } });
    expect(await reopened.transact(event.scope, async (tx) => ({ ok: true, value: await tx.readEvent(eventId) })))
      .toMatchObject({ ok: true, value: { disposition: "empty_verified" } });
  });

  it("refuses corrupt persisted receipt octets on replay", async () => {
    const { path, store } = diskJournal();
    expect(await commitSessionFrontFrameV1(store, frame, genesis, firstFrame)).toMatchObject({ ok: true });
    const Sqlite = await loadSqliteEngine();
    const db = new Sqlite(path);
    try {
      db.exec("UPDATE session_front_journal_v1 SET record = json_set(record, '$.receiptBytes[0]', 256)");
    } finally {
      db.close();
    }
    expect(await commitSessionFrontFrameV1(store, frame, genesis, unexpectedPrepare))
      .toMatchObject({ ok: false, error: { code: "STORE_UNAVAILABLE" } });
  });

  it("rolls back a failed write and isolates frame heads and replays by scope", async () => {
    const { path, store } = diskJournal();
    await commitSessionFrontFrameV1(store, frame, genesis, firstFrame);
    const Sqlite = await loadSqliteEngine();
    const db = new Sqlite(path);
    try {
      db.exec("CREATE TRIGGER fail_write AFTER INSERT ON session_front_journal_v1 BEGIN SELECT RAISE(ABORT, 'write failure'); END");
      expect(await commitSessionFrontFrameV1(store, frame, next, successor))
        .toMatchObject({ ok: false, error: { code: "STORE_UNAVAILABLE", retryable: true } });
      db.exec("DROP TRIGGER fail_write");
    } finally {
      db.close();
    }
    expect(await commitSessionFrontFrameV1(store, frame, next, (cursor) => {
      expect(cursor).toBe("2");
      return successor();
    })).toMatchObject({ ok: true, value: { status: "committed" } });
    for (const key of ["tenantId", "workspaceId", "worktreeId", "sessionRef", "taskId", "branchId", "mandateDigest"] as const) {
      const scope = { ...frame, [key]: key === "mandateDigest" ? null : "other" };
      expect(await commitSessionFrontFrameV1(store, scope, next, unexpectedPrepare)).toEqual({
        ok: true, value: { status: "conflict" },
      });
      expect(await commitSessionFrontFrameV1(store, scope, genesis, successor)).toEqual({
        ok: true, value: { status: "committed", receiptBytes: Uint8Array.of(0x42) },
      });
    }
  });

  it("rejects invalid operation, scope, cursor, preparation and root without committing", async () => {
    const { store } = diskJournal();
    for (const operation of [
      { ...genesis, operationId: "" }, { ...genesis, operationId: "x".repeat(513) },
      { ...genesis, inputDigest: "bad" }, { ...genesis, expectedParent: "bad" },
    ]) {
      expect(await commitSessionFrontFrameV1(store, frame, operation as typeof genesis, unexpectedPrepare))
        .toMatchObject({ ok: false, error: { retryable: false } });
    }
    expect(await commitSessionFrontFrameV1(store, { ...frame, taskId: "\u0000" }, genesis, unexpectedPrepare))
      .toMatchObject({ ok: false, error: { code: "INVALID_SCHEMA" } });
    const badCursor: SessionFrontStoreV1 = {
      transact: (scope, apply) => store.transact(scope, (tx) => apply({ ...tx, cursor: "01" })),
    };
    expect(await commitSessionFrontFrameV1(badCursor, frame, genesis, unexpectedPrepare))
      .toMatchObject({ ok: false, error: { code: "STORE_UNAVAILABLE" } });
    expect(await commitSessionFrontFrameV1(store, frame, genesis, unexpectedPrepare))
      .toMatchObject({ ok: false, error: { code: "INVALID_SCHEMA", retryable: false } });
    const disguisedWords = Object.setPrototypeOf(new Uint16Array([256]), Uint8Array.prototype);
    for (const receiptBytes of [[256], new Uint16Array([1]), disguisedWords, new Uint8Array(1_048_577)]) {
      expect(await commitSessionFrontFrameV1(store, frame, genesis, () => ({
        ...firstFrame(), receiptBytes: receiptBytes as Uint8Array,
      }))).toMatchObject({ ok: false, error: { code: "INVALID_SCHEMA" } });
    }
    expect(await commitSessionFrontFrameV1(store, frame, genesis, () => ({
      ...firstFrame(), root: "bad" as ReturnType<typeof digest>,
    }))).toMatchObject({ ok: false, error: { code: "INVALID_DIGEST" } });
    expect(await commitSessionFrontFrameV1(store, frame, genesis, (cursor) => {
      expect(cursor).toBe("1");
      return firstFrame();
    })).toMatchObject({ ok: true });
    expect(await commitSessionFrontFrameV1(store, frame, next, firstFrame))
      .toMatchObject({ ok: false, error: { code: "INVALID_DIGEST" } });
  });
});
