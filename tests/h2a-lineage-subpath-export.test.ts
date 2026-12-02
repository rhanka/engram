import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  admitProactiveEvent,
  analyzeProactiveRole,
  brandsAreRequired,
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
  type DecisionNodeId,
  type EngramTxId,
  type H2ARole,
  type ProposalId,
} from "../src/h2a-lineage/index.js";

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
  "SUBAGENT_ADDRESS_RE",
  "SUBAGENT_ADDRESS_SEPARATOR",
  "SUBAGENT_INHERITED_ROLE",
  "admitProactiveContext",
  "admitProactiveEvent",
  "analyzeProactiveRole",
  "brandsAreRequired",
  "canSignArtifactKind",
  "containsTrackReference",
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

  it("keeps proposal, decision and ledger brands nominal through the barrel", () => {
    brandsAreRequired();
    const takeRole = (role: H2ARole): H2ARole => role;
    expect(takeRole("PRINCIPAL")).toBe("PRINCIPAL");
    // @ts-expect-error - a plain string is not a branded ProposalId
    const badProposal: ProposalId = "prp_cccccccccccccccccccccccccccccccc";
    void badProposal;
    // @ts-expect-error - a plain string is not a branded DecisionNodeId
    const badDecision: DecisionNodeId = "decision-1";
    void badDecision;
    // @ts-expect-error - a plain string is not a branded EngramTxId
    const badTx: EngramTxId = "tx-1";
    void badTx;
    // @ts-expect-error - an unknown string is not a closed H2ARole
    takeRole("BOSS");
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

  it("keeps every 4-E1 to 4-E3 entry reachable through the one subpath", () => {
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
  });
});

describe("the L0 closure imports nothing from src/h2a-lineage", () => {
  const SPECIFIER_RE = /(?:from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\))/g;

  function walk(dir: string, out: string[]): void {
    for (const name of readdirSync(dir).sort()) {
      if (name === "node_modules" || name === "dist") continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, out);
      else if (name.endsWith(".ts")) out.push(path);
    }
  }

  it("holds no h2a-lineage edge in engram-memory sources", () => {
    const memoryRoot = join(root, "engram-memory");
    const files: string[] = [];
    walk(memoryRoot, files);
    expect(files.length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const match of content.matchAll(SPECIFIER_RE)) {
        const specifier = match[1] ?? match[2] ?? "";
        if (
          specifier.includes("src/h2a-lineage") ||
          specifier === "@sentropic/engram/h2a-lineage"
        ) {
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

  it.each([[PROPOSALS], [DECISIONS], [EXPORT]])(
    "mirrors %o in S6A section 2.2",
    (route: { readonly method: string; readonly path: string }) => {
      // Kills mutant: a mirrored route dropped from the section table, and
      // the overlay-kind export folded back into the generic export row.
      const line = s6aSection22()
        .split("\n")
        .find(
          (candidate) =>
            candidate.includes(`\`${route.path}\``) &&
            (route.path !== EXPORT.path || candidate.includes(EXPORT.kind)),
        );
      expect(line).toBeDefined();
      expect(line).toContain(`\`${route.method}\``);
      if (route.path === EXPORT.path) expect(line).toContain(EXPORT.kind);
    },
  );

  it("leaves the S6A proposals row with no dossier hold", () => {
    const line = s6aSection22()
      .split("\n")
      .find((candidate) => candidate.includes(PROPOSALS.path));
    expect(line).toBeDefined();
    // Kills mutant: the S4-e unblock re-marked as waiting.
    expect(line).not.toMatch(HOLD_MARKERS);
  });

  it.each([[PROPOSALS], [DECISIONS], [EXPORT]])(
    "mirrors %o in the engram/cluster-mesh contract note",
    (route: { readonly method: string; readonly path: string }) => {
      // Kills mutant: a mirrored route dropped from the contract note.
      expect(contractNote()).toContain(`\`${route.method} ${route.path}\``);
      if (route.path === EXPORT.path) expect(contractNote()).toContain(EXPORT.kind);
    },
  );

  it("leaves the contract proposals bullet with no dossier hold", () => {
    const bullet = contractNote()
      .split("\n")
      .find((candidate) => candidate.includes(PROPOSALS.path));
    expect(bullet).toBeDefined();
    // Kills mutant: the S4-e unblock re-marked as waiting.
    expect(bullet).not.toMatch(HOLD_MARKERS);
  });
});
