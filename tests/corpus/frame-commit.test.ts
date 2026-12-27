import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { advanceFrame } from "../../src/corpus/frame-commit.js";
import type { FrameEventBinding, FrameEventPort } from "../../src/corpus/frame-events.js";
import { createWireValidator, type WireEnvelope } from "../../src/corpus/wire.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical-core.js";
import { createSqliteSessionFrontJournalV1 } from "../../src/session-front/journal.js";

const fixtures = resolve(import.meta.dirname, "../fixtures/corpus/l04");
const asset = (path: string) => readFileSync(resolve(fixtures, path));
const { frame } = JSON.parse(asset("fixtures/memory/wire-vectors.json").toString("utf8"));
const template = frame.messages.genesis.envelope as WireEnvelope;
const validate = createWireValidator(asset);

const binding: FrameEventBinding = {
  producer: String(template.body.producer),
  scope: String(template.body.scope),
  purpose: String(template.body.purpose),
  policyDigest: String(template.body.policyDigest),
  task: String(template.body.task),
  branch: String(template.body.branch),
  journal: {
    tenantId: "tenant",
    workspaceId: "workspace",
    derivedWorktreeId: "worktree",
    sessionPseudoId: "session",
    mandateId: "mandate",
  },
};
const port: FrameEventPort = {
  async readVisibleThrough() { return 0n; },
  async readEvent() { return null; },
  async readArtifact() { return Buffer.from(frame.artifactBytesBase64url, "base64url"); },
};

function digest(domain: string, body: unknown): string {
  return "sha256:" + createHash("sha256").update(domain).update("\0").update(canonicalBytes(body)).digest("hex");
}

function request(changes: Record<string, unknown> = {}): WireEnvelope {
  const body = { ...template.body, observedEventIds: [], visibleThrough: "0", ...changes };
  return { domain: template.domain, body, bodyDigest: digest(template.domain, body) };
}

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function journal() {
  const tempRoot = process.env.TMPDIR ?? ".tmp/tmpdir";
  mkdirSync(tempRoot, { recursive: true });
  const directory = mkdtempSync(join(tempRoot, "w03-journal-"));
  directories.push(directory);
  const path = join(directory, "journal.sqlite");
  const open = () => createSqliteSessionFrontJournalV1(path);
  return { store: open(), open };
}

type Store = ReturnType<typeof createSqliteSessionFrontJournalV1>;
type AdvanceResult = Awaited<ReturnType<typeof advanceFrame>>;

const advance = (input: unknown, store: Store, eventPort = port) =>
  advanceFrame(validate, input, binding, eventPort, store);

function receipt(result: AdvanceResult) {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const { status, receiptBytes } = result.value;
  const json = Buffer.from(receiptBytes).toString("utf8");
  const checked = validate("frame", "receipt", JSON.parse(json));
  expect(checked.envelope.body.status).toBe(status);
  expect(json).toBe(canonicalBytes(checked.envelope));
  return { body: checked.envelope.body, status, receiptBytes };
}

async function expectCursor(store: Store, cursor: string) {
  const { tenantId, workspaceId } = binding.journal;
  expect(await store.transact({ tenantId, workspaceId }, async (tx) => ({ ok: true, value: tx.cursor }))).toEqual({
    ok: true, value: cursor,
  });
}

function expectConflict(result: AdvanceResult, input: WireEnvelope) {
  expect(receipt(result).body).toMatchObject({
    status: "conflict", operationId: input.body.operationId, payloadDigest: input.bodyDigest,
    committedParent: null, committedRoot: null, eventCursor: null, artifacts: [], toolReceiptDigest: null,
  });
}

