import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { exports as subpaths } from "../package.json";
import * as linked from "../src/linked.js";
import * as projection from "../src/linked-node.js";
import config from "../tsup.config.js";

describe("linked-entry", () => {
  it("publishes both ESM entries and their declarations", () => {
    for (const [path, name] of [["./linked", "linked"], ["./linked/node", "linked-node"]] as const) {
      expect(subpaths[path]).toStrictEqual({ types: `./dist/${name}.d.ts`, import: `./dist/${name}.js` });
      const entry = { [name]: `src/${name}.ts` };
      expect(config).toContainEqual(expect.objectContaining({
        entry: expect.objectContaining(entry), format: ["esm"],
        dts: expect.objectContaining({ entry: expect.objectContaining(entry) }),
      }));
    }
  });

  it("exposes exactly the browser and projection contracts", () => {
    expect(Object.keys(linked).sort()).toEqual([
      "CANDIDATES", "ClosureRefusal", "LITERAL_PROFILE", "LinkedRefusal", "QUERY_LIMITS",
      "REFUSAL_CODES", "WALK_DEFAULTS", "WALK_MAX", "buildLexicalShard", "createCatalogResolver",
      "createLinkedEvidence", "createLinkedSearch", "createLinkedSeeds", "createTrigramSearch",
      "formatKey", "lockPins", "neighbors", "normalizeLiteral", "parseKey", "rankLinkedWalk",
      "registryLocalId", "resolveClosure", "validateLimits", "walk",
    ]);
    expect(Object.keys(projection).sort()).toEqual([
      "ClosureRefusal", "LinkedRefusal", "buildAssertionIndex", "buildLexicalShard", "createCatalogResolver",
      "formatKey", "lockPins", "parseKey", "registryLocalId", "resolveClosure", "sha256Hex",
    ]);
  });

  it("preserves refusal identity and diagnostics across entries", () => {
    const entry = "engram:example-catalog/ALPHA/entry/";
    const all = new Set([entry]);
    try {
      projection.resolveClosure({ mode: "exact-list", members: [], roots: [entry],
        audience: all, visible: all, allowedExport: all });
    } catch (error) {
      expect(error).toBeInstanceOf(linked.LinkedRefusal);
      expect(error).toBeInstanceOf(linked.ClosureRefusal);
      expect(error).toMatchObject({ code: "unavailable_data", conflicts: [], missing: [entry] });
      return;
    }
    expect.fail("Expected a refusal for the missing entry");
  });

  it("walks the entire runtime graph without Node, external packages or storage adapters", async () => {
    const { metafile } = await build({
      entryPoints: ["src/linked.ts"], platform: "browser", format: "esm", bundle: true,
      packages: "external", treeShaking: false, write: false, metafile: true,
    });
    const inputs = Object.keys(metafile.inputs);
    expect(inputs).toContain("src/retrieval/linked/evidence.ts");
    expect(inputs).toContain("src/retrieval/ppr.ts");
    for (const [path, { imports }] of Object.entries(metafile.inputs)) {
      for (const edge of imports) {
        expect(edge.external, `${path} imports ${edge.path}`).toBeFalsy();
        expect(inputs).toContain(edge.path);
      }
    }
    const allowed = [
      "src/linked.ts", "src/search.ts", "src/ontology-guardian/types.ts",
      ...["bm25", "ppr", "query", "rrf"].map(name => `src/retrieval/${name}.ts`),
      ...["index", "identity", "closure", "literal", "trigrams", "ranking", "walk", "seeds", "evidence"]
        .map(name => `src/retrieval/linked/${name}.ts`),
    ];
    expect(inputs.filter(path => !allowed.includes(path))).toEqual([]);
  });
});
