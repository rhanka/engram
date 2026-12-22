import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parse as parseYaml } from "yaml";
import { afterAll, describe, expect, it } from "vitest";
import type { JsonSchemaObject } from "../src/schema-validator.js";
import type { ProvenanceRecordV1 } from "../src/provenance-types.js";
import {
  ALLOWED_FORMAT_REF_HASHES,
  MAX_DEFAULT_SECTOR_PROSE_CHARS,
  RESTRICTED_MARKER_HASHES,
  type GateFile,
  type LicenceFinding,
} from "../src/licence/heuristics-content.js";
import { MAX_DEFAULT_SECTOR_ENUM, REFSTD_META_CONCEPTS } from "../src/licence/heuristics-structure.js";
import { runLicenceGate, validateProvenanceRecord } from "../src/licence/provenance-check.js";

const repoRoot = resolve(import.meta.dirname, "../..");
const pkgRoot = join(repoRoot, "engram-ontologies");
const tmpBase = join(repoRoot, ".tmp/tmpdir");
const gateCli = join(repoRoot, "scripts/check-ontology-licence-gate.mjs");
const gateRulesPath = join(repoRoot, "scripts/licence-gate-rules.mjs");
const createdDirs: string[] = [];

const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");
const catalogueSchema = JSON.parse(
  readFileSync(join(pkgRoot, "schemas/ontology-catalogue.v1.schema.json"), "utf8"),
) as JsonSchemaObject;
const provenanceFixture = JSON.parse(
  readFileSync(join(pkgRoot, "tests/fixtures/provenance.v1.example.json"), "utf8"),
) as ProvenanceRecordV1;

function makeTmpDir(prefix: string): string {
  mkdirSync(tmpBase, { recursive: true });
  const dir = mkdtempSync(join(tmpBase, prefix));
  createdDirs.push(dir);
  return dir;
}

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function countLines(filePath: string): number {
  const raw = readFileSync(filePath, "utf8");
  const normalized = raw.endsWith("\n") ? raw.slice(0, -1) : raw;
  return normalized.length === 0 ? 0 : normalized.split("\n").length;
}

function makeFile(path: string, content: string, parsed?: unknown): GateFile {
  return { path, bytes: Buffer.from(content, "utf8"), ...(parsed !== undefined ? { parsed } : {}) };
}

function writeTree(root: string, files: readonly GateFile[]): void {
  for (const file of files) {
    const full = join(root, file.path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, file.bytes);
  }
}

function makeProvenance(overrides: Partial<ProvenanceRecordV1> = {}): ProvenanceRecordV1 {
  const base = {
    ...structuredClone(provenanceFixture),
    ontologyId: "sentropic.engram.insurance-demo",
    ontologyVersion: "0.1.0",
    rawProfileVersion: "0.1.0",
  } as Record<string, unknown>;
  delete base.codeAudit;
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete base[k];
    else base[k] = v;
  }
  return base as unknown as ProvenanceRecordV1;
}

function makeCatalogue(entries: ReadonlyArray<{
  slug: string;
  id: string;
  version: string;
  rawVersion?: string;
  profileDir: string;
  profileFiles: ReadonlyArray<GateFile>;
  provPath: string;
  provBytes: Uint8Array;
  lifecycle?: "draft" | "published";
}>): string {
  const doc = {
    format: "sentropic.ontology-catalogue/v1",
    catalogueVersion: "0.1.0",
    packageName: "@sentropic/engram-ontologies",
    licence: "MIT",
    corePeerRange: ">=0.37.0 <0.39.0",
    registryManifestPath: "registry/entries.v1.json",
    registryManifestSha256: "a".repeat(64),
    ontologies: entries.map((e) => ({
      id: e.id,
      pinId: e.slug,
      title: `Test ${e.slug}`,
      description: "Clean-room test ontology fixture.",
      latestVersion: e.version,
      editions: [{
        id: e.id,
        legacyIds: [e.slug],
        canonicalRef: `engram:${e.slug}@${e.rawVersion ?? e.version}`,
        title: `Test ${e.slug}`,
        description: "Clean-room test ontology fixture.",
        ontologyVersion: e.version,
        ...(e.rawVersion && e.rawVersion !== e.version ? { rawProfileVersion: e.rawVersion } : {}),
        profileDir: e.profileDir,
        lifecycle: e.lifecycle ?? "draft",
        licence: "MIT",
        contentDigest: "b".repeat(64),
        manifestSha256: "c".repeat(64),
        files: e.profileFiles.map((f) => ({ path: f.path, role: "profile-data", sha256: sha256(f.bytes) })),
        dependencies: [],
        registryEntry: { kind: "ontology", id: e.id, entryVersion: "0.1.0" },
        provenanceRef: { path: e.provPath, sha256: sha256(e.provBytes) },
        viewRef: { path: `registry/views/${e.slug}/${e.version}.view.v1.json`, sha256: "d".repeat(64) },
        counts: { nodeTypes: 1, relationTypes: 0, expandedRelationPairs: 0, enums: 0, partitions: 0 },
      }],
      retiredVersions: [],
    })),
  };
  return JSON.stringify(doc, null, 2);
}

