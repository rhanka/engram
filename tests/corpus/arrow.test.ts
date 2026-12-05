import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CorpusAssetError, stageKitTree } from "../../src/corpus/contract-assets.js";
import {
  ARROW_DESCRIPTOR_ASSET,
  ARROW_PROFILE_SHA256,
  CorpusArrowError,
  bindArrowProfile,
  bindTableSchema,
  loadArrowDescriptor,
  loadArrowHost,
  parseArrowDescriptor,
  physicalDataType,
} from "../../src/corpus/arrow.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const VENDORED_DESCRIPTOR = join(REPO, "tests/fixtures/corpus/l04/schemas/engram-corpus-arrow-v1.json");

interface OracleField { name: string; type: string; nullable: boolean; unit: string | null; logicalType?: string }
interface OracleTable { group: string; name: string; primaryKey: string[]; fields: OracleField[] }
interface OracleDescriptor {
  schema: string;
  schemaMajor: number;
  format: { container: string; metadataVersion: string; endianness: string; compression: string; maxBatchRows: number; shardCount: number };
  schemaMetadata: Record<string, string>;
  requiredFeatures: string[];
  tables: OracleTable[];
}

const ORACLE = JSON.parse(readFileSync(VENDORED_DESCRIPTOR, "utf8")) as OracleDescriptor;

const EXPECTED_TABLE_NAMES = [
  "sources",
  "renditions",
  "entities",
  "entity_mappings",
  "mentions",
  "assertions",
  "evidence",
  "assertion_evidence",
  "hyperedges",
  "hyperedge_members",
  "fragments",
  "coverage",
];

const EXPECTED_REQUIRED_FEATURES_JSON =
  '["directed-assertion-occurrences","exact-utf8-rendition-spans","explicit-score-basis","split-and-fragment-lineage","typed-object-union"]';

const RECORDED_ARROW_CLOSURE: Record<string, { version: string; integrity: string; license: string }> = {
  "node_modules/apache-arrow": {
    version: "21.2.0",
    integrity: "sha512-Hxe6Agq26gQOM954qpzYSllJBPJl+e16U5CkfuMUhLrNba+5nKkttIVlflaovN6oaTratqMGAO8H5u/aNhmHWQ==",
    license: "Apache-2.0",
  },
  "node_modules/flatbuffers": {
    version: "25.9.23",
    integrity: "sha512-MI1qs7Lo4Syw0EOzUl0xjs2lsoeqFku44KpngfIduHBYvzm8h2+7K8YMQh1JtVVVrUvhLpNwqVi4DERegUJhPQ==",
    license: "Apache-2.0",
  },
  "node_modules/json-with-bigint": {
    version: "3.5.13",
    integrity: "sha512-kNq8c0VHwiWTX8JjrEWtav+XbzVp4Du/Oiv5gYoz43fU9f42FNi8JXpNnqC+FHfu54VSxsfrJ+1ObKcQ2r5DGQ==",
    license: "MIT",
  },
  "node_modules/tslib": {
    version: "2.8.1",
    integrity: "sha512-oJFu94HQb+KVduSUQL7wnpmqnfmLsOA/nAh6b6EH0wCEoK0/mPeXU6c3wKDV83MkOuHPRHtSXKKU99IBazS/2w==",
    license: "0BSD",
  },
  "node_modules/@types/node": {
    version: "25.8.0",
    integrity: "sha512-TCFSk8IZh+iLX1xtksoBVtdmgL+1IX0fC9BeU4QqFSuNdN/K+HUlhqOzEmSYYpZUVsLYcPqc9KX+60iDuninSQ==",
    license: "MIT",
  },
  "node_modules/undici-types": {
    version: "7.24.6",
    integrity: "sha512-WRNW+sJgj5OBN4/0JpHFqtqzhpbnV0GuB+OozA9gCL7a993SmU+1JBZCzLNxYsbMfIeDL+lTsphD5jN5N+n0zg==",
    license: "MIT",
  },
};

async function withEnvKit<T>(kitDir: string, fn: () => Promise<T> | T): Promise<T> {
  const prev = process.env.ENGRAM_CORPUS_KIT;
  process.env.ENGRAM_CORPUS_KIT = kitDir;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.ENGRAM_CORPUS_KIT;
    else process.env.ENGRAM_CORPUS_KIT = prev;
  }
}

