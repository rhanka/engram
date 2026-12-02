import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  admitProactiveEvent,
  analyzeProactiveRole,
  canSignArtifactKind,
  decideStageTwo,
  evaluateActorCapabilities,
  isAmbiguousTopTwo,
  parseSubagentAddress,
  readClockMs,
  recordHarnessDecisionAndSerializeOverlay,
  regenerateOverlayIfTampered,
  resolveSubagentRoleInheritance,
  upsertRoleOntologyGraph,
  verifyArchiV1Unchanged,
  D18_POLICY_ENVELOPE_PATH,
  H2A_AUTHORITY_MATRIX,
  H2A_CANONICAL_TEMPLATE_IDS,
  H2A_LINEAGE_ID,
  H2A_MANDATE_SIGNER_ROLES,
  PROACTIVE_ROLE_DIAGNOSTIC_CODES,
} from "../src/h2a-lineage/index.js";
import * as barrel from "../src/h2a-lineage/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Closed runtime surface of `@sentropic/engram/h2a-lineage`, sorted.
// Test ledger reset stays out: tests reach `__resetHarnessTestLedgers`
// through the deep module path, never through the packed subpath.
const EXPECTED_RUNTIME_EXPORTS: readonly string[] = Object.freeze([
  "D18_POLICY_ENVELOPE_PATH",
  "H2A_ARCHI_ALLOWED_TARGETS",
  "H2A_ARTIFACT_KINDS",
  "H2A_AUTHORITY_KEYS",
  "H2A_AUTHORITY_MATRIX",
  "H2A_CANONICAL_TEMPLATE_IDS",
  "H2A_EXTERNAL_TRACK_SKILL_ANCHORS",
  "H2A_GENERIC_HARNESS_SKILLS",
  "H2A_GUARD_DIAGNOSTIC_CODES",
  "H2A_HARNESS_TEMPLATE_ID",
  "H2A_LINEAGE_ID",
  "H2A_MANDATE_SIGNER_ROLES",
  "H2A_METAMODEL_VERSION",
  "H2A_OWNED_SKILLS",
  "H2A_REGISTRATION_RIGHT",
  "H2A_ROLES",
  "H2A_ROLES_TEMPLATE_ID",
  "H2A_SKILL_PACKAGE_OWNERS",
  "H2A_SOLE_AUTHOR_PROVIDER",
  "H2A_TRACK_ALLOWED_RELATIONS",
  "H2A_TRACK_COUPLED_H2A_SKILLS",
  "HARNESS_ALLOWED_SLICES",
  "HARNESS_MIN_RANKS",
  "HARNESS_RULE_KINDS",
  "HARNESS_STAGE_CEILINGS",
  "HARNESS_TIERS",
  "HARNESS_VERIFICATION_CATEGORIES",
  "MASTER_ALLOWED_GLOBS",
  "MASTER_CATEGORIES",
  "MASTER_D10_ALLOW",
  "MASTER_FORBIDDEN_PATHS",
  "MASTER_MIN_RANK",
  "MASTER_SLICES",
  "MASTER_STAGE_CEILING",
  "MASTER_WRAPPERS",
  "OVERLAY_DIAGNOSTIC_CODES",
  "PROACTIVE_ARTIFACT_CLASSES",
  "PROACTIVE_PATH_CLASSES",
  "PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS",
  "PROACTIVE_ROLE_DIAGNOSTIC_CODES",
  "PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS",
  "PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS",
  "PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS",
  "PROACTIVE_ROLE_TOP1_FLOOR_BPS",
  "PROACTIVE_STAGE1_BASE_AGENTS_BPS",
  "PROACTIVE_STAGE1_CODE_AGENTS_BPS",
  "PROACTIVE_STAGE1_CONDUCTOR_BPS",
  "PROACTIVE_STAGE1_CONTROL_BPS",
  "PROACTIVE_STAGE1_EXECUTIF_BPS",
  "PROACTIVE_STAGE1_MANDATAIRE_BPS",
  "PROACTIVE_TIEBREAK_REFUSAL_CODES",
  "PROACTIVE_TIEBREAK_ROLES",
  "PROACTIVE_VERIFICATION_CATEGORIES",
  "RULES_SLICE_DIAGNOSTIC_CODES",
  "SUBAGENT_ADDRESS_RE",
  "SUBAGENT_ADDRESS_SEPARATOR",
  "SUBAGENT_INHERITED_ROLE",
  "admitProactiveContext",
  "admitProactiveEvent",
  "analyzeProactiveRole",
  "canSignArtifactKind",
  "containsTrackReference",
  "createRulesSliceProvider",
  "decideStageTwo",
  "evaluateActorCapabilities",
  "evaluateAiAutonomyCeiling",
  "evaluateAllowedDevScope",
  "evaluateCommandWrappers",
  "evaluateD10Policy",
  "evaluateD18Slices",
  "evaluateForbiddenPaths",
  "evaluateVerificationCategories",
  "isAmbiguousTopTwo",
  "isNarrowingChild",
  "isPathEscape",
  "isPureControlActivity",
  "isUnassignedTrigger",
  "parseSubagentAddress",
  "readClockMs",
  "recordHarnessDecisionAndSerializeOverlay",
  "regenerateOverlayIfTampered",
  "resolveProactiveRole",
  "resolveSubagentRoleInheritance",
  "scoreProactiveRoles",
  "touchesForbiddenPaths",
  "upsertRoleOntologyGraph",
  "verifyArchiV1Unchanged",
]);