function buildScenario(opts: {
  slug?: string;
  version?: string;
  rawVersion?: string;
  profileObj?: Record<string, unknown>;
  profileText?: string;
  profileRel?: string;
  semanticsObj?: Record<string, unknown>;
  prov?: ProvenanceRecordV1 | null;
  extraFiles?: readonly GateFile[];
  omitProfileFromCatalogue?: boolean;
  lifecycle?: "draft" | "published";
}): GateFile[] {
  const slug = opts.slug ?? "insurance-demo";
  const version = opts.version ?? "0.1.0";
  const rawVersion = opts.rawVersion ?? version;
  const dirVer = slug === "reference-standard" ? "v1" : version;
  const profileDir = `profiles/${slug}/${dirVer}`;
  const profileRel = opts.profileRel ?? `${profileDir}/profile.yaml`;
  const profileObj = opts.profileObj ?? { id: slug, version: rawVersion, node_types: { Item: {} }, relation_types: {} };
  const profileText = opts.profileText ?? JSON.stringify(profileObj, null, 2);
  const profileFile = makeFile(profileRel, profileText, opts.profileText ? undefined : profileObj);
  const profileFiles: GateFile[] = [profileFile];
  if (opts.semanticsObj) {
    profileFiles.push(makeFile(`${profileDir}/semantics.json`, JSON.stringify(opts.semanticsObj, null, 2), opts.semanticsObj));
  }
  const provPath = `registry/provenance/${slug}/${version}.provenance.v1.json`;
  const provBytes = Buffer.from(JSON.stringify(opts.prov ?? {}, null, 2), "utf8");
  const files: GateFile[] = [...(opts.omitProfileFromCatalogue ? [] : profileFiles), ...(opts.extraFiles ?? [])];
  if (opts.prov !== null) {
    files.push(makeFile(provPath, provBytes.toString("utf8"), opts.prov));
  }
  const catText = makeCatalogue([{
    slug,
    id: `sentropic.engram.${slug}`,
    version,
    rawVersion,
    profileDir,
    profileFiles: opts.omitProfileFromCatalogue ? [] : profileFiles,
    provPath,
    provBytes,
    lifecycle: opts.lifecycle,
  }]);
  files.push(makeFile("registry/catalogue.v1.json", catText, JSON.parse(catText)));
  if (opts.omitProfileFromCatalogue) files.push(...profileFiles);
  return files;
}

function makeRefstdProfile(nodeNames: readonly string[] = REFSTD_META_CONCEPTS): Record<string, unknown> {
  return {
    id: "reference-standard",
    version: 1,
    default_language: "en",
    node_types: Object.fromEntries(nodeNames.map((name) => [name, { registry: name.toLowerCase() }])),
    relation_types: {},
    registries: Object.fromEntries(nodeNames.map((name) => [name.toLowerCase(), { source: name.toLowerCase(), node_type: name }])),
  };
}

function codesOf(findings: readonly LicenceFinding[]): string[] {
  return [...new Set(findings.map((f) => f.code))].sort();
}

function findingKeys(findings: readonly LicenceFinding[]): Array<{ code: string; heuristic: string; path: string }> {
  return findings
    .map(({ code, heuristic, path }) => ({ code, heuristic, path }))
    .sort((a, b) => a.heuristic.localeCompare(b.heuristic) || a.code.localeCompare(b.code) || a.path.localeCompare(b.path));
}

function extractArrayOrSetLiteral(source: string, name: string): string {
  const re = new RegExp(`const\\s+${name}(?:\\s*:[^=]+)?\\s*=\\s*(?:Object\\.freeze\\(|new\\s+Set\\()?\\s*(\\[[\\s\\S]*?\\])\\s*\\)?\\s*;`);
  const match = source.match(re);
  if (!match?.[1]) throw new Error(`Constant array/set "${name}" not found`);
  return match[1].replace(/\s+/g, " ").replace(/,\s*\]$/, "]").replace(/^\[\s*/, "[").replace(/\s*\]$/, "]");
}

