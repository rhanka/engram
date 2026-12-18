import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import upstreamSparx from "../../engram-sparx/lib/archimate32-relations.json";
import notation from "../../src/diagram-pivot/notation-table.json";
import vendoredDiscovery from "../../src/togaf/discovery-template.json";
import vendoredSparx from "../../src/togaf/sparx-relations.json";

const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

it("keeps vendored Sparx relation data equal to the TOGAF projection of engram-sparx", () => {
  const sourcePath = "engram-sparx/lib/archimate32-relations.json";
  expect(vendoredSparx.format).toBe("engram.togaf-sparx-relations/1");
  expect(vendoredSparx.provenance).toStrictEqual({
    sourcePath,
    sourceSha256: sha(sourcePath),
    upstreamFormat: upstreamSparx.format,
    matrixVersion: upstreamSparx.source.matrixVersion,
    upstreamProject: upstreamSparx.source.project,
    upstreamTag: upstreamSparx.source.tag,
    upstreamCommit: upstreamSparx.source.commit,
    upstreamSha256: upstreamSparx.source.sha256,
    licence: upstreamSparx.source.licence,
  });

  const archimate = JSON.parse(readFileSync("profiles/togaf/0.1.0/archimate.json", "utf8")) as {
    catalogue: Record<string, unknown>;
  };
  const labels = new Map(
    notation.rows.filter(r => r.profile === "archimate@2").map(r => [r.type, r.label.en]),
  );
  const togafElements = new Set(Object.keys(archimate.catalogue).map(type => labels.get(type)!));
  const togafRelations = new Set(["Realization", "Specialization", "Aggregation", "Association"]);

  const expectedElements = upstreamSparx.elements.filter(e => togafElements.has(e));
  const expectedRelations = upstreamSparx.relations.filter(r => togafRelations.has(r));
  const allowed = upstreamSparx.allowed as Record<string, Record<string, string[]>>;
  const expectedAllowed = Object.fromEntries(
    expectedElements.map(a => [
      a,
      Object.fromEntries(
        expectedElements.map(b => [b, allowed[a]![b]!.filter(r => togafRelations.has(r))]),
      ),
    ]),
  );

  expect(vendoredSparx.elements).toStrictEqual(expectedElements);
  expect(vendoredSparx.relations).toStrictEqual(expectedRelations);
  expect(vendoredSparx.allowed).toStrictEqual(expectedAllowed);
});

it("keeps vendored discovery template equal to profiles/togaf/0.1.0/discovery.json", () => {
  const sourcePath = "profiles/togaf/0.1.0/discovery.json";
  expect(vendoredDiscovery.provenance).toStrictEqual({
    sourcePath,
    sourceSha256: sha(sourcePath),
  });
  expect(vendoredDiscovery.template).toStrictEqual(JSON.parse(readFileSync(sourcePath, "utf8")));
});

it("forbids static imports escaping src/ inside src/togaf/", () => {
  const files = readdirSync("src/togaf").filter(name => name.endsWith(".ts")).sort();
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const source = readFileSync("src/togaf/" + file, "utf8");
    expect(source, `src/togaf/${file} must not import outside src/`).not.toMatch(/from\s+["']\.\.\/\.\.\//);
  }
});
