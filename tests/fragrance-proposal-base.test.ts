import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { stringify } from "yaml";

import { digestOfPreimage } from "../src/authoring/index.js";
import { checkFragranceProposalDirectory } from "../src/fragrance/proposal-batch.js";
import { proposalOperations } from "../src/fragrance/proposal-schema.js";
import { getFragranceDefinitionDigest, readProposalSnapshot } from "../src/fragrance/proposal-snapshot.js";
import { resolveFragranceRelease } from "../src/fragrance/release.js";

const profileRoot = fileURLToPath(new URL("../profiles/fragrance/0.1.0/", import.meta.url));

async function digestFromCli(termId: string, snapshotPath: string): Promise<string> {
  const { main } = await import("../src/cli.js");
  const previousArgv = process.argv;
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  process.argv = [process.execPath, "engram", "fragrance-definition-digest", termId, "--base-snapshot", snapshotPath];
  try {
    await main();
    expect(log).toHaveBeenCalledTimes(1);
    return String(log.mock.calls[0]?.[0]);
  } finally {
    log.mockRestore();
    process.argv = previousArgv;
  }
}

describe("published fragrance proposal base", () => {
  const base = join(profileRoot, "base");
  const snapshotPath = join(base, "base-revision.json");

  it("pins the exact snapshot and policy and defines all 38 native classes once", () => {
    const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
    const policy = JSON.parse(readFileSync(join(base, "policy.json"), "utf8"));
    const manifest = JSON.parse(readFileSync(join(base, "manifest.json"), "utf8"));
    const resolved = resolveFragranceRelease("fragrance@0.1.0");
    if (!resolved.ok) throw new Error(resolved.detail);

    expect(manifest.baseRevision).toBe(digestOfPreimage(snapshot));
    expect(snapshot.policyDigest).toBe(digestOfPreimage(policy));
    expect(snapshot.profileBundleDigest).toBe(resolved.release.bundleDigest);
    expect(snapshot.corpus).toEqual({ entities: [], assertions: [] });
    expect(snapshot.vocabulary).toEqual([]);
    const nativeClasses = Object.keys(resolved.release.profile.node_types).sort();
    expect(nativeClasses).toHaveLength(38);
    expect(Object.keys(snapshot.definitions).sort()).toEqual(nativeClasses);
    expect(policy.operationUnion.closed).toBe(true);
    expect([...policy.operationUnion.operations].sort()).toEqual(Object.keys(proposalOperations).sort());
  });

  it("uses the digest tool's published definition digest when checking amendments", async () => {
    const snapshot = readProposalSnapshot(snapshotPath);
    const { baseRevision } = JSON.parse(readFileSync(join(base, "manifest.json"), "utf8"));
    const digest = await digestFromCli("Substance", snapshotPath);
    const { definitions } = JSON.parse(readFileSync(snapshotPath, "utf8"));
    expect(digest).toBe(digestOfPreimage(definitions.Substance));
    expect(() => getFragranceDefinitionDigest("id", snapshot)).toThrow("no published definition");
    const proposal = {
      proposalVersion: "0.1.0",
      proposalId: "FR-P-9500",
      targetProfileVersion: "fragrance@0.1.0",
      baseRevision,
      changes: [{
        op: "amendDefinition",
        termId: "Substance",
        definition: "A chemical identity characterized by its molecular structure.",
        previousDefinitionDigest: digest,
        externalFacts: [],
      }],
    };
    const directory = mkdtempSync(join(tmpdir(), "fragrance-base-amendment-"));
    try {
      writeFileSync(join(directory, "valid.proposal.yaml"), stringify(proposal));
      proposal.proposalId = "FR-P-9501";
      proposal.changes[0]!.previousDefinitionDigest = digestOfPreimage("A different definition");
      writeFileSync(join(directory, "wrong-digest.proposal.yaml"), stringify(proposal));

      expect(checkFragranceProposalDirectory(directory, { baseRevision, baseSnapshot: snapshot })).toMatchObject([
        { ok: true, reasons: [] },
        { ok: false, reasons: [expect.stringContaining("previousDefinitionDigest")] },
      ]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