function extractRegexLiteral(source: string, name: string): string {
  const re = new RegExp(`const\\s+${name}(?:\\s*:[^=]+)?\\s*=\\s*(/(?:\\\\.|[^/\\\\])+/[a-z]*)\\s*;`);
  const match = source.match(re);
  if (!match?.[1]) throw new Error(`Constant regex "${name}" not found`);
  return match[1];
}

function runCli(args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync(process.execPath, [gateCli, ...args], { cwd: repoRoot, encoding: "utf8" });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

afterAll(() => {
  for (const dir of createdDirs) rmSync(dir, { recursive: true, force: true });
});

describe("G-LIC-7 calibration on merge-base profiles (K2c)", () => {
  // Rule (DESIGN-NOTE-catalogue-r2.md §4): each default threshold must sit strictly above
  // the measured non-sector maximum; otherwise raise it to Math.ceil(max * 1.2).
  // Measured on merge-base abd24b1c4 across all 24 files in profiles/:
  //   - largest enum: 10 (profiles/manufactured/0.1.0/profile.yaml :: data_model.enums.joinMode)
  //   - longest description/summary: 152 (profiles/repo-knowledge/1/profile.json :: description)
  // Both defaults (24 > 10, 240 > 152) stay above the measured maxima, so no bump is required.
  const CALIBRATED_MAX_ENUM = 10;
  const CALIBRATED_MAX_PROSE = 152;
  const computeThreshold = (initialDefault: number, measuredMax: number): number =>
    initialDefault > measuredMax ? initialDefault : Math.ceil(measuredMax * 1.2);

  it("re-measures all profiles/ files and confirms defaults sit strictly above measured maxima", () => {
    let maxEnum = 0;
    let maxEnumAt = "";
    let maxProse = 0;
    let maxProseAt = "";
    const visit = (node: unknown, file: string, kp: string): void => {
      if (Array.isArray(node)) {
        node.forEach((v, i) => visit(v, file, `${kp}[${i}]`));
      } else if (node !== null && typeof node === "object") {
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          const next = kp ? `${kp}.${k}` : k;
          if ((k === "description" || k === "summary") && typeof v === "string") {
            const len = Array.from(v).length;
            if (len > maxProse) { maxProse = len; maxProseAt = `${file} :: ${next}`; }
          }
          if (k === "enums" && v !== null && typeof v === "object" && !Array.isArray(v)) {
            for (const [enumId, def] of Object.entries(v as Record<string, unknown>)) {
              const arr = Array.isArray(def) ? def : (def as { values?: unknown })?.values;
              if (Array.isArray(arr) && arr.length > maxEnum) { maxEnum = arr.length; maxEnumAt = `${file} :: ${enumId}`; }
            }
          }
          if ((k === "enum" || k === "statuses") && Array.isArray(v) && v.length > maxEnum) {
            maxEnum = v.length; maxEnumAt = `${file} :: ${next}`;
          }
          visit(v, file, next);
        }
      }
    };

    const profileFiles = walkFiles(join(repoRoot, "profiles")).filter(
      (f) => f.endsWith(".yaml") || f.endsWith(".yml") || f.endsWith(".json") || f.endsWith(".jsonld"),
    );
    for (const full of profileFiles) {
      const rel = full.slice(repoRoot.length + 1).replace(/\\/g, "/");
      const text = readFileSync(full, "utf8");
      visit(full.endsWith(".yaml") || full.endsWith(".yml") ? parseYaml(text) : JSON.parse(text), rel, "");
    }

    expect(maxEnum).toBe(CALIBRATED_MAX_ENUM);
    expect(maxEnumAt).toBe("profiles/manufactured/0.1.0/profile.yaml :: joinMode");
    expect(maxProse).toBe(CALIBRATED_MAX_PROSE);
    expect(maxProseAt).toBe("profiles/repo-knowledge/1/profile.json :: description");
    expect(MAX_DEFAULT_SECTOR_ENUM).toBe(computeThreshold(24, maxEnum));
    expect(MAX_DEFAULT_SECTOR_PROSE_CHARS).toBe(computeThreshold(240, maxProse));
    expect(computeThreshold(24, 24)).toBe(29);
    expect(computeThreshold(240, 250)).toBe(300);
  });
});

