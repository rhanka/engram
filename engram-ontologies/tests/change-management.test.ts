import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { buildOntologiesCatalogue } from "../../scripts/build-ontologies-catalogue.mjs";
import { loadOntologyProfile } from "../../src/ontology-profile.js";
import { bundleProfileCanonical } from "../../src/profile-bundle.js";
import { validateAgainstSchema } from "../src/schema-validator.js";
import type { OntologyCatalogueV1 } from "../src/catalogue-types.js";

const root = resolve(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const json = (path: string) => JSON.parse(read(path));
const sha = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
const catalogue: OntologyCatalogueV1 = json("registry/catalogue.v1.json");
const edition = catalogue.ontologies.find(({ pinId }) => pinId === "change-management")!.editions[0]!;
const registry = json("registry/entries.v1.json");
const extensionKey = "sentropic.engram.optional-pack";
const schema = json("schemas/ontology-catalogue.v1.schema.json");
const profile = parse(read(`${edition.profileDir}/profile.yaml`));
const privateMethods = ["acmp", "agile-lean", "bridges", "burke-litwin", "cmi", "itil",
  "kotter", "mckinsey-7s", "pmi", "prosci", "satir"];
const mappingMethods = [...privateMethods, "behavioural", "kubler-ross", "lewin"].sort();

describe("change management 0.1.0", () => {
  it("pins the native profile and all public edition artifacts", () => {
    expect(validateAgainstSchema(schema, catalogue).ok).toBe(true);
    expect(edition).toMatchObject({
      id: "sentropic.engram.change-management", ontologyVersion: "0.1.0",
      canonicalRef: "engram:change-management@0.1.0", lifecycle: "draft",
      counts: { nodeTypes: 25, relationTypes: 69, enums: 41 },
    });
    const { bundleDigest, ...body } = json(`${edition.profileDir}/manifest.json`);
    const loaded = loadOntologyProfile(join(root, edition.profileDir, "profile.yaml"));
    const native = bundleProfileCanonical(loaded);
    expect(native).toMatchObject({ ok: true, bundle: {
      profilePin: body.nativePin, digest: body.nativeBundleDigest, schema: body.bundleFormat,
    } });
    expect(loaded.profile_hash).toBe(edition.contentDigest);
    expect(sha(JSON.stringify(body))).toBe(bundleDigest);
    expect(edition.bundleDigest).toBe(bundleDigest);
    expect(sha(read("registry/entries.v1.json"))).toBe(catalogue.registryManifestSha256);
    for (const { path, sha256 } of [...edition.files, edition.viewRef, edition.provenanceRef]) {
      expect(sha(read(path)), path).toBe(sha256);
    }
    const entry = registry.entries.find(({ id }) => id === edition.id);
    expect(entry.assets).toHaveLength(edition.files.length + 1);
    for (const { path, sha256 } of [...edition.files, edition.provenanceRef]) {
      expect(entry.assets, path).toContainEqual(expect.objectContaining({ path, sha256 }));
    }
    expect(body.files.map(({ path }) => path)).toEqual(edition.files
      .map(({ path }) => path.slice(edition.profileDir.length + 1)).filter((path) => path !== "manifest.json"));
    for (const { path, sha256 } of body.files) expect(sha(read(`${edition.profileDir}/${path}`)), path).toBe(sha256);
  });

  it("resolves all 152 mapping rows across the 14 public methods", () => {
    const dir = `${edition.profileDir}/mappings`;
    const files = mappingMethods.map((method) => `${method}.yaml`);
    expect(readdirSync(join(root, dir)).sort()).toEqual(files);
    let count = 0;
    for (const [index, file] of files.entries()) {
      const method = mappingMethods[index]!;
      const mapping = parse(read(`${dir}/${file}`));
      expect(mapping).toMatchObject({
        mappingFormat: "sentropic.engram.open-mapping/0.1.0",
        methodSlug: method, sequenceDataIncluded: false,
        coreProfile: { lineageId: edition.id, version: edition.ontologyVersion, canonicalRef: edition.canonicalRef },
        privateExtension: { contentIncluded: false, status: privateMethods.includes(method)
          ? "private-skeleton" : "no-private-extension-open-method" },
      });
      const ref = edition.optionalPacks!.find(({ id }) => id === mapping.privateExtension.lineageId);
      expect(Boolean(ref)).toBe(privateMethods.includes(method));
      for (const { concept, coreTarget, matchKind } of mapping.entries) {
        count++;
        expect(["exact", "narrower", "broader", "approximate", "none"]).toContain(matchKind);
        expect(coreTarget === "none", concept).toBe(matchKind === "none");
        if (matchKind === "none") continue;
        for (const part of coreTarget.split("+")) {
          const label = `${file}: ${concept} → ${part.trim()}`;
          const match = /^(\w+)(?:\.(\w+))?(?:\s*=\s*(\w+))?$/.exec(part.trim());
          expect(match, label).not.toBeNull();
          const [, type, member, value] = match!;
          const node = Object.hasOwn(profile.node_types, type) ? profile.node_types[type] : undefined;
          const rel = (name: string) => Object.hasOwn(profile.relation_types, name) ? profile.relation_types[name] : undefined;
          if (member === undefined) {
            expect(node ?? rel(type), label).toBeDefined();
            expect(value, label).toBeUndefined();
            continue;
          }
          const attr = node?.attributes.find(({ name }) => name === member);
          if (value !== undefined) {
            expect(profile.data_model.enums[attr?.type.enumRef]?.values, label).toContain(value);
          } else {
            expect(Boolean(attr) || rel(member)?.source === type, label).toBe(true);
          }
        }
      }
    }
    expect(count).toBe(152);
  });

  it("declares 11 private packs with exact base pins and locators", () => {
    const refs = edition.optionalPacks!;
    expect(edition.optionalPack).toBeUndefined();
    expect(refs).toHaveLength(privateMethods.length);
    expect(registry.entries.find(({ id }) => id === edition.id).extensions[extensionKey]).toEqual(refs);
    expect(new Set(refs.map(({ bundleDigest }) => bundleDigest)).size).toBe(refs.length);
    for (const [index, method] of privateMethods.entries()) {
      const slug = `change-management-ext-${method}`;
      expect(refs[index]).toMatchObject({
        id: `sentropic.engram.${slug}`, ontologyVersion: "0.1.0", availability: "private",
        locator: { repository: "rhanka/engram-ontologies-private", path: `${slug}/0.1.0/` },
        base: {
          relation: "derives-from", targetId: edition.id, targetVersion: edition.ontologyVersion,
          targetContentDigest: edition.contentDigest,
        },
        baseBundleDigest: edition.bundleDigest,
        bundleDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
    }
    expect(catalogue.ontologies.some(({ id }) => refs.some((ref) => ref.id === id))).toBe(false);
  });

  it("fails the build if any pack in a list is stale, orphaned or duplicated", () => {
    const parent = join(root, "../.tmp/tmpdir");
    mkdirSync(parent, { recursive: true });
    const outDir = mkdtempSync(join(parent, "change-management-"));
    try {
      const doc = structuredClone(registry);
      const packs = doc.entries.find(({ id }) => id === edition.id).extensions[extensionKey];
      const last = packs.at(-1);
      const registryPath = join(outDir, "entries.json");
      const build = () => {
        writeFileSync(registryPath, JSON.stringify(doc));
        return buildOntologiesCatalogue({ registryPath, outDir });
      };
      last.base.targetContentDigest = "0".repeat(64);
      expect(build).toThrow(/base pin/);
      last.base.targetContentDigest = edition.contentDigest;
      last.base.targetVersion = "0.0.1";
      expect(build).toThrow(/base edition/);
      last.base.targetVersion = edition.ontologyVersion;
      last.id = packs[0].id;
      expect(build).toThrow(/Duplicate optional pack/);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
