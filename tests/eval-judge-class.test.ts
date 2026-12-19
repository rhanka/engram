// L15 (EM-J5a) J-CLASS adapter — SPEC_EVAL_JUDGE_EXT_V1_1.r3 §2.2-§2.4, §3.2-§3.3, §4.1-§4.2, §5.1, §7.3-§7.7, §11.
// Synthetic fixtures only. Literal expectations are hashed with node:crypto over hand-written JCS strings.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildClassUnits, JudgeClassRefusal, parseClassOutput, type ClassBuildResult, type ClassOutputResult } from "../src/eval/judge-class.js";
import { createOpenCacheStore } from "../src/eval/judge-custody.js";
import { extJudgeKey } from "../src/eval/judge-ext-key.js";
import { executeExtRunAdapter } from "../src/eval/judge-ext-run-adapter.js";
import { LinkedRefusal } from "../src/retrieval/linked/refusal.js";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const SRC = "Acme acquired Beta. Gamma raised.";
const CARD = "c".repeat(64);
const ELIG = "e".repeat(64);
const ITEM = { tx_locus_id: "C0#T0", eventType: "acquisition", mentionRole: "primary", entity: "Acme",
  anchors: { target_norm: "Beta" }, evidence: [{ start: 0, end: 18, quote: "Acme acquired Beta" }] };
const EXCERPT = { start: 0, end: 33, text: SRC };
const ITEM_JCS = '{"anchors":{"target_norm":"Beta"},"entity":"Acme","eventType":"acquisition",'
  + '"evidence":[{"end":18,"quote":"Acme acquired Beta","start":0}],"mentionRole":"primary","tx_locus_id":"C0#T0"}';
const EXCERPT_JCS = '{"end":33,"start":0,"text":"Acme acquired Beta. Gamma raised."}';
const CARD_EXCERPT = `{"classExcerpt":"Acquisition: control transfer.","domainEligibilityDigest":"${ELIG}"}`;
const occ = (unitId: string, item: object = ITEM, sourceExcerpt: object = EXCERPT) => ({ unitId, item, sourceExcerpt });
const row = (unitId: string, extra: object = {}) => ({ schema: "engram.eval.deterministic-unresolved/v1", cardDigest: CARD,
  sourceSha256: sha(SRC), unitId, code: "UNBOUND_NO_NUCLEUS", loci: [], kind: "class", endpointIds: [`rec-${unitId}`], ...extra });
const input = (extra: object = {}) => ({ sourceSha256: sha(SRC), cardDigest: CARD, domainEligibilityDigest: ELIG, source: SRC,
  classExcerpts: { acquisition: "Acquisition: control transfer." }, mentionRoles: ["primary"], occurrences: [occ("u1")], unresolved: [], ...extra });
const refused = (r: ClassBuildResult | ClassOutputResult, reason: string, unitId = "", subCause = "") => {
  if (r.ok) throw new Error("expected a refusal");
  expect([r.refusal instanceof JudgeClassRefusal && r.refusal instanceof LinkedRefusal, r.refusal.code]).toEqual([true, "invalid_input"]);
  expect([r.refusal.reason, r.refusal.unitId, r.refusal.subCause]).toEqual([reason, unitId, subCause]);
  return r.refusal;
};
const built = (extra: object = {}) => buildClassUnits(input(extra)) as Extract<ClassBuildResult, { ok: true }>;
const DEAD = (() => { const p = Proxy.revocable({}, {}); p.revoke(); return p.proxy; })();
const out = (reasonCode: string, acceptable: boolean, actionCategory: string) => ({ acceptable, reasonCode, actionCategory });
const S = "INVALID_JUDGE_EXT_SCHEMA", M = "JUDGE_EXT_REGISTERED_INPUT_MISMATCH", U = "INVALID_DETERMINISTIC_UNRESOLVED", L = "\uD800";
const V = "INVALID_JUDGE_EXT_VERDICT", X = "INVALID_JUDGE_EXT_UNIT", ACQ = "Acquisition: control transfer.";