// Closed type surface of `@sentropic/engram/h2a-lineage`, sorted.
const EXPECTED_TYPE_EXPORTS: readonly string[] = Object.freeze([
  "AdmittedActivity",
  "AdmittedClock",
  "AdmittedContext",
  "AdmittedEvent",
  "AdmittedRuleScope",
  "AdmittedTemplateRef",
  "AdmittedTieBreak",
  "AnalyzeProactiveRoleResult",
  "AnalyzeProactiveRoleValue",
  "AutonomyCeiling",
  "D18OverlayProjection",
  "DecisionNodeId",
  "EngramTxId",
  "EvaluateActorCapabilitiesResult",
  "H2AArtifactKind",
  "H2AAuthorityKey",
  "H2AMandateSignerRole",
  "H2AMandateTrustRootPort",
  "H2ARole",
  "H2AWireMandateEnvelope",
  "H2aActorCapabilityInput",
  "H2aCanonicalTemplateId",
  "H2aCompositionPinInput",
  "H2aEngramHarnessLinkSidecarV1",
  "H2aGuardDiagnostic",
  "H2aGuardDiagnosticCode",
  "H2aOverlayLinkEntry",
  "H2aParentActorInput",
  "H2aRoleTieBreakPortV1",
  "H2aSeedGraphEdge",
  "H2aSeedGraphNode",
  "H2aSkillPackageOwner",
  "H2aSubagentBindingInput",
  "H2aTemplateEnvelopeRef",
  "HarnessAllowedSlice",
  "HarnessOverlayDecision",
  "HarnessOverlayOptions",
  "HarnessRuleKind",
  "HarnessTier",
  "LineageRegistryClock",
  "LineageRegistryProvenance",
  "LineageRegistryStore",
  "MetamodelDiagnostic",
  "MetamodelPrivacyContext",
  "OntologyTemplateEnvelopeRef",
  "OverlayCode",
  "OverlayDiagnostic",
  "OverlayDiagnosticCode",
  "ParseSubagentAddressResult",
  "ProactiveRoleDiagnosticCode",
  "ProactiveRoleProposalV1",
  "ProactiveRoleReceiptV1",
  "ProactiveRoleRefusal",
  "ProactiveRoleScores",
  "ProactiveTieBreakCandidateV1",
  "ProactiveTieBreakRefusalCode",
  "ProactiveTieBreakRequestV1",
  "ProactiveTieBreakVerdictV1",
  "ProposalId",
  "ProposedRuleScopeV1",
  "RecordHarnessDecisionInput",
  "RecordHarnessDecisionResult",
  "ResolveSubagentRoleResult",
  "ResolvedProactiveRole",
  "RulesHarnessRuleInput",
  "RulesSliceDiagnosticCode",
  "RulesSliceRefusal",
  "RulesSliceSnapshotInput",
  "SerializedH2aHarnessOverlayV1",
  "Sha256Digest",
  "SignedH2AMandateWireEnvelope",
  "StageTwoOutcome",
  "UpsertH2aOntologyGraphInput",
  "UpsertH2aOntologyGraphOptions",
  "UpsertH2aOntologyGraphResult",
  "VerifyArchiV1Result",
]);