it("commits genesis with the authorized artifact and tool receipt at the journal cursor", async () => {
  const { store } = journal();
  const input = request();
  const { body } = receipt(await advance(input, store));
  const delta = frame.messages.genesis.envelope.body.delta;
  expect(body).toMatchObject({
    status: "committed", operationId: input.body.operationId, payloadDigest: input.bodyDigest,
    committedParent: null, eventCursor: "1", artifacts: delta.artifacts,
    toolReceiptDigest: delta.lastTool.receiptDigest,
  });
  const address = {
    tenantId: "tenant", workspaceId: "workspace", worktreeId: "worktree", sessionRef: "session",
    mandateDigest: digest("engram-corpus/frame-mandate/v1", "mandate"), taskId: binding.task, branchId: binding.branch,
  };
  expect(body.committedRoot).toBe(digest("engram-corpus/frame-root/v1", { address, payloadDigest: input.bodyDigest }));
  await expectCursor(store, "2");
});

it("commits a successor against the current root with its own cursor", async () => {
  const { store } = journal();
  const first = receipt(await advance(request(), store));
  const { delta } = frame.messages.successor.envelope.body;
  const next = request({ operationId: "next", expectedParent: first.body.committedRoot, delta });
  const second = receipt(await advance(next, store));
  expect(second.body).toMatchObject({
    status: "committed", payloadDigest: next.bodyDigest, committedParent: first.body.committedRoot, eventCursor: "2",
    toolReceiptDigest: null,
  });
  expect(second.body.committedRoot).not.toBe(first.body.committedRoot);
  await expectCursor(store, "3");
});

it("replays the original receipt bytes after head advancement and reopening", async () => {
  const { store, open } = journal();
  const input = request();
  const first = receipt(await advance(input, store));
  const next = request({ operationId: "next", expectedParent: first.body.committedRoot });
  expect(receipt(await advance(next, store)).status).toBe("committed");
  const reopened = open();
  const replay = receipt(await advance(input, reopened));
  expect(replay.receiptBytes).toEqual(first.receiptBytes);
  await expectCursor(reopened, "3");
});

it("returns a wire conflict when an operation ID is retried with a different payload", async () => {
  const { store } = journal();
  const first = receipt(await advance(request(), store));
  const changedDelta = request({ delta: frame.messages.successor.envelope.body.delta });
  expectConflict(await advance(changedDelta, store), changedDelta);
  const changed = request({ expectedParent: first.body.committedRoot });
  expectConflict(await advance(changed, store), changed);
  await expectCursor(store, "2");
});

it("commits only one of two writers with the same expected parent", async () => {
  const { store, open } = journal();
  const first = receipt(await advance(request(), store));
  const left = request({ operationId: "left", expectedParent: first.body.committedRoot });
  const right = request({ operationId: "right", expectedParent: first.body.committedRoot });
  const results = await Promise.all([advance(left, store), advance(right, open())]);
  expect(results.map((result) => receipt(result).status).sort()).toEqual(["committed", "conflict"]);
  const loser = receipt(results[0]!).status === "conflict" ? 0 : 1;
  expectConflict(results[loser]!, [left, right][loser]!);
  await expectCursor(store, "3");
});

it("returns a typed refusal and leaves the journal unchanged when atomic frames are unavailable", async () => {
  const { store } = journal();
  const write = vi.fn(async () => { throw new Error("unexpected ordinary write"); });
  const legacy: Store = {
    transact: (scope, apply) => store.transact(scope, (tx) => apply({ ...tx, frames: undefined, write })),
  };
  expect(await advance(request(), legacy)).toMatchObject({ ok: false, error: { code: "CAPABILITY_UNAVAILABLE" } });
  expect(write).not.toHaveBeenCalled();
  await expectCursor(store, "1");
  expect(receipt(await advance(request(), store)).body.eventCursor).toBe("1");
});

it.each([
  { input: { ...request(), bodyDigest: template.bodyDigest }, error: /body digest/i },
  { input: request({ branch: "foreign" }), error: /authenticated binding/i },
  { input: request({ observedEventIds: ["event:missing"] }), error: /event.*unavailable/i },
  { input: request(), error: /artifact.*unavailable/i },
])("refuses invalid or unauthorized requests before entering the journal ($error)", async ({ input, error }) => {
  const transact = vi.fn(() => { throw new Error("unexpected journal transaction"); });
  const denied = { ...port, async readArtifact() { return null; } };
  await expect(advance(input, { transact }, denied)).rejects.toThrow(error);
  expect(transact).not.toHaveBeenCalled();
});