describe("L15 J-CLASS units", () => {
  it("class_payload_is_provenance_blind_and_symmetric", () => {
    const r = built({ occurrences: [occ("pred-7"), occ("ref-3")] });
    expect(r.units.map((u) => u.unitId)).toEqual(["pred-7", "ref-3"]);
    expect([r.units[0]!.payloadBytes, r.units[0]!.unit]).toEqual([r.units[1]!.payloadBytes, r.units[1]!.unit]);
    expect(r.units[0]!.payloadBytes).toBe(`{"cardExcerpt":${JSON.stringify(CARD_EXCERPT)},"item":${ITEM_JCS},"kind":"class","sourceExcerpt":${EXCERPT_JCS}}`);
    refused(buildClassUnits(input({ occurrences: [{ ...occ("u1"), provenance: "reference" }] })), S);
    refused(buildClassUnits(input({ occurrences: [occ("u1", { ...ITEM, confidence: 0.9 })] })), X, "u1");
    refused(buildClassUnits(DEAD), S);
  });
  it("class_key_unit_binds_literal_digests_and_domain_eligibility", () => {
    const g = occ("u2", { ...ITEM, eventType: "funding", evidence: [{ start: 20, end: 25, quote: "Gamma" }] }, { start: 20, end: 33, text: SRC.slice(20) });
    const [u, f] = built({ classExcerpts: { acquisition: ACQ, funding: "Funding: capital raise." }, occurrences: [occ("u1"), g] }).units;
    expect(f!.payload.cardExcerpt).toBe(`{"classExcerpt":"Funding: capital raise.","domainEligibilityDigest":"${ELIG}"}`);
    expect([f!.unit.eventType, f!.unit.excerptDigest]).toEqual(["funding", sha('{"end":33,"start":20,"text":"Gamma raised."}')]);
    expect(f!.unit.cardExcerptDigest).not.toBe(u!.unit.cardExcerptDigest);
    expect(u!.unit).toEqual({ sourceSha256: sha(SRC), cardDigest: CARD, kind: "class", tx_locus_id: "C0#T0", eventType: "acquisition",
      itemDigest: sha(ITEM_JCS), excerptDigest: sha(EXCERPT_JCS), cardExcerptDigest: sha(JSON.stringify(CARD_EXCERPT)) });
    expect(built({ domainEligibilityDigest: "f".repeat(64) }).units[0]!.unit.cardExcerptDigest).not.toBe(u!.unit.cardExcerptDigest);
  });
  it.each([
    ["unknown top member", { extra: 1 }, S, ""],
    ["bad sourceSha256", { sourceSha256: "A".repeat(64) }, S, ""],
    ["bad cardDigest", { cardDigest: "x" }, S, ""],
    ["bad domainEligibilityDigest", { domainEligibilityDigest: 7 }, S, ""],
    ["source not matching sourceSha256", { source: `${SRC} ` }, M, ""],
    ["source not a string", { source: 3 }, S, ""],
    ["source with a lone surrogate hashing as U+FFFD", { source: `Acme${L}`, sourceSha256: sha("Acme\uFFFD") }, S, ""],
    ["empty classExcerpts", { classExcerpts: {} }, S, ""],
    ["untrimmed class excerpt", { classExcerpts: { acquisition: " x" } }, S, ""],
    ["class excerpt with a lone surrogate", { classExcerpts: { acquisition: `Acquisition${L}` } }, S, ""],
    ["untrimmed classExcerpts key", { classExcerpts: { acquisition: ACQ, " funding": "Funding." } }, S, ""],
    ["empty classExcerpts key", { classExcerpts: { acquisition: ACQ, "": "Funding." } }, S, ""],
    ["classExcerpts key with a lone surrogate", { classExcerpts: { acquisition: ACQ, [`funding${L}`]: "Funding." } }, S, ""],
    ["classExcerpts not an object", { classExcerpts: null }, S, ""],
    ["classExcerpts as an array", { classExcerpts: ["Acquisition: control transfer."] }, S, ""],
    ["sparse mentionRoles", { mentionRoles: [, "primary"] }, S, ""],
    ["occurrences as a Set", { occurrences: new Set([occ("u1")]) }, S, ""],
    ["empty mentionRoles", { mentionRoles: [] }, S, ""],
    ["blank mention role", { mentionRoles: ["primary", ""] }, S, ""],
    ["mention role with a lone surrogate", { mentionRoles: ["primary", `secondary${L}`] }, S, ""],
    ["duplicate mention roles", { mentionRoles: ["primary", "primary"] }, S, ""],
    ["untrimmed unitId", { occurrences: [occ(" u1")] }, S, ""],
    ["unitId with a lone surrogate", { occurrences: [occ(`u1${L}`)] }, S, ""],
    ["revoked proxy occurrence", { occurrences: [DEAD] }, S, ""],
    ["unsorted occurrences", { occurrences: [occ("u2"), occ("u1")] }, "INVALID_JUDGE_EXT_ORDER", "u1"],
    ["duplicate occurrences", { occurrences: [occ("u1"), occ("u1")] }, "INVALID_JUDGE_EXT_ORDER", "u1"],
    ["unregistered eventType", { occurrences: [occ("u1", { ...ITEM, eventType: "merger" })] }, M, "u1"], ["eventType with a lone surrogate", { occurrences: [occ("u1", { ...ITEM, eventType: `acquisition${L}` })] }, M, "u1"],
    ["unregistered mentionRole", { occurrences: [occ("u1", { ...ITEM, mentionRole: "secondary" })] }, M, "u1"], ["mentionRole with a lone surrogate", { occurrences: [occ("u1", { ...ITEM, mentionRole: `primary${L}` })] }, M, "u1"],
    ["excerpt differs from frozen source", { occurrences: [occ("u1", ITEM, { ...EXCERPT, text: `${SRC.slice(0, 32)}!` })] }, M, "u1"],
    ["shifted excerpt", { occurrences: [occ("u1", { ...ITEM, evidence: [{ start: 1, end: 2, quote: "A" }] }, { start: 1, end: 5, text: "Acme" })] }, M, "u1"],
    ["evidence outside excerpt", { occurrences: [occ("u1", ITEM, { start: 20, end: 33, text: SRC.slice(20) })] }, X, "u1"],
    ["placeholder locus", { occurrences: [occ("u1", { ...ITEM, tx_locus_id: "C?#T?" })] }, X, "u1"], ["lone-surrogate role on a placeholder locus", { occurrences: [occ("u1", { ...ITEM, tx_locus_id: "C?#T?", mentionRole: `primary${L}` })] }, X, "u1"],
    ["item entity with a lone surrogate", { occurrences: [occ("u1", { ...ITEM, entity: `Acme${L}` })] }, X, "u1"],
  ])("refuses %s", (_name, extra, reason, unitId) => {
    refused(buildClassUnits(input(extra)), reason, unitId);
  });
});