describe("G-LIC-7 schema and K2b provenance fixture checks", () => {
  it("stores H1 markers and format-only allowlist exclusively as 64-hex SHA-256 digests", () => {
    const hex64 = /^[0-9a-f]{64}$/;
    const emptySha = sha256("");
    expect(RESTRICTED_MARKER_HASHES.size).toBe(10);
    for (const digest of RESTRICTED_MARKER_HASHES) {
      expect(digest).toMatch(hex64);
      expect(digest).not.toBe(emptySha);
    }
    expect(ALLOWED_FORMAT_REF_HASHES.size).toBe(3);
    for (const digest of ALLOWED_FORMAT_REF_HASHES) {
      expect(digest).toMatch(hex64);
      expect(digest).not.toBe(emptySha);
    }
  });

  it("accepts K2b provenance.v1.example.json in placeholder mode and blocks it when signed attestation is required", () => {
    expect(validateProvenanceRecord(provenanceFixture, catalogueSchema, {
      isSector: true,
      requireCodeAudit: true,
      minModuleCount: 91,
      requireSignedAttestation: false,
    })).toEqual([]);

    const signedFindings = validateProvenanceRecord(provenanceFixture, catalogueSchema, {
      isSector: true,
      requireCodeAudit: true,
      minModuleCount: 91,
      requireSignedAttestation: true,
    });
    expect(codesOf(signedFindings)).toEqual(["LIC_PROVENANCE_MISSING"]);
  });

  it("rejects framework sourceBasis or false cleanRoomAttestation on sector ontologies", () => {
    const badBasis = makeProvenance({ sourceBasis: "public-architecture-framework/engram-clean-room-modeling" });
    expect(codesOf(validateProvenanceRecord(badBasis, catalogueSchema, { isSector: true }))).toEqual(["LIC_PROVENANCE_MISSING"]);

    const badCleanRoom = makeProvenance({
      cleanRoomAttestation: {
        noVerbatimStandardDefinitions: true,
        noLicensedCodeLists: false,
        noLicensedMessageSchemas: true,
        emptyMetamodelOrCleanRoomDomain: true,
      },
    });
    expect(codesOf(validateProvenanceRecord(badCleanRoom, catalogueSchema, { isSector: true }))).toEqual(["LIC_PROVENANCE_MISSING"]);
  });
});

