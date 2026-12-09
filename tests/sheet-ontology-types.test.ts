import { describe, expect, it } from "vitest";
import {
  MAX_PARTS_PER_KEY,
  MAX_ROWS_PER_TAB,
  SHEET_DIAGNOSTIC_CODES,
} from "../src/sheet-ontology/types.js";
import type {
  DiagramTabMeta,
  ExportStats,
  MetamodelLifecycle,
  MetamodelPolicy,
  MetamodelResolver,
  NativeProfilePin,
  PortableDiagramBundle,
  ProfileValidatorPort,
  ResolvedMetamodel,
  SheetCryptoPort,
  SheetDiagnostic,
  SheetDiagnosticCode,
  SheetRowType,
  SheetTab,
  ValuePolicyContext,
  ValuePolicyHook,
} from "../src/sheet-ontology/types.js";

// S1: frozen S1 constants (§1.4), §3.1 API surface (compile-time),
// 28 closed diagnostic codes in spec order (§3.4, D-16 code #21).
// Type-checked by the single-file tsc gate (tsconfig excludes tests/).

const EXPECTED_CODES: readonly SheetDiagnosticCode[] = [
  "sheet-header-invalid",
  "sheet-marker-missing",
  "sheet-format-unsupported",
  "sheet-unknown-row-type",
  "sheet-invalid-key",
  "sheet-duplicate-key",
  "sheet-part-sequence-invalid",
  "sheet-cell-limit-exceeded",
  "sheet-cell-type-invalid",
  "sheet-unicode-invalid",
  "sheet-yaml-syntax",
  "sheet-yaml-not-mapping",
  "sheet-yaml-duplicate-key",
  "sheet-yaml-alias-forbidden",
  "sheet-yaml-tag-forbidden",
  "sheet-yaml-multi-doc",
  "sheet-column-value-conflict",
  "sheet-meta-field-invalid",
  "sheet-metamodel-unresolved",
  "sheet-metamodel-invalid",
  "sheet-metamodel-digest-mismatch",
  "sheet-attribute-codec-error",
  "sheet-dangling-reference",
  "sheet-duplicate-document-id",
  "sheet-semantic-shape-invalid",
  "sheet-policy-hook-error",
  "sheet-index-stale",
  "sheet-marker-misplaced",
];

const HEX64 = "ab".repeat(32);

describe("sheet-ontology S1 frozen limits", () => {
  it("pins MAX_ROWS_PER_TAB to 200_000", () => {
    expect(MAX_ROWS_PER_TAB).toBe(200_000);
  });

  it("pins MAX_PARTS_PER_KEY to 1_000", () => {
    expect(MAX_PARTS_PER_KEY).toBe(1_000);
  });
});

describe("sheet-ontology S1 closed diagnostic codes", () => {
  it("holds exactly the 28 spec codes in §3.4 order", () => {
    expect([...SHEET_DIAGNOSTIC_CODES]).toEqual([...EXPECTED_CODES]);
  });

  it("holds 28 unique codes", () => {
    expect(new Set(SHEET_DIAGNOSTIC_CODES).size).toBe(28);
  });

  it("is frozen at runtime (closed list cannot be pushed)", () => {
    expect(Object.isFrozen(SHEET_DIAGNOSTIC_CODES)).toBe(true);
  });

  it("keeps the default-policy refusal code at index 20 (D-16, #21)", () => {
    expect(SHEET_DIAGNOSTIC_CODES[20]).toBe("sheet-metamodel-digest-mismatch");
  });

  it("keeps the two info advisories last (#27 info, #28 info)", () => {
    expect(SHEET_DIAGNOSTIC_CODES[26]).toBe("sheet-index-stale");
    expect(SHEET_DIAGNOSTIC_CODES[27]).toBe("sheet-marker-misplaced");
  });
});

