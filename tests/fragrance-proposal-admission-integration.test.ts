import { readFileSync, writeFileSync } from "node:fs";
import { Command } from "commander";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { parse } from "yaml";

import { digestOfPreimage } from "../src/authoring/index.js";
import { admitFragranceBatch, dryRunFragranceBatch } from "../src/fragrance/proposal-admission.js";
import { registerFragranceAdmissionCommands } from "../src/fragrance/proposal-admission-cli.js";
import type { FragranceProposal } from "../src/fragrance/proposal-schema.js";
import { root, setup, snapshotBytes, source } from "./helpers/fragrance-admission.js";

it("runs both CLI commands and serializes a concurrent replay", async () => {
  const { options, approvals, decisionsPath } = setup();
  const args = ["--head", options.headPath, "--trusted-reviewers", options.trustPath, ...options.proposalPaths];
  const profilesRoot = fileURLToPath(new URL("../../", root));
  const program = new Command();
  registerFragranceAdmissionCommands(program, profilesRoot);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await program.parseAsync(["fragrance-proposal-candidate", ...args], { from: "user" });
    const result = JSON.parse(String(log.mock.calls[0]?.[0]));
    expect(result.kind).toBe("candidate");
    expect(result.candidateDigest).toBe(digestOfPreimage(result.candidate));
    writeFileSync(decisionsPath, JSON.stringify(approvals(result.candidate)));
    const [receipt] = await Promise.all([
      admitFragranceBatch({ ...options, decisionsPath }),
      program.parseAsync(["fragrance-proposal-admit", "--decisions", decisionsPath, ...args], { from: "user" }),
    ]);
    expect(JSON.parse(String(log.mock.calls[1]?.[0]))).toEqual(receipt);
    expect(JSON.parse(readFileSync(options.headPath, "utf8")).journal).toHaveLength(1);
  } finally {
    log.mockRestore();
  }
});

it("appends a metadata amendment against the admitted revision and retains previous metadata", async () => {
  const { options, approvals, apply, candidate, proposalFile, first } = setup();
  const initial = await apply(approvals());
  const { snapshot: head } = JSON.parse(readFileSync(options.headPath, "utf8"));
  const [, registered] = head.admission.sourceLedger;
  const change = {
    op: "amendSourceRelease", graphId: "G1", externalFacts: [], reason: "Correct the synthetic catalogue title.",
    previousMetadataDigest: registered.metadataDigest,
    draft: {
      ...source.draft, edition: "2", title: "Corrected title",
      sourceReleaseId: { kind: "existing", id: registered.sourceReleaseId },
      resourceId: { kind: "existing", id: registered.resourceId },
    },
  } as const;
  const amendment: FragranceProposal = {
    ...first, proposalId: "FR-P-9010", baseRevision: initial.nextRevision,
    changes: [{ ...change, externalFacts: [] }],
  };
  const proposalPaths = [proposalFile(amendment)];
  const batchOptions = { ...options, proposalPaths };
  const plan = candidate(batchOptions);
  expect(plan.allocations).toEqual([]);
  expect(plan.dependencyPins).toContainEqual(expect.objectContaining({ metadataDigest: registered.metadataDigest }));
  await apply(approvals(plan), batchOptions);
  const { snapshot: next } = JSON.parse(readFileSync(options.headPath, "utf8"));
  expect(next.admission.sourceLedger[1]).toEqual(registered);
  expect(next.admission.sourceLedger[2]).toMatchObject({
    metadataRevision: 2, sourceReleaseId: registered.sourceReleaseId,
    clearanceStatus: "unverified", previousRelease: registered.previousRelease,
    draft: { title: "Corrected title" },
  });
});

