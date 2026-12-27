import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { afterEach, beforeAll, expect, it } from "vitest";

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

        const { path, crash, fixtures, frame } = JSON.parse(process.argv[2]);
        const kill = () => process.kill(process.pid, "SIGKILL");
        const template = frame.messages.genesis.envelope;
        const journal = {
          tenantId: "tenant", workspaceId: "workspace", derivedWorktreeId: "worktree",
          sessionPseudoId: "session", mandateId: "mandate",
        };
        const intent = { operationId: "tool-1", receiptDigest: null, intentDigest: "sha256:" + "a".repeat(64) };
        const body = {
          ...template.body, visibleThrough: "0", observedEventIds: [],
          delta: { ...template.body.delta, lastTool: intent },
        };
        if (crash === "changed-intent") body.delta.nextStep = null;
        const envelope = { domain: template.domain, body, bodyDigest: digestFor(template.domain, body) };
        const { producer, scope, purpose, policyDigest, task, branch } = body;
        const binding = { producer, scope, purpose, policyDigest, task, branch, journal };
        const validate = createWireValidator((asset) => readFileSync(fixtures + "/" + asset));
        const events = {
          async readVisibleThrough() { return 0n; },
          async readEvent() { return null; },
          async readArtifact() { return Buffer.from(frame.artifactBytesBase64url, "base64url"); },
        };
        const store = createSqliteSessionFrontJournalV1(path);
        let transactions = 0;
        const journalWithCrash = {
          async transact(scope, apply) {
            const number = ++transactions;
            const result = await store.transact(scope, async (tx) => {
              const result = await apply(tx);
              if (number === 1 && crash === "before-intent") kill();
              if (number === 2 && crash === "before-publication") kill();
              return result;
            });
            if (number === 2 && crash === "after-publication") kill();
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
            const row = db.prepare("SELECT intent, receipt FROM test_tool_effect WHERE key = ?").get(operationKey);
            if (!row) return { status: "absent" };
            if (row.intent !== intentDigest || crash === "lost-receipt") return { status: "unreconcilable" };
            return { status: "applied", receiptDigest: row.receipt };
          },
          async execute({ operationKey, intentDigest }) {
            const [entry] = inspect();
            if (entry.operationId !== body.operationId || entry.inputDigest == null) {
              throw new Error("Tool called before durable frame intent");
            }
            db.prepare("INSERT INTO test_tool_effect VALUES (?, ?, ?, 1) ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1")
              .run(operationKey, intentDigest, digestFor("test-tool/receipt", { operationKey, intentDigest }));
            if (crash === "after-effect") kill();
          },
        };
        let outcome;
        try {
          const result = await recoverFrame(validate, envelope, binding, events, journalWithCrash, tool);
          if (!result.ok) throw new Error(JSON.stringify(result.error));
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
          outcome = { status: result.value.status, receipt: receipt.toString("base64url"), nextStep: result.value.nextStep };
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

async function run(path: string, crash?: string) {
  const child = spawn(process.execPath, ["--input-type=module", "-", JSON.stringify({
    path, crash, fixtures, frame,
  })], { stdio: ["pipe", "ignore", "pipe", "ipc"], timeout: 10_000 });
  const replies: unknown[] = [];
  let stderr = "";
  child.stderr!.setEncoding("utf8").on("data", (data) => { stderr += data; });
  child.on("message", (reply) => replies.push(reply));
  child.stdin!.end(worker);
  const exit = await once(child, "close");
  expect(stderr).toBe("");
  return { exit, replies };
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
  expect(changed.exit).toEqual([0, null]);
  expect(changed.replies).toMatchObject([{ status: "conflict" }]);
  expect(contents(path)).toEqual(interrupted);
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
