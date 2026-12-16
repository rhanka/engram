import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { parseExtJudgeRunManifest as parse } from "../src/eval/judge-ext-manifest.js";

export const d = (c: string): string => c.repeat(64);
const id = (model: string, c: string) => ({ model, promptDigest: d(c), rubricVersion: "r" });
const seat = (model: string, c: string) => ({ provider: "p", seatId: model, maker: model, identity: id(model, c) });
const file = (population: string) => ({ population, semanticDigest: d("c"), fileSha256: d("d") });
const scope = (budgetScopeId: string) => ({ budgetScopeId, headlineCount: 2, uniqueHeadlineJudgeKeyCount: 2, kMax: 1 });
const group = (budgetScopeId: string, audit = false) => ({ budgetScopeId, primaryJudges: [id("a", "2"), id("b", "3")],
  files: ["residual", ...(audit ? ["audit"] : []), "diagnostic"].map(file) });
const fields = (names: string, value: unknown) => Object.fromEntries(names.split(" ").map((name) => [name, value]));
const payload = () => ({
  ...fields("cardDigest datasetDigest extractionRunDigest sourceBundleDigest judgeConfigDigest makerMapDigest tuningRecordDigest eligibleUnitsDigest", d("a")),
  ...fields("stubDigest testSelectionDigest slateId slateDigest receiptDigest runAttemptId", null),
  ...fields("primaryCompletedUnits disagreementUnits uniqueTieBreakKeys K_max cachedTieBreakHits attemptedLiveTieBreakCalls uncalledDisagreements", 0),
  ...fields("booleanDisagreementUnits categoryOnlyDisagreementUnits categoryTieBreakKeyCount categoryOnlyTieBreakKeyCount", 0),
  schema: "engram.eval.judge-run-manifest/v1.1", partition: "dev", claimLevel: "selection", judgeConfigId: "c", makerMapVersion: "v",
  tieBreakPartitions: ["dev"], primarySeats: [seat("a", "2"), seat("b", "3")], tieBreakerSeat: seat("c", "4"), sealedMakerAllowlist: [],
  primaryJudges: [id("a", "2"), id("b", "3")], tieBreaker: id("c", "4"), tieBreakBudget: { maxTieBreakRate: 0.5 }, tieBreakCapStopped: false,
  judgeableUnitCount: 2, residualJudgeUnitCount: 2, auditJudgeUnitCount: 0, diagnosticJudgeUnitCount: 1, booleanTieBreakKeyCount: 0,
  evidenceGroups: [group("s")], budgetScopes: [scope("s")], obligationMappings: ["residual", "diagnostic"].map((population) => ({
    unitId: population === "residual" ? "a" : "b", judgeKey: d("a"), population })),
  deterministicRegistry: { deterministicUnresolvedDigest: d("d"), deterministicUnresolvedSha256: d("e") },
  inputCacheProvenance: [], keyLedger: { primary: [], tieBreak: [] }, unresolvedLedger: {},
});
export function manifest(change?: (m: ReturnType<typeof payload>) => void) {
  const m = payload();
  change?.(m);
  return { ...m, manifestDigest: digestOfPreimage(m) };
}

const schema = "INVALID_JUDGE_EXT_SCHEMA", order = "INVALID_JUDGE_EXT_ORDER", identity = "INVALID_JUDGE_EXT_IDENTITY";
const first = (m: ReturnType<typeof payload>) => m.evidenceGroups[0]!;
const audit = { judgeableUnitCount: 4, auditJudgeUnitCount: 2 };
if (expect.getState().testPath === fileURLToPath(import.meta.url)) {
  it.each([[[1, 1], false], [[2, 0], true], [undefined, false]] as const)("audit_group_cannot_mask_missing %#", (counts, ok) => {
    const mixed = manifest((m) => Object.assign(m, audit, { evidenceGroups: [group("s", true), group("t")] }));
    expect(parse(mixed, counts)).toEqual(ok ? { ok, manifest: mixed } : { ok, reason: schema });
  });
  for (const [reason, mutations] of [
    [schema, {
      audit_extra: (m) => m.evidenceGroups.splice(0, 1, group("s", true)), audit_missing: (m) => Object.assign(m, audit),
      file_binding: (m) => Object.assign(first(m).files[0]!, { extra: 0 }), scope_binding: (m) => Object.assign(m.budgetScopes[0]!, { kMax: -1 }),
      mapping_binding: (m) => Object.assign(m.obligationMappings[0]!, { judgeKey: "bad" }), }], [order, {
      file_order: (m) => first(m).files.reverse(), file_duplicate: (m) => first(m).files.unshift(file("residual")),
      group_order: (m) => m.evidenceGroups.push(group("a")), group_duplicate: (m) => m.evidenceGroups.push(group("s")),
      scope_order: (m) => m.budgetScopes.push(scope("a")), scope_duplicate: (m) => m.budgetScopes.push(scope("s")),
      mapping_order: (m) => m.obligationMappings.reverse(), mapping_duplicate: (m) => m.obligationMappings.push(m.obligationMappings[1]!), }], [identity, {
      group_primary_order: (m) => first(m).primaryJudges.reverse(), group_primary_duplicate: (m) => Object.assign(first(m).primaryJudges[1]!, { model: "a" }),
      group_third_conflict: (m) => Object.assign(first(m), { tieBreaker: id("a", "4") }),
      group_sealed_third: (m) => Object.assign(m, { partition: "eval-sealed", testSelectionDigest: d("a"), slateId: "s", slateDigest: d("a"),
        receiptDigest: d("a"), runAttemptId: "r", evidenceGroups: [{ ...group("s"), tieBreaker: id("c", "4") }] }),
    }],
  ] satisfies [string, Record<string, (m: ReturnType<typeof payload>) => unknown>][])
    it.each(Object.entries(mutations))("%s", (_name, change) => expect(parse(manifest(change))).toEqual({ ok: false, reason }));
}