describe("L15 U_det^CLASS gate", () => {
  it("udet_units_emit_zero_payloads", () => {
    const r = built({ occurrences: [occ("u1"), occ("u2", { tx_locus_id: null })], unresolved: [row("u2"), row("u9")] });
    expect(r.units.map((u) => u.unitId)).toEqual(["u1"]);
    expect(r.excluded).toEqual([{ unitId: "u2", code: "UNBOUND_NO_NUCLEUS" }, { unitId: "u9", code: "UNBOUND_NO_NUCLEUS" }]);
    expect(built({ unresolved: [row("u1")] }).units).toEqual([]);
  });
  it.each([
    ["row not a closed registry row", [row("u2", { code: "ENDPOINT_UNRESOLVED" })], ""],
    ["non-class row", [row("u2", { kind: "event-pair", code: "AMBIGUOUS_MULTI_TX", endpointIds: ["a", "b"] })], "u2"],
    ["row from another card", [row("u2", { cardDigest: "d".repeat(64) })], "u2"],
    ["row from another source", [row("u2", { sourceSha256: "d".repeat(64) })], "u2"],
    ["unsorted rows", [row("u3"), row("u2")], "u2"],
    ["duplicate rows", [row("u2"), row("u2")], "u2"],
    ["registry not an array", {}, ""],
    ["row unitId with a lone surrogate", [row(`u2${L}`)], ""],
  ])("refuses %s", (_name, unresolved, unitId) => {
    refused(buildClassUnits(input({ unresolved })), U, unitId);
  });
});

