import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SURFACE_PATH = "src/authoring/index.ts";
const SURFACE_SUBPATH = "./authoring";
const SURFACE_PACKAGE_SPECIFIER = "@sentropic/engram/authoring";
const XML_SURFACE_PATH = "src/authoring/xml.ts";
const XML_SURFACE_SUBPATH = "./authoring/xml";
const XML_SURFACE_PACKAGE_SPECIFIER = "@sentropic/engram/authoring/xml";
const DOMAIN_DIRS = ["src/togaf", "src/manufactured", "src/fragrance", "src/refstd"] as const;
const ALLOWED_SURFACE_TARGETS = new Set([
  "src/authoring/index",
  "src/authoring/index.js",
  "src/authoring/index.ts",
  "src/authoring/xml",
  "src/authoring/xml.js",
  "src/authoring/xml.ts",
]);

// Frozen, sorted runtime export surface of `@sentropic/engram/authoring`.
// Derived strictly from the imports actually used by `src/togaf/**`, `src/manufactured/**`,
// `src/fragrance/**` and `src/refstd/**`.
// Note: may be re-homed under `./schema` after the schema-library decision.
const EXPECTED_RUNTIME_EXPORTS: readonly string[] = Object.freeze([
  "CANONICAL",
  "CANONICAL_DATA_MODEL_FORMAT",
  "GRAPH_FORMAT_VERSION",
  "LinkedRefusal",
  "PROFILE_BUNDLE_SCHEMA_0_1_0",
  "VOCAB_FORMAT",
  "archimateMatrixAllows",
  "assertionIdentityOf",
  "bindOntologyProfile",
  "buildProfileVersionIndex",
  "bundleProfileCanonical",
  "canonDecimal",
  "canonicalBytes",
  "canonicalizeJcs",
  "checkAdmission",
  "checkProfilePayloadCoherence",
  "compareDecimal",
  "computeConfidence",
  "decimalDigitStats",
  "deepFreeze",
  "digestOfPreimage",
  "edgeKey",
  "findImmutableRecord",
  "getArchimateAuthority",
  "isDigest",
  "isRecord",
  "normalizeOntologyProfile",
  "parseAnnotation",
  "parseFormatVersion",
  "parseOntologyProfile",
  "parseStrictIJson",
  "pinsDigestOf",
  "projectProfileAdmissionEntry",
  "resolveAnnotations",
  "scanJsonDuplicateKeys",
  "signMessage",
  "sortDiagnostics",
  "splitDecimal",
  "subjectKeyOf",
  "syncVisibleReceipt",
  "upsertRelationEdge",
  "validateOntologyProfile",
  "validateProfileExtraction",
  "verifyMessage",
  "verifyProfileBundle",
  "withCorpusHeadFence",
  "writeDurable",
]);

// Frozen, sorted type export surface of `@sentropic/engram/authoring`.
const EXPECTED_TYPE_EXPORTS: readonly string[] = Object.freeze([
  "CanonicalProfileBundle",
  "Digest",
  "EngramDiagnostic",
  "EvidenceObservation",
  "Extraction",
  "FormulaDoc",
  "FormulaPin",
  "GraphEdge",
  "GraphNode",
  "ModelAttribute",
  "NormalizedOntologyProfile",
  "NormalizedProjectConfig",
  "OntologyPayload",
  "Pin",
  "ProfileVersionIndex",
  "ProfileVersionPin",
  "ProfileVersionRegistration",
  "RegistryEnvelope",
  "Result",
]);

// Frozen, sorted runtime export surface of `@sentropic/engram/authoring/xml`.
// Derived strictly from the diagram-pivot XML imports actually used by `src/refstd/**`.
const EXPECTED_XML_RUNTIME_EXPORTS: readonly string[] = Object.freeze([
  "NamespaceBindings",
  "READ_BOUNDS",
  "XML_QNAME",
  "XML_SPACE",
  "readXml",
  "writeXml",
]);

// Frozen, sorted type export surface of `@sentropic/engram/authoring/xml`.
const EXPECTED_XML_TYPE_EXPORTS: readonly string[] = Object.freeze([
  "XmlAttribute",
  "XmlElement",
  "XmlNode",
]);

function extractSpecifiers(content: string, fileName = "scan.ts"): string[] {
  const source = ts.createSourceFile(fileName, content, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
  const specifiers: string[] = [];
  const push = (expr: ts.Expression | undefined): void => {
    if (expr !== undefined && ts.isStringLiteralLike(expr)) specifiers.push(expr.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) push(node.arguments[0]);
      else if (ts.isIdentifier(node.expression) && node.expression.text === "require") push(node.arguments[0]);
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg) && ts.isStringLiteralLike(arg.literal)) specifiers.push(arg.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...new Set(specifiers)];
}

function extractExportedTypeNames(content: string, fileName = SURFACE_PATH): string[] {
  const source = ts.createSourceFile(fileName, content, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
  const names: string[] = [];
  for (const stmt of source.statements) {
    if (!ts.isExportDeclaration(stmt) || !stmt.exportClause || !ts.isNamedExports(stmt.exportClause)) continue;
    for (const element of stmt.exportClause.elements) {
      if (stmt.isTypeOnly || element.isTypeOnly) names.push(element.name.text);
    }
  }
  return [...new Set(names)].sort();
}

function walkTsFiles(absDir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(absDir).sort()) {
    const full = join(absDir, name);
    if (statSync(full).isDirectory()) out.push(...walkTsFiles(full));
    else if (name.endsWith(".ts")) out.push(full);
  }
  return out;
}

