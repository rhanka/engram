// E7c-INT r1 (REVIEW-L09-carbon MAJOR 1): the two required mutants as executable contrasts, not as a
// narrative claim reverted after authoring. Both are built from the real run's own evidence files and
// both are schema- and digest-valid v1 `JudgeVerdictsFile`s, so neither failure mode is a parse error.
// A — audit poisoning: the audit file *would* admit the deterministically invalid citation, while the
//     L07 `primaryFile` keeps it out of `records` and out of `effective[]`, and the manifest binding
//     refuses the merged primary/audit file.
// B — missing required record: a primary file missing one seat record for the unanimous residual
//     citation still parses, admits nothing at all, and is refused by the same manifest binding.
// The two stay distinct: poisoning admits exactly a deterministic citation (1 entry), the missing
// record admits nothing (0 entries), and neither throws.
import { afterEach, describe, expect, it } from "vitest";
import { judgeKeyOf } from "../src/citation-validator/effective.js";
import { parseJudgeVerdicts } from "../src/citation-validator/schemas.js";
import type { JudgeVerdictsFile } from "../src/citation-validator/types.js";
import { verifyJudgeRunEvidence, type JudgeRunEvidenceBundle } from "../src/eval/judge-verify.js";
import {
  DET_BAD, DET_OK, RES_OK, admittedIds, cleanupFixtureDirs, pairDecisionOf, projectWith, redigested,
  runAdapter, verdictsRawOf, type PrimaFile,
} from "./eval-e7c-fixture.js";

afterEach(cleanupFixtureDirs);

const byKey = (a: JudgeVerdictsFile["records"][number], b: JudgeVerdictsFile["records"][number]): number =>
  a.judgeKey < b.judgeKey ? -1 : 1;

describe("eval E7c integration mutants (E7c-INT r1, the two contrast tests)", () => {
  it("audit_poisoning_would_admit_a_deterministically_invalid_citation_but_the_primary_file_never_does", async () => {
    const run = await runAdapter();
    const { primary, audit, slot, citationById } = run;
    const detOk = citationById.get(DET_OK)!;
    const detBad = citationById.get(DET_BAD)!;

    // The audit file is a valid v1 file whose verdicts contradict both deterministic decisions.
    expect(parseJudgeVerdicts(verdictsRawOf(audit))).toBeDefined();
    expect([pairDecisionOf(audit, slot, detOk), pairDecisionOf(audit, slot, detBad)]).toEqual(["rejected", "accepted"]);

    // Poisoned projection: the deterministically invalid citation is admitted, the valid one is not.
    const poisoned = projectWith(run, audit);
    expect(admittedIds(poisoned)).toEqual([DET_BAD]);
    expect(poisoned.effective.map((entry) => entry.citations.map((citation) => citation.citationId))).toEqual([[DET_BAD]]);

    // The audit-free primary file carries no audit key at all and admits only the residual citation.
    const auditKeys = [DET_OK, DET_BAD].flatMap((citationId) => [run.primary.judges[0]!, run.primary.judges[1]!]
      .map((judge) => judgeKeyOf(slot, citationById.get(citationId)!, judge)));
    expect(primary.records.filter((record) => auditKeys.includes(record.judgeKey))).toEqual([]);
    expect(admittedIds(projectWith(run, primary))).toEqual([RES_OK]);

    // The merged primary/audit file is a valid v1 file and admits the poison on top of the honest
    // residual admission, yet the manifest binding refuses it: the digest, not the schema, is what
    // keeps audit verdicts out of v1 evidence.
    const merged: PrimaFile = redigested({ ...primary, records: [...primary.records, ...audit.records].sort(byKey) });
    expect(parseJudgeVerdicts(merged)).toBeDefined();
    expect(admittedIds(projectWith(run, merged))).toEqual([DET_BAD, RES_OK]);
    const mergedBundle: JudgeRunEvidenceBundle = { ...run.result.bundle, primaryFile: merged };
    expect(() => verifyJudgeRunEvidence(mergedBundle, run.result.registered)).toThrow(/file_digest_mismatch/);
  });

  it("a_schema_valid_primary_missing_one_seat_record_admits_nothing_and_the_manifest_refuses_it", async () => {
    const run = await runAdapter();
    const { primary, slot, citationById } = run;
    const resOk = citationById.get(RES_OK)!;
    const dropped = (record: JudgeVerdictsFile["records"][number]): boolean =>
      record.citationId === RES_OK && record.judge.model === "model-a";
    expect(primary.records.filter((record) => record.citationId === RES_OK)).toHaveLength(2);

    const incomplete: PrimaFile = redigested({ ...primary, records: primary.records.filter((record) => !dropped(record)) });
    expect(parseJudgeVerdicts(verdictsRawOf(incomplete)), "the incomplete file parses as v1").toBeDefined();
    expect(incomplete.records.filter((record) => record.citationId === RES_OK)).toHaveLength(1);

    // One hit instead of two: no admission and no throw, so `effective[]` empties out.
    expect(pairDecisionOf(incomplete, slot, resOk)).toBeNull();
    const projection = projectWith(run, incomplete);
    expect(projection.effective).toEqual([]);
    expect(admittedIds(projection)).toEqual([]);

    // Distinct from audit poisoning: that mutant admitted a deterministic citation, this one admits
    // nothing, and both project without throwing.
    expect(run.manifest.residualJudgeUnitCount).toBe(2);
    const incompleteBundle: JudgeRunEvidenceBundle = { ...run.result.bundle, primaryFile: incomplete };
    expect(() => verifyJudgeRunEvidence(incompleteBundle, run.result.registered)).toThrow(/file_digest_mismatch/);
  });
});
