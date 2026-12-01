import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import {
  StrictJsonError,
  assertionPreimage,
  digestFor,
  evidencePreimage,
  factPreimage,
  parseStrictJson,
  scoreBasis,
  slotKeyFor,
  slotPreimage,
} from "../../src/corpus/identity.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const EXPECTED = join(REPO, "tests/fixtures/corpus/l04/fixtures/graph/expected.json");

interface IdentityVector {
  domain: string;
  input: unknown[];
  canonicalPreimage: string;
  expectedDigest: string;
}

function vectors(): Record<string, IdentityVector> {
  return (JSON.parse(readFileSync(EXPECTED, "utf8")) as { identities: Record<string, IdentityVector> }).identities;
}

function factKeyOf(subject: string, object: unknown, occurrence: string, predicate = "calls"): { fact: string; assertion: string } {
  const fact = digestFor("engram-corpus/fact/v1", factPreimage("s", subject, predicate, object, []));
  const assertion = digestFor(
    "engram-corpus/assertion/v1",
    assertionPreimage(fact, "t:src", "sha256:00", "@sentropic/engram", "test-derivation/v1", occurrence),
  );
  return { fact, assertion };
}

describe("P05 identity and basis", () => {
  it("the slot, fact, assertion and evidence preimages of the L04 identity vectors give their canonical preimage strings and their expected digests", () => {
    const v = vectors();
    const slot = v["slot"] as IdentityVector;
    const fact = v["fact"] as IdentityVector;
    const assertion = v["assertion"] as IdentityVector;
    const evidence = v["evidence"] as IdentityVector;
    const [ss, su, sp, sq] = slot.input as [string, string, string, unknown[]];
    expect(canonicalBytes(slotPreimage(ss, su, sp, sq))).toBe(slot.canonicalPreimage);
    expect(digestFor(slot.domain, slotPreimage(ss, su, sp, sq))).toBe(slot.expectedDigest);
    const [fs, fu, fp, fo, fq] = fact.input as [string, string, string, unknown, unknown[]];
    expect(canonicalBytes(factPreimage(fs, fu, fp, fo, fq))).toBe(fact.canonicalPreimage);
    expect(digestFor(fact.domain, factPreimage(fs, fu, fp, fo, fq))).toBe(fact.expectedDigest);
    expect(fact.expectedDigest).toBe("sha256:209fec83bf0d19bba2d9f62438bbdee32c665bbe34999b7abb7ba1eeb9a66afc");
    const [af, asr, ae, ap, ad, ao] = assertion.input as [string, string, string, string, string, string];
    expect(canonicalBytes(assertionPreimage(af, asr, ae, ap, ad, ao))).toBe(assertion.canonicalPreimage);
    expect(digestFor(assertion.domain, assertionPreimage(af, asr, ae, ap, ad, ao))).toBe(assertion.expectedDigest);
    const [esr, ess, ets, ec, est, een, er] = evidence.input as [string, string, string, unknown, string, string, string];
    expect(canonicalBytes(evidencePreimage(esr, ess, ets, ec, est, een, er))).toBe(evidence.canonicalPreimage);
    expect(digestFor(evidence.domain, evidencePreimage(esr, ess, ets, ec, est, een, er))).toBe(evidence.expectedDigest);
  });

  it("D(domain, value) is SHA-256 over the domain, one NUL byte and the canonical bytes, and a JSON digest is written sha256:<64 lowercase hex>", () => {
    const raw = `d${String.fromCharCode(0)}["a"]`;
    expect(digestFor("d", ["a"])).toBe(`sha256:${createHash("sha256").update(raw, "utf8").digest("hex")}`);
    expect(digestFor("engram-corpus/fact/v1", vectors()["fact"]?.input)).toBe(
      "sha256:209fec83bf0d19bba2d9f62438bbdee32c665bbe34999b7abb7ba1eeb9a66afc",
    );
    expect(digestFor("x", null)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("two calls, one parallel predicate and one reciprocal edge give three triples and four assertions", () => {
    const blue: unknown = ["entity", "Blue"];
    const first = factKeyOf("sA", blue, "occ-1", "calls");
    const replay = factKeyOf("sA", blue, "occ-2", "calls");
    const parallel = factKeyOf("sA", blue, "occ-3", "imports");
    const reciprocal = factKeyOf("oC", ["entity", "sA"], "occ-4", "calls");
    expect(new Set([first.fact, replay.fact, parallel.fact, reciprocal.fact]).size).toBe(3);
    expect(first.fact).toBe(replay.fact);
    expect(new Set([first.assertion, replay.assertion, parallel.assertion, reciprocal.assertion]).size).toBe(4);
  });

  it("the same emissions shuffled or replayed give the same four IDs; a typed literal and an entity object with the same lexical form differ; a reversed edge differs", () => {
    const blue: unknown = ["entity", "Blue"];
    const literal: unknown = ["literal", ["base64url", "Qmx1ZQ"], "xsd:string", null, null];
    const run = (order: string[]): string[] =>
      order.map((occ) => factKeyOf(occ === "r" ? "oC" : "sA", occ === "r" ? ["entity", "sA"] : blue, occ).assertion);
    const forward = run(["occ-1", "occ-2", "occ-3", "r"]);
    expect(run(["r", "occ-3", "occ-1", "occ-2"]).sort()).toEqual([...forward].sort());
    expect(run(["occ-1", "occ-2", "occ-3", "r"])).toEqual(forward);
    expect(factKeyOf("sA", literal, "occ-1").fact).not.toBe(factKeyOf("sA", blue, "occ-1").fact);
    expect(factKeyOf("oB", ["entity", "sA"], "occ-1").fact).not.toBe(factKeyOf("sA", ["entity", "oB"], "occ-1").fact);
  });

  it("the canonical bytes keep the original Unicode sequence and the array order: a decomposed character is not normalized", () => {
    const decomposed = "e\u0301";
    const composed = "\u00e9";
    expect(composed.length).toBe(1);
    expect(decomposed.length).toBe(2);
    expect(canonicalBytes(decomposed)).not.toBe(canonicalBytes(composed));
    expect(canonicalBytes([2, 1])).toBe("[2,1]");
    const viaIntake = parseStrictJson(JSON.stringify(decomposed)) as string;
    expect(viaIntake.length).toBe(2);
    expect(digestFor("engram-corpus/fact/v1", factPreimage("s", viaIntake, "calls", ["entity", "X"], []))).not.toBe(
      digestFor("engram-corpus/fact/v1", factPreimage("s", composed, "calls", ["entity", "X"], [])),
    );
  });

  it("strict intake refuses malformed Unicode, a non-finite number, an out-of-range integer and a duplicate object key, and names the offending position", () => {
    expect(parseStrictJson('{"b":[1,-2.5,true,null]}')).toEqual({ b: [1, -2.5, true, null] });
    const lone = `"${String.fromCharCode(0xd800)}"`;
    expect(() => parseStrictJson(lone)).toThrowError(/invalid-unicode at 1/);
    expect(() => parseStrictJson("1e999")).toThrowError(/non-finite-number at 0/);
    expect(() => parseStrictJson("9007199254740993")).toThrowError(/out-of-range-integer at 0/);
    expect(() => parseStrictJson('{"a":1,"a":2}')).toThrowError(/duplicate-key "a" at 7/);
    expect(() => parseStrictJson('"\\uD800"')).toThrowError(/invalid-unicode at 7/);
    expect(() => parseStrictJson('"\\uDC00"')).toThrowError(/invalid-unicode at 3/);
    const astral = parseStrictJson('"\\uD83D\\uDE11"') as string;
    expect([...astral].length).toBe(1);
    expect(astral.length).toBe(2);
    expect(astral.codePointAt(0)).toBe(0x1f611);
    for (const bad of ['{"a":1,"a":2}', lone, "1e999", "9007199254740993", '"\\uD800"', '"\\uDC00"']) {
      try {
        parseStrictJson(bad);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(StrictJsonError);
        expect(typeof (error as StrictJsonError).position).toBe("number");
      }
    }
  });

  it("a missing score, a numeric zero, a default, an aggregate and an unknown origin are five distinguishable observations; calibration is none; the grounding score is separate and nullable", () => {
    const seen = new Set(
      [
        scoreBasis("b", null, "producer"),
        scoreBasis("b", 0, "producer"),
        scoreBasis("b", 0.5, "default"),
        scoreBasis("b", 0.5, "aggregate"),
        scoreBasis("b", 0.5, "unknown"),
      ].map((basis) => canonicalBytes(basis)),
    );
    expect(seen.size).toBe(5);
    expect(scoreBasis("b", 0.5, "producer").calibration).toBe("none");
    expect(scoreBasis("b", 0.5, "producer").grounding_score).toBeNull();
    const grounded = scoreBasis("b", 0.5, "producer", 0.25);
    expect(grounded.grounding_score).toBe(0.25);
    expect(grounded.raw_score).toBe(0.5);
    expect(grounded.basis_label).toBe("b");
    expect(grounded.score_origin).toBe("producer");
  });

  it("a slot key exists only for a predicate the pinned ontology declares single-valued in the outgoing direction; with single_valued=[] both calls rows have a null slot key", () => {
    expect(slotKeyFor("calls", [], "s", "sA", [])).toBeNull();
    expect(slotKeyFor("calls", [], "s", "sB", [])).toBeNull();
    expect(slotKeyFor("calls", ["default_backend"], "s", "sA", [])).toBeNull();
    const key = slotKeyFor("default_backend", ["default_backend"], "s", "sA", []);
    expect(key).toBe(digestFor("engram-corpus/slot/v1", slotPreimage("s", "sA", "default_backend", [])));
    expect(key).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("a __proto__ member round-trips as an own key, a duplicated __proto__ is refused, and Object.prototype is unchanged", () => {
    const parsed = parseStrictJson('{"__proto__":{"polluted":1}}') as Record<string, unknown>;
    expect(Object.hasOwn(parsed, "__proto__")).toBe(true);
    expect(Object.keys(parsed)).toEqual(["__proto__"]);
    expect(parsed["__proto__"]).toEqual({ polluted: 1 });
    expect(() => parseStrictJson('{"__proto__":1,"__proto__":2}')).toThrowError(/duplicate-key "__proto__" at 15/);
    expect(() => parseStrictJson('{"a":1,"\\u005f\\u005fproto\\u005f\\u005f":2,"__proto__":3}')).toThrowError(/duplicate-key "__proto__"/);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call({}, "polluted")).toBe(false);
  });

  it("nesting past 128 levels is refused with a positioned too-deep error", () => {
    const deep128 = `${"[".repeat(128)}${"]".repeat(128)}`;
    expect(parseStrictJson(deep128)).toEqual(expect.anything());
    const deep129 = `${"[".repeat(129)}${"]".repeat(129)}`;
    try {
      parseStrictJson(deep129);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(StrictJsonError);
      expect(String((error as StrictJsonError).message)).toMatch(/too-deep at \d+/);
      expect(typeof (error as StrictJsonError).position).toBe("number");
    }
  });

  it("two observations differing only in review status do not collapse and use the wire field names", () => {
    const left = scoreBasis("b", 0.5, "producer", null, "unreviewed");
    const right = scoreBasis("b", 0.5, "producer", null, "reviewed");
    expect(canonicalBytes(left)).not.toBe(canonicalBytes(right));
    expect(left.review_status).toBe("unreviewed");
    expect(right.review_status).toBe("reviewed");
    expect(left).toEqual({
      basis_label: "b",
      raw_score: 0.5,
      score_origin: "producer",
      calibration: "none",
      review_status: "unreviewed",
      grounding_score: null,
    });
  });
});
