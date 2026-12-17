import { describe, expect, it } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/index.js";
import { createCatalogResolver, type Redirect } from "../src/retrieval/linked/identity.js";

const catalog = "example-catalog";
const seed = "engram:example-catalog/ALPHA/record/seed";
const sprout = "engram:example-catalog/BETA/record/sprout";
const stem = "engram:example-catalog/ALPHA/record/stem";
const leaf = "engram:example-catalog/GAMMA/record/leaf";
const bloom = "engram:example-catalog/GAMMA/record/bloom";
const symbols = [seed, sprout, stem, leaf, bloom].map(key => ({ key }));
const chain = [
  { from: seed, to: sprout },
  { from: sprout, to: stem },
  { from: stem, to: leaf },
  { from: leaf, to: bloom },
];
const resolver = (edges: readonly Redirect[]) => createCatalogResolver(catalog, symbols, edges);

describe("linked-redirects", () => {
  it.each([1, 2, 3])("returns the canonical endpoint and %i ordered steps", steps => {
    const trace = chain.slice(0, steps);
    const resolve = resolver([...trace].reverse());
    const key = trace[steps - 1]!.to;
    expect(resolve("ALPHA/seed")).toEqual({ key, trace });
    expect(resolve(key)).toEqual({ key, trace: [] });
  });

  it("retains the closing step of a loop even when it returns to an intermediate key", () => {
    const trace = [...chain.slice(0, 2), { from: stem, to: sprout }];
    expect(resolver(trace)(seed)).toEqual({ diagnostic: "redirect_loop", trace });
    const self = [{ from: seed, to: seed }];
    expect(resolver(self)(seed)).toEqual({ diagnostic: "redirect_loop", trace: self });
  });

  it("coalesces repeats but never chooses between conflicting targets", () => {
    const trace = chain.slice(0, 1);
    expect(resolver([...trace, ...trace])(seed)).toEqual({ key: sprout, trace });
    const edges = [...trace, { from: sprout, to: stem }, { from: sprout, to: leaf }];
    for (const order of [edges, [...edges].reverse()]) {
      expect(resolver(order)(seed)).toEqual({ diagnostic: "ambiguous_redirect", trace });
    }
  });

  it("stops before traversing a fourth step and returns no provisional winner", () => {
    expect(resolver(chain)(seed)).toEqual({ diagnostic: "redirect_overflow", trace: chain.slice(0, 3) });
  });

  it("resolves a declared IRI through the indexed snapshot and returns a fresh trace", () => {
    const iri = "urn:example:seed";
    const edges = [{ from: seed, to: sprout }];
    const resolve = createCatalogResolver(catalog, [{ key: seed, iris: [iri] }, { key: sprout }], edges);
    edges[0]!.to = leaf;
    const result = resolve(iri);
    expect(result).toEqual({ key: sprout, trace: [{ from: seed, to: sprout }] });
    expect(resolve(seed)).toEqual(result);
    expect(resolve(seed).trace).not.toBe(result.trace);
  });

  it("requires both endpoints to be verified symbols", () => {
    const missing = "engram:example-catalog/ALPHA/record/missing";
    for (const edge of [{ from: seed, to: missing }, { from: missing, to: seed }]) {
      const build = () => resolver([edge]);
      expect(build).toThrow(LinkedRefusal);
      expect(build).toThrow(expect.objectContaining({ code: "integrity_failure" }));
    }
  });
});
