import { describe, expect, it } from "vitest";
import type {
  SessionFrontFrameCommitV1,
  SessionFrontStoreV1,
} from "../engram-memory/session-front-engine.js";
import { receiptDigest } from "../engram-memory/dist/index.js";
import { commitSessionJournalFrameV1 } from "../src/session-front/journal.js";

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
    const result = await commitSessionJournalFrameV1(store, frame, genesis, (cursor) => {
      expect(cursor).toBe("1");
      return { root: digest("a"), receiptBytes: genesisBytes };
    });
    expect(result).toEqual({ ok: true, value: { status: "committed", receiptBytes: genesisBytes } });
    expect(reads).toEqual(["replay", "head"]);
    reads.length = 0;
    const changed = await commitSessionJournalFrameV1(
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
    await commitSessionJournalFrameV1(store, frame, genesis, () =>
      ({ root: digest("a"), receiptBytes: genesisBytes }));
    const other = { ...next, operationId: "other", inputDigest: digest("4") };
    const race = await Promise.all([
      commitSessionJournalFrameV1(store, frame, next, successor),
      commitSessionJournalFrameV1(store, frame, other, successor),
    ]);
    expect(race).toEqual([
      { ok: true, value: { status: "committed", receiptBytes: Uint8Array.of(0x42) } },
      { ok: true, value: { status: "conflict" } },
    ]);
    expect(commits).toHaveLength(2);
    expect(commits[1]).toMatchObject({
      ...next, inputDigest: receiptDigest("session-frame-input", { scope: frame, ...next }),
      root: digest("b"), cursor: "2",
    });
  });

  it("returns the original bytes after a head advance using the persisted journal alone", async () => {
    const { store, commits } = journal();
    const first = await commitSessionJournalFrameV1(store, frame, genesis, () =>
      ({ root: digest("a"), receiptBytes: genesisBytes }));
    if (!first.ok || first.value.status !== "committed") throw new Error("expected genesis");
    first.value.receiptBytes.fill(0);
    await commitSessionJournalFrameV1(store, frame, next, successor);
    const reopened = journal(true, structuredClone(commits));
    const retry = await commitSessionJournalFrameV1(reopened.store, frame, genesis, () => {
      throw new Error("exact retry must not prepare a receipt");
    });
    expect(retry).toEqual({ ok: true, value: { status: "committed", receiptBytes: genesisBytes } });
    expect(reopened.reads).toEqual(["replay"]);
    expect(reopened.commits).toHaveLength(2);
  });

  it("refuses a journal transaction without the frame capability", async () => {
    const { store, commits } = journal(false);
    const result = await commitSessionJournalFrameV1(store, frame, genesis, successor);
    expect(result).toMatchObject({ ok: false, error: { code: "CAPABILITY_UNAVAILABLE" } });
    expect(commits).toHaveLength(0);
  });
});