function extractExportedTypeNames(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(/export\s+type\s*\{([\s\S]*?)\}/g)) {
    for (const part of (match[1] ?? "").split(",")) {
      const trimmed = part.trim();
      if (trimmed.length === 0) continue;
      const tokens = trimmed.match(/\w+/g) ?? [];
      const last = tokens[tokens.length - 1] ?? "";
      if (last.length > 0) names.push(last);
    }
  }
  return [...new Set(names)].sort();
}

describe("the packed tarball exports ./h2a-lineage with its types, and the L0 closure imports nothing from src/h2a-lineage", () => {
describe("the packed tarball exports ./h2a-lineage with its types", () => {
  it("declares the ./h2a-lineage subpath with types and ESM import", () => {
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      readonly exports?: Record<string, unknown>;
    };
    // Kills mutant: types or import dropped, or dist file renamed.
    expect(manifest.exports?.["./h2a-lineage"]).toEqual({
      types: "./dist/h2a-lineage.d.ts",
      import: "./dist/h2a-lineage.js",
    });
  });

  it("registers the h2a-lineage entry in both tsup maps", () => {
    const config = readFileSync(join(root, "tsup.config.ts"), "utf8");
    const entry = '"h2a-lineage": "src/h2a-lineage/index.ts"';
    // Kills mutant: entry missing from the ESM map or the CJS map.
    expect(config.split(entry).length - 1).toBe(2);
  });

  it("exposes the closed h2a-lineage runtime surface through the barrel", async () => {
    const barrel = (await import("../src/h2a-lineage/index.js")) as Record<string, unknown>;
    // Kills mutant: a runtime export added, removed or renamed on the subpath.
    expect(Object.keys(barrel).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS);
  });

  it("exposes the closed h2a-lineage type surface through the barrel", () => {
    const source = readFileSync(join(root, "src/h2a-lineage/index.ts"), "utf8");
    // Kills mutant: a type export dropped (ProposalId, HarnessOverlayDecision) or added.
    expect(extractExportedTypeNames(source)).toEqual([...EXPECTED_TYPE_EXPORTS]);
  });

  it("compiles a consumer importing every barrel type", () => {
    const targetPath = join(root, "src/h2a-lineage/index.ts");
    const tsconfigPath = join(root, "tsconfig.json");
    const cfg = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, dirname(tsconfigPath));
    const consumerPath = join(root, "src/h2a-lineage/__type-consumer-check.ts");
    const imports = [...EXPECTED_TYPE_EXPORTS].join(",\n  ");
    const consumerText = `import type {\n  ${imports},\n} from "./index.js";\ntype Consumed = [\n  ${[...EXPECTED_TYPE_EXPORTS].map((name) => `${name}`).join(",\n  ")},\n];\nexport type { Consumed };\n`;
    const compileWith = (overrideText?: string) => {
      const options: ts.CompilerOptions = { ...parsed.options, types: ["node"], noEmit: true };
      const host = ts.createCompilerHost(options);
      const orig = host.getSourceFile.bind(host);
      host.getSourceFile = (fileName, lang, onErr, create) => {
        if (fileName === consumerPath && overrideText !== undefined) {
          return ts.createSourceFile(fileName, overrideText, lang, true);
        }
        return orig(fileName, lang, onErr, create);
      };
      const program = ts.createProgram([consumerPath, targetPath], options, host);
      return ts
        .getPreEmitDiagnostics(program, program.getSourceFile(consumerPath))
        .filter((d) => d.file?.fileName === consumerPath);
    };
    // All 76 types resolve through the barrel.
    expect(compileWith(consumerText)).toEqual([]);
    // Negative control: a missing name fails, so the harness detects a dropped export.
    const missing = compileWith(
      `import type { __MissingH2aType__ } from "./index.js";\nexport type X = __MissingH2aType__;\n`,
    );
    expect(missing.length).toBeGreaterThan(0);
    // Negative control: an extra name in the expected list would fail the inventory above.
    expect([...EXPECTED_TYPE_EXPORTS]).toHaveLength(76);
  });

  it("keeps the packed surface free of the test-only ledger reset and the moved proof helper", () => {
    // Kills mutant: __resetHarnessTestLedgers or brandsAreRequired re-exported.
    expect("brandsAreRequired" in barrel).toBe(false);
    expect("__resetHarnessTestLedgers" in barrel).toBe(false);
    expect(Object.keys(barrel as Record<string, unknown>).sort()).toEqual([
      ...EXPECTED_RUNTIME_EXPORTS,
    ]);
  });

  it("proves barrel brands at compile time through the src proof", () => {
    const targetPath = join(root, "src/h2a-lineage/index.ts");
    const tsconfigPath = join(root, "tsconfig.json");
    const source = readFileSync(targetPath, "utf8");
    const proofStart = source.indexOf("function __h2aLineageBrandProof(");
    expect(proofStart).toBeGreaterThan(0);
    const lines = source.split("\n");
    const expectedErrorLines: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i]!.includes("// @ts-expect-error")) expectedErrorLines.push(i + 2);
    }
    expect(expectedErrorLines).toHaveLength(4);
    const cfg = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, dirname(tsconfigPath));
    const compile = (overrideText?: string) => {
      const options: ts.CompilerOptions = { ...parsed.options, types: ["node"], noEmit: true };
      const host = ts.createCompilerHost(options);
      if (overrideText !== undefined) {
        const orig = host.getSourceFile.bind(host);
        host.getSourceFile = (fileName, lang, onErr, create) =>
          fileName === targetPath
            ? ts.createSourceFile(fileName, overrideText, lang, true)
            : orig(fileName, lang, onErr, create);
      }
      const prog = ts.createProgram([targetPath], options, host);
      return ts
        .getPreEmitDiagnostics(prog, prog.getSourceFile(targetPath))
        .filter((d) => d.file?.fileName === targetPath);
    };
    expect(compile()).toEqual([]);
    const stripped = source.replace(/^\s*\/\/ @ts-expect-error.*$/gm, "  // stripped");
    const strippedDiags = compile(stripped);
    const actualErrorLines = strippedDiags
      .map((d) => (d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : -1))
      .sort((x, y) => x - y);
    expect(actualErrorLines).toEqual(expectedErrorLines);
    expect(strippedDiags.every((d) => d.code === 2322 || d.code === 2345)).toBe(true);
  });

  it("answers the closed registration vocabulary with literal values", () => {
    // Kills mutant: lineage id, template pair or signer pair changed.
    expect(H2A_LINEAGE_ID).toBe("h2a");
    expect(H2A_CANONICAL_TEMPLATE_IDS).toEqual([
      "sentropic.h2a-roles-and-activities",
      "sentropic.h2a-harness-and-skills",
    ]);
    expect(H2A_MANDATE_SIGNER_ROLES).toEqual(["PRINCIPAL", "EXECUTIF"]);
    expect(H2A_AUTHORITY_MATRIX.MANDATE).toEqual(["PRINCIPAL", "EXECUTIF"]);
    expect(canSignArtifactKind("PRINCIPAL", "MANDATE")).toBe(true);
    expect(canSignArtifactKind("CONTROL", "MANDATE")).toBe(false);
    expect(canSignArtifactKind("PRINCIPAL", "BOGUS")).toBe(false);
    expect(canSignArtifactKind(42, "MANDATE")).toBe(false);
    expect(D18_POLICY_ENVELOPE_PATH).toBe(".h2a/policies/d18-readonly-slices.v1.json");
  });

  it("reads the injected clock with a literal instant", () => {
    // Kills mutant: wall-clock read or ms derivation changed.
    expect(readClockMs({ now: () => "2026-05-01T10:00:00.000Z" })).toEqual({
      iso: "2026-05-01T10:00:00.000Z",
      ms: 1777629600000,
    });
  });

  it("gates Stage-2 on the independent floor and margin alternatives", () => {
    // Kills mutant: floor 4_500 or margin 1_500 moved by one.
    expect(isAmbiguousTopTwo(4500, 4499)).toBe(true);
    expect(isAmbiguousTopTwo(6000, 4501)).toBe(true);
    expect(isAmbiguousTopTwo(4499, 0)).toBe(false);
    expect(isAmbiguousTopTwo(4500, 4500)).toBe(false);
    expect(isAmbiguousTopTwo(6000, 4500)).toBe(false);
    expect(isAmbiguousTopTwo(1.5, 0)).toBe(false);
  });

  it("reads the barrel entry once and never throws past the entry", () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    let out: ReturnType<typeof admitProactiveEvent> | undefined;
    expect(() => {
      out = admitProactiveEvent(proxy);
    }).not.toThrow(); // Kills mutant: direct property reads bypassing the entry
    expect(out?.ok).toBe(false);
    if (out !== undefined && !out.ok) {
      expect(out.refusal.code).toBe("PROACTIVE_ROLE_INVALID_SCHEMA");
      expect(PROACTIVE_ROLE_DIAGNOSTIC_CODES).toContain(out.refusal.code);
    }
  });

  it("tables the revoked-Proxy probe over every unknown-taking barrel entry", async () => {
    const { default: deepAnalyzer } = await import("../src/h2a-lineage/proactive-role-analyzer.js");
    const { default: deepSerializer } = await import(
      "../src/h2a-lineage/harness-overlay-serializer.js"
    ).catch(() => ({ default: undefined }) as { default?: unknown });
    void deepAnalyzer;
    void deepSerializer;
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    // admitProactiveEvent refuses the revoked proxy without throwing.
    expect(() => admitProactiveEvent(proxy)).not.toThrow();
    expect(admitProactiveEvent(proxy).ok).toBe(false);
    // analyzeProactiveRole threads the same entry and refuses without throwing.
    const analyzed = (await import("../src/h2a-lineage/proactive-role-analyzer.js")).analyzeProactiveRole(
      proxy,
      proxy,
    );
    expect(analyzed.ok).toBe(false);
    // recordHarnessDecisionAndSerializeOverlay refuses unknown input without throwing.
    expect(() => recordHarnessDecisionAndSerializeOverlay(proxy, {})).not.toThrow();
    expect(recordHarnessDecisionAndSerializeOverlay(proxy, {}).status).toBe("refused");
  });

  it("keeps every 4-E1 to 4-E3 entry reachable through the one subpath", async () => {
    for (const entry of [
      parseSubagentAddress,
      resolveSubagentRoleInheritance,
      evaluateActorCapabilities,
      verifyArchiV1Unchanged,
      upsertRoleOntologyGraph,
      analyzeProactiveRole,
      decideStageTwo,
      recordHarnessDecisionAndSerializeOverlay,
      regenerateOverlayIfTampered,
    ]) {
      expect(typeof entry).toBe("function");
    }
    // Barrel entries are pure re-exports: identity against the deep modules.
    const deepContracts = await import("../src/h2a-lineage/contracts.js");
    const deepAnalyzer = await import("../src/h2a-lineage/proactive-role-analyzer.js");
    const deepSerializer = await import("../src/h2a-lineage/harness-overlay-serializer.js");
    const deepOntology = await import("../src/h2a-lineage/upsert-role-ontology.js");
    expect(barrel.canSignArtifactKind).toBe(deepContracts.canSignArtifactKind);
    expect(barrel.admitProactiveEvent).toBe(deepAnalyzer.admitProactiveEvent);
    expect(barrel.analyzeProactiveRole).toBe(deepAnalyzer.analyzeProactiveRole);
    expect(barrel.recordHarnessDecisionAndSerializeOverlay).toBe(
      deepSerializer.recordHarnessDecisionAndSerializeOverlay,
    );
    expect(barrel.upsertRoleOntologyGraph).toBe(deepOntology.upsertRoleOntologyGraph);
  });
});

