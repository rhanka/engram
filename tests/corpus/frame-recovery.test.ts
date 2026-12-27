import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { afterEach, beforeAll, expect, it } from "vitest";
import type { MemoryErrorV1 } from "../../engram-memory/contracts/index.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import type { FrameJournalIdentity } from "../../src/corpus/frame-events.js";
import { digestFor } from "../../src/corpus/identity.js";

const fixtures = resolve(import.meta.dirname, "../fixtures/corpus/l04");
const { frame } = JSON.parse(readFileSync(join(fixtures, "fixtures/memory/wire-vectors.json"), "utf8"));
const directories: string[] = [];
const requireSqlite = createRequire(resolve("engram-memory/package.json"));
let worker: string;

beforeAll(async () => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { readFileSync } from "node:fs";
        import Sqlite from "better-sqlite3";
        import { recoverFrame } from "./src/corpus/frame-recovery.ts";
        import { advanceFrame } from "./src/corpus/frame-commit.ts";
        import { digestFor } from "./src/corpus/identity.ts";
        import { createWireValidator } from "./src/corpus/wire.ts";
        import { createSqliteSessionFrontJournalV1 } from "./src/session-front/journal.ts";

        const { path, crash, fixtures, frame, options } = JSON.parse(process.argv[2]);
        const kill = () => process.kill(process.pid, "SIGKILL");
        const template = frame.messages.genesis.envelope;
        const journal = {
          tenantId: "tenant", workspaceId: "workspace", derivedWorktreeId: "worktree",
          sessionPseudoId: "session", mandateId: "mandate",
          ...options.journal,
        };
        const intent = {
          operationId: options.toolOperation ?? "tool-1", receiptDigest: null,
          intentDigest: "sha256:" + (crash === "different-tool-intent" ? "b" : "a").repeat(64),
        };
        const body = {
          ...template.body, visibleThrough: "0", observedEventIds: [],
          delta: { ...template.body.delta, lastTool: intent },
        };
        if (options.observe) {
          body.visibleThrough = "5";
          body.observedEventIds = ["observed"];
        }
        Object.assign(body, options.body);
        if (crash === "changed-intent") body.delta.nextStep = null;
        const envelope = { domain: template.domain, body, bodyDigest: digestFor(template.domain, body) };
        const { producer, scope, purpose, policyDigest, task, branch } = body;
        const binding = { producer, scope, purpose, policyDigest, task, branch, journal };
        const validate = createWireValidator((asset) => readFileSync(fixtures + "/" + asset));
        const events = {
          async readVisibleThrough() { return options.observe ? 5n : 0n; },
          async readEvent() {
            if (crash === "revoked-event") return null;
            return { eventRecordId: "observed", recordDigest: body.policyDigest, journal, cursor: 4n };
          },
          async readArtifact() { return Buffer.from(frame.artifactBytesBase64url, "base64url"); },
        };
        const store = createSqliteSessionFrontJournalV1(path);
        let transactions = 0;
        let publicationError;
        const journalWithCrash = {
          async transact(scope, apply) {
            const number = ++transactions;
            let holdingReadLock = false;
            let result;
            try {
              result = await store.transact(scope, async (tx) => {
                const result = await apply(crash === "legacy-store" ? { ...tx, frames: undefined } : tx);
                if (number === 1 && crash === "before-intent") kill();
                if (number > 1 && result.value?.status === "committed") {
                  if (crash === "before-publication") kill();
                  if (crash === "busy-at-publication") {
                    db.exec("BEGIN");
                    // A read transaction in rollback mode holds a SHARED lock through COMMIT.
                    inspect();
                    holdingReadLock = true;
                  }
                }
                return result;
              });
            } catch (error) {
              if (holdingReadLock) publicationError = error.code;
              throw error;
            } finally {
              if (crash === "busy-at-publication" && db.inTransaction) db.exec("ROLLBACK");
            }
            if (number > 1 && crash === "after-publication" && result.value?.status === "committed") kill();
            return result;
          },
        };

        // The fixture tool stores its effect and receipt atomically under the supplied key.
        const db = new Sqlite(path);
        db.exec("CREATE TABLE IF NOT EXISTS test_tool_effect (key TEXT PRIMARY KEY, intent TEXT, receipt TEXT, attempts INTEGER)");
        function inspect() {
          const rows = db.prepare("SELECT record FROM session_front_journal_v1 ORDER BY sequence").all();
          return rows.map(({ record }) => JSON.parse(record));
        }
        const tool = {
          async reconcile({ operationKey, intentDigest }) {
            if (crash === "tool-offline" || crash === "revoked-event" || crash === "legacy-store") {
              throw new Error("Unexpected tool access");
            }
            if (crash === "absent-tool" || crash === "always-absent") return { status: "absent" };
            if (crash === "unreconcilable-tool") return { status: "unreconcilable" };
            if (crash === "malformed-tool") return null;
            const row = db.prepare("SELECT intent, receipt FROM test_tool_effect WHERE key = ?").get(operationKey);
            if (!row) return { status: "absent" };
            if (row.intent !== intentDigest || crash === "lost-receipt") return { status: "unreconcilable" };
            return { status: "applied", receiptDigest: row.receipt };
          },
          async execute({ operationKey, intentDigest }) {
            if (!inspect().some((entry) => entry.operationId === body.operationId && entry.inputDigest != null)) {
              throw new Error("Tool called before durable frame intent");
            }
            db.prepare("INSERT INTO test_tool_effect VALUES (?, ?, ?, 1) ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1")
              .run(operationKey, intentDigest, digestFor("test-tool/receipt", { operationKey, intentDigest }));
            if (crash === "after-effect") kill();
            if (crash === "competing-head") {
              const intentReceipt = JSON.parse(Buffer.from(inspect()[0].receiptBytes).toString("utf8"));
              const next = {
                ...body, operationId: "competing-frame", expectedParent: intentReceipt.body.committedRoot,
                delta: { ...body.delta, lastTool: null },
              };
              const advanced = await advanceFrame(validate, {
                domain: envelope.domain, body: next, bodyDigest: digestFor(envelope.domain, next),
              }, binding, events, store);
              if (!advanced.ok || advanced.value.status !== "committed") throw new Error("Head did not advance");
            }
          },
        };
        async function runRecovery() {
          const result = await recoverFrame(validate, envelope, binding, events, journalWithCrash, tool);
          if (crash === "busy-at-publication" && publicationError !== "SQLITE_BUSY") {
            throw new Error("Expected SQLITE_BUSY at completion COMMIT, got " + publicationError);
          }
          if (!result.ok) return { error: result.error };
          const receipt = Buffer.from(result.value.receiptBytes);
          const published = validate("frame", "receipt", JSON.parse(receipt.toString("utf8")));
          if (crash === "advance-head") {
            const next = {
              ...body, operationId: "later-frame", expectedParent: published.envelope.body.committedRoot,
              delta: { ...body.delta, lastTool: null },
            };
            const advanced = await advanceFrame(validate, {
              domain: envelope.domain, body: next, bodyDigest: digestFor(envelope.domain, next),
            }, binding, events, store);
            if (!advanced.ok || advanced.value.status !== "committed") throw new Error("Head did not advance");
          }
          return { status: result.value.status, receipt: receipt.toString("base64url"), nextStep: result.value.nextStep };
        }
        let outcome;
        try {
          outcome = await runRecovery();
        } catch (error) {
          outcome = { error: error.message };
        }
        if (crash === "before-acknowledgment") kill();
        process.send(outcome);
        db.close();
      `,
    },
    bundle: true,
    format: "esm",
    platform: "node",
    packages: "external",
    write: false,
    plugins: [{
      name: "journal-sources",
      setup(plugin) {
        plugin.onResolve({ filter: /^better-sqlite3$/ }, () => ({
          path: requireSqlite.resolve("better-sqlite3"), external: true,
        }));
        plugin.onResolve({ filter: /engram-memory\/dist\/.*\.js$/ }, ({ path, resolveDir }) => ({
          path: resolve(resolveDir, path.replace("/dist/", "/").replace(/\.js$/, ".ts")),
        }));
      },
    }],
  });
  worker = bundle.outputFiles[0]!.text;
});

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function journalPath() {
  const root = process.env.TMPDIR ?? ".tmp/tmpdir";
  mkdirSync(root, { recursive: true });
  const directory = mkdtempSync(join(root, "w04-journal-"));
  directories.push(directory);
  return join(directory, "journal.sqlite");
}

interface RunOptions {
  journal?: Partial<FrameJournalIdentity>;
  body?: Record<string, unknown>;
  toolOperation?: string;
  observe?: boolean;
}

type RunReply = { status: string; receipt: string; nextStep?: string | null } | { error: string | MemoryErrorV1 };

async function run(path: string, crash?: string, options: RunOptions = {}) {
  const child = spawn(process.execPath, ["--input-type=module", "-", JSON.stringify({
    path, crash, fixtures, frame, options,
  })], { stdio: ["pipe", "ignore", "pipe", "ipc"], timeout: 10_000 });
  const replies: RunReply[] = [];
  let stderr = "";
  child.stderr!.setEncoding("utf8").on("data", (data) => { stderr += data; });
  child.on("message", (reply) => replies.push(reply));
  child.stdin!.end(worker);
  const exit = await once(child, "close");
  expect(stderr).toBe("");
  return { exit, replies };
}

async function retryRecovery(path: string, attempt: Awaited<ReturnType<typeof run>>) {
  const [reply] = attempt.replies;
  if (attempt.exit[0] === 0 && attempt.replies.length === 1 && reply && "error" in reply &&
      typeof reply.error !== "string" && reply.error.code === "STORE_UNAVAILABLE" && reply.error.retryable) {
    return run(path);
  }
  return attempt;
}

function expectWireConflict(result: Awaited<ReturnType<typeof run>>) {
  expect(result.exit).toEqual([0, null]);
  expect(result.replies).toMatchObject([{ status: "conflict" }]);
  const [{ receipt }] = result.replies as [{ receipt: string }];
  const bytes = Buffer.from(receipt, "base64url").toString("utf8");
  const wire = JSON.parse(bytes);
  expect(bytes).toBe(canonicalBytes(wire));
  expect(wire.body).toMatchObject({
    status: "conflict", committedParent: null, committedRoot: null, eventCursor: null,
    artifacts: [], toolReceiptDigest: null,
  });
  return wire.body;
}

function contents(path: string) {
  const Sqlite = requireSqlite("better-sqlite3");
  const db = new Sqlite(path, { readonly: true });
  try {
    const table = db.prepare("SELECT name FROM sqlite_master WHERE name = 'session_front_journal_v1'").get();
    const rows = table ? db.prepare("SELECT record FROM session_front_journal_v1 ORDER BY sequence").all() : [];
    const receipts = rows.map((row) =>
      Buffer.from(JSON.parse((row as { record: string }).record).receiptBytes).toString("base64url"));
    const effects = db.prepare("SELECT receipt, attempts FROM test_tool_effect").all();
    return { receipts, effects };
  } finally {
    db.close();
  }
}

it.each([
  ["before-intent", 0, 0],
  ["after-effect", 1, 1],
  ["before-publication", 1, 1],
  ["after-publication", 2, 1],
  ["before-acknowledgment", 2, 1],
] as const)("recovers the original bytes and one effect after death at %s", async (crash, frames, effects) => {
  const cleanPath = journalPath();
  const clean = await run(cleanPath);
  const original = contents(cleanPath);
  expect(clean).toEqual({
    exit: [0, null],
    replies: [{ status: "committed", receipt: original.receipts[1], nextStep: "step-2" }],
  });
  expect(original.receipts).toHaveLength(2);
  expect(original.effects).toHaveLength(1);
  const receipt = JSON.parse(Buffer.from(original.receipts[1]!, "base64url").toString("utf8"));
  expect(original.effects).toEqual([{ receipt: receipt.body.toolReceiptDigest, attempts: 1 }]);
  expect(receipt.body.toolReceiptDigest).toMatch(/^sha256:[0-9a-f]{64}$/);

  const path = journalPath();
  expect(await run(path, crash)).toEqual({ exit: [null, "SIGKILL"], replies: [] });
  const interrupted = contents(path);
  expect(interrupted.receipts).toEqual(original.receipts.slice(0, frames));
  expect(interrupted.effects).toEqual(original.effects.slice(0, effects));
  expect(await run(path)).toEqual(clean);
  expect(await run(path)).toEqual(clean);
  expect(contents(path)).toEqual(original);
});

it("refuses an unreconcilable effect and a changed retry", async () => {
  const path = journalPath();
  expect(await run(path, "after-effect")).toEqual({ exit: [null, "SIGKILL"], replies: [] });
  const interrupted = contents(path);
  expect(await run(path, "lost-receipt")).toEqual({
    exit: [0, null], replies: [{ error: "Tool effect cannot be reconciled" }],
  });
  const changed = await run(path, "changed-intent");
  expectWireConflict(changed);
  expect(contents(path)).toEqual(interrupted);
});

it.each(["tool-offline", "absent-tool", "unreconcilable-tool"])(
  "returns the durable completion with no tool access in mode %s", async (crash) => {
    const path = journalPath();
    const published = await run(path);
    expect(published.replies).toMatchObject([{ status: "committed" }]);
    const durable = contents(path);
    expect(await run(path, crash)).toEqual(published);
    expect(contents(path)).toEqual(durable);
  },
);

it.each([{ committedParent: null }, { artifacts: [] }, { toolReceiptDigest: null }, { branch: "foreign" }])(
  "refuses a stored completion that does not match its intent (%j)", async (change) => {
    const path = journalPath();
    expect((await run(path)).replies).toMatchObject([{ status: "committed" }]);
    const Sqlite = requireSqlite("better-sqlite3");
    const db = new Sqlite(path);
    try {
      const { record, sequence } = db.prepare(
        "SELECT record, sequence FROM session_front_journal_v1 ORDER BY sequence DESC LIMIT 1",
      ).get();
      const entry = JSON.parse(record);
      const envelope = JSON.parse(Buffer.from(entry.receiptBytes).toString("utf8"));
      Object.assign(envelope.body, change);
      envelope.bodyDigest = digestFor(envelope.domain, envelope.body);
      entry.receiptBytes = [...Buffer.from(canonicalBytes(envelope))];
      db.prepare("UPDATE session_front_journal_v1 SET record = ? WHERE sequence = ?")
        .run(JSON.stringify(entry), sequence);
    } finally {
      db.close();
    }
    const altered = contents(path);
    expect((await run(path, "tool-offline")).replies)
      .toEqual([{ error: "Journal receipt does not match the tool completion" }]);
    expect(contents(path)).toEqual(altered);
  },
);

it.each([
  { journal: { tenantId: "other" } }, { journal: { workspaceId: "other" } },
  { journal: { derivedWorktreeId: "other" } }, { journal: { sessionPseudoId: "other" } },
  { journal: { mandateId: "other" } }, { body: { task: "other" } }, { body: { branch: "other" } },
])("isolates the tool key across bindings (%j)", async (options) => {
  const path = journalPath();
  expect((await run(path)).replies).toMatchObject([{ status: "committed" }]);
  expect((await run(path, undefined, options)).replies).toMatchObject([{ status: "committed" }]);
  expect(contents(path).effects.map(({ attempts }: { attempts: number }) => attempts)).toEqual([1, 1]);
});

it("isolates tool operation IDs and refuses a changed intent under an existing tool key", async () => {
  const path = journalPath();
  expect((await run(path)).replies).toMatchObject([{ status: "committed" }]);
  const first = contents(path);
  const parent = JSON.parse(Buffer.from(first.receipts[1]!, "base64url").toString("utf8")).body.committedRoot;
  const next = { operationId: "fresh-frame", expectedParent: parent };
  expect((await run(path, "different-tool-intent", { body: next })).replies)
    .toEqual([{ error: "Tool effect cannot be reconciled" }]);
  const refused = contents(path);
  expect(refused.receipts).toHaveLength(3);
  expect(refused.effects).toEqual(first.effects);

  const newParent = JSON.parse(Buffer.from(refused.receipts[2]!, "base64url").toString("utf8")).body.committedRoot;
  expect((await run(path, "different-tool-intent", {
    body: { operationId: "another-frame", expectedParent: newParent }, toolOperation: "tool-2",
  })).replies).toMatchObject([{ status: "committed" }]);
  expect(contents(path).effects).toHaveLength(2);
});

it("converges on one completion and one effect for concurrent processes", async () => {
  const path = journalPath();
  expect(await run(path, "before-intent")).toEqual({ exit: [null, "SIGKILL"], replies: [] });
  const [first, second] = await Promise.all([run(path), run(path)]);
  // Both contenders have closed their SQLite connections before any exact retry.
  const left = await retryRecovery(path, first);
  const right = await retryRecovery(path, second);
  expect(left).toEqual(right);
  const durable = contents(path);
  expect(left.replies).toEqual([{ status: "committed", receipt: durable.receipts[1], nextStep: "step-2" }]);
  expect(durable.receipts).toHaveLength(2);
  expect(durable.effects).toHaveLength(1);
});

it("returns a retryable busy completion and preserves the durable intent and effect", async () => {
  const path = journalPath();
  const blocked = await run(path, "busy-at-publication");
  expect(blocked.exit).toEqual([0, null]);
  expect(blocked.replies).toEqual([{ error: {
    operation: "capture", code: "STORE_UNAVAILABLE",
    message: "Session storage could not complete the transaction.", retryable: true,
  } }]);
  const pending = contents(path);
  expect(pending.receipts).toHaveLength(1);
  const intent = JSON.parse(Buffer.from(pending.receipts[0]!, "base64url").toString("utf8"));
  expect(intent.body).toMatchObject({ operationId: frame.messages.genesis.envelope.body.operationId, toolReceiptDigest: null });
  expect(pending.effects).toMatchObject([{ attempts: 1 }]);

  const resumed = await retryRecovery(path, blocked);
  const durable = contents(path);
  expect(resumed.replies).toEqual([{ status: "committed", receipt: durable.receipts[1], nextStep: "step-2" }]);
  expect(durable.receipts).toHaveLength(2);
  expect(durable.receipts[0]).toBe(pending.receipts[0]);
  expect(durable.effects).toEqual(pending.effects);
});

it.each(["always-absent", "malformed-tool"])("refuses to publish without an applied receipt (%s)", async (crash) => {
  const path = journalPath();
  expect((await run(path, crash)).replies).toEqual([{ error: "Tool effect cannot be reconciled" }]);
  expect(contents(path).receipts).toHaveLength(1);
  expect(contents(path).effects).toHaveLength(crash === "always-absent" ? 1 : 0);
});

it("returns a canonical completion conflict if another frame advances the head", async () => {
  const path = journalPath();
  const conflict = expectWireConflict(await run(path, "competing-head"));
  expect(conflict.operationId).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(contents(path).receipts).toHaveLength(2);
  expect(contents(path).effects).toHaveLength(1);
});

it("propagates the missing journal capability without accessing the tool", async () => {
  const path = journalPath();
  const result = await run(path, "legacy-store");
  expect(result.replies).toMatchObject([{ error: { code: "CAPABILITY_UNAVAILABLE" } }]);
  expect(contents(path)).toEqual({ receipts: [], effects: [] });
});

it("reauthorizes an observed event before returning a stored completion", async () => {
  const path = journalPath();
  const options = { observe: true };
  const published = await run(path, undefined, options);
  expect(published.replies).toMatchObject([{ status: "committed" }]);
  const original = contents(path);
  expect((await run(path, "revoked-event", options)).replies)
    .toEqual([{ error: "Observed event is unavailable under the frame binding" }]);
  expect(contents(path)).toEqual(original);
});

it("replays the stored receipt after an unrelated frame advances the head", async () => {
  const path = journalPath();
  const published = await run(path);
  expect(published.exit).toEqual([0, null]);
  expect(published.replies).toMatchObject([{ status: "committed", nextStep: "step-2" }]);
  expect(await run(path, "advance-head")).toEqual(published);
  const advanced = contents(path);
  expect(advanced.receipts).toHaveLength(3);
  expect(await run(path)).toEqual(published);
  expect(contents(path)).toEqual(advanced);
});