describe("sheet-ontology S1 API surface (compile-time)", () => {
  it("types the §3.1 crypto port as a sync utf8→hex function", () => {
    const port: SheetCryptoPort = { sha256Hex: (utf8Text: string) => `hex:${utf8Text}` };
    expect(port.sha256Hex("ab")).toBe("hex:ab");
  });

  it("types the five closed row kinds (§1.1)", () => {
    const kinds: readonly SheetRowType[] = ["meta", "entity", "relation", "constraint", "view"];
    expect(kinds).toHaveLength(5);
  });

  it("types SheetTab as a named matrix of cell strings", () => {
    const tab: SheetTab = { name: "diagram", rows: [["type", "key", "value"]] };
    expect(tab.rows).toHaveLength(1);
  });

  it("types DiagramTabMeta with the exact §1.2 required keys", () => {
    const meta: DiagramTabMeta = {
      format: "engram.sheet-diagram/1",
      documentId: "document:demo",
      revision: 1,
      schemaVersion: { major: 1, minor: 1 },
      metamodel: "archi",
      ref: "1.0.0",
    };
    expect(meta.format).toBe("engram.sheet-diagram/1");
  });

  it("covers every optional DiagramTabMeta key (§1.2 + §1.7)", () => {
    const full: DiagramTabMeta = {
      format: "engram.sheet-diagram/1",
      documentId: "document:demo",
      revision: 1,
      schemaVersion: { major: 1, minor: 1 },
      metamodel: "archi",
      ref: "1.0.0",
      contentDigest: HEX64,
      profileRefs: ["archi@2"],
      extraMetamodels: [{ metamodel: "generic", ref: "2.0.0", contentDigest: HEX64 }],
      viewKind: "component",
      subjectRepos: ["acme/core"],
      language: "en",
      ruleSheetPin: { id: "archi2-dossier-rules", version: "1", contentDigest: HEX64 },
      semanticSourceTab: "source-tab",
      viewSchemaVersion: "2",
      title: "Demo",
      shortTitle: "D",
      description: "synthetic conformance tab",
    };
    expect(full.semanticSourceTab).toBe("source-tab");
    expect(full.ruleSheetPin?.id).toBe("archi2-dossier-rules");
    expect(full.extraMetamodels).toHaveLength(1);
    expect(Object.keys(full)).toHaveLength(18);
  });

  it("types PortableDiagramBundle layout fields as opaque unknowns", () => {
    const bundle: PortableDiagramBundle = {
      document: { documentId: "document:demo" } as unknown as PortableDiagramBundle["document"],
      layoutHints: { vocabulary: "x" },
      folds: { defaultFolds: true },
    };
    expect(bundle.layoutHints).toEqual({ vocabulary: "x" });
  });

  it("types ExportStats with the §3.1 counters", () => {
    const stats: ExportStats = {
      rowCount: 1,
      splitKeyCount: 0,
      maxCellChars: 10,
      maxCellLineFeeds: 0,
      partColumnEmitted: false,
    };
    expect(stats.rowCount).toBe(1);
  });

  it("pins every MetamodelLifecycle value (§2.2)", () => {
    const lifecycles: readonly MetamodelLifecycle[] = ["published", "draft", "deprecated", "superseded"];
    expect(lifecycles).toEqual(["published", "draft", "deprecated", "superseded"]);
  });

  it("types NativeProfilePin with the full §2.2 pin shape", () => {
    const pin: NativeProfilePin = {
      metamodel: "archi",
      ref: "1.0.0",
      profileId: "archi@1",
      lifecycle: "draft",
      contentDigest: HEX64,
      artifactDigest: HEX64,
      engramPackageVersion: "0.29.2",
    };
    expect(pin.profileId).toBe("archi@1");
    expect(pin.lifecycle).toBe("draft");
  });

  it("implements MetamodelResolver over ResolvedMetamodel (§3.1)", () => {
    const resolved: ResolvedMetamodel = {
      metamodel: "archi",
      ref: "1.0.0",
      profileId: "archi@1",
      contentDigest: HEX64,
      projection: null,
      sheetColumns: [],
      mapping: [],
      baseRef: null,
      nativeStatus: "invalid",
      pin: null,
    };
    const pin: NativeProfilePin = {
      metamodel: "archi",
      ref: "1.0.0",
      profileId: "archi@1",
      lifecycle: "draft",
      contentDigest: HEX64,
      artifactDigest: HEX64,
      engramPackageVersion: "0.29.2",
    };
    const resolver: MetamodelResolver = {
      resolve: (metamodel, ref) => (metamodel === "archi" && ref === "1.0.0" ? resolved : null),
      resolveByProfileId: (profileId) => (profileId === "archi@1" ? [resolved] : []),
      listPins: () => [pin],
    };
    expect(resolver.resolve("archi", "1.0.0")).toBe(resolved);
    expect(resolver.resolve("archi", "9.9.9")).toBeNull();
    expect(resolver.resolveByProfileId("archi@1")).toEqual([resolved]);
    expect(resolver.resolveByProfileId("unknown@9")).toEqual([]);
    expect(resolver.listPins()).toEqual([pin]);
  });

  it("types ValuePolicyContext with the full §3.1 hook surface", () => {
    const ctx: ValuePolicyContext = {
      direction: "export",
      tabName: "diagram",
      row: 3,
      rowType: "metamodel",
      key: "archi@2",
      profile: "archi@2",
      recordType: "entity",
      path: "/columns/label",
      value: "label",
    };
    const hook: ValuePolicyHook = (seen) => (seen.key === ctx.key ? [] : []);
    expect(hook(ctx)).toEqual([]);
  });

  it("types the policy default surface (MetamodelPolicy)", () => {
    const policy: MetamodelPolicy = "refuse-modified";
    const meta: DiagramTabMeta = {
      format: "engram.sheet-diagram/1",
      documentId: "document:demo",
      revision: 1,
      schemaVersion: { major: 1, minor: 1 },
      metamodel: "archi",
      ref: "1.0.0",
    };
    const document = { documentId: "document:demo" } as unknown as PortableDiagramBundle["document"];
    const resolver: MetamodelResolver | null = null;
    const hook: ValuePolicyHook = () => [];
    const validator: ProfileValidatorPort = () => [];
    const diagnostic: SheetDiagnostic = {
      origin: "engram",
      severity: "error",
      code: "sheet-header-invalid",
      nativeCode: "sheet-header-invalid",
      path: "",
      subjectRef: "",
      message: "bad header",
    };
    const ctx: ValuePolicyContext = {
      direction: "import",
      rowType: "entity",
      key: "entity:a",
      path: "",
      value: {},
    };
    expect([policy, resolver, hook(ctx).length, validator({ document, meta }).length, diagnostic.code]).toEqual([
      "refuse-modified",
      null,
      0,
      0,
      "sheet-header-invalid",
    ]);
  });
});