describe("the L0 closure imports nothing from src/h2a-lineage", () => {
  function extractSpecifiers(content: string): string[] {
    const source = ts.createSourceFile("scan.ts", content, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS);
    const specifiers: string[] = [];
    const push = (expr: ts.Expression | undefined): void => {
      if (expr !== undefined && ts.isStringLiteralLike(expr)) specifiers.push(expr.text);
    };
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node)) {
        if (ts.isStringLiteralLike(node.moduleSpecifier)) specifiers.push(node.moduleSpecifier.text);
      } else if (ts.isExportDeclaration(node)) {
        if (node.moduleSpecifier !== undefined && ts.isStringLiteralLike(node.moduleSpecifier)) {
          specifiers.push(node.moduleSpecifier.text);
        }
      } else if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) push(node.arguments[0]);
        else if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
          push(node.arguments[0]);
        }
      } else if (ts.isImportTypeNode(node)) {
        const arg = node.argument;
        if (ts.isLiteralTypeNode(arg) && ts.isStringLiteralLike(arg.literal)) {
          specifiers.push(arg.literal.text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return [...new Set(specifiers)];
  }

  function walk(dir: string, out: string[]): void {
    for (const name of readdirSync(dir).sort()) {
      if (name === "node_modules" || name === "dist") continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, out);
      else if (name.endsWith(".ts")) out.push(path);
    }
  }

  function isH2aLineageSpecifier(specifier: string): boolean {
    return specifier.includes("src/h2a-lineage") || specifier === "@sentropic/engram/h2a-lineage";
  }

  it("extracts every syntactic edge form", () => {
    // Scanner self-test with planted edges: side-effect, require, deep subpath.
    expect(extractSpecifiers(`import "../src/h2a-lineage/index.js";`)).toEqual([
      "../src/h2a-lineage/index.js",
    ]);
    expect(extractSpecifiers(`const m = require("../src/h2a-lineage/index.js");\nvoid m;`)).toEqual([
      "../src/h2a-lineage/index.js",
    ]);
    expect(
      extractSpecifiers(`import { x } from "../src/h2a-lineage/contracts.js";\nvoid x;`),
    ).toEqual(["../src/h2a-lineage/contracts.js"]);
    expect(extractSpecifiers(`import { x } from "./clean.js";\nvoid x;`)).toEqual(["./clean.js"]);
  });

  it("holds no h2a-lineage edge in engram-memory sources", () => {
    const memoryRoot = join(root, "engram-memory");
    const files: string[] = [];
    walk(memoryRoot, files);
    expect(files.length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const specifier of extractSpecifiers(content)) {
        if (isH2aLineageSpecifier(specifier)) {
          violations.push(`${file}: ${specifier}`);
        }
      }
    }
    // Kills mutant: an L0 module reaching into the product lineage tree.
    expect(violations).toEqual([]);
    const manifest = JSON.parse(
      readFileSync(join(memoryRoot, "package.json"), "utf8"),
    ) as { readonly dependencies?: Record<string, string> };
    expect(manifest.dependencies ?? {}).toEqual({
      "better-sqlite3": "^12.11.1",
      "fs-ext": "^2.1.1",
      pg: "^8.23.0",
    });
  });
});
});

