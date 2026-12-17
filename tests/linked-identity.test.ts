import { describe, expect, it } from "vitest";
import { formatKey, LinkedRefusal, type RefusalCode } from "../src/retrieval/linked/index.js";
import { createCatalogResolver, registryLocalId } from "../src/retrieval/linked/identity.js";

const catalog = "example-catalog";
const entry = "engram:example-catalog/ALPHA/entry/";
const seed = "engram:example-catalog/ALPHA/record/seed";
const otherSeed = "engram:example-catalog/BETA/record/seed";
const iri = "https://Example.test/Été/%2f#Seed";
const resolved = (key: string) => ({ key, trace: [] });
const unknown = { diagnostic: "unavailable_data", trace: [] };
const ambiguous = { diagnostic: "ambiguous_reference", trace: [] };

function expectRefusal(run: () => unknown, code: RefusalCode) {
  expect(run).toThrow(LinkedRefusal);
  expect(run).toThrow(expect.objectContaining({ code }));
}

function registered(registry: string) {
  const localId = registryLocalId(registry, "seed");
  return { key: formatKey({ namespace: catalog, entryId: "ALPHA", kind: "record", localId }), shortId: "seed" };
}

describe("linked-identity", () => {
  it("looks up only declared entries and qualified IDs, preserving kind, case and literal escapes", () => {
    const assertion = "engram:example-catalog/GAMMA/assertion/growth";
    const leaf = "engram:example-catalog/ALPHA/record/leaf%2F%252F";
    const resolve = createCatalogResolver(catalog, [entry, seed, otherSeed, assertion, leaf].map(key => ({ key })));
    expect(resolve("ALPHA")).toEqual(resolved(entry));
    expect(resolve("ALPHA/seed")).toEqual(resolved(seed));
    expect(resolve("BETA/seed")).toEqual(resolved(otherSeed));
    expect(resolve("GAMMA/growth")).toEqual(resolved(assertion));
    expect(resolve("ALPHA/leaf/%2F")).toEqual(resolved(leaf));
    for (const ref of ["", "BETA", "seed", "alpha", "ALPHA/Seed", "ALPHA/", "ALPHA/%73eed",
      "ALPHA/missing", "engram:example-catalog/ALPHA/record/missing", "constructor"]) {
      expect(resolve(ref)).toEqual(unknown);
    }
  });

  it("accepts a unique shorthand within its entry and preserves structured registry boundaries", () => {
    const symbol = registered("garden");
    const resolve = createCatalogResolver(catalog, [symbol, { key: otherSeed }]);
    expect(resolve("ALPHA/seed")).toEqual(resolved(symbol.key));
    expect(resolve(symbol.key)).toEqual(resolved(symbol.key));
    expect(registryLocalId("a/b", "c")).not.toBe(registryLocalId("a", "b/c"));
  });

  it.each(["", "\uD800"])("rejects invalid namespaces even without symbols %#", value => {
    expectRefusal(() => createCatalogResolver(value, []), "invalid_input");
  });

  it.each(["", "\uD800"])("rejects invalid registry components %#", value => {
    expectRefusal(() => registryLocalId(value, "seed"), "invalid_input");
    expectRefusal(() => registryLocalId("garden", value), "invalid_input");
  });

  it("rejects ambiguous shorthand in either order while each full key remains addressable", () => {
    const a = registered("garden"), b = registered("orchard");
    for (const symbols of [[a, b], [b, a], [a, { key: seed }]]) {
      const resolve = createCatalogResolver(catalog, symbols);
      expect(resolve("ALPHA/seed")).toEqual(ambiguous);
      for (const { key } of symbols) expect(resolve(key)).toEqual(resolved(key));
    }
  });

  it("matches declared absolute IRIs byte for byte in just the owning catalog", () => {
    const resolve = createCatalogResolver(catalog, [{ key: seed, iris: [iri, "urn:example:seed", iri] }]);
    expect(resolve(iri)).toEqual(resolved(seed));
    expect(resolve("urn:example:seed")).toEqual(resolved(seed));
    for (const ref of [iri.toLowerCase(), iri.replace("Example", "example"), iri.replace("%2f", "%2F"),
      iri.normalize("NFD"), "urn:example:Seed", "https://example.test/seed"]) {
      expect(resolve(ref)).toEqual(unknown);
    }
    const foreign = "engram:other-catalog/ALPHA/record/seed";
    const elsewhere = createCatalogResolver("other-catalog", [{ key: foreign }]);
    expect(elsewhere(iri)).toEqual(unknown);
    const rebound = createCatalogResolver("other-catalog", [{ key: foreign, iris: [iri] }]);
    expect(rebound(iri)).toEqual(resolved(foreign));
    expect(resolve(iri)).toEqual(resolved(seed));
    expect(resolve(foreign)).toEqual(unknown);
    expectRefusal(() => createCatalogResolver(catalog, [{ key: foreign, iris: [iri] }]), "integrity_failure");
  });

  it("requires canonical keys for conflicting kinds and delimiter-bearing entry IDs", () => {
    const assertion = "engram:example-catalog/ALPHA/assertion/seed";
    const nested = "engram:example-catalog/ALPHA%2Fseed/entry/";
    const resolve = createCatalogResolver(catalog, [assertion, seed, nested].map(key => ({ key })));
    expect(resolve("ALPHA/seed")).toEqual(ambiguous);
    expect(resolve(nested)).toEqual(resolved(nested));
    expect(createCatalogResolver(catalog, [{ key: nested }])("ALPHA/seed")).toEqual(unknown);
  });

  it("does not expose a scheme-prefixed entry ID as shorthand", () => {
    const key = "engram:example-catalog/urn%3Aalpha/entry/";
    const resolve = createCatalogResolver(catalog, [{ key }]);
    expect(resolve(key)).toEqual(resolved(key));
    expect(resolve("urn:alpha")).toEqual(unknown);
  });

  it("rejects undeclarable shortcuts and malformed keys before lookup", () => {
    const nested = "engram:example-catalog/ALPHA%2Fseed/record/leaf";
    expectRefusal(() => createCatalogResolver(catalog, [{ key: nested, shortId: "leaf" }]), "integrity_failure");
    expectRefusal(() => createCatalogResolver(catalog, [{ key: entry, shortId: "seed" }]), "integrity_failure");
    expectRefusal(() => createCatalogResolver(catalog, [{ key: seed, shortId: "" }]), "integrity_failure");
    expectRefusal(() => createCatalogResolver(catalog, [{ key: seed + "%2f" }]), "invalid_input");
  });

  it("refuses collisions between different IRI targets", () => {
    const resolve = createCatalogResolver(catalog, [seed, otherSeed].map(key => ({ key, iris: [iri] })));
    expect(resolve(iri)).toEqual(ambiguous);
  });

  it.each(["relative", "/seed", "//example.test/seed", "urn:bad id", "urn:%ZZ", "urn:\uD800",
    entry, "EnGrAm:other-catalog/BETA/record/seed"])(
    "rejects invalid IRI declaration %#", value => {
      expectRefusal(() => createCatalogResolver(catalog, [{ key: seed, iris: [value] }]), "integrity_failure");
    });
});
