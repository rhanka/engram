// L14bd fix r1 (SPEC §0.4, §1.4, §3.6, §7.6, §9.2-§9.5, §13.4): exact v1.1 manifest types — required versus optional
// members, readonly modifiers, tuple arity and every added or replaced field type, each against an independent shape.
import { expect, expectTypeOf, it } from "vitest";
import * as ext from "../src/eval/judge-ext-manifest-types.js";
import type { DigestOrNull, JudgeClaimLevel, JudgePartition, JudgeRunManifestPayload } from "../src/eval/judge-manifest.js";
import type { ExtBudgetScope, ExtEvidencePopulation } from "../src/eval/judge-ext-run-groups.js";
import type { ExtUnresolvedEntry } from "../src/eval/judge-ext-run-ledger.js";
import type { Digest, ExtJudgeIdentity, PrimaryJudges } from "../src/eval/judge-ext-types.js";
type V1Base = Omit<JudgeRunManifestPayload, keyof Delta | "primaryJudgeFileDigest" | "primaryJudgeFileSha256" | "auditPrimaryJudgeFileDigest"
  | "auditPrimaryJudgeFileSha256" | "tieBreakFileDigest" | "tieBreakFileSha256">;
type Seat = { readonly provider: string; readonly seatId: string; readonly maker: string; readonly identity: ExtJudgeIdentity };
type File = { readonly population: ExtEvidencePopulation; readonly semanticDigest: Digest; readonly fileSha256: Digest };
type Group = { readonly budgetScopeId: string; readonly primaryJudges: PrimaryJudges; readonly tieBreaker?: ExtJudgeIdentity;
  readonly files: readonly File[] };
type Mapping = { readonly unitId: string; readonly judgeKey: Digest; readonly population: ExtEvidencePopulation };
type Registry = { readonly deterministicUnresolvedDigest: Digest; readonly deterministicUnresolvedSha256: Digest };
type CacheEntry = { readonly manifestDigest: Digest; readonly fileSha256: Digest; readonly partition: JudgePartition; readonly claimLevel: JudgeClaimLevel };
type Delta = { readonly schema: "engram.eval.judge-run-manifest/v1.1"; readonly claimLevel: "selection" | "confirmation"; readonly datasetDigest: DigestOrNull;
  readonly primarySeats: readonly [Seat, Seat]; readonly tieBreakerSeat: Seat; readonly primaryJudges: PrimaryJudges;
  readonly tieBreaker: ExtJudgeIdentity; readonly evidenceGroups: readonly Group[]; readonly obligationMappings: readonly Mapping[];
  readonly budgetScopes: readonly ExtBudgetScope[]; readonly deterministicRegistry: Registry; readonly inputCacheProvenance: readonly CacheEntry[];
  readonly unresolvedLedger: Readonly<Record<string, ExtUnresolvedEntry>>; readonly diagnosticJudgeUnitCount: number;
  readonly booleanDisagreementUnits: number; readonly categoryOnlyDisagreementUnits: number;
  readonly booleanTieBreakKeyCount: number; readonly categoryTieBreakKeyCount: number; readonly categoryOnlyTieBreakKeyCount: number };
it("manifest_schema_populations_and_bindings_closed", () => {
  expect(ext.EXT_JUDGE_RUN_MANIFEST_SCHEMA).toBe("engram.eval.judge-run-manifest/v1.1");
  expect([...ext.EXT_EVIDENCE_POPULATIONS]).toEqual(["residual", "audit", "diagnostic"]);
  expect(Object.isFrozen(ext.EXT_EVIDENCE_POPULATIONS)).toBe(true);
  expectTypeOf<[ext.ExtSeatBinding, ext.ExtEvidenceFileBinding, ext.ExtEvidenceGroupBinding]>().toEqualTypeOf<[Seat, File, Group]>();
  expectTypeOf<[ext.ExtObligationMapping, ext.ExtDeterministicRegistryBinding, ext.ExtCacheProvenanceEntry]>().toEqualTypeOf<[Mapping, Registry, CacheEntry]>();
});
it("manifest_payload_delta_exact_and_discovery_barred", () => {
  expectTypeOf<ext.ExtJudgeRunManifestPayload>().toEqualTypeOf<V1Base & Delta>();
  expectTypeOf<ext.ExtJudgeRunManifest>().toEqualTypeOf<V1Base & Delta & { readonly manifestDigest: Digest }>();
});
