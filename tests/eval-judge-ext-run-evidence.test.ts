import { expect, it } from "vitest";
import { canonicalBytes as json, digestOfPreimage as hash, sha256Hex } from "../src/ontology-guardian/canonical.js";
import { bindExtEvidence as bind, ExtIndex, lookupExtEvidence as lookup } from "../src/eval/judge-ext-run-evidence.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
import { CLASS_REASON_ROWS as rows } from "../src/eval/judge-ext-reasons.js";
import { parseJudgeRunManifest as legacy } from "../src/eval/judge-manifest.js";

const d = "a".repeat(64);
const schema = "engram.eval.judge-run-manifest/v1.1";
const sign = <T extends object>(m: T) => ({ ...m, manifestDigest: hash(m) });
const ids = ["a", "b", "c"].map((model) => ({ model, promptDigest: d, rubricVersion: "r" }));
const primaryJudges = ids.slice(0, 2);
const seats = ids.map((identity) => ({ ...identity, modelVersion: null, promptId: "p" }));
const reg = { seats, currencies: [], roundLabels: [] };
const mkRecord = (eventType: string) => {
  const unit = { kind: "class", sourceSha256: d, cardDigest: d, tx_locus_id: "C1#T2", eventType, itemDigest: d, excerptDigest: d, cardExcerptDigest: d } as const;
  return { unit, judge: ids[0]!, judgeKey: extJudgeKey(unit, ids[0]!), runRef: "run", ...rows[2] };
};
const record = mkRecord("x");
const record2 = mkRecord("second");
const seat = (identity: object, i: number) => ({ identity, seatId: String(i), provider: "p", maker: String(i) });
const role = (a: object[]) => ({ primaryJudges: a.slice(0, 2), primarySeats: a.slice(0, 2).map(seat), tieBreaker: a[2], tieBreakerSeat: seat(a[2]!, 2) });
const base = { partition: "dev", claimLevel: "selection", cardDigest: d, stubDigest: null, datasetDigest: d, extractionRunDigest: d, sourceBundleDigest: d,
  judgeConfigId: "c", judgeConfigDigest: d, tieBreakPartitions: ["dev"], makerMapVersion: "v", makerMapDigest: d, tuningRecordDigest: d,
  testSelectionDigest: null, slateId: null, slateDigest: null, receiptDigest: null, runAttemptId: null, sealedMakerAllowlist: [],
  eligibleUnitsDigest: d, judgeableUnitCount: 1, residualJudgeUnitCount: 1, auditJudgeUnitCount: 0, tieBreakBudget: { maxTieBreakRate: 0.5 },
  primaryCompletedUnits: 0, disagreementUnits: 0, uniqueTieBreakKeys: 0, K_max: 0, cachedTieBreakHits: 0, attemptedLiveTieBreakCalls: 0,
  uncalledDisagreements: 0, tieBreakCapStopped: false, inputCacheProvenance: [], unresolvedLedger: {}, keyLedger: { primary: [], tieBreak: [] } };
const extBase = { ...base, schema, ...role(ids), diagnosticJudgeUnitCount: 0, booleanDisagreementUnits: 0, categoryOnlyDisagreementUnits: 0,
  booleanTieBreakKeyCount: 0, categoryTieBreakKeyCount: 0, categoryOnlyTieBreakKeyCount: 0,
  deterministicRegistry: { deterministicUnresolvedDigest: d, deterministicUnresolvedSha256: d } };
const v1 = { ...base, ...role(ids.map(({ model, promptDigest }) => ({ model, promptDigest, modelVersion: null }))),
  primaryJudgeFileDigest: d, primaryJudgeFileSha256: d, auditPrimaryJudgeFileDigest: null, auditPrimaryJudgeFileSha256: null,
  tieBreakFileDigest: d, tieBreakFileSha256: d, schema: "engram.eval.judge-run-manifest/v1" };
