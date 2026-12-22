import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  CrossLineageCompositionPin,
  H2AMandateEnvelope,
  LineageId,
} from "../../src/metamodel-contracts.js";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import type { AdmissionFamily } from "../../src/ontology-guardian/admission.js";
import type { Receipt } from "../../src/ontology-guardian/catalog.js";
import type { Pin } from "../../src/ontology-guardian/types.js";
import {
  THIRD_PARTY_ALLOWED_LICENCES,
  THIRD_PARTY_CATALOG_DEFAULT_LIMIT,
  THIRD_PARTY_CATALOG_MAX_LIMIT,
  THIRD_PARTY_CHARTER_SCHEMA,
  THIRD_PARTY_DOMAIN_MAX_LENGTH,
  THIRD_PARTY_DOMAIN_MIN_LENGTH,
  THIRD_PARTY_LINEAGE_MAX_LENGTH,
  THIRD_PARTY_LINEAGE_RE,
  THIRD_PARTY_MAX_TEMPLATE_BYTES,
  THIRD_PARTY_PUBLISHER_MAX_LENGTH,
  THIRD_PARTY_PUBLISHER_MIN_LENGTH,
  THIRD_PARTY_REGISTRY_SCHEMA_VERSION,
  type AnyLineageId,
  type BuiltinLineageId,
  type CatalogViewerContext,
  type CoReviewSignoff,
  type LineageSummary,
  type PublisherCharterStatus,
  type TemplateLifecycleState,
  type ThirdPartyCompositionPin,
  type ThirdPartyLineageId,
  type ThirdPartyLineageStoredRow,
  type ThirdPartyProvenance,
  type ThirdPartyPublisherCharter,
} from "../../src/lineage-registry/third-party/contracts.js";
import {
  THIRD_PARTY_DIAGNOSTIC_CODES,
  THIRD_PARTY_DIAGNOSTIC_SEVERITY,
  createThirdPartyDiagnostic,
  isThirdPartyDiagnosticCode,
  type ThirdPartyDiagnostic,
  type ThirdPartyDiagnosticCode,
} from "../../src/lineage-registry/third-party/diagnostics.js";

const metamodelContractsUrl = new URL("../../src/metamodel-contracts.ts", import.meta.url);
const tpContractsUrl = new URL("../../src/lineage-registry/third-party/contracts.ts", import.meta.url);
const tpDiagnosticsUrl = new URL("../../src/lineage-registry/third-party/diagnostics.ts", import.meta.url);
const printer = ts.createPrinter({ removeComments: true });

function parseSource(url: URL, fileName: string): ts.SourceFile {
  return ts.createSourceFile(fileName, readFileSync(url, "utf8"), ts.ScriptTarget.Latest);
}

