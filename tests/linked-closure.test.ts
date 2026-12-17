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
    const overlay = select({ overlays: [g] });
    expect(ids(overlay)).toEqual(["ALPHA", "BETA", "GAMMA"]);
    expect(overlay).toEqual({ ...closed, roots: [a], overlays: [g] });
  });

  it("gives explicit roots and overlays priority over external flags", () => {
    const result = select({ roots: [g, a], overlays: [b], external: new Set([a, b]) });
    expect(ids(result)).toEqual(["ALPHA", "BETA", "GAMMA"]);
    expect(result.stubs).toEqual([]);
    expect(result.dependencies.get(g)).toEqual([a, b]);
  });

  it("visits each pin once across loops, repeated roots and converging paths", () => {
    const visits: string[] = [], locks: string[] = [];
    const cyclic = members.map(member => ({
      ...member,
      get definition() { locks.push(member.key); return member.definition; },
      get citations() {
        visits.push(parseKey(member.key).entryId);
        return (member.key === a ? [g, a, b, g] : [a, g]).map(target => ({ target }));
      },
    }));
    const result = select({ roots: [a, a], overlays: [a], members: cyclic });
    expect(locks.sort()).toEqual([a, b, g]);
    expect(visits.sort()).toEqual(["ALPHA", "BETA", "GAMMA"]);
    expect(ids(result)).toEqual(["ALPHA", "BETA", "GAMMA"]);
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
      select({ members: [{ ...alpha, citations: [{ target: b, required: false }] }], external: new Set([b]) }),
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
    for (const mode of ["closure", "exact-list"] as const) {
      const actual = select({
        ...projected, mode, roots: [b, a], overlays: [b, g], external: new Set([b]),
        members: [{ ...alpha, citations: [{ target: b }] }, hidden, hidden, gamma],
      });
      expect(actual).toEqual({
        roots: [a], overlays: [g], pins: [fixture.entries[0]!.binding, fixture.entries[2]!.binding], stubs: [],
        dependencies: new Map([[a, []], [g, []]]), incidents: new Map(), diagnostics: { entryCount: 2 },
      });
      expect(select({ ...projected, roots: [g] }).pins.map(p => p.pin.id)).toEqual(["GAMMA"]);
    }
  });

  it("omits a denied owner and never inspects its cross rows", () => {
    const denied = { ...gamma, get cross(): never { throw new Error("read denied assertion"); } };
    const result = select({ roots: [a, b], overlays: [g], members: [alpha, beta, denied], audience: new Set([a, b]) });
    expect(ids(result)).toEqual(["ALPHA", "BETA"]);
    expect(result).toMatchObject({ roots: [a, b], overlays: [], stubs: [], diagnostics: { entryCount: 2 } });
    expect([...result.dependencies]).toEqual([[a, []], [b, []]]);
    expect(result.incidents.size).toBe(0);
  });

  it("omits missing-member diagnostics for an erased assertion", () => {
    const result = select({ roots: [g], visible: new Set([a, g]), members: [gamma] });
    expect(ids(result)).toEqual(["GAMMA"]);
    expect([...result.dependencies]).toEqual([[g, []]]);
    expect(result.incidents.size).toBe(0);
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

  it.each(["closure", "exact-list"] as const)("omits incomplete optional references in %s", mode => {
    const optional = { ...alpha, citations: [{ target: b, required: false }] };
    const owner = { ...gamma, cross: [{ source, target, block: "growth", required: false }] };
    const result = select({ mode, roots: [a, g], members: [optional, owner] });
    expect(ids(result)).toEqual(["ALPHA", "GAMMA"]);
    expect([...result.dependencies]).toEqual([[a, []], [g, []]]);
    expect(result.incidents.size).toBe(0);
    expect(result.stubs).toEqual([]);
    expect(ids(select({ mode, roots: [g], members: [alpha, alpha, owner] }))).toEqual(["GAMMA"]);
  });
});