describe("G-LIC-7 six negative canaries (H1-H6)", () => {
  const syntheticMarker = "canary-restricted.invalid/spec";
  const syntheticPhrase = "synthetic restricted notice";
  const extraHashes = new Set([sha256(syntheticMarker), sha256(syntheticPhrase)]);

  it("H1 canary: fails with LIC_RESTRICTED_MARKER on restricted URI or multi-word phrase", () => {
    const files = buildScenario({
      extraFiles: [
        makeFile("src/insurance-demo/schema.ts", `export const ns = "https://${syntheticMarker}/v1";\n`),
        makeFile("registry/notes.txt", `Notice: ${syntheticPhrase}.\n`),
      ],
      prov: makeProvenance({
        codeAudit: {
          auditedPaths: ["src/insurance-demo"],
          moduleCount: 1,
          auditor: "<auditor>",
          auditedAt: "<yyyy-mm-dd>",
          finding: "synthetic-test-audit",
        },
      }),
    });
    const res = runLicenceGate({ files, catalogueSchema, options: { extraMarkerHashes: extraHashes } });
    expect(res.ok).toBe(false);
    expect(codesOf(res.findings)).toEqual(["LIC_RESTRICTED_MARKER"]);
    expect(res.findings).toHaveLength(2);
  });

  it("H2 canary: fails with LIC_REFSTD_NON_EMPTY on seeded rows, extra concept, or missing codeAudit", () => {
    const seeded = buildScenario({
      slug: "reference-standard",
      version: "1.0.0",
      rawVersion: "1",
      profileObj: { ...makeRefstdProfile(), instances: { Standard: [{ id: "std-1" }] } },
      prov: makeProvenance({
        ontologyId: "sentropic.engram.reference-standard",
        ontologyVersion: "1.0.0",
        rawProfileVersion: "1",
        codeAudit: provenanceFixture.codeAudit,
      }),
    });
    expect(codesOf(runLicenceGate({ files: seeded, catalogueSchema }).findings)).toEqual(["LIC_REFSTD_NON_EMPTY"]);

    const extraConcept = buildScenario({
      slug: "reference-standard",
      version: "1.0.0",
      rawVersion: "1",
      profileObj: makeRefstdProfile([...REFSTD_META_CONCEPTS, "ExtraConcept"]),
      prov: makeProvenance({
        ontologyId: "sentropic.engram.reference-standard",
        ontologyVersion: "1.0.0",
        rawProfileVersion: "1",
        codeAudit: provenanceFixture.codeAudit,
      }),
    });
    expect(codesOf(runLicenceGate({ files: extraConcept, catalogueSchema }).findings)).toEqual(["LIC_REFSTD_NON_EMPTY"]);

    const missingAudit = buildScenario({
      slug: "reference-standard",
      version: "1.0.0",
      rawVersion: "1",
      profileObj: makeRefstdProfile(),
      prov: makeProvenance({
        ontologyId: "sentropic.engram.reference-standard",
        ontologyVersion: "1.0.0",
        rawProfileVersion: "1",
        codeAudit: undefined,
      }),
    });
    expect(codesOf(runLicenceGate({ files: missingAudit, catalogueSchema }).findings)).toContain("LIC_REFSTD_NON_EMPTY");
  });

  it("H3 canary: fails with LIC_CODELIST_SUSPECT on unexempted 35-item ZQT001..ZQT035 sector enum", () => {
    const values = Array.from({ length: 35 }, (_, i) => `ZQT${String(i + 1).padStart(3, "0")}`);
    const files = buildScenario({
      profileObj: {
        id: "insurance-demo",
        version: "0.1.0",
        data_model: { enums: { syntheticBucket: { values } } },
        node_types: { Policy: {} },
        relation_types: {},
      },
      prov: makeProvenance(),
    });
    const res = runLicenceGate({ files, catalogueSchema });
    expect(res.ok).toBe(false);
    expect(codesOf(res.findings)).toEqual(["LIC_CODELIST_SUSPECT"]);
    expect(res.findings[0]?.message).toContain("count=35/24, codeLike=true");
  });

  it("H4 canary: fails with LIC_PROSE_LENGTH_OR_CITATION on unexempted 420-char Annex 9.8.7 prose", () => {
    const longProse = `Annex 9.8.7 outlines a synthetic structural note. ${"Placeholder text for length checks. ".repeat(12)}`.slice(0, 420);
    expect(Array.from(longProse).length).toBe(420);
    const files = buildScenario({
      semanticsObj: { description: longProse },
      prov: makeProvenance(),
    });
    const res = runLicenceGate({ files, catalogueSchema });
    expect(res.ok).toBe(false);
    expect(codesOf(res.findings)).toEqual(["LIC_PROSE_LENGTH_OR_CITATION"]);
    expect(res.findings[0]?.message).toContain("len=420/240, clause=true");
  });

  it("H5 canary: fails with LIC_WIRE_SCHEMA_FORBIDDEN on .xsd file or xsdType key in any profile", () => {
    const files = buildScenario({
      slug: "manufactured",
      profileObj: {
        id: "manufactured",
        version: "0.1.0",
        node_types: { Item: { attributes: [{ name: "code", xsdType: "string" }] } },
        relation_types: {},
      },
      extraFiles: [makeFile("profiles/manufactured/0.1.0/message.xsd", "<schema/>")],
      prov: makeProvenance({ ontologyId: "sentropic.engram.manufactured" }),
    });
    const res = runLicenceGate({ files, catalogueSchema });
    expect(res.ok).toBe(false);
    expect(codesOf(res.findings)).toContain("LIC_WIRE_SCHEMA_FORBIDDEN");
    expect(res.findings.filter((f) => f.code === "LIC_WIRE_SCHEMA_FORBIDDEN")).toHaveLength(2);
  });

  it("H6 canary: fails with LIC_PROVENANCE_MISSING on missing file, empty attester, or unindexed profile file", () => {
    const missingProv = buildScenario({ prov: null });
    expect(codesOf(runLicenceGate({ files: missingProv, catalogueSchema }).findings)).toEqual(["LIC_PROVENANCE_MISSING"]);

    const emptyAttester = buildScenario({ prov: makeProvenance({ attester: "   " }) });
    expect(codesOf(runLicenceGate({ files: emptyAttester, catalogueSchema }).findings)).toEqual(["LIC_PROVENANCE_MISSING"]);

    const unindexed = buildScenario({ omitProfileFromCatalogue: true, prov: makeProvenance() });
    expect(codesOf(runLicenceGate({ files: unindexed, catalogueSchema }).findings)).toEqual(["LIC_PROVENANCE_MISSING"]);
  });
});