function collectRuntimeImportsAndDynamicCalls(source: ts.SourceFile): string[] {
  const hits: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
      hits.push(`runtime-import:${node.getText(source)}`);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
      hits.push(`runtime-reexport:${node.getText(source)}`);
    }
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        hits.push(`dynamic-import:${node.getText(source)}`);
      } else if (ts.isIdentifier(node.expression) && (node.expression.text === "require" || node.expression.text === "eval")) {
        hits.push(`dynamic-call:${node.getText(source)}`);
      }
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Function") {
      hits.push(`new-Function:${node.getText(source)}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return hits;
}

const EXPECTED_THIRD_PARTY_CODES = [
  "MM_TP_LINEAGE_INVALID_SYNTAX",
  "MM_TP_LINEAGE_RESERVED_NAME",
  "MM_TP_LINEAGE_COLLISION_BUILTIN",
  "MM_TP_PUBLISHER_NOT_CHARTERED",
  "MM_TP_PUBLISHER_SUSPENDED",
  "MM_TP_PUBLISHER_REVOKED",
  "MM_TP_PUBLISHER_SCOPE_VIOLATION",
  "MM_TP_PROVENANCE_REPO_MISMATCH",
  "MM_TP_PROVENANCE_COMMIT_NOT_PINNED",
  "MM_TP_TAG_MISMATCH",
  "MM_TP_CROSS_EMISSION_FORBIDDEN",
  "MM_TP_PIN_TARGET_REVOKED",
  "MM_TP_PIN_TARGET_DEPRECATED",
  "MM_TP_CORE_DEPENDENCY_INVERSION",
  "MM_TP_IMPORT_ALIAS_SHADOW",
  "MM_TP_BRIDGE_REQUIRES_TWO_LINEAGES",
  "MM_TP_BRIDGE_DECLARES_NODE_TYPES",
  "MM_TP_BRIDGE_COREVIEW_MISSING",
  "MM_TP_LICENCE_NOT_ALLOWED",
  "MM_TP_COVERAGE_MISSING",
  "MM_TP_VERSION_RETIRED",
  "MM_TP_CATALOG_CURSOR_INVALID",
  "MM_TP_CATALOG_LIMIT_EXCEEDED",
] as const;

describe("third-party lineage TP-0 contracts and diagnostics", () => {
  it("keeps LineageId unchanged as the exact 4-member built-in union and leaves VALID_LINEAGES intact", () => {
    const source = parseSource(metamodelContractsUrl, "metamodel-contracts.ts");
    const lineageDecl = source.statements.find(
      (stmt): stmt is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(stmt) && stmt.name.text === "LineageId",
    );
    expect(lineageDecl).toBeDefined();
    expect(
      printer.printNode(ts.EmitHint.Unspecified, lineageDecl!.type, source).replace(/\s+/g, " ").trim(),
    ).toBe('"archi" | "h2a" | "track" | "engram"');

    const exportedNames = source.statements
      .filter((stmt): stmt is ts.TypeAliasDeclaration | ts.InterfaceDeclaration =>
        ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt))
      .map((stmt) => stmt.name.text);
    expect(exportedNames).toEqual([
      "Sha256Digest",
      "MetamodelVersion",
      "LineageId",
      "OntologyTemplateEnvelopeRef",
      "CrossLineageCompositionPin",
      "H2AMandateEnvelope",
    ]);

    expect([...VALID_LINEAGES]).toEqual(["archi", "h2a", "track", "engram"]);
    expectTypeOf<LineageId>().toEqualTypeOf<"archi" | "h2a" | "track" | "engram">();
    expectTypeOf<BuiltinLineageId>().toEqualTypeOf<LineageId>();
    expectTypeOf<AnyLineageId>().toEqualTypeOf<BuiltinLineageId | ThirdPartyLineageId>();
    expectTypeOf<ThirdPartyLineageId>().not.toEqualTypeOf<BuiltinLineageId>();
    expectTypeOf<CrossLineageCompositionPin>().toMatchTypeOf<ThirdPartyCompositionPin>();
  });

  it("keeps METAMODEL_DIAGNOSTIC_CODES at 40 entries and makes THIRD_PARTY_DIAGNOSTIC_CODES disjoint and unique", () => {
    expect(METAMODEL_DIAGNOSTIC_CODES).toHaveLength(40);
    expect(THIRD_PARTY_DIAGNOSTIC_CODES).toEqual(EXPECTED_THIRD_PARTY_CODES);
    expect(new Set(THIRD_PARTY_DIAGNOSTIC_CODES).size).toBe(THIRD_PARTY_DIAGNOSTIC_CODES.length);

    const existing = new Set<string>(METAMODEL_DIAGNOSTIC_CODES);
    const overlap = THIRD_PARTY_DIAGNOSTIC_CODES.filter((code) => existing.has(code));
    expect(overlap).toEqual([]);

    for (const code of THIRD_PARTY_DIAGNOSTIC_CODES) {
      expect(code.startsWith("MM_TP_")).toBe(true);
      expect(isThirdPartyDiagnosticCode(code)).toBe(true);
      expect(THIRD_PARTY_DIAGNOSTIC_SEVERITY[code]).toBe(
        code === "MM_TP_PIN_TARGET_DEPRECATED" ? "warning" : "error",
      );
    }
    expect(Object.isFrozen(THIRD_PARTY_DIAGNOSTIC_CODES)).toBe(true);
    expect(Object.isFrozen(THIRD_PARTY_DIAGNOSTIC_SEVERITY)).toBe(true);
    expect(Object.keys(THIRD_PARTY_DIAGNOSTIC_SEVERITY)).toEqual([...THIRD_PARTY_DIAGNOSTIC_CODES]);

    for (const code of METAMODEL_DIAGNOSTIC_CODES) {
      expect(isThirdPartyDiagnosticCode(code)).toBe(false);
    }
    expect(isThirdPartyDiagnosticCode("MM_TP_UNKNOWN")).toBe(false);
    expect(isThirdPartyDiagnosticCode(null)).toBe(false);
    expect(isThirdPartyDiagnosticCode(42)).toBe(false);

    const diag = createThirdPartyDiagnostic({
      code: "MM_TP_LINEAGE_INVALID_SYNTAX",
      severity: "error",
      path: "lineage",
      lineage: null,
      subject: "bad-lineage",
      message: "Lineage does not match ext.<publisher>.<domain>.",
    });
    expect(Object.isFrozen(diag)).toBe(true);
    expectTypeOf(diag.code).toMatchTypeOf<ThirdPartyDiagnosticCode | (typeof METAMODEL_DIAGNOSTIC_CODES)[number]>();
    expectTypeOf(diag).toEqualTypeOf<ThirdPartyDiagnostic>();

    const reused = createThirdPartyDiagnostic({
      code: "MM_DIGEST_MISMATCH",
      severity: "error",
      path: "templateDigestSha256",
      lineage: "ext.sentropic-ds.ui" as ThirdPartyLineageId,
      subject: "ui@1.0.0",
      message: "Digest mismatch.",
    });
    expect(reused.code).toBe("MM_DIGEST_MISMATCH");
    expect(reused.lineage).toBe("ext.sentropic-ds.ui");
  });

  it("exports the normative OD-1 namespace grammar and contract constants", () => {
    expect(THIRD_PARTY_LINEAGE_MAX_LENGTH).toBe(96);
    expect(THIRD_PARTY_PUBLISHER_MIN_LENGTH).toBe(2);
    expect(THIRD_PARTY_PUBLISHER_MAX_LENGTH).toBe(32);
    expect(THIRD_PARTY_DOMAIN_MIN_LENGTH).toBe(1);
    expect(THIRD_PARTY_DOMAIN_MAX_LENGTH).toBe(32);
    expect(THIRD_PARTY_CHARTER_SCHEMA).toBe("engram.third-party-publisher-charter/v1");
    expect(THIRD_PARTY_REGISTRY_SCHEMA_VERSION).toBe(2);
    expect(THIRD_PARTY_MAX_TEMPLATE_BYTES).toBe(2 ** 23);
    expect(THIRD_PARTY_ALLOWED_LICENCES).toEqual(["MIT", "Apache-2.0", "CC0"]);
    expect(Object.isFrozen(THIRD_PARTY_ALLOWED_LICENCES)).toBe(true);
    expect(THIRD_PARTY_CATALOG_DEFAULT_LIMIT).toBe(50);
    expect(THIRD_PARTY_CATALOG_MAX_LIMIT).toBe(200);

    const valid = [
      "ext.sentropic-ds.ui",
      "ext.sentropic.ecosystem",
      "ext.ab.c",
      "ext.my-org1.my-dom2",
      "ext.a1.b2-c3",
    ];
    for (const candidate of valid) {
      expect(THIRD_PARTY_LINEAGE_RE.test(candidate), candidate).toBe(true);
    }

    const invalid = [
      "archi",
      "h2a",
      "track",
      "engram",
      "sentropic-ds.ui",
      "ext.onlyone",
      "ext.one.two.three",
      "ext.a.ui",
      "ext.0ab.ui",
      "ext.ab.0u",
      "ext.Upper.ui",
      "ext.ab.Ui",
      "ext.ab_cd.ui",
      "ext.ab.ui:1",
      "ext.ab/cd.ui",
      "ext.ab.ui@1",
      "ext.ab.ui#x",
      "ext.a-.ui",
      "ext.ab.u-",
      "ext.a--b.ui",
      "ext.ab.u--v",
      "ext.ab.ui ",
      " ext.ab.ui",
    ];
    for (const candidate of invalid) {
      expect(THIRD_PARTY_LINEAGE_RE.test(candidate), candidate).toBe(false);
    }
  });

  it("keeps contracts.ts and diagnostics.ts free of runtime imports and dynamic loads", () => {
    expect(collectRuntimeImportsAndDynamicCalls(parseSource(tpContractsUrl, "contracts.ts"))).toEqual([]);
    expect(collectRuntimeImportsAndDynamicCalls(parseSource(tpDiagnosticsUrl, "diagnostics.ts"))).toEqual([]);
  });

  it("expresses charter, provenance, schema-v2 row, and catalog summary shapes cleanly", () => {
    const extId = "ext.sentropic-ds.ui" as ThirdPartyLineageId;
    const digest = `sha256:${"0".repeat(64)}` as const;
    const pin: Pin = { id: "ui", version: "1.0.0", contentDigest: "0".repeat(64) };
    const charter: ThirdPartyPublisherCharter = {
      schema: "engram.third-party-publisher-charter/v1",
      publisherId: "sentropic-ds",
      callerProvider: "partner.sentropic-ds",
      actorInstance: "sentropic-ds-ci",
      allowedLineages: [extId],
      allowedSourceRepos: ["github.com/org/design-system"],
      trustedKeyIds: ["key-1"],
      licenceAllowlist: ["MIT"],
      defaultVisibility: "public",
      maxTemplateBytes: 2 ** 20,
      status: "active" satisfies PublisherCharterStatus,
      charteredAtIso: "2026-12-22T00:00:00.000Z",
      governanceRef: "gov-1",
    };
    const provenance: ThirdPartyProvenance = {
      sourceRepo: "github.com/org/design-system",
      sourcePath: "packages/ui-ontology/profiles/ui/v1/profile.yaml",
      sourceRevision: "a".repeat(40),
      validatorPin: { packageName: "@sentropic/engram", version: "0.35.0", commitSha: "b".repeat(40) },
      licenceClosure: { licences: ["MIT"], closureDigest: "c".repeat(64) },
      coverage: { declaredLimits: "bindings-only", coverageDigest: "d".repeat(64) },
    };
    const signoff: CoReviewSignoff = {
      lineage: "engram",
      reviewerProvider: "engram",
      envelopeDigest: digest,
      signedAtIso: "2026-12-22T00:00:00.000Z",
    };
    const mandate: H2AMandateEnvelope = {
      mandateId: "m-1",
      instance: "sentropic-ds-ci",
      role: "EXECUTIF",
      scope: "register",
      rights: [`engram:register-template:${extId}`],
      envelopeDigest: digest,
      signatures: [{ by: "key-1", alg: "ed25519", value: "sig" }],
    };
    const row: ThirdPartyLineageStoredRow = {
      registrySchemaVersion: 2,
      lineage: extId,
      templateId: "ui",
      templateVersion: "1.0.0",
      metamodelVersion: "engram.metamodel/v1",
      profileRole: "domain",
      family: "EXT",
      publisherId: charter.publisherId,
      charterDigest: digest,
      visibility: "public",
      lifecycle: "draft" satisfies TemplateLifecycleState,
      templateDigestSha256: digest,
      presentationDigest: digest,
      rawSha256: digest,
      pinsDigest: digest,
      bundleDigest: digest,
      mappingDigestSha256: null,
      parentPin: null,
      mappingPin: pin,
      composedLineagePins: [{ lineage: extId, templateId: "base", templateVersion: "1.0.0", templateDigestSha256: digest, importAlias: "base_v1" }],
      nodeTypeIds: ["Component"],
      locked: false,
      pinnedRawBytes: null,
      pinnedBundleJson: "{}",
      provenance,
      writerMandate: mandate,
      admissionReceipts: [] as readonly Receipt[],
      coReviewSignoffs: [signoff],
      registeredAtIso: "2026-12-22T00:00:00.000Z",
      originTxId: "tx-1",
    };
    const viewer: CatalogViewerContext = { viewerTenant: "tenant-a" };
    const summary: LineageSummary = {
      lineage: row.lineage,
      kind: "third-party",
      owner: row.publisherId,
      family: row.family satisfies AdmissionFamily,
      charterStatus: charter.status,
      templateCount: 1,
    };

    expect(row.registrySchemaVersion).toBe(2);
    expect(row.family).toBe("EXT");
    expect(row.locked).toBe(false);
    expect(summary.kind).toBe("third-party");
    expect(viewer.viewerTenant).toBe("tenant-a");
  });
});
