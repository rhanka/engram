// L14be2 (SPEC §9.2-§9.5, §13.4): per-group closed checks of the v1.1 manifest (L14be envelope).
import { expect, it } from "vitest";
import { digestOfPreimage as dg } from "../src/ontology-guardian/canonical.js";
import { parseExtJudgeRunManifest as parse } from "../src/eval/judge-ext-manifest.js";
type R = Record<string, unknown>; const d = (c: string): string => c.repeat(64);
const id = (m: string, c: string): string => `{"model":"${m}","promptDigest":"${d(c)}","rubricVersion":"r"}`;
const seat = (s: string, mk: string, i: string): string => `{"provider":"p","seatId":"${s}","maker":"${mk}","identity":${i}}`;
const file = (population: string, s: string, f: string): R => ({ population, semanticDigest: d(s), fileSha256: d(f) });
const proto = (): R => JSON.parse(`{"schema":"engram.eval.judge-run-manifest/v1.1","cardDigest":"${d("1")}","stubDigest":null,"datasetDigest":"${d("5")}",
"extractionRunDigest":"${d("6")}","sourceBundleDigest":"${d("7")}","partition":"dev","claimLevel":"selection","judgeConfigId":"c","judgeConfigDigest":"${
d("8")}","tieBreakPartitions":["dev"],"makerMapVersion":"v","makerMapDigest":"${d("9")}","tuningRecordDigest":"${d("a")}","testSelectionDigest":null,
"slateId":null,"slateDigest":null,"receiptDigest":null,"runAttemptId":null,"primarySeats":[${seat("a","a", id("a","2"))},${seat("b","b", id("b","3"))}],
"tieBreakerSeat":${seat("c","c", id("c","4"))},"primaryJudges":[${id("a","2")},${id("b","3")}],"tieBreaker":${id("c","4")},"sealedMakerAllowlist":[],
"eligibleUnitsDigest":"${d("b")}","judgeableUnitCount":2,"residualJudgeUnitCount":2,"auditJudgeUnitCount":0,"diagnosticJudgeUnitCount":1,"tieBreakBudget":{
"maxTieBreakRate":0.5},"primaryCompletedUnits":2,"disagreementUnits":1,"booleanDisagreementUnits":1,"categoryOnlyDisagreementUnits":0,
"booleanTieBreakKeyCount":1,"categoryTieBreakKeyCount":0,"categoryOnlyTieBreakKeyCount":0,"uniqueTieBreakKeys":1,"K_max":1,"cachedTieBreakHits":0,
"attemptedLiveTieBreakCalls":1,"uncalledDisagreements":0,"tieBreakCapStopped":false,"evidenceGroups":[{"budgetScopeId":"s","primaryJudges":[${id("a","2")},${
id("b","3")}],"files":[{"population":"residual","semanticDigest":"${d("c")}","fileSha256":"${d("d")}"},{"population":"diagnostic","semanticDigest":"${
d("e")}","fileSha256":"${d("f")}"}]}],"obligationMappings":[{"unitId":"a","judgeKey":"${d("a")}","population":"residual"},{"unitId":"b","judgeKey":"${
d("b")}","population":"residual"},{"unitId":"c","judgeKey":"${d("c")}","population":"diagnostic"}],"budgetScopes":[{"budgetScopeId":"s","headlineCount":2,
"uniqueHeadlineJudgeKeyCount":2,"kMax":1}],"deterministicRegistry":{"deterministicUnresolvedDigest":"${d("d")}","deterministicUnresolvedSha256":"${d("e")}"},
"inputCacheProvenance":[],"keyLedger":{"primary":[{"seat":"primaryA","judgeKey":"${d("a")}","isAudit":false,"disposition":"live_resolved"},{"seat":"primaryB",
"judgeKey":"${d("b")}","isAudit":false,"disposition":"live_resolved"}],"tieBreak":[{"judgeKey":"${d("c")}","disposition":"live_resolved"}]},
"unresolvedLedger":{},"manifestDigest":""}`) as R;
const mutate = (fn: (m: R) => void): R => { const m = proto(); fn(m); const c = { ...m }; delete c.manifestDigest; m.manifestDigest = dg(c); return m; };
it("closed_manifest_group_checks", () => { expect(parse(mutate(() => {})).ok).toBe(true);
  for (const m of [
    mutate((m) => { ((m.evidenceGroups as R[])[0] as R).files = [file("residual", "c", "d"), file("audit", "9", "8"), file("diagnostic", "e", "f")]; }),
    mutate((m) => (((m.evidenceGroups as R[])[0] as R).files as R[]).reverse()),
  ]) { expect(parse(m).ok).toBe(false); } });