describe("G-LIC-7 positive fixtures, heuristicExceptions guard, and dist notice exemption", () => {
  it("ignores heuristicExceptions entries whose reason is blank", () => {
    const values = Array.from({ length: 30 }, (_, i) => `clean_item_${i + 1}`);
    const files = buildScenario({
      profileObj: {
        id: "insurance-demo",
        version: "0.1.0",
        data_model: { enums: { cleanVocab: { values } } },
        node_types: { Policy: {} },
        relation_types: {},
      },
      prov: makeProvenance({
        heuristicExceptions: [{
          heuristic: "LIC_CODELIST_SUSPECT:cleanVocab",
          ontologyId: "sentropic.engram.insurance-demo",
          reason: "   ",
          approvedBy: "<attester>",
        }],
      }),
    });
    expect(codesOf(runLicenceGate({ files, catalogueSchema }).findings)).toEqual(["LIC_CODELIST_SUSPECT"]);
  });

  it("passes positive fixtures p1 (exempted 30-value sector enum + non-sector PascalCase), p2 (exempted 300-char prose), p3 (format-only prose)", () => {
    const vocab30 = Array.from({ length: 30 }, (_, i) => `structural_kind_${i + 1}`);
    const prose300 = "Clean-room structural description verified by the owner for domain clarity. ".repeat(4).slice(0, 300);
    expect(Array.from(prose300).length).toBe(300);

    const sectorFiles = buildScenario({
      profileObj: {
        id: "insurance-demo",
        version: "0.1.0",
        data_model: { enums: { cleanVocab: { values: vocab30 } } },
        node_types: {
          Policy: {
            description: "UTC calendar timestamp string and three-letter currency code format.",
          },
        },
        relation_types: {},
      },
      semanticsObj: { summary: prose300 },
      prov: makeProvenance({
        heuristicExceptions: [
          {
            heuristic: "LIC_CODELIST_SUSPECT:cleanVocab",
            ontologyId: "sentropic.engram.insurance-demo",
            reason: "Clean-room structural vocabulary reviewed prior to publication.",
            approvedBy: "<attester>",
          },
          {
            heuristic: "LIC_PROSE_LENGTH_OR_CITATION:summary",
            ontologyId: "sentropic.engram.insurance-demo",
            reason: "Audited clean-room summary exceeding initial default threshold.",
            approvedBy: "<attester>",
          },
        ],
      }),
    });
    expect(runLicenceGate({ files: sectorFiles, catalogueSchema })).toEqual({ ok: true, findings: [] });

    // Non-sector PascalCase enum passes without any heuristicException.
    const nonSectorFiles = buildScenario({
      slug: "togaf",
      profileObj: {
        id: "togaf",
        version: "0.1.0",
        data_model: {
          enums: {
            blockKind: {
              values: Array.from({ length: 28 }, (_, i) => `BlockKind${i + 1}`),
            },
          },
        },
        node_types: { Block: {} },
        relation_types: {},
      },
      prov: makeProvenance({
        ontologyId: "sentropic.engram.togaf",
        sourceBasis: "public-architecture-framework/engram-clean-room-modeling",
      }),
    });
    expect(runLicenceGate({ files: nonSectorFiles, catalogueSchema })).toEqual({ ok: true, findings: [] });

    // Synthetic format-only allowlist entry passes H4 cleanly.
    const fmtFiles = buildScenario({
      profileObj: {
        id: "insurance-demo",
        version: "0.1.0",
        node_types: { Event: { description: "Uses FMT 9001 timestamp encoding and FMT 9002 currency code." } },
        relation_types: {},
      },
      prov: makeProvenance(),
    });
    const extraFmt = new Set([sha256("fmt 9001"), sha256("fmt 9002")]);
    expect(runLicenceGate({ files: fmtFiles, catalogueSchema, options: { extraAllowedFormatRefHashes: extraFmt } })).toEqual({
      ok: true,
      findings: [],
    });
  });

  it("exempts allowlisted third-party MIT notices in dist/ outside sector dirs, never inside sector dirs", () => {
    const marker = "notice-canary.invalid/spec";
    const extra = new Set([sha256(marker)]);
    const okFiles = buildScenario({
      extraFiles: [
        makeFile("dist/THIRD_PARTY_NOTICES.txt", `MIT dependency notice referencing https://${marker}/v1\n`),
        makeFile("dist/vendor/example-mit/LICENSE", `Upstream reference https://${marker}/v1\n`),
      ],
      prov: makeProvenance(),
    });
    expect(runLicenceGate({ files: okFiles, catalogueSchema, options: { extraMarkerHashes: extra } })).toEqual({
      ok: true,
      findings: [],
    });

    const badSector = buildScenario({
      extraFiles: [makeFile("dist/refstd/LICENSE", `https://${marker}/v1\n`)],
      prov: makeProvenance({ codeAudit: provenanceFixture.codeAudit }),
    });
    expect(codesOf(runLicenceGate({ files: badSector, catalogueSchema, options: { extraMarkerHashes: extra } }).findings)).toEqual([
      "LIC_REFSTD_NON_EMPTY",
      "LIC_RESTRICTED_MARKER",
    ]);

    const badBundle = buildScenario({
      extraFiles: [makeFile("dist/insurance-demo/index.js", `const u = "https://${marker}/v1";\n`)],
      prov: makeProvenance(),
    });
    expect(codesOf(runLicenceGate({ files: badBundle, catalogueSchema, options: { extraMarkerHashes: extra } }).findings)).toEqual([
      "LIC_RESTRICTED_MARKER",
    ]);
  });
});

