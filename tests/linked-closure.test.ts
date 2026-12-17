import { describe, expect, it } from "vitest";
import { resolveClosure, type ClosureRequest } from "../src/retrieval/linked/closure.js";
import { parseKey, type PinDefinition } from "../src/retrieval/linked/index.js";
import fixture from "./fixtures/linked/three-graphs.json";

const members = fixture.entries.map(({ graph, binding }) => ({
  key: graph.key,
  definition: { ...binding, actualDigest: binding.pin.contentDigest } as PinDefinition,
  cross: graph.assertions.map(({ source, target }) => ({ source, target, block: "growth" })),
}));
const alpha = members[0]!, beta = members[1]!, gamma = members[2]!;
const a = alpha.key, b = beta.key, g = gamma.key;
const all = new Set([a, b, g]);
const base: ClosureRequest = {
  allowedExport: all, audience: all, visible: all, roots: [a], mode: "closure", members,
};
const select = (options: Partial<ClosureRequest>) => resolveClosure({ ...base, ...options });
const ids = (result: ReturnType<typeof select>) => result.pins.map(p => p.pin.id);
const { source, target } = fixture.entries[2]!.graph.assertions[0]!;

describe("linked-closure", () => {
  it("follows both endpoints, indexing only selected assertion owners", () => {
    const roots = [g];
    const closed = select({ roots });
    expect(ids(closed)).toEqual(["ALPHA", "BETA", "GAMMA"]);
    expect(closed.stubs).toEqual([]);
    expect(closed.dependencies.get(g)).toEqual([a, b]);
    expect(closed.incidents.get(source)).toEqual([{ owner: g, block: "growth", offset: 0, direction: "out" }]);
    expect(closed.incidents.get(target)).toEqual([{ owner: g, block: "growth", offset: 0, direction: "in" }]);

    const exact = select({ roots, mode: "exact-list", overlays: [b, b] });
    expect(ids(exact)).toEqual(["BETA", "GAMMA"]);
    expect(exact.roots).toEqual([g]);
    expect(exact.overlays).toEqual([b]);
    expect(exact.stubs).toEqual([a]);
    expect(exact.dependencies.get(g)).toEqual([a, b]);
    expect(select({ roots: [a, b] }).incidents.size).toBe(0);
    expect(select({ overlays: [g] })).toEqual({ ...closed, roots: [a], overlays: [g] });
  });

  it("visits each pin once across loops, repeated roots and converging paths", () => {
    const visits: string[] = [], locks: string[] = [];
    const cyclic = members.map(member => ({
      ...member,
      get definition() {
        locks.push(member.key);
        return member.definition;
      },
      get citations() {
        visits.push(parseKey(member.key).entryId);
        return (member.key === a ? [g, a, b, g] : [a, g]).map(target => ({ target }));
      },
    }));
    const result = select({ roots: [a, a], overlays: [a], members: cyclic });
    expect(locks.sort()).toEqual([a, b, g]);
    expect(visits.sort()).toEqual(["ALPHA", "BETA", "GAMMA"]);
    expect(ids(result)).toEqual(visits);
    expect(result.dependencies.get(a)).toEqual([a, b, g]);
  });

  it("expands multi-hop citations only in closure mode", () => {
    const linked = [
      { ...alpha, citations: [{ target: b }] },
      { ...beta, citations: [{ target: g }] },
      gamma,
    ];
    expect(ids(select({ members: linked }))).toEqual(["ALPHA", "BETA", "GAMMA"]);
    const exact = select({ members: linked, mode: "exact-list" });
    expect(ids(exact)).toEqual(["ALPHA"]);
    expect(exact.stubs).toEqual([b]);
    expect(exact.incidents.size).toBe(0);
  });

  it("keeps authorized external citations as stubs without expanding them", () => {
    const linked = { ...alpha, citations: [{ target: b }, { target: b }] };
    for (const result of [
      select({ members: [linked], external: new Set([b]) }),
      select({ members: [linked, beta], mode: "exact-list" }),
    ]) {
      expect(ids(result)).toEqual(["ALPHA"]);
      expect(result.dependencies.get(a)).toEqual([b]);
      expect(result.stubs).toEqual([b]);
    }
  });

  it.each(["allowedExport", "audience", "visible"] as const)("erases all traces of entries excluded by %s", gate => {
    const hidden = {
      key: b,
      get definition(): PinDefinition { throw new Error("read denied pin"); },
      get citations(): never { throw new Error("read denied label"); },
    };
    const projected = { [gate]: new Set([a, g]) };
    const expected = select({ ...projected, members: [alpha, { ...gamma, cross: [] }], overlays: [g] });
    for (const mode of ["closure", "exact-list"] as const) {
      const actual = select({
        ...projected, mode, roots: [b, a], overlays: [b, g], external: new Set([b]),
        members: [{ ...alpha, citations: [{ target: b }] }, hidden, hidden, gamma],
      });
      expect(actual.diagnostics.entryCount).toBe(2);
      expect(actual).toEqual(expected);
      expect(actual.incidents.size).toBe(0);
      expect(actual.dependencies.get(g)).toEqual([]);
      expect(select({ ...projected, roots: [g] }).pins.map(p => p.pin.id)).toEqual(["GAMMA"]);
    }
  });

  it("omits a denied owner and never inspects its cross rows", () => {
    const denied = { ...gamma, get cross(): never { throw new Error("read denied assertion"); } };
    const result = select({ roots: [a, b], overlays: [g], members: [alpha, beta, denied], audience: new Set([a, b]) });
    expect(result).toEqual(select({ roots: [a, b], members: [alpha, beta] }));
  });

  it("omits missing-member diagnostics for an erased assertion", () => {
    expect(select({ roots: [g], visible: new Set([a, g]), members: [gamma] }))
      .toEqual(select({ roots: [g], members: [{ ...gamma, cross: [] }] }));
  });

  it("erases an assertion with denied source before assigning reverse offsets", () => {
    const row = { source: target, target, block: "growth" };
    const result = select({ roots: [g], visible: new Set([b, g]),
      members: [beta, { ...gamma, cross: [...gamma.cross, row] }] });
    expect(result.incidents.get(target)).toEqual([
      { owner: g, block: "growth", offset: 0, direction: "out" },
      { owner: g, block: "growth", offset: 0, direction: "in" },
    ]);
  });

  it.each(["closure", "exact-list"] as const)("fails broken required references in %s", mode => {
    const linked = { ...alpha, citations: [{ target: b }] };
    expect(() => select({ mode, members: [linked] })).toThrow("unavailable_data");
    expect(() => select({ mode, roots: [g], members: [gamma, alpha] })).toThrow("unavailable_data");
    expect(() => select({ mode, members: [] })).toThrow("unavailable_data");
    const optional = { ...alpha, citations: [{ target: b, required: false }] };
    expect(select({ mode, members: [optional] })).toEqual(select({ mode, members: [alpha] }));
  });
});