const mkMap = (judgeKey: string, i: number) => ({ population: "residual", judgeKey, unitId: `u${i}` });
const mkFile = (records: readonly (typeof record)[], extra: object = {}, pin: object = {}) => {
  const body = { primaryJudges, records };
  const semanticDigest = hash(body);
  const raw = json({ ...body, schema: "engram.eval.judge-verdicts/v1.1", judgeDigest: semanticDigest, ...extra }) + "\n";
  return { raw, pin: { population: "residual", semanticDigest, fileSha256: sha256Hex(raw), ...pin } };
};
const mkGroups = (specs: readonly [string, readonly (typeof record)[], object?, object?][], keys: readonly string[], patch: object = {}) => {
  const built = specs.map(([budgetScopeId, recs, extra, pin]) => ({ budgetScopeId, ...mkFile(recs, extra, pin) }));
  const manifest = sign({ ...extBase, judgeableUnitCount: built.length, residualJudgeUnitCount: built.length,
    evidenceGroups: built.map(({ budgetScopeId, pin }) => ({ budgetScopeId, primaryJudges, files: [pin] })),
    obligationMappings: keys.map(mkMap), budgetScopes: built.map(({ budgetScopeId }) => ({ budgetScopeId, headlineCount: 1, uniqueHeadlineJudgeKeyCount: 1, kMax: 0 })), ...patch });
  return { files: built.map((x) => x.raw), manifest };
};
const mkBundle = (patch: object = {}, extra: object = {}, pin: object = {}, recs = [record]) => mkGroups([["s", recs, extra, pin]], [record.judgeKey], patch);
const mkTwoGroup = (s = [record], t = [record2], keys = [record.judgeKey, record2.judgeKey]) => mkGroups([["s", s], ["t", t]], keys);
const a = mkBundle();
let ownKeyCalls = 0;
const altProxy = new Proxy(a, { ownKeys: (t) => (++ownKeyCalls % 2 ? Object.keys(t) : [...Object.keys(t), Symbol()]) });
const mapKeys = (...keys: string[]) => mkBundle({ obligationMappings: keys.map(mkMap) });
const sortedPair = [record2, mkRecord("third")].sort((x, y) => (x.judgeKey < y.judgeKey ? -1 : 1));
const tag = (code: string, xs: readonly unknown[]) => xs.map((x) => [code, x] as const);
const cases = [
  ...tag("ORIGIN", [mapKeys(), mapKeys(record.judgeKey, d), mapKeys(d), mapKeys(record.judgeKey, record.judgeKey),
    mkBundle({}, {}, {}, [record, record]), mkBundle({}, { extra: 1 }), mkBundle({}, {}, { semanticDigest: d }),
    mkBundle({}, {}, { fileSha256: d }), altProxy].map((x) => bind(x, reg))),
  ...tag("IDENTITY", [bind(mkBundle({ tieBreaker: { ...ids[2], promptDigest: "b".repeat(64) } }), reg),
    bind(a, { ...reg, seats: seats.concat(seats[0]!) }), bind(a, { ...reg, seats: seats.map((x) => ({ ...x, rubricVersion: "x" })) })]),
  ...tag("VERSION", [bind(mkBundle({ schema: v1.schema }), reg), bind(mkBundle({}, { schema: "engram.eval.judge-verdicts/v1" }), reg)]),
  ...tag("CUSTODY", [bind(mkBundle({ partition: "discovery" }), reg), bind(mkBundle({ claimLevel: "discovery" }), reg)]),
];
it.each(cases.map(([c, x]) => ({ c, x })))("$c %#", ({ c, x }) => expect(x).toMatchObject({ ok: false, code: "INVALID_JUDGE_EXT_" + c }));
it("reverse", () => {
  expect(legacy(sign(v1))).toBeTruthy();
  expect(() => legacy(sign({ ...v1, schema }))).toThrow();
});
it("r3_two_group_population", () => {
  const ok = bind(mkTwoGroup(), reg);
  expect(ok.ok ? ok.value.rows.map((r) => [r.scope.budgetScopeId, r.entry.record.judgeKey]) : ok).toEqual([["s", record.judgeKey], ["t", record2.judgeKey]]);
  const bad = [mkTwoGroup([record], [], [record.judgeKey]), mkTwoGroup([record], [record2], [record.judgeKey]),
    mkTwoGroup([record], [record2], [record.judgeKey, record2.judgeKey, d]), mkTwoGroup([record], sortedPair, [record.judgeKey, record2.judgeKey]),
    mkTwoGroup([record], [record], [record.judgeKey]), mkTwoGroup([record], [record], [record.judgeKey, record.judgeKey]),
    mkTwoGroup([record], [record2, record2], [record.judgeKey, record2.judgeKey])];
  bad.forEach((bundle) => expect(bind(bundle, reg)).toMatchObject({ ok: false, code: "INVALID_JUDGE_EXT_ORIGIN" }));
});
it("r3_lookup_args", () => {
  const r = bind(a, reg);
  const hit = r.ok ? r.value.rows[0]! : undefined;
  const table = new Map(hit ? [[json([hit.scope, record.judgeKey]), hit.entry]] : []);
  const index: ExtIndex = { [ExtIndex]: true, lookup: (scope, key) => table.get(json([scope, key])) ?? null };
  expect(hit && lookup(index, hit.scope, record.judgeKey)).toEqual({ record, sourceManifestDigest: a.manifest.manifestDigest });
  expect(hit && lookup(index, hit.scope, "0".repeat(64))).toBeNull();
  expect(hit && lookup(index, { ...hit.scope, budgetScopeId: "t" }, record.judgeKey)).toBeNull();
  expect(hit && lookup({ lookup: () => hit.entry } as unknown as ExtIndex, hit.scope, record.judgeKey)).toBeNull();
});