describe("G-LIC-7 CLI parity, tarball scan, and line budget", () => {
  it("runs CLI cleanly on a packed scaffold tarball and matches full TS findings across H1-H6", () => {
    const packDir = makeTmpDir("k2c-pack-");
    const packed = JSON.parse(execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--pack-destination", packDir, "--json"], {
      cwd: pkgRoot,
      encoding: "utf8",
    })) as Array<{ filename: string }>;
    const tgzPath = join(packDir, packed[0]!.filename);
    const clean = runCli(["--tarball", tgzPath, "--json"]);
    expect(clean.status).toBe(0);
    expect(JSON.parse(clean.stdout)).toMatchObject({ ok: true, findings: [] });

    const staged = makeTmpDir("k2c-cli-");
    const extraPath = join(staged, "extra-hashes.json");
    const marker = "cli-canary.invalid/spec";
    writeFileSync(extraPath, JSON.stringify([sha256(marker)]));
    const extraMarkerHashes = new Set([sha256(marker)]);

    const sectorScenario = buildScenario({
      profileObj: {
        id: "insurance-demo",
        version: "0.1.0",
        data_model: { enums: { parityBucket: { values: Array.from({ length: 26 }, (_, i) => `PQT${String(i + 1).padStart(3, "0")}`) } } },
        node_types: { Policy: { attributes: [{ name: "wireField", xsdType: "string" }] } },
        relation_types: {},
      },
      semanticsObj: {
        description: `Section 7.3.2 outlines a synthetic parity record. ${"Placeholder parity text. ".repeat(12)}`.slice(0, 300),
      },
      extraFiles: [
        makeFile("registry/bad.txt", `https://${marker}/v1\n`),
        makeFile("profiles/insurance-demo/0.1.0/bad.xsd", "<schema/>"),
      ],
      prov: makeProvenance(),
    });
    const refstdScenario = buildScenario({
      slug: "reference-standard",
      version: "1.0.0",
      rawVersion: "1",
      profileObj: {
        ...makeRefstdProfile([...REFSTD_META_CONCEPTS, "ExtraConcept"]),
        instances: { Standard: [{ id: "std-1" }] },
      },
      extraFiles: [makeFile("dist/refstd/seed.js", "export const rows = [{ id: 1 }];\n")],
      prov: null,
    });

    const cases = [
      { name: "sector-H1-H3-H4-H5-H6", files: sectorScenario, expectedHeuristics: ["H1", "H3", "H4", "H5", "H6"] },
      { name: "refstd-H2-H6", files: refstdScenario, expectedHeuristics: ["H2", "H6"] },
    ];
    const allHeuristics = new Set<string>();
    const allCodes = new Set<string>();
    for (const c of cases) {
      const scanDir = join(staged, c.name);
      writeTree(scanDir, c.files);
      const cli = runCli(["--root", scanDir, "--extra-marker-hashes", extraPath, "--json"]);
      expect(cli.status).not.toBe(0);
      const cliParsed = JSON.parse(cli.stdout) as { ok: boolean; findings: LicenceFinding[] };
      const tsEngine = runLicenceGate({ files: c.files, catalogueSchema, options: { extraMarkerHashes } });
      expect(cliParsed.ok).toBe(false);
      expect(tsEngine.ok).toBe(false);
      expect(findingKeys(cliParsed.findings)).toEqual(findingKeys(tsEngine.findings));
      for (const h of c.expectedHeuristics) expect(cliParsed.findings.some((f) => f.heuristic === h)).toBe(true);
      for (const f of cliParsed.findings) { allHeuristics.add(f.heuristic); allCodes.add(f.code); }
    }
    expect([...allHeuristics].sort()).toEqual(["H1", "H2", "H3", "H4", "H5", "H6"]);
    expect([...allCodes].sort()).toEqual([
      "LIC_CODELIST_SUSPECT",
      "LIC_PROSE_LENGTH_OR_CITATION",
      "LIC_PROVENANCE_MISSING",
      "LIC_REFSTD_NON_EMPTY",
      "LIC_RESTRICTED_MARKER",
      "LIC_WIRE_SCHEMA_FORBIDDEN",
    ]);
  });

  it("keeps runtime .mjs rules constants and regexes identical to TS engine sources", async () => {
    const mjsRules = await import(pathToFileURL(gateRulesPath).href) as {
      MAX_DEFAULT_SECTOR_ENUM: number;
      MAX_DEFAULT_SECTOR_PROSE_CHARS: number;
      RESTRICTED_MARKER_HASHES: ReadonlySet<string>;
      ALLOWED_FORMAT_REF_HASHES: ReadonlySet<string>;
      REFSTD_META_CONCEPTS: readonly string[];
    };
    expect(mjsRules.MAX_DEFAULT_SECTOR_ENUM).toBe(MAX_DEFAULT_SECTOR_ENUM);
    expect(mjsRules.MAX_DEFAULT_SECTOR_PROSE_CHARS).toBe(MAX_DEFAULT_SECTOR_PROSE_CHARS);
    expect([...mjsRules.RESTRICTED_MARKER_HASHES].sort()).toEqual([...RESTRICTED_MARKER_HASHES].sort());
    expect([...mjsRules.ALLOWED_FORMAT_REF_HASHES].sort()).toEqual([...ALLOWED_FORMAT_REF_HASHES].sort());
    expect(mjsRules.REFSTD_META_CONCEPTS).toEqual(REFSTD_META_CONCEPTS);

    const tsContent = readFileSync(join(pkgRoot, "src/licence/heuristics-content.ts"), "utf8");
    const tsStructure = readFileSync(join(pkgRoot, "src/licence/heuristics-structure.ts"), "utf8");
    const tsProv = readFileSync(join(pkgRoot, "src/licence/provenance-check.ts"), "utf8");
    const mjsSrc = readFileSync(gateRulesPath, "utf8");
    const mjsCli = readFileSync(gateCli, "utf8");

    expect(extractArrayOrSetLiteral(mjsSrc, "DIST_NOTICE_ALLOWLIST")).toBe(extractArrayOrSetLiteral(tsContent, "DEFAULT_DIST_NOTICE_ALLOWLIST"));
    expect(extractArrayOrSetLiteral(mjsSrc, "FORBIDDEN_WIRE_EXT")).toBe(extractArrayOrSetLiteral(tsStructure, "FORBIDDEN_WIRE_EXTENSIONS"));
    expect(extractArrayOrSetLiteral(mjsSrc, "FORBIDDEN_WIRE_KEYS")).toBe(extractArrayOrSetLiteral(tsStructure, "FORBIDDEN_WIRE_KEYS"));
    expect(extractArrayOrSetLiteral(mjsSrc, "CODE_PATTERNS")).toBe(extractArrayOrSetLiteral(tsStructure, "CODE_PATTERNS"));
    expect(extractArrayOrSetLiteral(mjsSrc, "REFSTD_OBJ_KEYS")).toBe(extractArrayOrSetLiteral(tsStructure, "REFSTD_OBJECT_ROW_KEYS"));
    expect(extractArrayOrSetLiteral(mjsSrc, "REFSTD_ARR_KEYS")).toBe(extractArrayOrSetLiteral(tsStructure, "REFSTD_ARRAY_ROW_KEYS"));
    expect(extractArrayOrSetLiteral(mjsCli, "ALLOWED_BASES")).toBe(extractArrayOrSetLiteral(tsProv, "ALLOWED_SECTOR_SOURCE_BASES"));

    for (const name of ["CLAUSE_RE", "FMT_TOKEN_RE", "HOST_PATH_RE", "WORD_RE", "INSURANCE_SLUG_RE"]) {
      expect(extractRegexLiteral(mjsSrc, name), name).toBe(extractRegexLiteral(tsContent, name));
    }
    expect(extractRegexLiteral(mjsSrc, "REFSTD_DIST_SEED_RE")).toBe(extractRegexLiteral(tsStructure, "REFSTD_DIST_SEED_RE"));
    expect(extractRegexLiteral(mjsCli, "ISO_DATE_RE")).toBe(extractRegexLiteral(tsProv, "ISO_DATE_RE"));
  });

  it("keeps every new K2c production file strictly under 150 lines", () => {
    const prodFiles = [
      join(pkgRoot, "src/licence/heuristics-content.ts"),
      join(pkgRoot, "src/licence/heuristics-structure.ts"),
      join(pkgRoot, "src/licence/provenance-check.ts"),
      join(repoRoot, "scripts/licence-gate-rules.mjs"),
      join(repoRoot, "scripts/check-ontology-licence-gate.mjs"),
      join(repoRoot, "scripts/check-ontologies-package.mjs"),
    ];
    for (const file of prodFiles) {
      expect(existsSync(file), `${file} must exist`).toBe(true);
      expect(countLines(file), `${file} must be < 150 lines`).toBeLessThan(150);
    }
  });
});