describe("the three routes of S4:915 are mirrored in S6A section 2.2 and the engram/cluster-mesh contract note", () => {
  const PROPOSALS = {
    method: "GET",
    path: "/memory/v1/h2a/proactive-role-proposals",
  } as const;
  const DECISIONS = {
    method: "POST",
    path: "/memory/v1/h2a/harness-decisions",
  } as const;
  const EXPORT = {
    method: "POST",
    path: "/memory/v1/serialization/export",
    kind: "kind: 'h2a-harness-overlay'",
  } as const;
  const HOLD_MARKERS = /waiting for a dossier|pending owner dossier|gated on|\(F3\)/;

  function sectionOf(doc: string, start: string, end: string): string {
    const from = doc.indexOf(start);
    expect(from).toBeGreaterThanOrEqual(0);
    const stop = doc.indexOf(end, from + start.length);
    expect(stop).toBeGreaterThan(from);
    return doc.slice(from, stop);
  }

  function s6aSection22(): string {
    const doc = readFileSync(
      join(root, "spec/SPEC_ENGRAM_CLUSTER_MESH_MEMORY_ACCESS_AND_MCP_WIRING.md"),
      "utf8",
    );
    return sectionOf(doc, "### 2.2 Complete Endpoint and Port Surface", "### 2.3 ");
  }

  function contractNote(): string {
    const doc = readFileSync(join(root, "spec/memory/contracts/engram-cluster-mesh.md"), "utf8");
    const from = doc.indexOf("### 2.4 `h2a` lineage route mirror");
    expect(from).toBeGreaterThanOrEqual(0);
    const stop = doc.indexOf("\n## ", from + 1);
    return stop < 0 ? doc.slice(from) : doc.slice(from, stop);
  }

  function s6aRows(): string[] {
    return s6aSection22()
      .split("\n")
      .filter((candidate) => candidate.startsWith("| "));
  }

  function fullBullets(note: string): string[] {
    const out: string[] = [];
    let current = "";
    for (const line of note.split("\n")) {
      if (line.startsWith("- ")) {
        if (current.length > 0) out.push(current);
        current = line;
      } else if (current.length > 0 && (line.startsWith("  ") || line.trim().length === 0)) {
        current += `\n${line}`;
      } else {
        if (current.length > 0) {
          out.push(current);
          current = "";
        }
      }
    }
    if (current.length > 0) out.push(current);
    return out;
  }

  function s6aRowFor(path: string, kind?: string): string {
    const row = s6aRows().find(
      (candidate) =>
        candidate.includes(`\`${path}\``) &&
        (kind === undefined || candidate.includes(kind)),
    );
    expect(row).toBeDefined();
    return row ?? "";
  }

  function noteBulletFor(path: string): string {
    const bullet = fullBullets(contractNote()).find((candidate) => candidate.includes(path));
    expect(bullet).toBeDefined();
    return bullet ?? "";
  }

  it.each([[PROPOSALS], [DECISIONS], [EXPORT]])(
    "mirrors %o in S6A section 2.2",
    (route: { readonly method: string; readonly path: string }) => {
      // Kills mutant: a mirrored route dropped from the section table, and
      // the overlay-kind export folded back into the generic export row.
      const line = s6aRowFor(route.path, route.path === EXPORT.path ? EXPORT.kind : undefined);
      expect(line).toContain(`\`${route.method}\``);
      if (route.path === EXPORT.path) expect(line).toContain(EXPORT.kind);
    },
  );

  it("leaves the S6A proposals row with no dossier hold", () => {
    // Full-row scope: hold wording on a wrapped line still fails.
    const line = s6aRowFor(PROPOSALS.path);
    // Kills mutant: the S4-e unblock re-marked as waiting.
    expect(line).not.toMatch(HOLD_MARKERS);
  });

  it.each([[PROPOSALS], [DECISIONS], [EXPORT]])(
    "mirrors %o in the engram/cluster-mesh contract note",
    (route: { readonly method: string; readonly path: string }) => {
      // Full-bullet scope: the kind and the route share one bullet.
      const bullet = noteBulletFor(route.path);
      expect(bullet).toContain(`\`${route.method} ${route.path}\``);
      if (route.path === EXPORT.path) expect(bullet).toContain(EXPORT.kind);
    },
  );

  it("leaves the contract proposals bullet with no dossier hold", () => {
    // Full-bullet scope: hold wording on the second wrapped line still fails.
    const bullet = noteBulletFor(PROPOSALS.path);
    // Kills mutant: the S4-e unblock re-marked as waiting.
    expect(bullet).not.toMatch(HOLD_MARKERS);
  });

  it("mirrors the S4:715 proposals rights in both documents", () => {
    // Kills mutant: 'memory:read' flipped to 'memory:write' (M9).
    for (const text of [s6aRowFor(PROPOSALS.path), noteBulletFor(PROPOSALS.path)]) {
      expect(text).toContain("authenticated_unassigned_d16");
      expect(text).toContain("`mandateEnvelope === null`");
      expect(text).toContain("(tenantId, workspaceId)");
      expect(text).toContain("H2AEnvelope<H2AMandate>");
      expect(text).toContain("'memory:read'");
      expect(text).toContain("'h2a:proactive-role:read'");
      expect(text).not.toContain("'memory:write'");
    }
  });

  it("mirrors the S4:716 decision rights in both documents", () => {
    for (const text of [s6aRowFor(DECISIONS.path), noteBulletFor(DECISIONS.path)]) {
      expect(text).toContain("`Idempotency-Key`");
      expect(text).toContain("16..256");
      expect(text).toContain("`=== body.idempotencyKey`");
      expect(text).toContain("'harness:decision:write'");
      expect(text).toContain("PRINCIPAL");
      expect(text).toContain("EXECUTIF");
      expect(text).toContain("d18-non-memory-slice-policy");
      expect(text).toContain("tier === 'repo'");
    }
  });

  it("keeps the decision signer pair scoped to the repo policy case", () => {
    // The pair is not unconditional: it applies through verifyH2APolicyEnvelopeV1 on the repo case.
    for (const text of [s6aRowFor(DECISIONS.path), noteBulletFor(DECISIONS.path)]) {
      expect(text).toContain("verifyH2APolicyEnvelopeV1");
    }
  });

  it("mirrors the S4:717 export rights in both documents", () => {
    for (const text of [s6aRowFor(EXPORT.path, EXPORT.kind), noteBulletFor(EXPORT.path)]) {
      expect(text).toContain("'serialization:export'");
      expect(text).toContain("'harness:decision:write'");
      expect(text).toContain(EXPORT.kind);
      expect(text).toContain("<= 64 KiB");
      expect(text).toContain("<= 512 KiB");
    }
  });

  it("cites the S4 route rows with the envelope form", () => {
    const s6a = s6aSection22();
    const note = contractNote();
    expect(s6a).toContain("S4:715");
    expect(s6a).toContain("S4:716");
    expect(s6a).toContain("S4:717");
    expect(note).toContain("S4:715");
    expect(note).toContain("S4:716");
    expect(note).toContain("S4:717");
    for (const text of [s6aRowFor(PROPOSALS.path), noteBulletFor(PROPOSALS.path)]) {
      expect(text).toContain("H2AEnvelope<H2AMandate>");
    }
  });
});