it("refuses mixed graphs, mixed categories, and content without authority", () => {
  const { options, first, second, proposalFile } = setup();
  const mixedGraphs = proposalFile({ ...second, changes: [{ ...source, graphId: "G3" }] });
  expect(() => dryRunFragranceBatch({ ...options, proposalPaths: [options.proposalPaths[0]!, mixedGraphs] }))
    .toThrow(/one operation category and graph/);
  const fact = parse(readFileSync(new URL("fixtures/proposals/valid/proposePublicFact.proposal.yaml", root), "utf8"));
  const content = proposalFile({ ...fact, baseRevision: first.baseRevision });
  expect(() => dryRunFragranceBatch({ ...options, proposalPaths: [content] })).toThrow(/authoritative rights clearance/);
  expect(() => dryRunFragranceBatch({ ...options, proposalPaths: [options.proposalPaths[0]!, content] }))
    .toThrow(/one operation category and graph/);
  const vocabulary = parse(readFileSync(new URL("fixtures/proposals/valid/addConcept.proposal.yaml", root), "utf8"));
  vocabulary.changes[0].externalFacts = [{ ...fact.changes[0].externalFacts[0], targetPath: "/definition" }];
  const externallyDerived = proposalFile({ ...vocabulary, baseRevision: first.baseRevision });
  expect(() => dryRunFragranceBatch({ ...options, proposalPaths: [externallyDerived] })).toThrow(/authoritative rights clearance/);
  expect(readFileSync(options.headPath, "utf8")).toBe(snapshotBytes);
});

it("admits independently authored vocabulary in batch order", async () => {
  const { options, approvals, apply, candidate, proposalFile, first, second } = setup();
  const set = proposalFile({
    ...first, changes: [{ op: "addValueSet", termId: "SyntheticSet", partition: "L1", definition: "Synthetic set.",
      ordering: "ordinal", externalFacts: [] }],
  });
  const term = proposalFile({
    ...second, changes: [{ op: "addConcept", termKind: "value", termId: "SyntheticValue", partition: "L1",
      valueSetId: "SyntheticSet", rank: 0, definition: "Synthetic value.", externalFacts: [] }],
  });
  expect(() => candidate({ ...options, proposalPaths: [set] })).toThrow(/must have a member/);
  const batchOptions = { ...options, proposalPaths: [set, term] };
  const plan = candidate(batchOptions);
  const receipt = await apply(approvals(plan), batchOptions);
  const { snapshot: next } = JSON.parse(readFileSync(options.headPath, "utf8"));
  expect(digestOfPreimage(next)).toBe(receipt.nextRevision);
  expect(next.vocabulary.map((change: { termId: string }) => change.termId)).toEqual(["SyntheticSet", "SyntheticValue"]);
});

it("binds a graph-qualified upstream release to the supplied graph ledger pin", async () => {
  const { options, approvals, apply, candidate, proposalFile, first } = setup();
  const initial = await apply(approvals());
  const [registered] = JSON.parse(readFileSync(options.headPath, "utf8")).snapshot.admission.sourceLedger;
  function supplementary(releasePin: string): FragranceProposal {
    return {
      ...first, proposalId: "FR-P-9012", baseRevision: initial.nextRevision, changes: [{
        ...source, graphId: "G3", draft: {
          ...source.draft, upstreamSources: { state: "resolved", refs: [
            { kind: "sourceRelease", graphId: "G1", releasePin, id: registered.sourceReleaseId },
          ] },
        },
      }],
    };
  }
  const invalid = proposalFile(supplementary(initial.nextRevision));
  expect(() => candidate({ ...options, proposalPaths: [invalid] })).toThrow(/releasePin/);
  const { ledgerRevisions } = candidate({
    ...options, proposalPaths: [proposalFile({ ...first, proposalId: "FR-P-9013", baseRevision: initial.nextRevision })],
  });
  const batchOptions = { ...options, proposalPaths: [proposalFile(supplementary(ledgerRevisions.G1))] };
  const plan = candidate(batchOptions);
  expect(plan.graphId).toBe("G3");
  expect(plan.dependencyPins).toEqual([{
    graphId: "G1", releasePin: ledgerRevisions.G1, sourceReleaseId: registered.sourceReleaseId,
    metadataDigest: registered.metadataDigest,
  }]);
  await apply(approvals(plan), batchOptions);
});
