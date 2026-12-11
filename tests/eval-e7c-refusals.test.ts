// E7c-INT r1 (REVIEW-L09-carbon BLOCKING 1): the refusals on both sides of the L07 -> E7c boundary,
// each one proved to happen before any port activity and before any write.
// L07 side: an unknown or duplicate audit unit id, a tampered bundle digest, an invalid custody
// capability and an invalid tie-break partition list all refuse with zero probes, zero calls and an
// empty output directory. E7c side: a tampered, malformed or duplicate-key primaryFile is refused by
// `parseJudgeVerdicts` before `projectEffective` runs, and a cross-wired primary/audit pair is refused
// by `verifyJudgeRunEvidence` instead of validating silently.
// The activity witness is the fixture port: every dispatch probes once and calls once, so an empty
// `probes`/`calls` pair can only mean the refusal fired before dispatch.
import { readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { parseJudgeVerdicts } from "../src/citation-validator/schemas.js";
import type { CitationValidatorBundleManifest, JudgeVerdictsFile } from "../src/citation-validator/types.js";
import { runJudgeCite } from "../src/eval/judge-cite.js";
import { verifyJudgeRunEvidence, type JudgeRunEvidenceBundle } from "../src/eval/judge-verify.js";
import {
  SPECS, auditUnitIds, bundleOf, capability, citeInput, cleanupFixtureDirs, makePort, projectWith, readJson,
  redigested, runAdapter, type AdapterRun, type FixturePort, type PrimaFile, type Projection,
} from "./eval-e7c-fixture.js";

afterEach(cleanupFixtureDirs);

function expectZeroActivity(port: FixturePort, outDir: string): void {
  expect(port.calls, "no seat is called before a refusal").toEqual([]);
  expect(port.probes, "no seat is probed before a refusal").toEqual([]);
  expect(readdirSync(outDir), "no evidence file is written before a refusal").toEqual([]);
}
function tamperedBundle(): CitationValidatorBundleManifest {
  const manifest = bundleOf(SPECS) as unknown as Record<string, unknown>;
  const entities = structuredClone(manifest.entities) as { slots: { proposed: { value: string } }[] }[];
  entities[0]!.slots[0]!.proposed.value = "999 Rue Tamper";
  manifest.entities = entities;
  return manifest as unknown as CitationValidatorBundleManifest;
}
interface IngestCounter {
  projected: number;
}
// The E7c ingest order: parse, then project. The counter proves the projector never ran on a file the
// parser refused, which is what "refused before projectEffective" means for this boundary.
function ingestJudgeVerdicts(run: AdapterRun, raw: unknown, counter: IngestCounter): Projection {
  const parsed: JudgeVerdictsFile = parseJudgeVerdicts(raw);
  counter.projected += 1;
  return projectWith(run, parsed);
}
const byKey = (a: JudgeVerdictsFile["records"][number], b: JudgeVerdictsFile["records"][number]): number =>
  a.judgeKey < b.judgeKey ? -1 : 1;

describe("eval E7c integration refusals (E7c-INT r1, L07 -> E7c boundary)", () => {
  it("l07_refusals_leave_no_port_activity_and_no_output", async () => {
    const unknownPort = makePort();
    const unknown = citeInput({ port: unknownPort, auditUnitIds: ["no-such-unit"] });
    await expect(runJudgeCite(unknown)).rejects.toThrow(/eval-judge-cite: unknown_audit_unit/);
    expectZeroActivity(unknownPort, unknown.outDir);

    const duplicatePort = makePort();
    const twice = auditUnitIds()[0]!;
    const duplicate = citeInput({ port: duplicatePort, auditUnitIds: [twice, twice] });
    await expect(runJudgeCite(duplicate)).rejects.toThrow(/eval-judge-cite: audit_unit_ids: duplicate audit unit id/);
    expectZeroActivity(duplicatePort, duplicate.outDir);

    const digestPort = makePort();
    const tampered = citeInput({ port: digestPort, bundle: { manifest: tamperedBundle() } });
    await expect(runJudgeCite(tampered)).rejects.toThrow(/bundleDigest mismatch/);
    expectZeroActivity(digestPort, tampered.outDir);

    const capabilityPort = makePort();
    const copiedCapability = citeInput({ port: capabilityPort, capability: { ...capability() } });
    await expect(runJudgeCite(copiedCapability)).rejects.toThrow(/capability is not an issued EM-J2b capability/);
    expectZeroActivity(capabilityPort, copiedCapability.outDir);

    const closedPartitionPort = makePort();
    const closedPartition = citeInput({ port: closedPartitionPort, tieBreakPartitions: ["eval-sealed"] });
    await expect(runJudgeCite(closedPartition)).rejects.toThrow(/eval-judge-cite: tie_break_partitions/);
    expectZeroActivity(closedPartitionPort, closedPartition.outDir);

    const unsortedPort = makePort();
    const unsorted = citeInput({ port: unsortedPort, tieBreakPartitions: ["discovery", "dev"] });
    await expect(runJudgeCite(unsorted)).rejects.toThrow(/eval-judge-cite: tie_break_partitions: .*sorted unique/);
    expectZeroActivity(unsortedPort, unsorted.outDir);
  });

  it("e7c_ingest_refuses_tampered_and_malformed_primary_files_before_projection", async () => {
    const run = await runAdapter();
    const counter: IngestCounter = { projected: 0 };

    // Control: the untouched bytes parse and project, so every refusal below turns on its own defect.
    expect(ingestJudgeVerdicts(run, readJson(run.result.primaryFilePath), { projected: 0 }).effective).toHaveLength(1);

    const tampered = readJson(run.result.primaryFilePath);
    const tamperedRecords = tampered.records as { value: string }[];
    tamperedRecords[0]!.value = "999 Rue Tamper";
    expect(() => ingestJudgeVerdicts(run, tampered, counter)).toThrow(/judgeDigest mismatch/);
    expect(counter.projected, "a tampered file never reaches projectEffective").toBe(0);

    const malformed = readJson(run.result.primaryFilePath);
    malformed.schema = "engram.citation-validator.judge-verdicts/v0";
    expect(() => ingestJudgeVerdicts(run, malformed, counter)).toThrow(/judgeVerdicts\.schema malformed/);
    expect(counter.projected, "a malformed file never reaches projectEffective").toBe(0);

    const duplicated = readJson(run.result.primaryFilePath);
    const duplicatedRecords = duplicated.records as Record<string, unknown>[];
    duplicatedRecords.splice(1, 0, structuredClone(duplicatedRecords[0]!));
    expect(() => ingestJudgeVerdicts(run, duplicated, counter)).toThrow(/sorted by judgeKey with no duplicates/);
    expect(counter.projected, "a duplicate-key file never reaches projectEffective").toBe(0);
  });

  it("e7c_verification_refuses_cross_wired_primary_and_audit_files", async () => {
    const run = await runAdapter();
    // Control: the honest evidence bundle verifies, so the refusals below turn on the cross-wiring.
    expect(() => verifyJudgeRunEvidence(run.result.bundle, run.result.registered)).not.toThrow();

    // The two files swapped on disk, against the manifest that binds each digest to its own role.
    const swapped: JudgeRunEvidenceBundle = {
      primaryFile: readJson(run.result.auditPrimaryFilePath!),
      auditPrimaryFile: readJson(run.result.primaryFilePath),
      tieBreakFile: readJson(run.result.tieBreakFilePath),
      manifest: readJson(run.result.manifestFilePath),
    };
    expect(parseJudgeVerdicts(swapped.primaryFile), "the audit file is itself a valid v1 file").toBeDefined();
    expect(() => verifyJudgeRunEvidence(swapped, run.result.registered)).toThrow(/file_digest_mismatch/);

    // Primary and audit records merged into one re-digested v1 file: schema- and digest-valid, so only
    // the manifest binding can refuse it.
    const merged: PrimaFile = redigested({
      ...run.primary,
      records: [...run.primary.records, ...run.audit.records].sort(byKey),
    });
    expect(parseJudgeVerdicts(merged), "the merged file is a valid v1 file too").toBeDefined();
    const mergedBundle: JudgeRunEvidenceBundle = { ...run.result.bundle, primaryFile: merged };
    expect(() => verifyJudgeRunEvidence(mergedBundle, run.result.registered)).toThrow(/file_digest_mismatch/);
  });
});
