import { describe, expect, it } from "vitest";
import { ClosureRefusal, resolveClosure, type CatalogMember, type ClosureRequest } from "../src/retrieval/linked/closure.js";
import { formatKey, LinkedRefusal } from "../src/retrieval/linked/index.js";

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

const base: ClosureRequest = { members: [alpha, beta, gamma], roots: [a], mode: "closure",
  allowedExport: all, audience: all, visible: all };

function thrown(options: Partial<ClosureRequest>): unknown {
  try { resolveClosure({ ...base, ...options }); }
  catch (error) { return error; }
  throw new Error("expected publication to fail");
}

function failure(members: CatalogMember[], roots: string[], options: Partial<ClosureRequest> = {}) {
  const error = thrown({ members, roots, ...options });
  expect(error).toBeInstanceOf(ClosureRefusal);
  const { code, conflicts, missing } = error as ClosureRefusal;
  return { code, conflicts, missing };
}

describe("linked-closure-order", () => {
  it("keeps owners and their incident lists stable across discovery orders", () => {
    const cross = [{ source: a, target: b, block: "growth" }];
    const members = [{ ...gamma, cross }, { ...beta, cross }, alpha];
    for (const roots of [[g, b], [b, g]]) {
      const result = resolveClosure({ ...base, roots, members });
      expect([...result.dependencies]).toEqual([[a, []], [b, [a, b]], [g, [a, b]]]);
      expect([...result.incidents]).toEqual([
        [a, [b, g].map(owner => ({ owner, block: "growth", offset: 0, direction: "out" }))],
        [b, [b, g].map(owner => ({ owner, block: "growth", offset: 0, direction: "in" }))],
      ]);
    }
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

  it.each(["closure", "exact-list"] as const)("fails broken required references in %s", mode => {
    const linked = { ...alpha, citations: [{ target: b }] };
    const owner = { ...gamma, cross: [{ source: a, target: b, block: "growth" }] };
    const unavailable = { code: "unavailable_data", conflicts: [], missing: [b] };
    expect(failure([linked], [a], { mode })).toEqual(unavailable);
    expect(failure([owner, alpha], [g], { mode })).toEqual(unavailable);
    expect(failure([], [a], { mode })).toEqual({ ...unavailable, missing: [a] });
  });

  it("sorts conflicts and missing members independently of root and definition order", () => {
    const definitions = [gamma, alpha, member("GAMMA", "2"), alpha];
    for (const members of [definitions, [...definitions].reverse()]) {
      for (const roots of [[g, a, b, b], [b, a, g]]) {
        expect(failure(members, roots)).toEqual({ code: "integrity_failure", conflicts: [a, g], missing: [b] });
        expect(failure(members, roots, { visible: new Set([a, b]) })).toEqual({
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
    const invalid = [member("BETA", "1", "b".repeat(64)),
      { ...gamma, definition: alpha.definition, citations: [{ target: a }] }];
    for (const members of [invalid, [...invalid].reverse()]) {
      expect(failure(members, [b, g])).toEqual({ code: "integrity_failure", conflicts: [b, g], missing: [] });
    }
  });

  it.each(["closure", "exact-list"] as const)("reports a conflict beside a missing endpoint in %s", mode => {
    for (const [source, target] of [[a, b], [b, a]] as const) {
      const row = { source, target, get block(): never { throw new Error("indexed an incomplete row"); } };
      const owner = { ...gamma, cross: [row] };
      expect(failure([owner, alpha, alpha], [g], { mode })).toEqual({
        code: "integrity_failure", conflicts: [a], missing: [b],
      });
    }
  });

  it("follows the present sibling's citations only in closure mode", () => {
    const delta = member("DELTA").key, policy = new Set([...all, delta]);
    const options = { allowedExport: policy, audience: policy, visible: policy };
    const owner = { ...gamma, cross: [{ source: a, target: b, block: "growth" }] };
    const linked = { ...alpha, citations: [{ target: delta }] };
    expect(failure([owner, linked], [g], options)).toEqual({
      code: "unavailable_data", conflicts: [], missing: [b, delta],
    });
    expect(failure([owner, linked], [g], { ...options, mode: "exact-list" })).toEqual({
      code: "unavailable_data", conflicts: [], missing: [b],
    });
    expect(failure([owner, alpha, alpha], [g], { external: new Set([a]) })).toEqual({
      code: "unavailable_data", conflicts: [], missing: [b],
    });
  });

  it("rejects a pin from a different namespace with a matching ID", () => {
    const foreign = { ...alpha.definition, namespace: "other" };
    expect(failure([{ ...alpha, definition: foreign }], [a])).toEqual({
      code: "integrity_failure", conflicts: [a], missing: [],
    });
  });

  it("validates the digest of an exact-list stub", () => {
    const linked = { ...alpha, citations: [{ target: b }] };
    expect(failure([linked, member("BETA", "1", "b".repeat(64))], [a], { mode: "exact-list" })).toEqual({
      code: "integrity_failure", conflicts: [b], missing: [],
    });
  });

  it("propagates unexpected definition errors unchanged", () => {
    const fault = new TypeError("definition read failed");
    const broken = { key: a, get definition(): never { throw fault; } };
    expect(thrown({ members: [broken] })).toBe(fault);
  });

  const records = new Set([formatKey({ namespace, entryId: "ALPHA", kind: "record", localId: "seed" })]);
  it.each([
    { mode: "unknown" as ClosureRequest["mode"] },
    { allowedExport: records, audience: records, visible: records },
  ])("rejects invalid mode or policy keys %#", options => {
    const error = thrown(options);
    expect(error).toBeInstanceOf(LinkedRefusal);
    expect(error).toHaveProperty("code", "invalid_input");
  });
});
