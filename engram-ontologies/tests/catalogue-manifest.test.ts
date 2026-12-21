import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifyCatalogueDependencies,
  validateAgainstSchema,
  type JsonSchemaObject,
} from "../src/schema-validator.js";
import type { OntologyCatalogueV1, ProvenanceRecordV1 } from "../src/catalogue-types.js";

const repoRoot = resolve(import.meta.dirname, "../..");
const pkgRoot = join(repoRoot, "engram-ontologies");
const readJson = <T>(relPath: string): T =>
  JSON.parse(readFileSync(join(pkgRoot, relPath), "utf8")) as T;
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

function collectExternalRefs(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const item of node) collectExternalRefs(item, out);
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string" && !value.startsWith("#/$defs/")) {
        out.push(value);
      } else {
        collectExternalRefs(value, out);
      }
    }
  }
  return out;
}

describe("ontology catalogue manifest schema and fixtures (K2b)", () => {
  const catalogueSchema = readJson<JsonSchemaObject>("schemas/ontology-catalogue.v1.schema.json");
  const viewSchema = readJson<JsonSchemaObject>("schemas/ontology-view.v1.schema.json");
  const catalogueExample = readJson<OntologyCatalogueV1>("tests/fixtures/catalogue.v1.example.json");
  const provenanceExample = readJson<ProvenanceRecordV1>("tests/fixtures/provenance.v1.example.json");

  it("declares self-contained Draft 2020-12 schemas with zero external $refs", () => {
    expect(catalogueSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(viewSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(collectExternalRefs(catalogueSchema)).toEqual([]);
    expect(collectExternalRefs(viewSchema)).toEqual([]);
  });

  it("validates both example fixtures (catalogue and placeholder provenance) against the schema", () => {
    expect(validateAgainstSchema(catalogueSchema, catalogueExample)).toEqual({ ok: true });
    const provenanceSchema = {
      $defs: catalogueSchema.$defs,
      ...(catalogueSchema.$defs as Record<string, JsonSchemaObject>).provenanceRecord,
    } as JsonSchemaObject;
    expect(validateAgainstSchema(provenanceSchema, provenanceExample)).toEqual({ ok: true });
    expect(provenanceExample.attester).toBe("<attester>");
    expect(provenanceExample.attestedAt).toBe("<yyyy-mm-dd>");
    expect(provenanceExample.codeAudit?.auditor).toBe("<auditor>");
    expect(provenanceExample.codeAudit?.auditedAt).toBe("<yyyy-mm-dd>");
  });

  it("rejects unknown fields, retired as lifecycle, invalid hex digests, and lifecycle companion violations", () => {
    const withExtra = structuredClone(catalogueExample) as unknown as Record<string, unknown>;
    withExtra.unexpected = true;
    expect(validateAgainstSchema(catalogueSchema, withExtra).ok).toBe(false);

    const badLifecycle = structuredClone(catalogueExample) as unknown as {
      ontologies: Array<{ editions: Array<Record<string, unknown>> }>;
    };
    badLifecycle.ontologies[0]!.editions[0]!.lifecycle = "retired";
    expect(validateAgainstSchema(catalogueSchema, badLifecycle).ok).toBe(false);

    const deprecatedNoReason = structuredClone(catalogueExample) as unknown as {
      ontologies: Array<{ editions: Array<Record<string, unknown>> }>;
    };
    deprecatedNoReason.ontologies[0]!.editions[0]!.lifecycle = "deprecated";
    expect(validateAgainstSchema(catalogueSchema, deprecatedNoReason).ok).toBe(false);

    const deprecatedValid = structuredClone(deprecatedNoReason);
    deprecatedValid.ontologies[0]!.editions[0]!.deprecatedReason = "Replaced by 0.2.0";
    deprecatedValid.ontologies[0]!.editions[0]!.deprecatedAt = "2026-12-21";
    expect(validateAgainstSchema(catalogueSchema, deprecatedValid)).toEqual({ ok: true });

    const supersededValid = structuredClone(catalogueExample) as unknown as {
      ontologies: Array<{ editions: Array<Record<string, unknown>> }>;
    };
    supersededValid.ontologies[0]!.editions[0]!.lifecycle = "superseded";
    supersededValid.ontologies[0]!.editions[0]!.supersededBy = {
      id: "sentropic.engram.manufactured",
      ontologyVersion: "0.2.0",
    };
    expect(validateAgainstSchema(catalogueSchema, supersededValid)).toEqual({ ok: true });

    const draftWithReason = structuredClone(catalogueExample) as unknown as {
      ontologies: Array<{ editions: Array<Record<string, unknown>> }>;
    };
    draftWithReason.ontologies[0]!.editions[0]!.deprecatedReason = "Forbidden on draft";
    expect(validateAgainstSchema(catalogueSchema, draftWithReason).ok).toBe(false);

    const badDigest = structuredClone(catalogueExample) as unknown as {
      ontologies: Array<{ editions: Array<Record<string, unknown>> }>;
    };
    badDigest.ontologies[0]!.editions[0]!.contentDigest = "sha256:" + "a".repeat(64);
    expect(validateAgainstSchema(catalogueSchema, badDigest).ok).toBe(false);
  });

  it("accepts rawProfileVersion legacy alias mapping and reports external partner dependencies without failing lookup", () => {
    const withLegacyAndExt = structuredClone(catalogueExample);
    const edition = withLegacyAndExt.ontologies[0]!.editions[0]!;
    (edition as { rawProfileVersion?: string }).rawProfileVersion = "1";
    (edition as { ontologyVersion: string }).ontologyVersion = "1.0.0";
    (edition as { dependencies: unknown[] }).dependencies = [
      {
        relation: "bridges",
        targetId: "ext.partner-alpha.core",
        targetVersion: "2.0.0",
        targetContentDigest: "a".repeat(64),
      },
    ];
    expect(validateAgainstSchema(catalogueSchema, withLegacyAndExt)).toEqual({ ok: true });
    expect(classifyCatalogueDependencies(withLegacyAndExt)).toEqual({
      ok: true,
      internal: [],
      external: [
        {
          sourceId: "sentropic.engram.manufactured",
          ontologyVersion: "1.0.0",
          targetId: "ext.partner-alpha.core",
          targetVersion: "2.0.0",
          relation: "bridges",
        },
      ],
    });

    const missingInternal = structuredClone(catalogueExample);
    (missingInternal.ontologies[0]!.editions[0]!.dependencies as unknown[]).push({
      relation: "derives-from",
      targetId: "sentropic.engram.missing-parent",
      targetVersion: "0.1.0",
      targetContentDigest: "b".repeat(64),
    });
    const res = classifyCatalogueDependencies(missingInternal);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.join("\n")).toContain("sentropic.engram.missing-parent");
  });

  it("exports raw-JSON ./registry/catalogue pointing to a schema-valid registry/catalogue.v1.json", () => {
    const pkg = readJson<{ exports?: Record<string, unknown>; files?: string[] }>("package.json");
    expect(pkg.exports?.["./registry/catalogue"]).toBe("./registry/catalogue.v1.json");
    expect(pkg.files).toContain("registry/catalogue.v1.json");

    const catPath = join(pkgRoot, "registry/catalogue.v1.json");
    expect(existsSync(catPath)).toBe(true);
    const catalogue = readJson<OntologyCatalogueV1>("registry/catalogue.v1.json");
    expect(validateAgainstSchema(catalogueSchema, catalogue)).toEqual({ ok: true });
    expect(catalogue.registryManifestSha256).toBe(sha256(readFileSync(join(pkgRoot, "registry/entries.v1.json"))));
  });
});
