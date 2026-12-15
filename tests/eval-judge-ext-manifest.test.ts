// L14be (SPEC §0.4, §9.2-§9.5, §13.4): closed v1.1 manifest envelope parsing over the L14bd types.
import { expect, it } from "vitest";
import { digestOfPreimage as dg } from "../src/ontology-guardian/canonical.js";
import { parseExtJudgeRunManifest as parse } from "../src/eval/judge-ext-manifest.js";
type R = Record<string, unknown>; const d = (c: string): string => c.repeat(64);
const id = (m: string, c: string): string => `{"model":"${m}","promptDigest":"${d(c)}","rubricVersion":"r"}`;
const seat = (s: string, mk: string, i: string): string => `{"provider":"p","seatId":"${s}","maker":"${mk}","identity":${i}}`;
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
it("closed_manifest_parsing", () => { expect(parse(mutate(() => {})).ok).toBe(true);
  expect(parse(mutate((m) => Object.assign(m, { claimLevel: "discovery", stubDigest: d("1"), cardDigest: null, datasetDigest: null }))).ok).toBe(false);
  const stale = mutate(() => {}); stale.judgeConfigId = "x"; expect(parse(stale).ok).toBe(false);
  for (const v of [null, 42, "x", [], {}] as unknown[]) { expect(() => parse(v)).not.toThrow(); expect(parse(v).ok).toBe(false); } });