describe("P12 physical schema", () => {
  let sharedKit = "";
  beforeAll(() => {
    sharedKit = mkdtempSync(join(tmpdir(), "corpus-p12-kit-"));
    stageKitTree({ repoRoot: REPO, kitDir: sharedKit });
  });
  afterAll(() => {
    if (sharedKit) rmSync(sharedKit, { recursive: true, force: true });
  });

  it("the descriptor is read from $ENGRAM_CORPUS_KIT/schemas/engram-corpus-arrow-v1.json in a staged kit tree, and its bytes hash to cddedf778f355e820b9f2f7776f9c9803c7b4a3ce4c5c03da33217c15be872a3", async () => {
    await withEnvKit(sharedKit, () => {
      const loaded = loadArrowDescriptor();
      expect(loaded.rawSha256).toBe("cddedf778f355e820b9f2f7776f9c9803c7b4a3ce4c5c03da33217c15be872a3");
      expect(loaded.rawSha256).toBe(ARROW_PROFILE_SHA256);
      expect(loaded.profileDigest).toBe("sha256:cddedf778f355e820b9f2f7776f9c9803c7b4a3ce4c5c03da33217c15be872a3");
      expect(loaded.rawBytes.equals(readFileSync(VENDORED_DESCRIPTOR))).toBe(true);
      expect(loaded.descriptor.schema).toBe("engram_corpus_arrow_v1");
      expect(loaded.descriptor.schemaMajor).toBe(1);
      expect(loaded.descriptor.format).toEqual({
        container: "Arrow IPC File",
        metadataVersion: "V5",
        endianness: "little",
        compression: "none",
        maxBatchRows: 64,
        shardCount: 2,
      });
    });
    const prev = process.env.ENGRAM_CORPUS_KIT;
    delete process.env.ENGRAM_CORPUS_KIT;
    try {
      expect(() => loadArrowDescriptor()).toThrow(CorpusAssetError);
    } finally {
      if (prev !== undefined) process.env.ENGRAM_CORPUS_KIT = prev;
    }
  });

  it("the twelve tables are bound in profile order with their field order, primary keys, physical types, signedness, nullability, units and logical types", async () => {
    await withEnvKit(sharedKit, async () => {
      const bound = await bindArrowProfile();
      const { arrow } = bound;
      expect(bound.tables).toHaveLength(12);
      expect(bound.tables.map((t) => t.name)).toEqual(EXPECTED_TABLE_NAMES);
      expect(bound.tables.map((t) => t.name)).toEqual(ORACLE.tables.map((t) => t.name));
      expect(bound.byName.size).toBe(12);

      for (let ti = 0; ti < ORACLE.tables.length; ti++) {
        const expected = ORACLE.tables[ti]!;
        const actual = bound.tables[ti]!;
        expect(bound.byName.get(expected.name)).toBe(actual);
        expect(actual.group).toBe(expected.group);
        expect(actual.name).toBe(expected.name);
        expect(actual.primaryKey).toEqual(expected.primaryKey);
        expect(actual.schema.metadataVersion).toBe(arrow.MetadataVersion.V5);
        expect(actual.schema.dictionaries.size).toBe(0);
        expect(actual.schema.fields).toHaveLength(expected.fields.length);
        expect(actual.fields).toHaveLength(expected.fields.length);

        for (let fi = 0; fi < expected.fields.length; fi++) {
          const ef = expected.fields[fi]!;
          const af = actual.schema.fields[fi]!;
          const df = actual.fields[fi]!;
          expect(af.name).toBe(ef.name);
          expect(af.nullable).toBe(ef.nullable);
          expect(df.name).toBe(ef.name);
          expect(df.type).toBe(ef.type);
          expect(df.nullable).toBe(ef.nullable);
          expect(df.unit).toBe(ef.unit);
          expect(df.logicalType).toBe(ef.logicalType ?? null);
          expect(af.metadata.get("engram.unit") ?? null).toBe(ef.unit);
          expect(af.metadata.get("engram.logical_type") ?? null).toBe(ef.logicalType ?? null);

          const t = af.type;
          if (ef.type === "Utf8") {
            expect(arrow.DataType.isUtf8(t)).toBe(true);
          } else if (ef.type === "FixedSizeBinary[32]") {
            expect(arrow.DataType.isFixedSizeBinary(t)).toBe(true);
            if (arrow.DataType.isFixedSizeBinary(t)) expect(t.byteWidth).toBe(32);
          } else if (ef.type === "Binary") {
            expect(arrow.DataType.isBinary(t)).toBe(true);
          } else if (ef.type === "UInt64") {
            expect(arrow.DataType.isInt(t)).toBe(true);
            if (arrow.DataType.isInt(t)) { expect(t.isSigned).toBe(false); expect(t.bitWidth).toBe(64); }
          } else if (ef.type === "Int64") {
            expect(arrow.DataType.isInt(t)).toBe(true);
            if (arrow.DataType.isInt(t)) { expect(t.isSigned).toBe(true); expect(t.bitWidth).toBe(64); }
          } else if (ef.type === "UInt32") {
            expect(arrow.DataType.isInt(t)).toBe(true);
            if (arrow.DataType.isInt(t)) { expect(t.isSigned).toBe(false); expect(t.bitWidth).toBe(32); }
          } else if (ef.type === "Float64") {
            expect(arrow.DataType.isFloat(t)).toBe(true);
            if (arrow.DataType.isFloat(t)) expect(t.precision).toBe(arrow.Precision.DOUBLE);
          } else {
            expect.unreachable(`unexpected oracle type ${ef.type}`);
          }
        }
      }
    });
  });

  it("schema metadata carries engram.contract, engram.schema_major, engram.ipc, engram.table and engram.required_features with the five features in the profile's order; field metadata copies engram.unit and engram.logical_type exactly", async () => {
    await withEnvKit(sharedKit, async () => {
      const bound = await bindArrowProfile();
      for (let ti = 0; ti < ORACLE.tables.length; ti++) {
        const expected = ORACLE.tables[ti]!;
        const actual = bound.tables[ti]!;
        const sm = actual.schema.metadata;
        expect(sm.size).toBe(5);
        expect(sm.get("engram.contract")).toBe("engram_corpus_arrow_v1");
        expect(sm.get("engram.schema_major")).toBe("1");
        expect(sm.get("engram.ipc")).toBe("file-v5-le-uncompressed");
        expect(sm.get("engram.table")).toBe(expected.name);
        expect(sm.get("engram.required_features")).toBe(EXPECTED_REQUIRED_FEATURES_JSON);
        expect(JSON.parse(sm.get("engram.required_features")!)).toEqual(ORACLE.requiredFeatures);

        for (let fi = 0; fi < expected.fields.length; fi++) {
          const ef = expected.fields[fi]!;
          const fm = actual.schema.fields[fi]!.metadata;
          const expectedKeys: string[] = [];
          if (ef.unit !== null) {
            expect(fm.get("engram.unit")).toBe(ef.unit);
            expectedKeys.push("engram.unit");
          } else {
            expect(fm.has("engram.unit")).toBe(false);
          }
          if (ef.logicalType !== undefined) {
            expect(fm.get("engram.logical_type")).toBe(ef.logicalType);
            expectedKeys.push("engram.logical_type");
          } else {
            expect(fm.has("engram.logical_type")).toBe(false);
          }
          expect([...fm.keys()].sort()).toEqual(expectedKeys.sort());
        }
      }

      const renditions = bound.byName.get("renditions")!.schema;
      expect(renditions.fields.find((f) => f.name === "byte_length")?.metadata.get("engram.unit")).toBe("bytes");
      expect(renditions.fields.find((f) => f.name === "bytes")?.metadata.get("engram.unit")).toBe("original bytes");
      const assertions = bound.byName.get("assertions")!.schema;
      expect(assertions.fields.find((f) => f.name === "valid_from_ms")?.metadata.get("engram.unit")).toBe("unix milliseconds inclusive");
      expect(assertions.fields.find((f) => f.name === "raw_score")?.metadata.get("engram.unit")).toBe("uncalibrated producer scale");
      expect(assertions.fields.find((f) => f.name === "qualifiers")?.metadata.get("engram.logical_type")).toBe("rfc8785");
      const evidence = bound.byName.get("evidence")!.schema;
      expect(evidence.fields.find((f) => f.name === "start")?.metadata.get("engram.unit")).toBe("utf8_byte inclusive");
      expect(evidence.fields.find((f) => f.name === "end")?.metadata.get("engram.unit")).toBe("utf8_byte exclusive");
      expect(evidence.fields.find((f) => f.name === "grounding_score")?.metadata.get("engram.unit")).toBe("uncalibrated grounding scale");
    });
  });

  it("SHA-256 fields are FixedSizeBinary[32], rendition and literal bytes Binary, offsets and lengths UInt64, interval endpoints Int64, ordinals and counts UInt32, scores Float64", async () => {
    await withEnvKit(sharedKit, async () => {
      const bound = await bindArrowProfile();
      const { arrow } = bound;
      const sha256Fields: string[] = [];
      const binaryFields: string[] = [];
      const uint64Fields: string[] = [];
      const int64Fields: string[] = [];
      const uint32Fields: string[] = [];
      const float64Fields: string[] = [];
      const utf8Fields: string[] = [];

      for (const table of bound.tables) {
        for (const field of table.schema.fields) {
          const qname = `${table.name}.${field.name}`;
          const t = field.type;
          if (field.metadata.get("engram.logical_type") === "sha256") {
            expect(arrow.DataType.isFixedSizeBinary(t), qname).toBe(true);
            if (arrow.DataType.isFixedSizeBinary(t)) expect(t.byteWidth, qname).toBe(32);
            sha256Fields.push(qname);
          } else if (arrow.DataType.isBinary(t)) {
            binaryFields.push(qname);
          } else if (arrow.DataType.isInt(t) && !t.isSigned && t.bitWidth === 64) {
            uint64Fields.push(qname);
          } else if (arrow.DataType.isInt(t) && t.isSigned && t.bitWidth === 64) {
            int64Fields.push(qname);
          } else if (arrow.DataType.isInt(t) && !t.isSigned && t.bitWidth === 32) {
            uint32Fields.push(qname);
          } else if (arrow.DataType.isFloat(t) && t.precision === arrow.Precision.DOUBLE) {
            float64Fields.push(qname);
          } else {
            expect(arrow.DataType.isUtf8(t), qname).toBe(true);
            utf8Fields.push(qname);
          }
        }
      }

      expect(sha256Fields).toEqual([
        "sources.raw_sha256",
        "renditions.rendition_id",
        "renditions.text_sha256",
        "entity_mappings.fragment_id",
        "mentions.evidence_id",
        "mentions.fragment_id",
        "assertions.assertion_id",
        "assertions.fact_key",
        "assertions.slot_key",
        "assertions.evidence_version",
        "assertions.fragment_id",
        "evidence.evidence_id",
        "evidence.rendition_id",
        "evidence.source_sha256",
        "evidence.text_sha256",
        "evidence.slice_sha256",
        "assertion_evidence.assertion_id",
        "assertion_evidence.evidence_id",
        "hyperedges.fragment_id",
        "hyperedge_members.evidence_id",
        "fragments.fragment_id",
        "fragments.input_sha256",
        "fragments.profile_digest",
        "fragments.grammar_digest",
        "fragments.config_digest",
        "fragments.prompt_digest",
        "coverage.fragment_id",
      ]);
      expect(binaryFields).toEqual(["renditions.bytes", "assertions.literal_bytes"]);
      expect(uint64Fields).toEqual(["renditions.byte_length", "evidence.start", "evidence.end"]);
      expect(int64Fields).toEqual(["assertions.valid_from_ms", "assertions.valid_to_ms"]);
      expect(uint32Fields).toEqual([
        "assertion_evidence.ordinal",
        "hyperedge_members.ordinal",
        "coverage.assertion_count",
        "coverage.unresolved_count",
      ]);
      expect(float64Fields).toEqual(["assertions.raw_score", "evidence.grounding_score"]);
      const totalFields = ORACLE.tables.reduce((sum, tbl) => sum + tbl.fields.length, 0);
      expect(
        sha256Fields.length + binaryFields.length + uint64Fields.length + int64Fields.length + uint32Fields.length + float64Fields.length + utf8Fields.length,
      ).toBe(totalFields);
    });
  });

  it("a descriptor whose bytes differ from the kit inventory is refused before use", async () => {
    const kit = mkdtempSync(join(tmpdir(), "corpus-p12-tamper-"));
    try {
      stageKitTree({ repoRoot: REPO, kitDir: kit });
      const target = join(kit, ARROW_DESCRIPTOR_ASSET);
      const original = readFileSync(target);
      await withEnvKit(kit, async () => {
        const flipped = Buffer.from(original);
        flipped[0] = flipped[0] === 0x7b ? 0x20 : 0x7b;
        writeFileSync(target, flipped);
        try {
          loadArrowDescriptor();
          expect.unreachable("mutated descriptor must throw");
        } catch (error) {
          expect(error).toBeInstanceOf(CorpusAssetError);
          expect((error as CorpusAssetError).code).toBe("corpus-asset-mismatch");
          expect((error as Error).message).toContain(ARROW_DESCRIPTOR_ASSET);
        }
        await expect(bindArrowProfile()).rejects.toThrow(/corpus-asset-mismatch/);
        writeFileSync(target, original);
        appendFileSync(target, "\n");
        expect(() => loadArrowDescriptor()).toThrow(/corpus-asset-mismatch/);
        await expect(bindArrowProfile()).rejects.toThrow(/corpus-asset-mismatch/);
      });
    } finally {
      rmSync(kit, { recursive: true, force: true });
    }
  });

  it("when the Arrow host cannot be resolved the writer path refuses with a typed error that names apache-arrow, and importing the module does not load the host", async () => {
    let factoryCalls = 0;
    try {
      await withEnvKit(sharedKit, async () => {
        vi.resetModules();
        vi.doMock("apache-arrow", () => {
          factoryCalls += 1;
          throw Object.assign(new Error("Cannot find package 'apache-arrow'"), { code: "ERR_MODULE_NOT_FOUND" });
        });
        const mod = await import("../../src/corpus/arrow.js");
        expect(factoryCalls).toBe(0);
        const loaded = mod.loadArrowDescriptor();
        expect(loaded.rawSha256).toBe(ARROW_PROFILE_SHA256);
        expect(factoryCalls).toBe(0);
        try {
          await mod.bindArrowProfile();
          expect.unreachable("missing Arrow host must refuse");
        } catch (error) {
          expect(error).toBeInstanceOf(mod.CorpusArrowError);
          expect((error as CorpusArrowError).code).toBe("corpus-arrow-host-missing");
          expect((error as Error).message).toContain("apache-arrow");
        }
        expect(factoryCalls).toBeGreaterThan(0);
      });
    } finally {
      vi.doUnmock("apache-arrow");
      vi.resetModules();
    }
  });

  it('src/corpus/arrow.ts reaches the host only through the literal import("apache-arrow")', () => {
    const sourcePath = join(REPO, "src/corpus/arrow.ts");
    const content = readFileSync(sourcePath, "utf8");
    const ast = ts.createSourceFile(sourcePath, content, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
    const staticArrowValueEdges: string[] = [];
    const dynamicImports: { specifier: string | null; text: string }[] = [];
    const requireCalls: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        const spec = node.moduleSpecifier;
        if (spec && ts.isStringLiteralLike(spec) && (spec.text === "apache-arrow" || spec.text.startsWith("apache-arrow/"))) {
          const isTypeOnly = ts.isImportDeclaration(node)
            ? Boolean(node.importClause?.isTypeOnly)
            : node.isTypeOnly;
          if (!isTypeOnly) staticArrowValueEdges.push(node.getText(ast));
        }
      } else if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const arg = node.arguments[0];
          const specifier = arg && ts.isStringLiteralLike(arg) ? arg.text : null;
          dynamicImports.push({ specifier, text: node.getText(ast) });
        } else if (ts.isIdentifier(node.expression) && (node.expression.text === "require" || node.expression.text === "createRequire")) {
          requireCalls.push(node.getText(ast));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
    expect(staticArrowValueEdges).toEqual([]);
    expect(requireCalls).toEqual([]);
    expect(dynamicImports).toHaveLength(1);
    expect(dynamicImports[0]).toEqual({ specifier: "apache-arrow", text: 'import("apache-arrow")' });
  });

  it("the closure that package-lock.json resolves for apache-arrow@21.2.0 is the recorded set, each package with its integrity and its licence, and none with a preinstall, install or postinstall script", () => {
    const rootManifest = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      peerDependenciesMeta?: Record<string, { optional?: boolean }>;
      devDependencies?: Record<string, string>;
    };
    expect(rootManifest.peerDependencies?.["apache-arrow"]).toBe("21.2.0");
    expect(rootManifest.peerDependenciesMeta?.["apache-arrow"]?.optional).toBe(true);
    expect(rootManifest.devDependencies?.["apache-arrow"]).toBe("21.2.0");
    expect(rootManifest.dependencies?.["apache-arrow"]).toBeUndefined();
    expect(rootManifest.optionalDependencies?.["apache-arrow"]).toBeUndefined();

    type LockEntry = {
      version: string;
      integrity?: string;
      license?: string;
      hasInstallScript?: boolean;
      dependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    const lock = JSON.parse(readFileSync(join(REPO, "package-lock.json"), "utf8")) as {
      packages: Record<string, LockEntry>;
    };
    const rootLock = lock.packages[""] as unknown as {
      peerDependencies?: Record<string, string>;
      peerDependenciesMeta?: Record<string, { optional?: boolean }>;
      devDependencies?: Record<string, string>;
    };
    expect(rootLock.peerDependencies?.["apache-arrow"]).toBe("21.2.0");
    expect(rootLock.peerDependenciesMeta?.["apache-arrow"]?.optional).toBe(true);
    expect(rootLock.devDependencies?.["apache-arrow"]).toBe("21.2.0");

    const seen = new Set<string>();
    const queue = ["node_modules/apache-arrow"];
    const resolved: Record<string, { version: string; integrity: string; license: string }> = {};
    while (queue.length > 0) {
      const key = queue.shift() as string;
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = lock.packages[key];
      expect(entry, `missing lock entry for ${key}`).toBeDefined();
      expect(entry!.hasInstallScript).not.toBe(true);
      const pkg = JSON.parse(readFileSync(join(REPO, key, "package.json"), "utf8")) as {
        version: string;
        license?: string;
        gypfile?: boolean;
        scripts?: Record<string, string>;
      };
      expect(pkg.version).toBe(entry!.version);
      expect(pkg.license).toBe(entry!.license);
      expect(pkg.gypfile).not.toBe(true);
      for (const hook of ["preinstall", "install", "postinstall"]) {
        expect(pkg.scripts?.[hook], `${key} must not define ${hook}`).toBeUndefined();
      }
      resolved[key] = {
        version: entry!.version,
        integrity: entry!.integrity ?? "",
        license: entry!.license ?? "",
      };
      const depNames = [
        ...Object.keys(entry!.dependencies ?? {}),
        ...Object.keys(entry!.optionalDependencies ?? {}),
        ...Object.keys(entry!.peerDependencies ?? {}),
      ];
      for (const dep of depNames) {
        const nested = `${key}/node_modules/${dep}`;
        const next = lock.packages[nested] ? nested : `node_modules/${dep}`;
        if (!seen.has(next)) queue.push(next);
      }
    }
    expect(Object.keys(resolved).sort()).toEqual(Object.keys(RECORDED_ARROW_CLOSURE).sort());
    expect(resolved).toEqual(RECORDED_ARROW_CLOSURE);
  });

  it("refuses malformed descriptors and unsupported physical types closed with CorpusArrowError", async () => {
    expect(() => parseArrowDescriptor(Buffer.from("{not json", "utf8"))).toThrow(CorpusArrowError);
    expect(() => parseArrowDescriptor(Buffer.from(JSON.stringify({ ...ORACLE, schema: "other_v1" }), "utf8"))).toThrow(/corpus-arrow-descriptor-invalid/);
    expect(() => parseArrowDescriptor(Buffer.from(JSON.stringify({ ...ORACLE, format: { ...ORACLE.format, compression: "zstd" } }), "utf8"))).toThrow(/corpus-arrow-descriptor-invalid/);
    const badTable = { ...ORACLE.tables[0]!, fields: [{ name: "x", type: "Dictionary", nullable: false, unit: null }] };
    expect(() => parseArrowDescriptor(Buffer.from(JSON.stringify({ ...ORACLE, tables: [badTable] }), "utf8"))).toThrow(/corpus-arrow-descriptor-invalid/);
    const arrow = await loadArrowHost();
    expect(() => physicalDataType(arrow, "Int32")).toThrow(/corpus-arrow-type-unsupported/);
    const boundOne = bindTableSchema(arrow, parseArrowDescriptor(readFileSync(VENDORED_DESCRIPTOR)), parseArrowDescriptor(readFileSync(VENDORED_DESCRIPTOR)).tables[0]!);
    expect(boundOne.name).toBe("sources");
  });
});
