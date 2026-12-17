import { describe, expect, it } from "vitest";
import { ClosureRefusal, resolveClosure, type CatalogMember } from "../src/retrieval/linked/closure.js";
import { formatKey } from "../src/retrieval/linked/index.js";

const namespace = "example-catalog", digest = "a".repeat(64);
function member(id: string, version = "1", actualDigest = digest): CatalogMember {
  return {
    key: formatKey({ namespace, entryId: id, kind: "entry", localId: "" }),
    definition: { namespace, kind: "guardian", pin: { id, version, contentDigest: digest }, actualDigest },
  };
}
const alpha = member("ALPHA"), beta = member("BETA"), gamma = member("GAMMA");
const a = alpha.key, b = beta.key, g = gamma.key;
const all = new Set([a, b, g]);

function failure(members: CatalogMember[], roots: string[], visible = all) {
  try {
    resolveClosure({ members, roots, allowedExport: all, audience: all, visible, mode: "closure" });
  } catch (error) {
    expect(error).toBeInstanceOf(ClosureRefusal);
    const { code, conflicts, missing } = error as ClosureRefusal;
    return { code, conflicts, missing };
  }
  throw new Error("expected publication to fail");
}

describe("linked-closure-order", () => {
  it("keeps owners and their incident lists stable across discovery orders", () => {
    const cross = [{ source: a, target: b, block: "growth" }];
    function directories(roots: string[]) {
      const result = resolveClosure({ roots, mode: "closure", allowedExport: all, audience: all, visible: all,
        members: [{ ...gamma, cross }, { ...beta, cross }, alpha] });
      return [[...result.dependencies], [...result.incidents]];
    }
    expect(directories([g, b])).toEqual(directories([b, g]));
  });

  it("checks endpoint membership in its own namespace", () => {
    const other = "example-catalog-alt";
    const foreign = formatKey({ namespace: other, entryId: "BETA", kind: "entry", localId: "" });
    const cross = [{ source: a, target: foreign, block: "growth" }];
    const allowedExport = new Set([...all, foreign]);
    const result = resolveClosure({ roots: [g], mode: "closure", allowedExport, audience: all, visible: allowedExport,
      members: [alpha, beta, { ...gamma, cross }] });
    expect(result.pins.map(p => p.pin.id)).toEqual(["GAMMA"]);
    expect(result.incidents.size).toBe(0);
  });

  it("sorts conflicts and missing members independently of root and definition order", () => {
    const definitions = [gamma, alpha, member("GAMMA", "2"), alpha];
    for (const members of [definitions, [...definitions].reverse()]) {
      for (const roots of [[g, a, b, b], [b, a, g]]) {
        expect(failure(members, roots)).toEqual({ code: "integrity_failure", conflicts: [a, g], missing: [b] });
        expect(failure(members, roots, new Set([a, b]))).toEqual({
          code: "integrity_failure", conflicts: [a], missing: [b],
        });
      }
    }
  });

  it("reports all missing references once even when an optional reference is seen first", () => {
    const refs = [{ target: b, required: false }, { target: b }, { target: a }];
    for (const citations of [refs, [...refs].reverse()]) {
      expect(failure([{ ...gamma, citations }], [g])).toEqual({
        code: "unavailable_data", conflicts: [], missing: [a, b],
      });
    }
  });

  it("fails mismatched pins and digests without visiting their outgoing links", () => {
    const invalid = [member("BETA", "1", "b".repeat(64)), { ...gamma, definition: alpha.definition }];
    for (const members of [invalid, [...invalid].reverse()]) {
      expect(failure(members, [b, g])).toEqual({ code: "integrity_failure", conflicts: [b, g], missing: [] });
    }
  });
});
