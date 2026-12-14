// L14bd (SPEC §0.4, §1.4, §3.6, §7.6, §9.2-§9.5, §13.4): closed v1.1 manifest types freeze the delta.
import { expect, expectTypeOf, it } from "vitest";
import * as ext from "../src/eval/judge-ext-manifest-types.js";
import type { JudgeRunManifestPayload } from "../src/eval/judge-manifest.js";
import type { ExtBudgetScope, ExtEvidencePopulation } from "../src/eval/judge-ext-run-groups.js";
import type { ExtUnresolvedEntry } from "../src/eval/judge-ext-run-ledger.js";
import type { Digest, ExtJudgeIdentity, PrimaryJudges } from "../src/eval/judge-ext-types.js";
type V1Base = Omit<JudgeRunManifestPayload, "schema" | "claimLevel" | "primarySeats" | "tieBreakerSeat" | "primaryJudges"
  | "tieBreaker" | "primaryJudgeFileDigest" | "primaryJudgeFileSha256" | "auditPrimaryJudgeFileDigest" | "auditPrimaryJudgeFileSha256"
  | "tieBreakFileDigest" | "tieBreakFileSha256" | "inputCacheProvenance" | "unresolvedLedger">;
it("manifest_schema_populations_and_bindings_closed", () => {
  expect(ext.EXT_JUDGE_RUN_MANIFEST_SCHEMA).toBe("engram.eval.judge-run-manifest/v1.1");
  expect([...ext.EXT_EVIDENCE_POPULATIONS]).toEqual(["residual", "audit", "diagnostic"]);
  expect(Object.isFrozen(ext.EXT_EVIDENCE_POPULATIONS)).toBe(true);
  expectTypeOf<ext.ExtEvidenceFileBinding["population"]>().toEqualTypeOf<ExtEvidencePopulation>();
  expectTypeOf<ext.ExtSeatBinding["identity"]>().toEqualTypeOf<ExtJudgeIdentity>();
  expectTypeOf<[keyof ext.ExtSeatBinding, keyof ext.ExtEvidenceFileBinding, keyof ext.ExtEvidenceGroupBinding,
    keyof ext.ExtObligationMapping, keyof ext.ExtDeterministicRegistryBinding, keyof ext.ExtCacheProvenanceEntry]>()
    .toEqualTypeOf<["provider" | "seatId" | "maker" | "identity", "population" | "semanticDigest" | "fileSha256",
      "budgetScopeId" | "primaryJudges" | "tieBreaker" | "files", "unitId" | "judgeKey" | "population",
      "deterministicUnresolvedDigest" | "deterministicUnresolvedSha256", "manifestDigest" | "fileSha256" | "partition" | "claimLevel"]>();
  expectTypeOf<[ext.ExtEvidenceGroupBinding["primaryJudges"], ext.ExtEvidenceGroupBinding["tieBreaker"]]>()
    .toEqualTypeOf<[PrimaryJudges, ExtJudgeIdentity | undefined]>();
});
it("manifest_payload_delta_exact_and_discovery_barred", () => {
  expectTypeOf<keyof ext.ExtJudgeRunManifestPayload>().toEqualTypeOf<keyof V1Base | "schema" | "claimLevel" | "datasetDigest" |
    "primarySeats" | "tieBreakerSeat" | "primaryJudges" | "tieBreaker" | "evidenceGroups" | "obligationMappings" | "budgetScopes" |
    "deterministicRegistry" | "inputCacheProvenance" | "unresolvedLedger" | "diagnosticJudgeUnitCount" | "booleanDisagreementUnits" |
    "categoryOnlyDisagreementUnits" | "booleanTieBreakKeyCount" | "categoryTieBreakKeyCount" | "categoryOnlyTieBreakKeyCount">();
  expectTypeOf<[ext.ExtJudgeRunManifestPayload["claimLevel"], ext.ExtJudgeRunManifestPayload["schema"], ext.ExtJudgeRunManifestPayload["primaryJudges"],
    ext.ExtJudgeRunManifestPayload["tieBreaker"], ext.ExtJudgeRunManifestPayload["budgetScopes"], ext.ExtJudgeRunManifestPayload["unresolvedLedger"],
    ext.ExtJudgeRunManifest["manifestDigest"], keyof ext.ExtJudgeRunManifest]>()
    .toEqualTypeOf<["selection" | "confirmation", "engram.eval.judge-run-manifest/v1.1", PrimaryJudges, ExtJudgeIdentity, readonly ExtBudgetScope[],
      Readonly<Record<string, ExtUnresolvedEntry>>, Digest, keyof ext.ExtJudgeRunManifestPayload | "manifestDigest"]>();
});
