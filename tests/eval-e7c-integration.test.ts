// E7c-INT (SPEC s5.2 audit-free primary projection, s5.3 diagnostic audit, s10 RED item 4; PLAN L09).
// Test-only integration of the L07-written audit-free v1 `primaryFile` with the unchanged E7c
// `parseJudgeVerdicts` + `projectEffective`: every deterministic decision survives, 2-of-2 decides
// non-audit residual citations only, and a tie-broken 2-of-3 never reaches v1 bytes.
// The fixture (bundle, scripted port, adapter run) lives in `eval-e7c-fixture.ts`; refusal and mutant
// contrasts live in `eval-e7c-refusals.test.ts` and `eval-e7c-mutants.test.ts`.
import { afterEach, describe, expect, it } from "vitest";
import { judgeKeyOf } from "../src/citation-validator/effective.js";
import { verifyJudgeRunEvidence } from "../src/eval/judge-verify.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import type { JudgeIdentity } from "../src/citation-validator/types.js";
import {
  AUDIT_UNITS, DET_BAD, DET_OK, ENTITY_ID, RES_OK, RES_SPLIT, RESIDUAL_UNITS, SLOT_KEY, SPECS, VALUE,
  admittedIds, cleanupFixtureDirs, deterministicLabelOf, pairDecisionOf, projectWith, runAdapter, unitIdOf,
  type CiteSpec,
} from "./eval-e7c-fixture.js";

// Independently pinned primary judge identities: the expected keys in (7) derive from these
// literals, never from the produced file's `judges` array.
const IA: JudgeIdentity = { model: "model-a", modelVersion: null, promptDigest: "c".repeat(64), promptId: "rubric-1" };
const IB: JudgeIdentity = { model: "model-b", modelVersion: "v1", promptDigest: "d".repeat(64), promptId: "rubric-1" };

afterEach(cleanupFixtureDirs);

describe("eval E7c integration (E7c-INT, SPEC s5.2 audit-free primary projection)", () => {
  it("audit_free_primary_projection_and_e7c_contradictory_audit_integration", async () => {
    const run = await runAdapter();
    const { manifest, primary, audit, tie, slot, citationById } = run;

    // (1) L07 evidence: one strict isAudit split of exactly N_judge = N_resid + N_audit units.
    expect([manifest.judgeableUnitCount, manifest.residualJudgeUnitCount, manifest.auditJudgeUnitCount]).toEqual([4, 2, 2]);
    const auditKeys = new Set(audit.records.map((record) => record.judgeKey));
    expect(primary.records.filter((record) => auditKeys.has(record.judgeKey)), "primaryFile must stay audit-free").toEqual([]);
    expect(primary.judgeDigest, "primaryFile must be digest-bound v1 evidence").toBe(
      digestOfPreimage({ judges: primary.judges, records: primary.records }),
    );
    expect([manifest.primaryJudgeFileDigest, manifest.auditPrimaryJudgeFileDigest]).toEqual([
      primary.judgeDigest,
      audit.judgeDigest,
    ]);
    expect(tie.records.map((record) => [record.citationId, record.acceptable])).toEqual([[RES_SPLIT, true]]);

    // (2) Deterministic labels recomputed from the frozen snapshot, never from a judge verdict.
    expect(SPECS.map((spec) => deterministicLabelOf(citationById.get(spec.citationId)!))).toEqual([
      "accepted",
      "rejected",
      "residual",
      "residual",
    ]);

    // (3) The audit sample really contradicts both deterministic decisions (the mutant premise).
    expect(AUDIT_UNITS.map((citationId) => pairDecisionOf(audit, slot, citationById.get(citationId)!))).toEqual([
      "rejected",
      "accepted",
    ]);

    // (4) Unchanged E7c ingests the audit-free primaryFile: parseJudgeVerdicts + projectEffective.
    const projection = projectWith(run, primary);
    const admitted = admittedIds(projection);

    // (5) No contradictory audit verdict may decide a deterministically decided citation.
    const deterministicRows = AUDIT_UNITS.map((citationId) => ({
      citationId,
      judgeDecision: pairDecisionOf(primary, slot, citationById.get(citationId)!),
      admitted: admitted.includes(citationId),
    }));
    expect(deterministicRows, "audit verdicts must never decide a deterministically decided citation").toEqual([
      { citationId: DET_OK, judgeDecision: null, admitted: false },
      { citationId: DET_BAD, judgeDecision: null, admitted: false },
    ]);

    // (6) 2-of-2 decides the non-audit residual citations only.
    const residualRows = RESIDUAL_UNITS.map((citationId) => ({
      citationId,
      judgeDecision: pairDecisionOf(primary, slot, citationById.get(citationId)!),
      admitted: admitted.includes(citationId),
    }));
    expect(residualRows, "2-of-2 must decide exactly the unanimous non-audit residual citations").toEqual([
      { citationId: RES_OK, judgeDecision: "accepted", admitted: true },
      { citationId: RES_SPLIT, judgeDecision: "rejected", admitted: false },
    ]);

    // (7) effective[] admits the unanimous residual citation under both primary keys, and no 2-of-3.
    expect(projection.effective.map((entry) => [entry.entityId, entry.slotKey, entry.value])).toEqual([
      [ENTITY_ID, SLOT_KEY, VALUE],
    ]);
    expect(admitted).toEqual([RES_OK]);
    expect(admitted).not.toContain(RES_SPLIT);
    const admittedCitation = projection.effective[0]!.citations[0]!;
    expect(admittedCitation.citationId).toBe(RES_OK);
    const expectedKeys = [IA, IB].map((judge) => judgeKeyOf(slot, citationById.get(RES_OK)!, judge)).sort();
    expect(admittedCitation.judgeKeys).toEqual(expectedKeys);

    // (8) The same four units keep their method-level L04 resolutions beside the v1 projection.
    const verified = verifyJudgeRunEvidence(run.result.bundle, run.result.registered);
    const byUnit = new Map(verified.resolutions.map((resolution) => [resolution.unitId, resolution]));
    const resolutionOf = (spec: CiteSpec): unknown[] => {
      const found = byUnit.get(unitIdOf(SPECS, spec.citationId));
      if (found === undefined) {
        throw new Error(`verified resolution missing for ${spec.citationId}`);
      }
      return [found.isAudit, found.outcome, found.basis];
    };
    expect(SPECS.map(resolutionOf)).toEqual([
      [true, "rejected", "unanimous_2of2"],
      [true, "accepted", "unanimous_2of2"],
      [false, "accepted", "unanimous_2of2"],
      [false, "accepted", "majority_2of3"],
    ]);
    expect(byUnit.size).toBe(4);

    // (9) The scripted port is the activity witness the refusal tests read: 4 units x 2 primary seats
    // plus exactly one tie-break, each dispatch probed once and called once.
    expect(run.port.probes).toHaveLength(9);
    expect(run.port.calls).toHaveLength(9);
    expect(run.port.calls.filter((request) => request.seat.identity.model === "model-c")).toHaveLength(1);

    // (10) One single-partition fixture: bundle scope, entity, stream and the judge run agree on `dev`,
    // so the scenario is a realistic single-partition run rather than a cross-partition one.
    expect([run.bundle.partitionScope, run.bundle.entities![0]!.partition, run.streams[0]!.partition, manifest.partition])
      .toEqual(["dev", "dev", "dev", "dev"]);
  }, 120_000);
});
