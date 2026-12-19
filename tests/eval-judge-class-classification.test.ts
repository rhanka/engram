// PR #1021 round 3 (NOTE-wf-classification): J-CLASS refusal classification for every field compared with a frozen input,
// × {lone surrogate, extended by a lone surrogate}. Expected reasons are main's (02c2f57f0): the frozen comparison decides
// (registered-input mismatch); a span equal to a frozen slice that splits a surrogate pair stays a unit refusal. The structural
// width check runs first, as on main: a span whose text width differs from its bounds refuses as a unit even when ill-formed.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildClassUnits } from "../src/eval/judge-class.js";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const L = "\uD800", HI = "\uD83D", ACQ = "Acquisition: control transfer.";
const SRC = "Acme acquired Beta \u{1F600}"; // 18 + space + surrogate pair (code units 19, 20)
const ITEM = { tx_locus_id: "C0#T0", eventType: "acquisition", mentionRole: "primary", entity: "Acme",
  anchors: {}, evidence: [{ start: 0, end: 18, quote: "Acme acquired Beta" }] };
const EX = { start: 0, end: SRC.length, text: SRC };
const HALF = { start: 19, end: 20, quote: HI }; // a slice of the frozen source that splits its surrogate pair
const run = (item: object = {}, excerpt: object = EX, extra: object = {}) => {
  const r = buildClassUnits({ sourceSha256: sha(SRC), cardDigest: "c".repeat(64), domainEligibilityDigest: "e".repeat(64), source: SRC,
    classExcerpts: { acquisition: ACQ }, mentionRoles: ["primary"], unresolved: [],
    occurrences: [{ unitId: "u1", item: { ...ITEM, ...item }, sourceExcerpt: excerpt }], ...extra });
  return r.ok ? "ok" : `${r.refusal.reason}/${r.refusal.unitId}`;
};
const M = "JUDGE_EXT_REGISTERED_INPUT_MISMATCH/u1", X = "INVALID_JUDGE_EXT_UNIT/u1", S = "INVALID_JUDGE_EXT_SCHEMA/";

describe("J-CLASS frozen-compared fields keep main's refusal classification", () => {
  it.each([
    ["eventType", "lone", () => run({ eventType: L }), M],
    ["eventType", "extended", () => run({ eventType: `acquisition${L}` }), M],
    ["mentionRole", "lone", () => run({ mentionRole: L }), M],
    ["mentionRole", "extended", () => run({ mentionRole: `primary${L}` }), M],
    ["sourceExcerpt", "lone", () => run({ evidence: [{ start: 0, end: 1, quote: L }] }, { start: 0, end: 1, text: L }), M],
    ["sourceExcerpt", "extended", () => run({}, { start: 0, end: SRC.length + 1, text: SRC + L }), M],
    ["sourceExcerpt", "lone, equal to a frozen slice", () => run({ evidence: [{ ...HALF }] }, { start: 19, end: 20, text: HI }), X],
    ["sourceExcerpt", "lone, frozen slice, unregistered role", () => run({ evidence: [{ ...HALF }], mentionRole: "x" }, { start: 19, end: 20, text: HI }), M],
    ["sourceExcerpt", "extended, original bounds", () => run({}, { start: 0, end: SRC.length, text: SRC + L }), X],
    ["evidence", "extended past its width, excerpt mismatch", () => run({ evidence: [{ start: 0, end: 18, quote: `Acme acquired Beta${L}` }] },
      { start: 0, end: SRC.length + 1, text: SRC + L }), X],
    ["sourceExcerpt", "well-formed, wrong width (control)", () => run({ evidence: [{ start: 0, end: 4, quote: "Acme" }] }, { start: 0, end: 5, text: "Acme" }), X],
    ["evidence", "well-formed, wrong width, excerpt mismatch (control)", () => run({ evidence: [{ start: 0, end: 18, quote: "Acme acquired Bet" }] },
      { start: 0, end: SRC.length + 1, text: SRC + L }), X],
    ["evidence", "lone, registered role (control)", () => run({ evidence: [HALF] }), X],
    ["evidence", "lone, unregistered role", () => run({ evidence: [HALF], mentionRole: "secondary" }), M],
    ["evidence", "lone, unregistered eventType", () => run({ evidence: [HALF], eventType: "merger" }), M],
    ["evidence", "extended", () => run({ evidence: [{ start: 0, end: 19, quote: `Acme acquired Beta${L}` }] }), X],
    ["cardExcerpt (frozen class excerpt)", "lone", () => run({}, EX, { classExcerpts: { acquisition: L } }), S],
    ["cardExcerpt (frozen class excerpt)", "extended", () => run({}, EX, { classExcerpts: { acquisition: `${ACQ}${L}` } }), S],
  ])("%s × %s", (_field, _variant, act, expected) => {
    expect(act()).toBe(expected);
  });
  it("refuses an unresolved class row with an ill-formed endpoint id (§1.3)", () => {
    const row = { schema: "engram.eval.deterministic-unresolved/v1", cardDigest: "c".repeat(64), sourceSha256: sha(SRC), unitId: "u1",
      code: "UNBOUND_NO_NUCLEUS", loci: [], kind: "class" };
    expect([run({}, EX, { unresolved: [{ ...row, endpointIds: ["r1"] }] }), run({}, EX, { unresolved: [{ ...row, endpointIds: [`r${L}`] }] })])
      .toEqual(["ok", "INVALID_DETERMINISTIC_UNRESOLVED/"]);
  });
  it("guards coincident evidence quotes before their lexical tie-break, so quote order no longer decides (#1023 r2)", () => {
    const at = (quotes: string[]) => { // frozen source "A"; a width-one ill-formed excerpt bypasses quote-to-excerpt equality
      const r = buildClassUnits({ sourceSha256: sha("A"), cardDigest: "c".repeat(64), domainEligibilityDigest: "e".repeat(64), source: "A",
        classExcerpts: { acquisition: ACQ }, mentionRoles: ["primary"], unresolved: [], occurrences: [{ unitId: "u1",
          item: { ...ITEM, evidence: quotes.map((quote) => ({ start: 0, end: 1, quote })) }, sourceExcerpt: { start: 0, end: 1, text: "\uD802" } }] });
      return r.ok ? "ok" : `${r.refusal.reason}/${r.refusal.unitId}`;
    };
    expect([at(["\uD800", "\uD801"]), at(["\uD801", "\uD800"]), at(["B", "\uD801"]), at(["\uD801", "B"])]).toEqual([X, X, X, X]);
    expect([at(["B", "C"]), at(["C", "B"])]).toEqual([M, X]); // well-formed operands: main's tie-break still decides
  });
  it("well-formed control builds", () => {
    expect([run(), run({ evidence: [{ start: 19, end: 21, quote: "\u{1F600}" }] })]).toEqual(["ok", "ok"]);
  });
});
