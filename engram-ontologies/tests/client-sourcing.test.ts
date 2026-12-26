import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { attachPack } from "../attach-pack.mjs";
import { classifyCatalogueDependencies } from "../src/dependency-check.js";
import { validateAgainstSchema } from "../src/schema-validator.js";
import { buildOntologiesCatalogue } from "../../scripts/build-ontologies-catalogue.mjs";
import type { OntologyCatalogueV1 } from "../src/catalogue-types.js";

const root = resolve(import.meta.dirname, "..");
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const readJson = (path: string) => JSON.parse(readFileSync(join(root, path), "utf8"));
const catalogue: OntologyCatalogueV1 = readJson("registry/catalogue.v1.json");
const generic = catalogue.ontologies.find((entry) => entry.pinId === "client-sourcing")!.editions[0]!;
const france = catalogue.ontologies.find((entry) => entry.pinId === "client-sourcing-fr")!.editions[0]!;
const ref = france.optionalPack!;
const base = readJson(`${france.profileDir}/reference.json`);
const schema = readJson("schemas/ontology-catalogue.v1.schema.json");
const registry = readJson("registry/entries.v1.json");

function withTemp(run: (dir: string) => void) {
  const parent = join(root, "../.tmp/tmpdir");
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, "sourcing-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}

describe("client sourcing catalogue editions", () => {
  it("pins the generic model, the private attachment and the published artifact bytes", () => {
    expect(classifyCatalogueDependencies(catalogue)).toMatchObject({ ok: true });
    expect(france.dependencies).toEqual([{
      relation: "derives-from", targetId: generic.id,
      targetVersion: generic.ontologyVersion, targetContentDigest: generic.contentDigest,
    }]);
    expect(generic.optionalPack).toBeUndefined();
    expect(ref).toMatchObject({
      id: "sentropic.engram.client-sourcing-fr-indices",
      ontologyVersion: "0.1.0", availability: "private",
      locator: { repository: "rhanka/engram-ontologies-private", path: "client-sourcing-fr-indices/0.1.0/" },
      base: {
        relation: "derives-from", targetId: france.id,
        targetVersion: france.ontologyVersion, targetContentDigest: france.contentDigest,
      },
      baseBundleDigest: france.bundleDigest,
    });
    expect(catalogue.ontologies.map(({ id }) => id)).not.toContain(ref.id);
    expect(registry.entries.find(({ id }) => id === france.id).extensions["sentropic.engram.optional-pack"]).toEqual(ref);
    for (const edition of [generic, france]) {
      for (const { path, sha256 } of [...edition.files, edition.provenanceRef, edition.viewRef]) {
        expect(sha(readFileSync(join(root, path))), path).toBe(sha256);
      }
      const { bundleDigest, files, ...manifest } = readJson(`${edition.profileDir}/manifest.json`);
      expect(sha(JSON.stringify({ ...manifest, files }))).toBe(bundleDigest);
      expect(bundleDigest).toBe(edition.bundleDigest);
      expect(manifest.nativePin.contentDigest).toBe(edition.contentDigest);
      for (const { path, sha256 } of files) {
        expect(sha(readFileSync(join(root, edition.profileDir, path)))).toBe(sha256);
      }
    }
  });

  it("rejects unsafe private locators and stale or orphaned base pins", () => {
    const copied = structuredClone(catalogue);
    const edition = copied.ontologies.find(({ id }) => id === france.id)!.editions[0]!;
    Object.assign(edition.optionalPack!.locator, { path: "../0.1.0/" });
    expect(validateAgainstSchema(schema, copied).ok).toBe(false);
    withTemp((dir) => {
      const registryPath = join(dir, "registry.json");
      const changed = structuredClone(registry);
      const pack = changed.entries.find(({ id }) => id === france.id).extensions["sentropic.engram.optional-pack"];
      pack.base.targetContentDigest = "0".repeat(64);
      writeFileSync(registryPath, JSON.stringify(changed));
      expect(() => buildOntologiesCatalogue({ registryPath, outDir: dir })).toThrow(/base pin/);
      pack.base.targetVersion = "0.0.1";
      writeFileSync(registryPath, JSON.stringify(changed));
      expect(() => buildOntologiesCatalogue({ registryPath, outDir: dir })).toThrow(/base edition/);
    });
  });

  it("ships only issuer identity data with complete evidence chains", () => {
    expect(readdirSync(join(root, france.profileDir)).sort()).toEqual([
      "README.md", "engram.yaml", "manifest.json", "profile.yaml", "reference.json",
    ]);
    expect(Object.keys(base.nodes).sort()).toEqual([
      "Extract", "Fact", "IdentifierScheme", "LegalEntity", "Organisation", "Sector", "Source", "Unknown",
    ]);
    expect(Object.keys(base.relations).sort()).toEqual(["entityIdentifier", "inSector", "supportedBy"]);
    expect(base.nodes.Fact).toHaveLength(126);
    expect(base.nodes.Unknown).toHaveLength(8);
    const sources = new Map<string, string>(base.nodes.Source.map(({ id, url }) => [id, url]));
    const extracts = new Map<string, string>(base.nodes.Extract.map(({ id, sourceId }) => [id, sourceId]));
    for (const fact of base.nodes.Fact) {
      expect(fact.field).toBe("issuerIdentity");
      const evidence = base.relations.supportedBy.filter(({ src }) => src === fact.id);
      expect(evidence.length).toBeGreaterThan(0);
      for (const { dst } of evidence) expect(sources.get(extracts.get(dst)!)).toMatch(/^https:\/\//);
    }
    for (const url of sources.values()) {
      expect(new URL(url).hostname).toMatch(/^(api\.gleif\.org|recherche-entreprises\.api\.gouv\.fr|www\.aperam\.com)$/);
    }
    expect(JSON.stringify(base)).not.toMatch(/euronext\.com|wikipedia\.org|boursier\.com|boursorama\.com|cac40|sbf120|confirmedThrough/i);
    expect(readdirSync(join(root, "profiles")).filter((slug) => slug.startsWith("client-sourcing")).sort()).toEqual([
      "client-sourcing", "client-sourcing-fr",
    ]);
  });

  it("attaches a verified overlay and rejects modified bytes or a different base", () => {
    withTemp((dir) => {
      const added = { id: "org:fixture", label: "Synthetic issuer" };
      const overlay = { profile: base.profile, nodes: { Organisation: [added] }, relations: {} };
      const payload = JSON.stringify(overlay);
      const body = {
        profile: "client-sourcing-fr-indices@0.1.0",
        base: { profile: base.profile, bundleDigest: ref.baseBundleDigest },
        parentPin: { id: france.id, version: france.ontologyVersion, contentDigest: france.contentDigest },
        files: [{ path: "reference.json", sha256: sha(payload) }],
      };
      const doc = structuredClone(catalogue);
      const edition = doc.ontologies.find(({ id }) => id === france.id)!.editions[0]!;
      const pack = edition.optionalPack!;
      function writePack() {
        const bundleDigest = sha(JSON.stringify(body));
        Object.assign(pack, { bundleDigest });
        writeFileSync(join(dir, "manifest.json"), JSON.stringify({ ...body, bundleDigest }));
      }
      writePack();
      const file = join(dir, "reference.json");
      writeFileSync(file, payload);
      expect(attachPack(doc, root, dir)).toEqual({
        ...base, nodes: { ...base.nodes, Organisation: [...base.nodes.Organisation, added] },
      });
      const { optionalPack, ...editionWithoutSingle } = edition;
      const listDoc = { ontologies: [{ editions: [{
        ...editionWithoutSingle,
        optionalPacks: [{ ...pack, id: "sentropic.engram.other-pack" }, optionalPack!],
      }] }] };
      expect(attachPack(listDoc, root, dir)).toEqual(attachPack(doc, root, dir));
      writeFileSync(file, payload + "\n");
      expect(() => attachPack(doc, root, dir)).toThrow(/File digest mismatch/);
      writeFileSync(file, payload);
      Object.assign(pack, { bundleDigest: "0".repeat(64) });
      expect(() => attachPack(doc, root, dir)).toThrow(/Bundle digest mismatch/);
      body.base.bundleDigest = "0".repeat(64);
      writePack();
      expect(() => attachPack(doc, root, dir)).toThrow(/Pack base pin mismatch/);
    });
  });
});
