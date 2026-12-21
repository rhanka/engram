import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildOntologiesCatalogue } from "../../scripts/build-ontologies-catalogue.mjs";
import { validateAgainstSchema, type JsonSchemaObject } from "../src/schema-validator.js";
import type { OntologyCatalogueV1 } from "../src/catalogue-types.js";
import type { OntologyDetailViewV1 } from "../src/view-types.js";

const repoRoot = resolve(import.meta.dirname, "../..");
const pkgRoot = join(repoRoot, "engram-ontologies");
const tmpBase = join(repoRoot, ".tmp/tmpdir");
const createdDirs: string[] = [];

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const readJson = <T>(absPath: string): T => JSON.parse(readFileSync(absPath, "utf8")) as T;

function makeTmpDir(prefix: string): string {
  mkdirSync(tmpBase, { recursive: true });
  const dir = mkdtempSync(join(tmpBase, prefix));
  createdDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of createdDirs) rmSync(dir, { recursive: true, force: true });
});

describe("ontology view indexer (K2b)", () => {
  const catalogueSchema = readJson<JsonSchemaObject>(join(pkgRoot, "schemas/ontology-catalogue.v1.schema.json"));
  const viewSchema = readJson<JsonSchemaObject>(join(pkgRoot, "schemas/ontology-view.v1.schema.json"));

  it("compiles fixture manufactured/0.1.0 into catalogue.v1.json and view.v1.json without touching edition bytes", () => {
    const fixtureProfilesRoot = join(pkgRoot, "tests/fixtures/profiles");
    const editionDir = join(fixtureProfilesRoot, "manufactured/0.1.0");
    const beforeHashes = new Map<string, string>(
      ["README.md", "discovery.json", "manifest.json", "profile.yaml", "semantics.json"].map((name) => [
        name,
        sha256(readFileSync(join(editionDir, name))),
      ]),
    );

    const outDir = makeTmpDir("k2b-mfg-");
    const provDir = join(outDir, "provenance/manufactured");
    mkdirSync(provDir, { recursive: true });
    const provSrc = readFileSync(join(pkgRoot, "tests/fixtures/provenance.v1.example.json"));
    const provPath = join(provDir, "0.1.0.provenance.v1.json");
    writeFileSync(provPath, provSrc);
    const registryPath = join(pkgRoot, "registry/entries.v1.json");

    const result = buildOntologiesCatalogue({
      profilesRoot: fixtureProfilesRoot,
      registryPath,
      provenanceRoot: join(outDir, "provenance"),
      outDir,
      catalogueVersion: "0.1.0",
      corePeerRange: ">=0.37.0 <0.39.0",
      editionMeta: {
        "manufactured@0.1.0": {
          title: "Engram Manufactured Object Ontology Profile (0.1.0)",
          description: "Definition profile for manufactured objects across design, plan, cost, and representation partitions.",
          lifecycle: "draft",
          entryVersion: "0.1.0",
        },
      },
    });

    const catPath = join(outDir, "catalogue.v1.json");
    const viewPath = join(outDir, "views/manufactured/0.1.0.view.v1.json");
    expect(existsSync(catPath)).toBe(true);
    expect(existsSync(viewPath)).toBe(true);

    const catalogue = readJson<OntologyCatalogueV1>(catPath);
    const viewBytes = readFileSync(viewPath);
    const view = JSON.parse(viewBytes.toString("utf8")) as OntologyDetailViewV1;

    expect(validateAgainstSchema(catalogueSchema, catalogue)).toEqual({ ok: true });
    expect(validateAgainstSchema(viewSchema, view)).toEqual({ ok: true });
    expect(result.viewCount).toBe(1);

    // Edition bytes untouched.
    for (const [name, digest] of beforeHashes) {
      expect(sha256(readFileSync(join(editionDir, name)))).toBe(digest);
    }

    // Counts live on edition only, never in view (§9 gap 6).
    const edition = catalogue.ontologies[0]!.editions[0]!;
    expect(edition.counts).toEqual({
      nodeTypes: 16,
      relationTypes: 47,
      expandedRelationPairs: 47,
      enums: 23,
      partitions: 4,
    });
    expect("counts" in view).toBe(false);
    expect("entryVersion" in view).toBe(false);
    expect("availableEditions" in view).toBe(false);
    expect(edition.viewRef).toEqual({
      path: "registry/views/manufactured/0.1.0.view.v1.json",
      sha256: sha256(viewBytes),
    });

    // §9 gaps 1, 2, 3, 7, 8: declared facts only.
    expect(view.defaultLanguage).toBe("en");
    expect(view.provenanceRef).toEqual({
      path: "registry/provenance/manufactured/0.1.0.provenance.v1.json",
      sha256: sha256(provSrc),
    });
    expect(view.partitions.map((p) => p.id)).toEqual(["design", "plan", "cost", "representation"]);
    expect(view.classHierarchies).toEqual([]);
    expect(view.discoveryProfile).toMatchObject({ schema: "studio.discovery-profile/1" });

    const item = view.nodeTypes.find((n) => n.id === "Item")!;
    expect(item.primaryKey).toEqual(["id"]);
    expect(item.attributes.find((a) => a.name === "id")?.unique).toBe(true);
    expect(item.attributes.find((a) => a.name === "partNumber")?.unique).toBeUndefined();
    expect(item.attributes.find((a) => a.name === "revision")?.unique).toBeUndefined();

    const lineOf = view.relationTypes.find((r) => r.id === "lineOf")!;
    expect(lineOf.kind).toBe("foreign-key");
    expect("name" in lineOf).toBe(false);
    expect(lineOf.fkColumns).toEqual([{ sourceAttr: "parentItemId", targetAttr: "id" }]);
    expect(lineOf.cardinality).toEqual({ out: { min: 1, max: 1 }, in: { min: 0, max: "many" } });
    expect(lineOf.required).toBe(true);

    const selects = view.relationTypes.find((r) => r.id === "selects")!;
    expect(selects.kind).toBe("join-table");
    expect("name" in selects).toBe(false);
    expect(selects.manyToMany).toBe(true);
    expect(selects.fkColumns).toEqual([
      { sourceAttr: "src", targetAttr: "id" },
      { sourceAttr: "dst", targetAttr: "id" },
    ]);
  });

  it("projects class_hierarchies, labels, aliases, single-column unique, and omits undeclared cardinality", () => {
    const work = makeTmpDir("k2b-v0-");
    const profileDir = join(work, "profiles/demo/v1");
    mkdirSync(profileDir, { recursive: true });
    writeFileSync(
      join(profileDir, "profile.yaml"),
      [
        "id: demo",
        "version: 1",
        "default_language: fr",
        "node_types:",
        "  Spec:",
        "    label: Specification",
        "    aliases: [spec, doc]",
        "    key: [id]",
        "    unique: [[code]]",
        "    attributes:",
        "      - {name: id, type: {kind: string}, nullable: false}",
        "      - {name: code, type: {kind: string}, nullable: false}",
        "  Section: {}",
        "relation_types:",
        "  contains:",
        "    source_types: [Spec]",
        "    target_types: [Section, Spec]",
        "class_hierarchies:",
        "  planes:",
        "    relation_type: subclass_of",
        "    membership_relation_type: has_instance",
        "    classes:",
        "      Root:",
        "        parent: null",
        "        label: Root Plane",
        "        member_node_types: [Spec, Section]",
      ].join("\n") + "\n",
    );
    const provDir = join(work, "provenance/demo");
    mkdirSync(provDir, { recursive: true });
    writeFileSync(
      join(provDir, "1.0.0.provenance.v1.json"),
      JSON.stringify({ format: "sentropic.ontology-provenance/v1" }),
    );
    const outDir = join(work, "out");
    buildOntologiesCatalogue({
      profilesRoot: join(work, "profiles"),
      registryPath: join(pkgRoot, "registry/entries.v1.json"),
      provenanceRoot: join(work, "provenance"),
      outDir,
      catalogueVersion: "0.1.0",
      corePeerRange: ">=0.37.0 <0.39.0",
      editionMeta: {
        "demo@1": {
          title: "Demo Ontology",
          description: "Synthetic v0 fixture for view projection checks.",
          lifecycle: "deprecated",
          deprecatedReason: "Replaced by 2.0.0",
          deprecatedAt: "2026-12-21",
          supersededBy: { id: "sentropic.engram.demo", ontologyVersion: "2.0.0" },
          entryVersion: "0.1.0",
          contentDigest: "a".repeat(64),
        },
      },
    });

    const cat = readJson<OntologyCatalogueV1>(join(outDir, "catalogue.v1.json"));
    const view = readJson<OntologyDetailViewV1>(join(outDir, "views/demo/1.0.0.view.v1.json"));
    expect(validateAgainstSchema(catalogueSchema, cat)).toEqual({ ok: true });
    expect(validateAgainstSchema(viewSchema, view)).toEqual({ ok: true });

    const ed = cat.ontologies[0]!.editions[0]!;
    expect(ed.rawProfileVersion).toBe("1");
    expect(ed.ontologyVersion).toBe("1.0.0");
    expect(ed.counts.expandedRelationPairs).toBe(2);
    expect(ed.lifecycle).toBe("deprecated");
    expect(view.lifecycle).toBe("deprecated");
    expect(view.deprecatedReason).toBe("Replaced by 2.0.0");
    expect(view.defaultLanguage).toBe("fr");
    expect(view.discoveryProfile).toBeNull();
    expect(view.classHierarchies).toEqual([
      {
        id: "planes",
        relation_type: "subclass_of",
        membership_relation_type: "has_instance",
        classes: {
          Root: { parent: null, label: "Root Plane", member_node_types: ["Spec", "Section"] },
        },
      },
    ]);
    const spec = view.nodeTypes.find((n) => n.id === "Spec")!;
    expect(spec.label).toBe("Specification");
    expect(spec.aliases).toEqual(["spec", "doc"]);
    expect(spec.attributes.find((a) => a.name === "code")?.unique).toBe(true);
    const rel = view.relationTypes.find((r) => r.id === "contains")!;
    expect(rel.kind).toBe("profile-relation");
    expect("name" in rel).toBe(false);
    expect(rel.cardinality).toBeUndefined();
    expect(rel.fkColumns).toBeUndefined();
  });

  it("omits defaultLanguage and relationTypes[].name when undeclared and projects declared relation name/label", () => {
    const work = makeTmpDir("k2b-fix12-");
    const minDir = join(work, "profiles/minimal/v1");
    mkdirSync(minDir, { recursive: true });
    writeFileSync(
      join(minDir, "profile.yaml"),
      [
        "id: minimal",
        "version: 1",
        "node_types:",
        "  Alpha: {}",
        "  Beta: {}",
        "relation_types:",
        "  links:",
        "    source_types: [Alpha]",
        "    target_types: [Beta]",
      ].join("\n") + "\n",
    );
    const namedDir = join(work, "profiles/named/v1");
    mkdirSync(namedDir, { recursive: true });
    writeFileSync(
      join(namedDir, "profile.yaml"),
      [
        "id: named",
        "version: 1",
        'default_language: ""',
        "node_types:",
        "  Alpha: {}",
        "  Beta: {}",
        "relation_types:",
        "  byName:",
        "    name: Links To",
        "    source_types: [Alpha]",
        "    target_types: [Beta]",
        "  byLabel:",
        "    label: Belongs To",
        "    source_types: [Beta]",
        "    target_types: [Alpha]",
        "  emptyName:",
        '    name: ""',
        "    source_types: [Alpha]",
        "    target_types: [Beta]",
      ].join("\n") + "\n",
    );
    for (const slug of ["minimal", "named"]) {
      const provDir = join(work, "provenance", slug);
      mkdirSync(provDir, { recursive: true });
      writeFileSync(
        join(provDir, "1.0.0.provenance.v1.json"),
        JSON.stringify({ format: "sentropic.ontology-provenance/v1" }),
      );
    }
    const outDir = join(work, "out");
    buildOntologiesCatalogue({
      profilesRoot: join(work, "profiles"),
      registryPath: join(pkgRoot, "registry/entries.v1.json"),
      provenanceRoot: join(work, "provenance"),
      outDir,
      catalogueVersion: "0.1.0",
      corePeerRange: ">=0.37.0 <0.39.0",
      editionMeta: {
        "minimal@1": {
          title: "Minimal Ontology",
          description: "Fixture without default_language or relation names.",
          lifecycle: "draft",
          entryVersion: "0.1.0",
          contentDigest: "c".repeat(64),
        },
        "named@1": {
          title: "Named Ontology",
          description: "Fixture with declared relation name and label and empty default_language.",
          lifecycle: "draft",
          entryVersion: "0.1.0",
          contentDigest: "d".repeat(64),
        },
      },
    });

    const minView = readJson<Record<string, unknown>>(join(outDir, "views/minimal/1.0.0.view.v1.json"));
    expect("defaultLanguage" in minView).toBe(false);
    const minRels = minView.relationTypes as Array<Record<string, unknown>>;
    expect(minRels[0]!.id).toBe("links");
    expect("name" in minRels[0]!).toBe(false);
    expect(validateAgainstSchema(viewSchema, minView)).toEqual({ ok: true });

    // minLength: 1 still enforced when defaultLanguage or relationTypes[].name is present.
    expect(validateAgainstSchema(viewSchema, { ...minView, defaultLanguage: "" }).ok).toBe(false);
    expect(
      validateAgainstSchema(viewSchema, {
        ...minView,
        relationTypes: [{ ...minRels[0]!, name: "" }],
      }).ok,
    ).toBe(false);

    const namedView = readJson<OntologyDetailViewV1>(join(outDir, "views/named/1.0.0.view.v1.json"));
    expect("defaultLanguage" in namedView).toBe(false);
    expect(namedView.relationTypes.find((r) => r.id === "byName")?.name).toBe("Links To");
    expect(namedView.relationTypes.find((r) => r.id === "byLabel")?.name).toBe("Belongs To");
    const emptyNameRel = namedView.relationTypes.find((r) => r.id === "emptyName")!;
    expect("name" in emptyNameRel).toBe(false);
    expect(validateAgainstSchema(viewSchema, namedView)).toEqual({ ok: true });
  });

  it("validates generated views and catalogue at build time and exits non-zero on violations", () => {
    const work = makeTmpDir("k2b-fix3-");
    const badViewProfile = join(work, "profiles/bad/v1");
    mkdirSync(badViewProfile, { recursive: true });
    writeFileSync(
      join(badViewProfile, "profile.yaml"),
      [
        "id: bad",
        "version: 1",
        "node_types:",
        "  NodeA: {}",
        "relation_types:",
        "  broken:",
        "    source_types: []",
        "    target_types: [NodeA]",
      ].join("\n") + "\n",
    );
    const provDir = join(work, "provenance/bad");
    mkdirSync(provDir, { recursive: true });
    writeFileSync(
      join(provDir, "1.0.0.provenance.v1.json"),
      JSON.stringify({ format: "sentropic.ontology-provenance/v1" }),
    );
    const metaPath = join(work, "meta.json");
    writeFileSync(
      metaPath,
      JSON.stringify({
        "bad@1": {
          title: "Bad View Ontology",
          description: "Deliberately invalid generated view (empty sourceNodeTypeIds).",
          lifecycle: "draft",
          entryVersion: "0.1.0",
          contentDigest: "e".repeat(64),
        },
      }),
    );
    const outDir = join(work, "out-cli");
    const cli = spawnSync(
      process.execPath,
      [
        join(repoRoot, "scripts/build-ontologies-catalogue.mjs"),
        "--profiles-root",
        join(work, "profiles"),
        "--registry-path",
        join(pkgRoot, "registry/entries.v1.json"),
        "--provenance-root",
        join(work, "provenance"),
        "--out-dir",
        outDir,
        "--catalogue-version",
        "0.1.0",
        "--metadata-path",
        metaPath,
      ],
      { encoding: "utf8" },
    );
    expect(cli.status).not.toBe(0);
    expect(cli.stderr).toMatch(/sourceNodeTypeIds/i);
    expect(existsSync(join(outDir, "views/bad/1.0.0.view.v1.json"))).toBe(false);
    expect(existsSync(join(outDir, "catalogue.v1.json"))).toBe(false);

    // Deliberately invalid catalogue must also fail build-time validation.
    const goodWork = makeTmpDir("k2b-fix3-cat-");
    const goodProfile = join(goodWork, "profiles/ok/v1");
    mkdirSync(goodProfile, { recursive: true });
    writeFileSync(join(goodProfile, "profile.yaml"), "id: ok\nversion: 1\nnode_types: {}\nrelation_types: {}\n");
    const goodProv = join(goodWork, "provenance/ok");
    mkdirSync(goodProv, { recursive: true });
    writeFileSync(join(goodProv, "1.0.0.provenance.v1.json"), JSON.stringify({ format: "sentropic.ontology-provenance/v1" }));
    const catOut = join(goodWork, "out-cat");
    expect(() =>
      buildOntologiesCatalogue({
        profilesRoot: join(goodWork, "profiles"),
        registryPath: join(pkgRoot, "registry/entries.v1.json"),
        provenanceRoot: join(goodWork, "provenance"),
        outDir: catOut,
        catalogueVersion: "not-semver",
        editionMeta: {
          "ok@1": {
            title: "OK View",
            description: "Valid view, invalid catalogue version.",
            lifecycle: "draft",
            entryVersion: "0.1.0",
            contentDigest: "f".repeat(64),
          },
        },
      }),
    ).toThrow(/catalogueVersion/i);
    expect(existsSync(join(catOut, "catalogue.v1.json"))).toBe(false);
    expect(existsSync(join(catOut, "views/ok/1.0.0.view.v1.json"))).toBe(false);
  });

  it("rejects presentation fields in the view schema", () => {
    const view = {
      format: "sentropic.ontology-view/v1",
      id: "sentropic.engram.demo",
      pinId: "demo",
      canonicalRef: "engram:demo@1",
      title: "Demo",
      description: "Demo",
      ontologyVersion: "1.0.0",
      rawProfileVersion: "1",
      defaultLanguage: "en",
      lifecycle: "draft",
      licence: "MIT",
      grammarFormat: "engram.profile/v0",
      digests: { contentDigest: "a".repeat(64) },
      provenanceRef: {
        path: "registry/provenance/demo/1.0.0.provenance.v1.json",
        sha256: "b".repeat(64),
      },
      dependencies: [],
      classHierarchies: [],
      partitions: [],
      nodeTypes: [],
      relationTypes: [],
      enums: [],
      discoveryProfile: null,
      iconHint: "cube",
    };
    expect(validateAgainstSchema(viewSchema, view).ok).toBe(false);
  });
});