function findDisallowedCoreImport(relFile: string, domainDir: string, specifier: string): string | null {
  if (specifier.startsWith(".")) {
    const resolved = posix.normalize(posix.join(posix.dirname(relFile), specifier));
    if (resolved.startsWith(`${domainDir}/`)) return null;
    if (ALLOWED_SURFACE_TARGETS.has(resolved)) return null;
    return `${relFile}: ${specifier} (-> ${resolved})`;
  }
  if (specifier === "@sentropic/engram" || specifier.startsWith("@sentropic/engram/")) {
    return specifier === SURFACE_PACKAGE_SPECIFIER || specifier === XML_SURFACE_PACKAGE_SPECIFIER
      ? null
      : `${relFile}: ${specifier}`;
  }
  return null;
}

describe("core authoring surface (./authoring)", () => {
  it("keeps the frozen export lists strictly sorted", () => {
    expect([...EXPECTED_RUNTIME_EXPORTS].sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);
    expect([...EXPECTED_TYPE_EXPORTS].sort()).toEqual(EXPECTED_TYPE_EXPORTS);
    expect([...EXPECTED_XML_RUNTIME_EXPORTS].sort()).toEqual(EXPECTED_XML_RUNTIME_EXPORTS);
    expect([...EXPECTED_XML_TYPE_EXPORTS].sort()).toEqual(EXPECTED_XML_TYPE_EXPORTS);
  });

  it("declares the ./authoring and ./authoring/xml subpaths in package.json and registers them in both tsup entry maps", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      exports?: Record<string, unknown>;
      files?: string[];
    };
    expect(pkg.exports?.[SURFACE_SUBPATH]).toEqual({
      types: "./dist/authoring.d.ts",
      import: "./dist/authoring.js",
    });
    expect(pkg.exports?.[XML_SURFACE_SUBPATH]).toEqual({
      types: "./dist/authoring/xml.d.ts",
      import: "./dist/authoring/xml.js",
    });
    expect(pkg.files).toContain("dist");
    const tsup = readFileSync(join(root, "tsup.config.ts"), "utf8");
    expect(tsup.includes('authoring: "src/authoring/index.ts"')).toBe(true);
    expect(tsup.includes('"authoring/xml": "src/authoring/xml.ts"')).toBe(true);
  });

  it("exposes exactly the frozen runtime and type export lists from src/authoring/index.ts", async () => {
    const barrel = (await import("../src/authoring/index.js")) as Record<string, unknown>;
    expect(Object.keys(barrel).sort()).toEqual([...EXPECTED_RUNTIME_EXPORTS]);
    const source = readFileSync(join(root, SURFACE_PATH), "utf8");
    expect(extractExportedTypeNames(source)).toEqual([...EXPECTED_TYPE_EXPORTS]);
  });

  it("exposes exactly the frozen runtime and type export lists from src/authoring/xml.ts", async () => {
    const barrel = (await import("../src/authoring/xml.js")) as Record<string, unknown>;
    expect(Object.keys(barrel).sort()).toEqual([...EXPECTED_XML_RUNTIME_EXPORTS]);
    const source = readFileSync(join(root, XML_SURFACE_PATH), "utf8");
    expect(extractExportedTypeNames(source, XML_SURFACE_PATH)).toEqual([...EXPECTED_XML_TYPE_EXPORTS]);
  });

  it("detects every import form in the static scanner self-test", () => {
    const sample = [
      'import "../ontology-profile.js";',
      'import type { Pin } from "../ontology-guardian/types.js";',
      'export { x } from "../profile-bundle.js";',
      'const a = require("../refstd/datatype-builtins.js");',
      'const b = import("../authoring/archimate-authority.js");',
      'type C = import("@sentropic/engram/profile-bundle").ProfileBundleV1;',
      'import { ok } from "../authoring/index.js";',
      'import { ok2 } from "@sentropic/engram/authoring";',
      'import { ok3 } from "../authoring/xml.js";',
      'import { ok4 } from "@sentropic/engram/authoring/xml";',
      'import { local } from "./local.js";',
      'import { z } from "zod";',
      "void [a, b, ok, ok2, ok3, ok4, local, z];",
    ].join("\n");
    const violations = extractSpecifiers(sample)
      .map((spec) => findDisallowedCoreImport("src/togaf/sample.ts", "src/togaf", spec))
      .filter((v): v is string => v !== null);
    expect(violations).toEqual([
      "src/togaf/sample.ts: ../ontology-profile.js (-> src/ontology-profile.js)",
      "src/togaf/sample.ts: ../ontology-guardian/types.js (-> src/ontology-guardian/types.js)",
      "src/togaf/sample.ts: ../profile-bundle.js (-> src/profile-bundle.js)",
      "src/togaf/sample.ts: ../refstd/datatype-builtins.js (-> src/refstd/datatype-builtins.js)",
      "src/togaf/sample.ts: ../authoring/archimate-authority.js (-> src/authoring/archimate-authority.js)",
      "src/togaf/sample.ts: @sentropic/engram/profile-bundle",
    ]);
  });

  it("routes every import from src/togaf/**, src/manufactured/**, src/fragrance/** and src/refstd/** into core only through src/authoring/index.ts", () => {
    const violations: string[] = [];
    for (const domainDir of DOMAIN_DIRS) {
      const files = walkTsFiles(join(root, domainDir));
      expect(files.length).toBeGreaterThan(0);
      for (const fullPath of files) {
        const relFile = fullPath.slice(root.length + 1).replaceAll("\\", "/");
        const content = readFileSync(fullPath, "utf8");
        for (const specifier of extractSpecifiers(content, relFile)) {
          const violation = findDisallowedCoreImport(relFile, domainDir, specifier);
          if (violation !== null) violations.push(violation);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