describe("L15 J-CLASS outputs", () => {
  const ROWS = [["CLASS_SUPPORTED", true, "ACTION_CLASS_CONFIRM"], ["CLASS_SUPPORTED_NORMALIZED", true, "ACTION_CLASS_CONFIRM"],
    ["CLASS_WRONG_TYPE", false, "ACTION_CLASS_RETYPE"], ["CLASS_WRONG_MENTION_ROLE", false, "ACTION_CLASS_REROLE"],
    ["CLASS_NOT_EVENT", false, "ACTION_CLASS_EXCLUDE"], ["CLASS_UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"]] as const;
  it("class_outputs_closed_reason_codes", () => {
    for (const [reasonCode, acceptable, actionCategory] of ROWS) {
      expect(parseClassOutput(out(reasonCode, acceptable, actionCategory))).toEqual(
        { ok: true, verdict: { acceptable, reasonCode, actionCategory }, vote: { acceptable, actionCategory } });
    }
    const triple = [out("SAME_VALUE", true, "ACTION_FIELD_SAME_VALUE"), out("CLASS_WRONG_TYPE", true, "ACTION_CLASS_RETYPE"),
      out("CLASS_SUPPORTED", true, "ACTION_CLASS_RETYPE"), out("CLASS_SUPPORTED", 1 as unknown as boolean, "ACTION_CLASS_CONFIRM"),
      out("CLASS_UNDECIDABLE", true, "ACTION_ABSTAIN_UNRESOLVED"), out("CLASS_UNDECIDABLE", false, "ACTION_CLASS_CONFIRM")];
    for (const raw of triple) expect(refused(parseClassOutput(raw), V, "", "malformed_output").detail).toMatch(/complete closed J-CLASS row/);
    const shape = [{ ...out("CLASS_SUPPORTED", true, "ACTION_CLASS_CONFIRM"), confidence: 1 }, { acceptable: true, reasonCode: "CLASS_SUPPORTED" },
      null, "CLASS_SUPPORTED", Object.defineProperty({}, "acceptable", { get: () => true, enumerable: true })];
    for (const raw of shape) expect(refused(parseClassOutput(raw), V, "", "malformed_output").detail).toMatch(/closed readable data/);
  });
  it("undecidable_routes_to_abstain_category", async () => {
    const abstain = parseClassOutput(out("CLASS_UNDECIDABLE", false, "ACTION_ABSTAIN_UNRESOLVED"));
    const confirm = parseClassOutput(out("CLASS_SUPPORTED", true, "ACTION_CLASS_CONFIRM"));
    if (!abstain.ok || !confirm.ok) throw new Error("closed rows must parse");
    expect(abstain.vote).toEqual({ acceptable: false, actionCategory: "ACTION_ABSTAIN_UNRESOLVED" });
    const id = (model: string) => ({ model, modelVersion: "1", promptDigest: "a".repeat(64), rubricVersion: "r1" });
    const group = { budgetScopeId: "scope-a", primaryJudges: [id("A"), id("B")], tieBreaker: id("C"), files: [], occurrenceCount: 0 };
    const [cls] = built().units;
    const dispatched: string[] = [];
    const res = await executeExtRunAdapter({ partition: "dev", claimLevel: "selection", budgetScopeId: "scope-a", budgetScope: "headline",
      tieBreakBudget: { maxTieBreakRate: 1 }, tieBreakPartitions: ["dev"], cacheStore: createOpenCacheStore([]),
      units: [{ unitId: cls!.unitId, population: "residual", group, unit: cls!.unit }],
      primaryVotes: { u1: { primaryA: abstain.vote, primaryB: confirm.vote } }, lookupCategoryCache: () => null,
      dispatchThird: (k: string) => { dispatched.push(k); return confirm.vote; } });
    if (!res.ok) throw new Error(res.reason);
    expect(dispatched).toEqual([extJudgeKey(cls!.unit, id("C"))]);
    expect(res.outcome.units).toEqual([{ unitId: "u1", disagreement: "boolean", thirdSource: "live",
      strict: { booleanAccepted: false, actionCategory: "ACTION_ABSTAIN_UNRESOLVED" },
      majority: { booleanAccepted: true, actionCategory: "ACTION_ABSTAIN_UNRESOLVED" } }]);
  });
});
