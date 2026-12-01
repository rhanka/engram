import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  H2A_ARCHI_ALLOWED_TARGETS,
  H2A_ARTIFACT_KINDS,
  H2A_AUTHORITY_KEYS,
  H2A_AUTHORITY_MATRIX,
  H2A_CANONICAL_TEMPLATE_IDS,
  H2A_EXTERNAL_TRACK_SKILL_ANCHORS,
  H2A_GENERIC_HARNESS_SKILLS,
  H2A_GUARD_DIAGNOSTIC_CODES,
  H2A_HARNESS_TEMPLATE_ID,
  H2A_LINEAGE_ID,
  H2A_MANDATE_SIGNER_ROLES,
  H2A_METAMODEL_VERSION,
  H2A_OWNED_SKILLS,
  H2A_REGISTRATION_RIGHT,
  H2A_ROLES,
  H2A_ROLES_TEMPLATE_ID,
  H2A_SKILL_PACKAGE_OWNERS,
  H2A_SOLE_AUTHOR_PROVIDER,
  H2A_TRACK_ALLOWED_RELATIONS,
  H2A_TRACK_COUPLED_H2A_SKILLS,
  SUBAGENT_ADDRESS_RE,
  SUBAGENT_ADDRESS_SEPARATOR,
  SUBAGENT_INHERITED_ROLE,
  canSignArtifactKind,
  type H2aGuardDiagnosticCode,
  type H2aSeedGraphEdge,
  type H2aSeedGraphNode,
  type UpsertH2aOntologyGraphInput,
} from "../src/h2a-lineage/contracts.js";
import {
  ARCHI_V1_BOOTSTRAP_KEY,
  ARCHI_V1_BOOTSTRAP_RECORD,
  LINEAGE_REGISTRATION_RIGHTS,
  openLineageRegistryStore,
  type H2AWireMandateEnvelope,
  type LineageRegistryStore,
} from "../src/lineage-registry/store.js";
import type { LineageId, Sha256Digest } from "../src/metamodel-contracts.js";
import type { MetamodelDiagnosticCode } from "../src/metamodel/diagnostics.js";
import type { MetamodelTemplateDocument } from "../src/metamodel/types.js";
import {
  createConfidentialityDenyListV1,
  hashConfidentialTermV1,
  PII_CATEGORY_RULES_V1,
} from "../src/metamodel/validate-privacy.js";
import {
  evaluateActorCapabilities,
  parseSubagentAddress,
  resolveSubagentRoleInheritance,
  upsertRoleOntologyGraph,
  verifyArchiV1Unchanged,
} from "../src/h2a-lineage/upsert-role-ontology.js";

const NOW = "2025-05-15T10:00:00.000Z";
const PLUS_1MS = "2025-05-15T10:00:00.001Z";
const MINUS_1MS = "2025-05-15T09:59:59.999Z";
const EXPIRES = "2025-06-15T10:00:00.000Z";
const PKCS8_ED25519_PREFIX = "302e020100300506032b657004220420";
const SKILL_DIGEST: Sha256Digest = `sha256:${"a".repeat(64)}`;
const MANDATE_DIGEST: Sha256Digest = `sha256:${"b".repeat(64)}`;
const ZERO_SHA: Sha256Digest = `sha256:${"0".repeat(64)}`;

const guardRefused = (code: H2aGuardDiagnosticCode, path: string, message: string) => ({
  ok: false as const,
  diagnostics: [{ code, severity: "error" as const, path, message }],
});

const archiRefused = (path: string, message: string) => ({
  ok: false as const,
  status: "refused-integrity-mismatch" as const,
  diagnostics: [
    {
      code: "MM_DIGEST_MISMATCH" as const,
      severity: "error" as const,
      path,
      lineage: "archi" as const,
      subject: "archi",
      message,
    },
  ],
});

const metaErr = (
  code: MetamodelDiagnosticCode,
  path: string,
  subject: string,
  message: string,
  lineage: LineageId | null = "h2a",
) => ({ code, severity: "error" as const, path, lineage, subject, message });

const refused = (
  status: "refused-unauthorized" | "refused-metamodel-invalid",
  code: MetamodelDiagnosticCode,
  path: string,
  subject: string,
  message: string,
  lineage: LineageId | null = "h2a",
) => ({ status, diagnostics: [metaErr(code, path, subject, message, lineage)] });

describe("h2a lineage contracts and authority matrix", () => {
  it("pins sole-author constants, canonical streams, all 9 authority rows, and 6x8 canSignArtifactKind", () => {
    expect(H2A_LINEAGE_ID).toBe("h2a");
    expect(H2A_METAMODEL_VERSION).toBe("engram.metamodel/v1");
    expect(H2A_SOLE_AUTHOR_PROVIDER).toBe("sentropic.h2a");
    expect(H2A_REGISTRATION_RIGHT).toBe("engram:register-template:h2a");
    expect(H2A_CANONICAL_TEMPLATE_IDS).toEqual([
      "sentropic.h2a-roles-and-activities",
      "sentropic.h2a-harness-and-skills",
    ]);
    expect(H2A_ROLES).toEqual(["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE"]);
    expect(H2A_MANDATE_SIGNER_ROLES).toEqual(["PRINCIPAL", "EXECUTIF"]);
    expect(H2A_ARTIFACT_KINDS).toEqual([
      "CONTRACT",
      "POLICY",
      "ENGAGEMENT",
      "AMENDMENT",
      "MANDATE",
      "AUTHORITY",
      "SIGNATURE",
      "ENFORCEMENT_PLAN",
    ]);
    expect(H2A_AUTHORITY_KEYS).toEqual([
      "CONTRACT",
      "POLICY",
      "ENGAGEMENT",
      "AMENDMENT",
      "MANDATE",
      "AUTHORITY",
      "SIGNATURE",
      "ENFORCEMENT_PLAN",
      "attester-comprehension",
    ]);
    expect(H2A_AUTHORITY_MATRIX).toEqual({
      CONTRACT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR"],
      POLICY: ["PRINCIPAL", "EXECUTIF", "CONTROL"],
      ENGAGEMENT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR"],
      AMENDMENT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "CONTROL"],
      MANDATE: ["PRINCIPAL", "EXECUTIF"],
      AUTHORITY: ["PRINCIPAL", "EXECUTIF"],
      SIGNATURE: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE"],
      ENFORCEMENT_PLAN: ["PRINCIPAL", "EXECUTIF", "CONTROL"],
      "attester-comprehension": ["PRINCIPAL", "EXECUTIF", "MANDATAIRE", "AGENTS"],
    });
    const expectedGrid: Readonly<Record<string, readonly string[]>> = {
      CONTRACT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR"],
      POLICY: ["PRINCIPAL", "EXECUTIF", "CONTROL"],
      ENGAGEMENT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR"],
      AMENDMENT: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "CONTROL"],
      MANDATE: ["PRINCIPAL", "EXECUTIF"],
      AUTHORITY: ["PRINCIPAL", "EXECUTIF"],
      SIGNATURE: ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "AGENTS", "CONTROL", "MANDATAIRE"],
      ENFORCEMENT_PLAN: ["PRINCIPAL", "EXECUTIF", "CONTROL"],
    };
    for (const kind of H2A_ARTIFACT_KINDS) {
      for (const role of H2A_ROLES) {
        expect(canSignArtifactKind(role, kind)).toBe(expectedGrid[kind]!.includes(role));
      }
    }
    for (const role of H2A_ROLES) {
      expect(canSignArtifactKind(role, "attester-comprehension")).toBe(false);
    }
    for (const badRole of ["unknown", "", null, undefined]) {
      expect(canSignArtifactKind(badRole, "MANDATE")).toBe(false);
    }
    for (const badKind of ["unknown", "toString", "__proto__", "", null, undefined]) {
      expect(canSignArtifactKind("PRINCIPAL", badKind)).toBe(false);
    }
  });

  it("pins exact 13 h2a skills, 4 Track anchors, Track/archi constants, and guard codes", () => {
    expect(H2A_SKILL_PACKAGE_OWNERS).toEqual(["@sentropic/h2a", "@sentropic/track"]);
    expect(H2A_GENERIC_HARNESS_SKILLS).toEqual([
      "harness/SKILL.md",
      "harness/using-harness",
      "harness/brainstorm",
      "harness/plan",
      "harness/debug",
      "harness/test",
      "harness/review",
      "harness/security",
      "harness/adopt",
      "h2a",
      "h2a-run",
      "model-eval",
    ]);
    expect(H2A_TRACK_COUPLED_H2A_SKILLS).toEqual(["harness/track-report"]);
    expect(H2A_OWNED_SKILLS).toEqual([
      "harness/SKILL.md",
      "harness/using-harness",
      "harness/brainstorm",
      "harness/plan",
      "harness/debug",
      "harness/test",
      "harness/review",
      "harness/security",
      "harness/adopt",
      "h2a",
      "h2a-run",
      "model-eval",
      "harness/track-report",
    ]);
    expect(H2A_EXTERNAL_TRACK_SKILL_ANCHORS).toEqual([
      "propose-workpackages",
      "present-decision",
      "branch-lifecycle",
      "track-operation",
    ]);
    expect(H2A_TRACK_ALLOWED_RELATIONS).toEqual([
      "governsTrackWbsScope",
      "governsTrackHierarchyTarget",
      "projectsTrackDecisionOrReport",
    ]);
    expect(H2A_ARCHI_ALLOWED_TARGETS).toEqual(["actor", "artifact", "runtime", "repo"]);
    expect(SUBAGENT_ADDRESS_SEPARATOR).toBe("~");
    expect(SUBAGENT_INHERITED_ROLE).toBe("AGENTS");
    expect(SUBAGENT_ADDRESS_RE.test("parent~leaf")).toBe(true);
    expect(SUBAGENT_ADDRESS_RE.test("a~b~c")).toBe(true);
    expect(SUBAGENT_ADDRESS_RE.test("no-tilde")).toBe(false);
    expect(H2A_GUARD_DIAGNOSTIC_CODES).toEqual([
      "MM_SYNTAX_NON_PLAIN_OBJECT",
      "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
      "H2A_SUBAGENT_INVALID_ADDRESS",
      "H2A_SUBAGENT_PARENT_MISMATCH",
      "H2A_SUBAGENT_PARENT_NOT_AGENTS",
      "H2A_SUBAGENT_ROLE_OVERRIDE_FORBIDDEN",
      "H2A_SUBAGENT_CAPABILITIES_EXCEED_PARENT",
      "H2A_SUBAGENT_SCOPES_EXCEED_PARENT",
    ]);
  });

  it("parses single, nested, astral, and MAX_TEXT subagent addresses and refuses forbidden forms", () => {
    expect(parseSubagentAddress("h2a:agent-1~worker")).toEqual({
      ok: true,
      id: "h2a:agent-1~worker",
      parentInstance: "h2a:agent-1",
      name: "worker",
      inheritedRole: "AGENTS",
    });
    expect(parseSubagentAddress("a~b~c")).toEqual({
      ok: true,
      id: "a~b~c",
      parentInstance: "a~b",
      name: "c",
      inheritedRole: "AGENTS",
    });
    expect(parseSubagentAddress("h2a:p\uD83D\uDE80~leaf\uD83D\uDE80")).toEqual({
      ok: true,
      id: "h2a:p\uD83D\uDE80~leaf\uD83D\uDE80",
      parentInstance: "h2a:p\uD83D\uDE80",
      name: "leaf\uD83D\uDE80",
      inheritedRole: "AGENTS",
    });
    const maxParent = "a".repeat(65_531);
    expect(parseSubagentAddress(`${maxParent}~leaf`)).toEqual({
      ok: true,
      id: `${maxParent}~leaf`,
      parentInstance: maxParent,
      name: "leaf",
      inheritedRole: "AGENTS",
    });
    expect(parseSubagentAddress(`${"a".repeat(65_532)}~leaf`)).toEqual(
      guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", "address must be a well-formed subagent address"),
    );
    const reMsg = "address must match <parent>~<leaf> via lastIndexOf('~')";
    for (const bad of ["no-tilde", "~leaf", "parent~", "~", "parent~~"]) {
      expect(parseSubagentAddress(bad)).toEqual(guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", reMsg));
    }
    for (const ch of ["/", "\\", "<", ">", '"', "|", "?", "*"]) {
      expect(parseSubagentAddress(`a${ch}b~c`)).toEqual(guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", reMsg));
      expect(parseSubagentAddress(`a~b${ch}c`)).toEqual(guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", reMsg));
    }
    const blankMsg = "address must carry non-empty parent and leaf segments";
    for (const blank of [" ~leaf", "p~ "]) {
      expect(parseSubagentAddress(blank)).toEqual(guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", blankMsg));
    }
    for (const nonStr of [null, undefined]) {
      expect(parseSubagentAddress(nonStr)).toEqual(
        guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", "address must be a string"),
      );
    }
  });

  it("enforces AGENTS-only parent role, sorting/dedup, and parent capability and scope ceilings", () => {
    const parent = {
      instanceKey: "h2a:root~sub",
      role: "AGENTS" as const,
      capabilities: ["test:run", "repo:read", "test:run"],
      declaredCapabilities: ["engram:register-template:h2a", "admin:all", "admin:all"],
      scopes: ["scope:ws", "scope:sub", "scope:ws"],
    };
    expect(
      resolveSubagentRoleInheritance(
        {
          id: "h2a:root~sub~leaf",
          parentInstance: "h2a:root~sub",
          name: "leaf",
          capabilities: ["test:run", "repo:read", "test:run"],
          scopes: ["scope:ws", "scope:sub", "scope:sub"],
          createdAt: NOW,
        },
        parent,
      ),
    ).toEqual({
      ok: true,
      id: "h2a:root~sub~leaf",
      parentInstance: "h2a:root~sub",
      name: "leaf",
      effectiveRole: "AGENTS",
      effectiveCapabilities: ["repo:read", "test:run"],
      effectiveScopes: ["scope:sub", "scope:ws"],
      ignoredDeclaredCapabilities: ["admin:all", "engram:register-template:h2a"],
    });
    for (const nonAgentsRole of ["PRINCIPAL", "EXECUTIF", "CONDUCTOR", "CONTROL", "MANDATAIRE"] as const) {
      expect(
        resolveSubagentRoleInheritance(
          { id: "h2a:root~sub~leaf", parentInstance: "h2a:root~sub", name: "leaf", createdAt: NOW },
          { ...parent, role: nonAgentsRole },
        ),
      ).toEqual(
        guardRefused(
          "H2A_SUBAGENT_PARENT_NOT_AGENTS",
          "parent.role",
          "parent.role must be AGENTS (only AGENTS spawn subagents)",
        ),
      );
    }
  });

  it("declared capabilities give no authority, and a subagent inherits the AGENTS role by the last tilde", () => {
    const actor = {
      instanceKey: "h2a:dev~seat",
      capabilities: ["test:run", "repo:read", "repo:read"],
      declaredCapabilities: ["mandate:sign", "engram:register-template:h2a", "repo:read", "mandate:sign"],
      mandateRights: ["session:write", "memory:read", "session:write"],
    };
    expect(evaluateActorCapabilities(actor, ["engram:register-template:h2a", "repo:read"])).toEqual({
      ok: true,
      instanceKey: "h2a:dev~seat",
      authoritativeCapabilities: ["repo:read", "test:run"],
      declaredCapabilities: ["engram:register-template:h2a", "mandate:sign", "repo:read"],
      mandateRights: ["memory:read", "session:write"],
      authorizationInputForDeclared: false,
      authorized: false,
      missingCapabilities: ["engram:register-template:h2a"],
      blockedDeclaredOnlyCapabilities: ["engram:register-template:h2a"],
    });
    expect(evaluateActorCapabilities(actor, ["test:run", "repo:read", "repo:read"])).toEqual({
      ok: true,
      instanceKey: "h2a:dev~seat",
      authoritativeCapabilities: ["repo:read", "test:run"],
      declaredCapabilities: ["engram:register-template:h2a", "mandate:sign", "repo:read"],
      mandateRights: ["memory:read", "session:write"],
      authorizationInputForDeclared: false,
      authorized: true,
      missingCapabilities: [],
      blockedDeclaredOnlyCapabilities: [],
    });
    const astralActor = { instanceKey: "h2a:a\uD83D\uDE80", capabilities: ["cap:\uD83D\uDE80"] };
    expect(evaluateActorCapabilities(astralActor, ["cap:\uD83D\uDE80"])).toEqual({
      ok: true,
      instanceKey: "h2a:a\uD83D\uDE80",
      authoritativeCapabilities: ["cap:\uD83D\uDE80"],
      declaredCapabilities: [],
      mandateRights: [],
      authorizationInputForDeclared: false,
      authorized: true,
      missingCapabilities: [],
      blockedDeclaredOnlyCapabilities: [],
    });
    const parentActor = {
      instanceKey: actor.instanceKey,
      role: "AGENTS" as const,
      capabilities: actor.capabilities,
      declaredCapabilities: actor.declaredCapabilities,
      scopes: ["scope:b", "scope:a", "scope:b"],
    };
    expect(
      resolveSubagentRoleInheritance(
        {
          id: "h2a:dev~seat~helper",
          parentInstance: "h2a:dev~seat",
          name: "helper",
          capabilities: ["mandate:sign"],
          createdAt: NOW,
        },
        parentActor,
      ),
    ).toEqual(
      guardRefused(
        "H2A_SUBAGENT_CAPABILITIES_EXCEED_PARENT",
        "binding.capabilities[0]",
        "binding.capabilities[0] must be within parent authoritative capabilities",
      ),
    );
    expect(
      resolveSubagentRoleInheritance(
        { id: "h2a:dev~seat~helper", parentInstance: "h2a:dev~seat", name: "helper", createdAt: NOW },
        parentActor,
      ),
    ).toEqual({
      ok: true,
      id: "h2a:dev~seat~helper",
      parentInstance: "h2a:dev~seat",
      name: "helper",
      effectiveRole: "AGENTS",
      effectiveCapabilities: ["repo:read", "test:run"],
      effectiveScopes: ["scope:a", "scope:b"],
      ignoredDeclaredCapabilities: ["engram:register-template:h2a", "mandate:sign", "repo:read"],
    });
  });

  it("verifies archi@1 byte-identity and refuses tampered bytes, digests, status, or kinds", async () => {
    const opened = await openLineageRegistryStore({ clock: { now: () => NOW } });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(await verifyArchiV1Unchanged(opened.store)).toEqual({
      ok: true,
      status: "byte-identical",
      templateDigestSha256: ARCHI_V1_BOOTSTRAP_RECORD.templateDigestSha256,
      rawSha256: ARCHI_V1_BOOTSTRAP_RECORD.rawSha256,
      byteLength: ARCHI_V1_BOOTSTRAP_RECORD.pinnedRawBytes.byteLength,
    });
    const badBytes = ARCHI_V1_BOOTSTRAP_RECORD.pinnedRawBytes.slice();
    badBytes[0] = badBytes[0]! ^ 0x01;
    const fake = (patch: Record<string, unknown>, envPatch?: Record<string, unknown>) => ({
      resolveTemplateVersion: async () => ({
        ok: true,
        status: "found",
        record: { ...ARCHI_V1_BOOTSTRAP_RECORD, ...patch },
        ...envPatch,
      }),
    });
    expect(await verifyArchiV1Unchanged(fake({ pinnedRawBytes: badBytes }))).toEqual(
      archiRefused("archi.pinnedRawBytes", "archi@1 raw bytes must remain byte-identical"),
    );
    for (const field of ["templateDigestSha256", "rawSha256", "pinsDigest", "bundleDigest"] as const) {
      expect(await verifyArchiV1Unchanged(fake({ [field]: ZERO_SHA }))).toEqual(
        archiRefused("archi.digests", "archi@1 digests must remain identical to ARCHI_V1_PIN"),
      );
    }
    expect(await verifyArchiV1Unchanged(fake({}, { status: "not-found" }))).toEqual(
      archiRefused("archi", "archi@1 bootstrap record must be present and valid"),
    );
    expect(await verifyArchiV1Unchanged(fake({}, { ok: false }))).toEqual(
      archiRefused("archi", "archi@1 bootstrap record must be present and valid"),
    );
    expect(await verifyArchiV1Unchanged(fake({ nodeTypeIds: ["actor"] }))).toEqual(
      archiRefused("archi.nodeTypeIds", "archi@1 must keep its exact 11 entity kinds unchanged"),
    );
    const swappedTypes = ["tampered", ...ARCHI_V1_BOOTSTRAP_RECORD.nodeTypeIds.slice(1)];
    expect(await verifyArchiV1Unchanged(fake({ nodeTypeIds: swappedTypes }))).toEqual(
      archiRefused("archi.nodeTypeIds", "archi@1 must keep its exact 11 entity kinds unchanged"),
    );
  });

  it("proves branded internals at compile time via @ts-expect-error negative control", () => {
    const targetPath = fileURLToPath(new URL("../src/h2a-lineage/upsert-role-ontology.ts", import.meta.url));
    const tsconfigPath = fileURLToPath(new URL("../tsconfig.json", import.meta.url));
    const source = readFileSync(targetPath, "utf8");
    const proofStart = source.indexOf("function brandsAreRequired(");
    expect(proofStart).toBeGreaterThan(0);
    const lines = source.split("\n");
    const expectedErrorLines: number[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i]!.includes("// @ts-expect-error")) expectedErrorLines.push(i + 2);
    }
    expect(expectedErrorLines.length).toBe(18);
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
    const stripped =
      source.slice(0, proofStart) +
      source.slice(proofStart).replace(/^\s*\/\/ @ts-expect-error.*$/gm, "  // stripped");
    const strippedDiags = compile(stripped);
    const actualErrorLines = strippedDiags
      .map((d) => (d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : -1))
      .sort((a, b) => a - b);
    expect(actualErrorLines).toEqual(expectedErrorLines);
    expect(strippedDiags.every((d) => d.code === 2322 || d.code === 2345)).toBe(true);
  });
});

interface TestSigner {
  readonly keyId: string;
  readonly instance: string;
  readonly privateKey: KeyObject;
  readonly publicKeyPem: string;
}

function deterministicSigner(keyId: string, instance: string, seedByteHex: string): TestSigner {
  const der = Buffer.from(PKCS8_ED25519_PREFIX + seedByteHex.repeat(32), "hex");
  const privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const publicKeyPem = createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString();
  return { keyId, instance, privateKey, publicKeyPem };
}

const PRINCIPAL_SIGNER = deterministicSigner("key:principal", "h2a:principal", "11");
const EXECUTIF_SIGNER = deterministicSigner("key:executif", "h2a:executif", "22");
const CONDUCTOR_SIGNER = deterministicSigner("key:conductor", "h2a:conductor", "33");
const AGENTS_SIGNER = deterministicSigner("key:agents", "h2a:agents", "44");
const CONTROL_SIGNER = deterministicSigner("key:control", "h2a:control", "55");
const MANDATAIRE_SIGNER = deterministicSigner("key:mandataire", "h2a:mandataire", "66");
const REVOKED_SIGNER = deterministicSigner("key:revoked", "h2a:principal", "77");
const WRONG_INST_SIGNER = deterministicSigner("key:wrong-inst", "h2a:principal", "88");
const STRANGER_SIGNER = deterministicSigner("key:stranger", "h2a:principal", "99");

const TRUST_ROOT = {
  resolvePublicKey: (keyId: string) => {
    const table: Record<string, { publicKeyPem: string; revoked?: boolean; instance?: string }> = {
      [PRINCIPAL_SIGNER.keyId]: { publicKeyPem: PRINCIPAL_SIGNER.publicKeyPem, instance: PRINCIPAL_SIGNER.instance },
      [EXECUTIF_SIGNER.keyId]: { publicKeyPem: EXECUTIF_SIGNER.publicKeyPem, instance: EXECUTIF_SIGNER.instance },
      [CONDUCTOR_SIGNER.keyId]: { publicKeyPem: CONDUCTOR_SIGNER.publicKeyPem, instance: CONDUCTOR_SIGNER.instance },
      [AGENTS_SIGNER.keyId]: { publicKeyPem: AGENTS_SIGNER.publicKeyPem, instance: AGENTS_SIGNER.instance },
      [CONTROL_SIGNER.keyId]: { publicKeyPem: CONTROL_SIGNER.publicKeyPem, instance: CONTROL_SIGNER.instance },
      [MANDATAIRE_SIGNER.keyId]: { publicKeyPem: MANDATAIRE_SIGNER.publicKeyPem, instance: MANDATAIRE_SIGNER.instance },
      [REVOKED_SIGNER.keyId]: { publicKeyPem: REVOKED_SIGNER.publicKeyPem, revoked: true },
      [WRONG_INST_SIGNER.keyId]: { publicKeyPem: WRONG_INST_SIGNER.publicKeyPem, instance: "h2a:other" },
    };
    return Object.hasOwn(table, keyId) ? table[keyId]! : null;
  },
};

function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${jcs(v)}`).join(",")}}`;
}

const sha256HexLocal = (bytes: string): string => createHash("sha256").update(bytes, "utf8").digest("hex");
const sha256 = (bytes: string): Sha256Digest => `sha256:${sha256HexLocal(bytes)}`;

function expectedCommitId(input: UpsertH2aOntologyGraphInput, bundleDigest: Sha256Digest): string {
  const seedDigest = sha256HexLocal(
    jcs({ seedGraphNodes: input.seedGraphNodes ?? [], seedGraphEdges: input.seedGraphEdges ?? [] }),
  );
  const preimage = {
    originTxId: input.originTxId,
    templateEnvelope: input.templateEnvelope,
    bundleDigest,
    seedDigest,
  };
  return `h2a_commit_${sha256HexLocal(jcs(preimage)).slice(0, 32)}`;
}

function semanticProjection(value: unknown, path: readonly string[] = []): unknown {
  if (Array.isArray(value)) return value.map((item, idx) => semanticProjection(item, [...path, String(idx)]));
  if (value === null || typeof value !== "object") return value;
  const kept = Object.entries(value).filter(([k]) => {
    const excluded = ["sourcePath", "profile_hash", "presentation", "presentation_hash"];
    if (path.length === 0 && excluded.includes(k)) return false;
    return !(path.length === 2 && path[0] === "node_types" && k === "visual_encoding");
  });
  return Object.fromEntries(kept.map(([k, v]) => [k, semanticProjection(v, [...path, k])]));
}

const digestOfTemplate = (doc: unknown): Sha256Digest => sha256(jcs(semanticProjection(doc)));

function makeMandate(opts?: {
  readonly by?: TestSigner;
  readonly role?: string;
  readonly rights?: readonly string[];
  readonly mandateId?: string;
  readonly expiresAt?: string | null;
}) {
  const by = opts?.by ?? PRINCIPAL_SIGNER;
  const expiresAt = opts?.expiresAt === undefined ? EXPIRES : opts.expiresAt;
  const unsigned: Record<string, unknown> = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: `env:${opts?.mandateId ?? "m-h2a-1"}`,
    type: "register",
    artifactKind: "MANDATE",
    createdAt: NOW,
    actor: { instance: by.instance, role: opts?.role ?? "PRINCIPAL", scope: "scope:org" },
    body: {
      kind: "MANDATE",
      id: opts?.mandateId ?? "m-h2a-1",
      instance: "h2a:publisher",
      role: "AGENTS",
      scope: "scope:org",
      rights: [...(opts?.rights ?? [H2A_REGISTRATION_RIGHT])],
      ...(expiresAt === null ? {} : { expiresAt }),
    },
  };
  const bytes = jcs(unsigned);
  const sig = sign(null, Buffer.from(bytes, "utf8"), by.privateKey).toString("base64");
  const wireEnvelope = {
    ...unsigned,
    signatures: [{ by: by.keyId, alg: "ed25519", value: sig }],
  } as unknown as H2AWireMandateEnvelope;
  return { wireEnvelope, envelopeDigest: sha256(bytes) };
}

const ARCHI_PIN = {
  importAlias: "archi_v1",
  lineage: "archi" as const,
  templateId: "archi",
  templateVersion: "1.0.0",
  templateDigestSha256: ARCHI_V1_BOOTSTRAP_RECORD.templateDigestSha256,
};

function makeTrackTemplate(
  templateId: "sentropic.agile-product" | "sentropic.programme-wbs",
): MetamodelTemplateDocument {
  const isAgile = templateId === "sentropic.agile-product";
  const wbsType = isAgile ? "WorkPackage" : "ProgrammeWbs";
  const itemType = isAgile ? "UserStory" : "Deliverable";
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "track",
    id: templateId,
    version: "1.0.0",
    default_language: "en",
    composed_lineage_pins: [],
    node_types: {
      [wbsType]: { definition: "Track WBS container.", id_prefix: "WBS" },
      [itemType]: { definition: "Track hierarchy item.", id_prefix: "ITM" },
      TrackDecision: { definition: "Track project decision.", id_prefix: "DEC" },
    },
  };
}

function makeRolesTemplate(extra?: Record<string, unknown>): Record<string, unknown> {
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "h2a",
    id: H2A_ROLES_TEMPLATE_ID,
    version: "1.0.0",
    default_language: "en",
    composed_lineage_pins: [ARCHI_PIN],
    node_types: {
      H2aStandardRole: { definition: "Standard h2a role.", id_prefix: "h2a_role" },
      HumanClassicRole: { definition: "Classic human role.", id_prefix: "hum_role" },
      H2aActorInstance: { definition: "Actor instance.", id_prefix: "h2a_inst" },
      H2aSubagentBinding: { definition: "Subagent binding.", id_prefix: "h2a_sub" },
      H2aScope: { definition: "Scope node.", id_prefix: "h2a_scope" },
      H2aArtifactAuthorityRule: { definition: "Authority matrix row.", id_prefix: "h2a_auth" },
      H2aMultiHumanMode: { definition: "Multi-human mode.", id_prefix: "h2a_mh" },
      H2aTypicalActivity: { definition: "Typical activity.", id_prefix: "h2a_act" },
    },
    relation_types: {
      holdsStandardRole: {
        source_types: ["H2aActorInstance", "H2aSubagentBinding"],
        target_types: ["H2aStandardRole"],
      },
      boundToParentAgent: {
        source_types: ["H2aSubagentBinding"],
        target_types: ["H2aActorInstance", "H2aSubagentBinding"],
        hierarchy: { id: "subagent-tree", shape: "tree", parent_role: "target", child_role: "source" },
      },
      parentScope: {
        source_types: ["H2aScope"],
        target_types: ["H2aScope"],
        hierarchy: { id: "h2a-scope-tree", shape: "tree", parent_role: "target", child_role: "source" },
      },
      actsAsArchiActor: { source_types: ["H2aStandardRole", "H2aActorInstance"], target_types: ["archi_v1:actor"] },
    },
    ...extra,
  };
}

async function openRegistryWithTrack(
  trackId: "sentropic.agile-product" | "sentropic.programme-wbs" = "sentropic.agile-product",
  nowIso: string = NOW,
): Promise<{ readonly store: LineageRegistryStore; readonly trackDigest: Sha256Digest }> {
  const opened = await openLineageRegistryStore({ trustRoot: TRUST_ROOT, clock: { now: () => nowIso } });
  if (!opened.ok) throw new Error("failed to open test registry");
  const trackDoc = makeTrackTemplate(trackId);
  const trackMandate = makeMandate({
    rights: [LINEAGE_REGISTRATION_RIGHTS.track],
    mandateId: `m-track-${trackId}`,
  });
  const reg = await opened.store.registerTemplateVersion({
    template: trackDoc,
    callerProvider: "sentropic.track",
    provenance: { sourceRepo: "h2a", sourcePath: `packages/track/${trackId}.json`, sourceRevision: "rev-track-1" },
    originTxId: `tx-track-${trackId}`,
    wireEnvelope: trackMandate.wireEnvelope,
    envelopeDigest: trackMandate.envelopeDigest,
  });
  if (reg.status !== "accepted") throw new Error("track seed failed");
  return { store: opened.store, trackDigest: reg.templateDigestSha256 };
}

function buildUpsertInput(
  doc: Record<string, unknown>,
  opts?: {
    readonly by?: TestSigner;
    readonly role?: string;
    readonly rights?: readonly string[];
    readonly callerProvider?: string;
    readonly mandateId?: string;
    readonly expiresAt?: string | null;
    readonly seedGraphNodes?: readonly H2aSeedGraphNode[];
    readonly seedGraphEdges?: readonly H2aSeedGraphEdge[];
    readonly originTxId?: string;
  },
): UpsertH2aOntologyGraphInput {
  const mandateId = opts?.mandateId ?? "m-h2a-1";
  const m = makeMandate({
    by: opts?.by,
    role: opts?.role,
    rights: opts?.rights,
    mandateId,
    expiresAt: opts?.expiresAt,
  });
  const pins = Array.isArray(doc.composed_lineage_pins)
    ? (doc.composed_lineage_pins as UpsertH2aOntologyGraphInput["composedLineagePins"])
    : [];
  return {
    writerMandateId: mandateId,
    writerMandate: m.wireEnvelope,
    envelopeDigest: m.envelopeDigest,
    callerProvider: opts?.callerProvider ?? H2A_SOLE_AUTHOR_PROVIDER,
    metamodelVersion: H2A_METAMODEL_VERSION,
    templateEnvelope: {
      lineage: H2A_LINEAGE_ID,
      templateId: String(doc.id),
      templateVersion: String(doc.version),
      templateDigestSha256: digestOfTemplate(doc),
    },
    composedLineagePins: pins,
    rawTemplateUtf8: `${jcs(doc)}\n`,
    provenance: { sourceRepo: "h2a", sourcePath: `packages/h2a/ontology/${String(doc.id)}.json`, sourceRevision: "r1" },
    originTxId: opts?.originTxId ?? `tx-${String(doc.id)}`,
    ...(opts?.seedGraphNodes === undefined ? {} : { seedGraphNodes: opts.seedGraphNodes }),
    ...(opts?.seedGraphEdges === undefined ? {} : { seedGraphEdges: opts.seedGraphEdges }),
  };
}

function makeHarnessTemplate(
  rolesDigest: Sha256Digest,
  trackPin?: {
    readonly templateId: string;
    readonly digest: Sha256Digest;
    readonly wbs: string;
    readonly item: string;
  },
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  const pins: Array<Record<string, unknown>> = [
    {
      importAlias: "h2a_roles",
      lineage: "h2a",
      templateId: H2A_ROLES_TEMPLATE_ID,
      templateVersion: "1.0.0",
      templateDigestSha256: rolesDigest,
    },
    ARCHI_PIN,
  ];
  const rels: Record<string, unknown> = {
    hasEntryStep: { source_types: ["H2aHarnessSkillGraph"], target_types: ["H2aSkillStepNode"] },
    precedesStep: {
      source_types: ["H2aSkillStepNode"],
      target_types: ["H2aSkillStepNode"],
      hierarchy: { id: "skill-step-dag", shape: "dag", parent_role: "source", child_role: "target" },
    },
    invocableByRole: { source_types: ["H2aHarnessSkillGraph"], target_types: ["h2a_roles:H2aStandardRole"] },
    packagedAsSkillArtifact: { source_types: ["H2aHarnessSkillGraph"], target_types: ["archi_v1:artifact"] },
    guardedByHookRuntime: { source_types: ["H2aMasterHarnessRule"], target_types: ["archi_v1:runtime"] },
    scopedToArchiRepo: { source_types: ["H2aHarnessOverlayRuleNode"], target_types: ["archi_v1:repo"] },
  };
  if (trackPin !== undefined) {
    pins.push({
      importAlias: "track_domain",
      lineage: "track",
      templateId: trackPin.templateId,
      templateVersion: "1.0.0",
      templateDigestSha256: trackPin.digest,
    });
    rels.governsTrackWbsScope = {
      source_types: ["H2aDevScopeBoundary"],
      target_types: [`track_domain:${trackPin.wbs}`],
    };
    rels.governsTrackHierarchyTarget = {
      source_types: ["H2aDevScopeBoundary"],
      target_types: [`track_domain:${trackPin.item}`],
    };
    rels.projectsTrackDecisionOrReport = {
      source_types: ["H2aHarnessSkillGraph"],
      target_types: ["track_domain:TrackDecision"],
    };
  }
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "h2a",
    id: H2A_HARNESS_TEMPLATE_ID,
    version: "1.0.0",
    default_language: "en",
    composed_lineage_pins: pins,
    node_types: {
      H2aMasterHarnessProfile: { definition: "Master harness profile.", id_prefix: "h2a_prof" },
      H2aHarnessSkillGraph: { definition: "Harness skill graph.", id_prefix: "h2a_skill" },
      H2aSkillStepNode: { definition: "Skill step node.", id_prefix: "h2a_step" },
      H2aMasterHarnessRule: { definition: "Master harness rule.", id_prefix: "h2a_rule" },
      H2aDevScopeBoundary: { definition: "Dev scope boundary.", id_prefix: "h2a_devscope" },
      H2aHarnessOverlayRuleNode: { definition: "Overlay rule node.", id_prefix: "h2a_ovl" },
    },
    relation_types: rels,
    file_projections: {
      default_harness_overlay: {
        kind: "h2a-harness-overlay",
        root_dir: ".h2a",
        relative_path_template: ".h2a/overlays/repo/harness-overlay.json",
        relative_path_templates: {
          repo: ".h2a/overlays/repo/harness-overlay.json",
          workspace: ".h2a/overlays/workspaces/{workspaceScopeSlug}/{developerPseudoId}.json",
          worktree: ".h2a/overlays/worktrees/{derivedWorktreeHex}.json",
        },
        precedence: "tighten-only",
        format: "json",
        include_node_types: ["H2aHarnessOverlayRuleNode"],
        order_by: ["entity_id"],
        projected_fields: ["entityId", "ruleKind", "summary", "constraint", "mandateDigest", "recordedInEngramTxId"],
      },
    },
    ...extra,
  };
}

function makeHarnessSeedGraph(
  wbsType: string,
  itemType: string,
): { readonly nodes: readonly H2aSeedGraphNode[]; readonly edges: readonly H2aSeedGraphEdge[] } {
  const nodes: H2aSeedGraphNode[] = [
    {
      entityId: "h2a_skill:harness/plan",
      entityTypeId: "H2aHarnessSkillGraph",
      payload: {
        skillNamespaceId: "harness/plan",
        packageOwner: "@sentropic/h2a",
        requiresTrackPin: false,
        skillArtifactDigest: SKILL_DIGEST,
      },
    },
    {
      entityId: "h2a_skill:harness/track-report",
      entityTypeId: "H2aHarnessSkillGraph",
      payload: {
        skillNamespaceId: "harness/track-report",
        packageOwner: "@sentropic/h2a",
        requiresTrackPin: true,
        skillArtifactDigest: SKILL_DIGEST,
      },
    },
    ...H2A_EXTERNAL_TRACK_SKILL_ANCHORS.map((anchor) => ({
      entityId: `h2a_skill:track/${anchor}`,
      entityTypeId: "H2aHarnessSkillGraph",
      payload: {
        skillNamespaceId: anchor,
        packageOwner: "@sentropic/track",
        requiresTrackPin: true,
        skillArtifactDigest: null,
      },
    })),
    { entityId: "h2a_step:s1", entityTypeId: "H2aSkillStepNode", payload: { stepOrder: 1 } },
    { entityId: "h2a_step:s2", entityTypeId: "H2aSkillStepNode", payload: { stepOrder: 2 } },
    { entityId: "h2a_step:s3", entityTypeId: "H2aSkillStepNode", payload: { stepOrder: 3 } },
    { entityId: "h2a_devscope:main", entityTypeId: "H2aDevScopeBoundary", payload: { allowed: ["src/**"] } },
  ];
  const edges: H2aSeedGraphEdge[] = [
    {
      edgeId: "e:entry",
      relationTypeId: "hasEntryStep",
      sourceEntityId: "h2a_skill:harness/plan",
      targetEntityId: "h2a_step:s1",
    },
    { edgeId: "e:step1", relationTypeId: "precedesStep", sourceEntityId: "h2a_step:s1", targetEntityId: "h2a_step:s2" },
    { edgeId: "e:step2", relationTypeId: "precedesStep", sourceEntityId: "h2a_step:s2", targetEntityId: "h2a_step:s3" },
    {
      edgeId: "e:wbs",
      relationTypeId: "governsTrackWbsScope",
      sourceEntityId: "h2a_devscope:main",
      targetEntityId: `track_domain:${wbsType}:wp-1`,
    },
    {
      edgeId: "e:hier",
      relationTypeId: "governsTrackHierarchyTarget",
      sourceEntityId: "h2a_devscope:main",
      targetEntityId: `track_domain:${itemType}:item-1`,
    },
    {
      edgeId: "e:rep",
      relationTypeId: "projectsTrackDecisionOrReport",
      sourceEntityId: "h2a_skill:harness/track-report",
      targetEntityId: "track_domain:TrackDecision:dec-1",
    },
  ];
  return { nodes, edges };
}

function makeRolesSeedGraph(): {
  readonly nodes: readonly H2aSeedGraphNode[];
  readonly edges: readonly H2aSeedGraphEdge[];
} {
  return {
    nodes: [
      { entityId: "h2a_role:AGENTS", entityTypeId: "H2aStandardRole", payload: { roleCode: "AGENTS" } },
      { entityId: "h2a_role:PRINCIPAL", entityTypeId: "H2aStandardRole", payload: { roleCode: "PRINCIPAL" } },
      {
        entityId: "h2a_inst:root",
        entityTypeId: "H2aActorInstance",
        payload: {
          instanceKey: "h2a:root",
          capabilities: ["repo:read", "test:run"],
          declaredCapabilities: ["mandate:sign", "admin:all"],
          authorizationInput: false,
        },
      },
      {
        entityId: "h2a_sub:child",
        entityTypeId: "H2aSubagentBinding",
        payload: {
          id: "h2a:root~child",
          parentInstance: "h2a:root",
          name: "child",
          role: "AGENTS",
          capabilities: ["test:run"],
        },
      },
      {
        entityId: "h2a_sub:grand",
        entityTypeId: "H2aSubagentBinding",
        payload: { id: "h2a:root~child~grand", parentInstance: "h2a:root~child", name: "grand" },
      },
      { entityId: "h2a_scope:org", entityTypeId: "H2aScope", payload: { scopeId: "org" } },
      { entityId: "h2a_scope:ws", entityTypeId: "H2aScope", payload: { scopeId: "ws" } },
    ],
    edges: [
      {
        edgeId: "e:root-role",
        relationTypeId: "holdsStandardRole",
        sourceEntityId: "h2a_inst:root",
        targetEntityId: "h2a_role:AGENTS",
      },
      {
        edgeId: "e:role",
        relationTypeId: "holdsStandardRole",
        sourceEntityId: "h2a_sub:child",
        targetEntityId: "h2a_role:AGENTS",
      },
      {
        edgeId: "e:sub1",
        relationTypeId: "boundToParentAgent",
        sourceEntityId: "h2a_sub:child",
        targetEntityId: "h2a_inst:root",
      },
      {
        edgeId: "e:sub2",
        relationTypeId: "boundToParentAgent",
        sourceEntityId: "h2a_sub:grand",
        targetEntityId: "h2a_sub:child",
      },
      {
        edgeId: "e:sc",
        relationTypeId: "parentScope",
        sourceEntityId: "h2a_scope:ws",
        targetEntityId: "h2a_scope:org",
      },
      {
        edgeId: "e:archi",
        relationTypeId: "actsAsArchiActor",
        sourceEntityId: "h2a_inst:root",
        targetEntityId: "archi_v1:actor:owner",
      },
    ],
  };
}

async function makeStrictSeedCase() {
  const { store } = await openRegistryWithTrack("sentropic.agile-product");
  const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
  const R = H2A_ROLES_TEMPLATE_ID;
  const strictDoc = makeRolesTemplate({
    node_types: {
      H2aStandardRole: {
        definition: "Standard h2a role.",
        id_prefix: "h2a_role",
        attributes: {
          roleCode: { kind: "enum", values: ["PRINCIPAL", "EXECUTIF", "AGENTS"], required: true },
          canSignMandateArtifact: { kind: "boolean", required: true },
          label: { kind: "string", minLength: 2, maxLength: 10, pattern: "^[A-Z]+$" },
          weight: { kind: "number", min: 0.5, max: 10.5 },
          rank: { kind: "integer", min: 1, max: 6 },
          createdAt: { kind: "timestamp" },
          specDigest: { kind: "digest" },
          tags: { kind: "collection", minItems: 1, maxItems: 2, item: { kind: "string", minLength: 1 } },
          meta: { kind: "record", attributes: { owner: { kind: "string", required: true } } },
        },
      },
      H2aActorInstance: {
        definition: "Actor instance.",
        id_prefix: "h2a_inst",
        attributes: {
          instanceKey: { kind: "string", required: true },
          capabilities: { kind: "collection", item: { kind: "string" }, required: true },
          primaryRoleRef: { kind: "ref", targetTypes: ["H2aStandardRole"] },
          archiRef: { kind: "ref", targetTypes: ["archi_v1:actor"] },
        },
      },
      H2aScope: { definition: "Scope node.", id_prefix: "h2a_scope" },
    },
    relation_types: {
      holdsStandardRole: {
        source_types: ["H2aActorInstance"],
        target_types: ["H2aStandardRole"],
        cardinality: { out: { min: 1, max: 1 }, in: { min: 1, max: 2 } },
        attributes: {
          grantReason: { kind: "string", required: true },
          priority: { kind: "integer", min: 1, max: 5 },
        },
      },
      actsAsArchiActor: {
        source_types: ["H2aActorInstance"],
        target_types: ["archi_v1:actor"],
        cardinality: { out: { min: 0, max: "many" }, in: { min: 0, max: 1 } },
      },
    },
  });
  const validNodes: H2aSeedGraphNode[] = [
    {
      entityId: "h2a_role:AGENTS",
      entityTypeId: "H2aStandardRole",
      payload: {
        roleCode: "AGENTS",
        canSignMandateArtifact: false,
        label: "AGENT",
        weight: 2.5,
        rank: 4,
        createdAt: "2025-05-15T10:00:00Z",
        specDigest: SKILL_DIGEST,
        tags: ["core"],
        meta: { owner: "h2a" },
      },
    },
    {
      entityId: "h2a_inst:a1",
      entityTypeId: "H2aActorInstance",
      payload: {
        instanceKey: "h2a:a1",
        capabilities: ["repo:read"],
        primaryRoleRef: "h2a_role:AGENTS",
        archiRef: "archi_v1:actor:eng",
      },
    },
  ];
  const validEdges: H2aSeedGraphEdge[] = [
    {
      edgeId: "e:r1",
      relationTypeId: "holdsStandardRole",
      sourceEntityId: "h2a_inst:a1",
      targetEntityId: "h2a_role:AGENTS",
      attributes: { grantReason: "org-ratified", priority: 2 },
    },
    {
      edgeId: "e:arch1",
      relationTypeId: "actsAsArchiActor",
      sourceEntityId: "h2a_inst:a1",
      targetEntityId: "archi_v1:actor:eng",
    },
  ];
  const runStrict = (nodes: readonly H2aSeedGraphNode[], edges: readonly H2aSeedGraphEdge[]) =>
    upsertRoleOntologyGraph(buildUpsertInput(strictDoc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);
  return { opts, R, strictDoc, validNodes, validEdges, runStrict };
}

describe("h2a lineage registration gate (4-E1)", () => {
  it(
    "the two h2a templates register when signed by PRINCIPAL or EXECUTIF with the registration right, " +
      "and CONDUCTOR, AGENTS, an engram self-write and a Track caller are refused",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const rolesDoc = makeRolesTemplate();
      const rolesInput = buildUpsertInput(rolesDoc, { by: PRINCIPAL_SIGNER, role: "PRINCIPAL" });
      const r1 = await upsertRoleOntologyGraph(rolesInput, opts);
      expect(r1.status).toBe("accepted");
      if (r1.status !== "accepted") return;
      const storedR1 = await store.resolveTemplateVersion({
        lineage: "h2a",
        templateId: H2A_ROLES_TEMPLATE_ID,
        templateVersion: "1.0.0",
      });
      expect(storedR1.ok).toBe(true);
      if (!storedR1.ok || storedR1.status !== "found") return;
      expect(r1).toEqual({
        status: "accepted",
        graphCommitId: expectedCommitId(rolesInput, storedR1.record.bundleDigest),
        templateEnvelope: rolesInput.templateEnvelope,
        rawSha256: sha256(rolesInput.rawTemplateUtf8),
        templateDigestSha256: rolesInput.templateEnvelope.templateDigestSha256,
        presentationDigest: storedR1.record.presentationDigest,
        pinsDigest: storedR1.record.pinsDigest,
        bundleDigest: storedR1.record.bundleDigest,
        idempotent: false,
        validatedSeedNodeCount: 0,
        validatedSeedEdgeCount: 0,
        warnings: [],
      });
      expect(await upsertRoleOntologyGraph(rolesInput, opts)).toEqual({ ...r1, idempotent: true });

      const harnessDoc = makeHarnessTemplate(r1.templateDigestSha256, {
        templateId: "sentropic.agile-product", digest: trackDigest, wbs: "WorkPackage", item: "UserStory",
      });
      const harnessInput = buildUpsertInput(harnessDoc, { by: EXECUTIF_SIGNER, role: "EXECUTIF", mandateId: "m-ex" });
      const r2 = await upsertRoleOntologyGraph(harnessInput, opts);
      expect(r2.status).toBe("accepted");
      if (r2.status !== "accepted") return;
      const storedR2 = await store.resolveTemplateVersion({
        lineage: "h2a",
        templateId: H2A_HARNESS_TEMPLATE_ID,
        templateVersion: "1.0.0",
      });
      expect(storedR2.ok).toBe(true);
      if (!storedR2.ok || storedR2.status !== "found") return;
      expect(r2).toEqual({
        status: "accepted",
        graphCommitId: expectedCommitId(harnessInput, storedR2.record.bundleDigest),
        templateEnvelope: harnessInput.templateEnvelope,
        rawSha256: sha256(harnessInput.rawTemplateUtf8),
        templateDigestSha256: harnessInput.templateEnvelope.templateDigestSha256,
        presentationDigest: storedR2.record.presentationDigest,
        pinsDigest: storedR2.record.pinsDigest,
        bundleDigest: storedR2.record.bundleDigest,
        idempotent: false,
        validatedSeedNodeCount: 0,
        validatedSeedEdgeCount: 0,
        warnings: [],
      });

      const { store: cleanStore } = await openRegistryWithTrack("sentropic.agile-product");
      const cleanOpts = { registry: cleanStore, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const deniedRoles: ReadonlyArray<readonly [TestSigner, string]> = [
        [CONDUCTOR_SIGNER, "CONDUCTOR"], [AGENTS_SIGNER, "AGENTS"],
        [CONTROL_SIGNER, "CONTROL"], [MANDATAIRE_SIGNER, "MANDATAIRE"],
      ];
      for (const [signer, role] of deniedRoles) {
        expect(await upsertRoleOntologyGraph(buildUpsertInput(rolesDoc, { by: signer, role }), cleanOpts)).toEqual(
          refused(
            "refused-unauthorized",
            "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION",
            "input.writerMandate.actor.role",
            H2A_ROLES_TEMPLATE_ID,
            "input.writerMandate.actor.role must be PRINCIPAL or EXECUTIF",
          ),
        );
      }
      for (const badProvider of ["engram", "@sentropic/engram", "sentropic.track", "dreaming", "unknown"]) {
        expect(
          await upsertRoleOntologyGraph(buildUpsertInput(rolesDoc, { callerProvider: badProvider }), cleanOpts),
        ).toEqual(
          refused(
            "refused-unauthorized",
            "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION",
            "input.callerProvider",
            H2A_ROLES_TEMPLATE_ID,
            "input.callerProvider must be sentropic.h2a",
          ),
        );
      }
      for (const badRights of [["session:write"], ["memory:capture"], [LINEAGE_REGISTRATION_RIGHTS.track]]) {
        expect(await upsertRoleOntologyGraph(buildUpsertInput(rolesDoc, { rights: badRights }), cleanOpts)).toEqual(
          refused(
            "refused-unauthorized",
            "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION",
            "input.writerMandate.body.rights",
            H2A_ROLES_TEMPLATE_ID,
            "input.writerMandate.body.rights must grant engram:register-template:h2a",
          ),
        );
      }
      expect(await cleanStore.listTemplates({ lineage: "h2a" })).toEqual({ ok: true, status: "ok", records: [] });
    },
  );
});

describe("h2a lineage composition, archi@1, external anchors, and cycles (RED 2)", () => {
  it(
    "archi@1 stays byte-identical, the read-only Track pins and the four external Track skill anchors are accepted, " +
      "and a Track type redefinition or a cyclic skill graph is refused",
    async () => {
      const variants: ReadonlyArray<
        readonly ["sentropic.agile-product" | "sentropic.programme-wbs", string, string]
      > = [
        ["sentropic.agile-product", "WorkPackage", "UserStory"],
        ["sentropic.programme-wbs", "ProgrammeWbs", "Deliverable"],
      ];
      const expectedArchiOk = {
        ok: true,
        status: "byte-identical",
        templateDigestSha256: ARCHI_V1_BOOTSTRAP_RECORD.templateDigestSha256,
        rawSha256: ARCHI_V1_BOOTSTRAP_RECORD.rawSha256,
        byteLength: ARCHI_V1_BOOTSTRAP_RECORD.pinnedRawBytes.byteLength,
      };
      for (const [trackId, wbs, item] of variants) {
        const { store, trackDigest } = await openRegistryWithTrack(trackId);
        const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
        expect(await verifyArchiV1Unchanged(store)).toEqual(expectedArchiOk);
        const rolesSeed = makeRolesSeedGraph();
        const r1In = buildUpsertInput(makeRolesTemplate(), {
          seedGraphNodes: rolesSeed.nodes,
          seedGraphEdges: rolesSeed.edges,
        });
        const r1 = await upsertRoleOntologyGraph(r1In, opts);
        expect(r1.status).toBe("accepted");
        if (r1.status !== "accepted") return;
        expect(r1).toEqual({
          status: "accepted",
          graphCommitId: expectedCommitId(r1In, r1.bundleDigest),
          templateEnvelope: r1In.templateEnvelope,
          rawSha256: sha256(r1In.rawTemplateUtf8),
          templateDigestSha256: r1In.templateEnvelope.templateDigestSha256,
          presentationDigest: r1.presentationDigest,
          pinsDigest: r1.pinsDigest,
          bundleDigest: r1.bundleDigest,
          idempotent: false,
          validatedSeedNodeCount: 7,
          validatedSeedEdgeCount: 6,
          warnings: [],
        });

        const hDoc = makeHarnessTemplate(r1.templateDigestSha256, {
          templateId: trackId, digest: trackDigest, wbs, item,
        });
        const hSeed = makeHarnessSeedGraph(wbs, item);
        const r2In = buildUpsertInput(hDoc, {
          by: EXECUTIF_SIGNER, role: "EXECUTIF", seedGraphNodes: hSeed.nodes, seedGraphEdges: hSeed.edges,
        });
        const r2 = await upsertRoleOntologyGraph(r2In, opts);
        expect(r2.status).toBe("accepted");
        if (r2.status !== "accepted") return;
        expect(r2).toEqual({
          status: "accepted",
          graphCommitId: expectedCommitId(r2In, r2.bundleDigest),
          templateEnvelope: r2In.templateEnvelope,
          rawSha256: sha256(r2In.rawTemplateUtf8),
          templateDigestSha256: r2In.templateEnvelope.templateDigestSha256,
          presentationDigest: r2.presentationDigest,
          pinsDigest: r2.pinsDigest,
          bundleDigest: r2.bundleDigest,
          idempotent: false,
          validatedSeedNodeCount: 10,
          validatedSeedEdgeCount: 6,
          warnings: [],
        });
        expect(await verifyArchiV1Unchanged(store)).toEqual(expectedArchiOk);
      }

      // Distinct seed graphs on identical template + originTxId produce distinct graphCommitId (kills C47)
      const { store: sA } = await openRegistryWithTrack("sentropic.agile-product");
      const { store: sB } = await openRegistryWithTrack("sentropic.agile-product");
      const rAIn = buildUpsertInput(makeRolesTemplate(), {
        seedGraphNodes: [{ entityId: "h2a_scope:a", entityTypeId: "H2aScope", payload: { scopeId: "a" } }],
      });
      const rBIn = buildUpsertInput(makeRolesTemplate(), {
        seedGraphNodes: [{ entityId: "h2a_scope:b", entityTypeId: "H2aScope", payload: { scopeId: "b" } }],
      });
      const rA = await upsertRoleOntologyGraph(rAIn, {
        registry: sA, trustRoot: TRUST_ROOT, clock: { now: () => NOW },
      });
      const rB = await upsertRoleOntologyGraph(rBIn, {
        registry: sB, trustRoot: TRUST_ROOT, clock: { now: () => NOW },
      });
      expect(rA.status).toBe("accepted");
      expect(rB.status).toBe("accepted");
      if (rA.status === "accepted" && rB.status === "accepted") {
        expect(rA.graphCommitId).toBe(expectedCommitId(rAIn, rA.bundleDigest));
        expect(rB.graphCommitId).toBe(expectedCommitId(rBIn, rB.bundleDigest));
        expect(rA.graphCommitId).not.toBe(rB.graphCommitId);
      }
    },
  );

  it(
    "harness generic skills stay free of Track pins and @sentropic/track anchors keep null digests with zero steps",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const r1 = await upsertRoleOntologyGraph(buildUpsertInput(makeRolesTemplate()), opts);
      if (r1.status !== "accepted") throw new Error("setup failed");
      const baseHDoc = makeHarnessTemplate(r1.templateDigestSha256, {
        templateId: "sentropic.agile-product", digest: trackDigest, wbs: "WorkPackage", item: "UserStory",
      });
      const baseSeed = makeHarnessSeedGraph("WorkPackage", "UserStory");
      const runH = (doc: Record<string, unknown>, nodes = baseSeed.nodes, edges = baseSeed.edges) =>
        upsertRoleOntologyGraph(buildUpsertInput(doc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);
      const H = H2A_HARNESS_TEMPLATE_ID;
      const trackRelMsg = "must bind read-only Track targets only on allowed harness/scope relations";

      const badPlanPin = baseSeed.nodes.map((n) =>
        n.entityId === "h2a_skill:harness/plan" ? { ...n, payload: { ...n.payload, requiresTrackPin: true } } : n,
      );
      expect(await runH(baseHDoc, badPlanPin)).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_DOMAIN_POLICY_INVALID",
          "input.seedGraphNodes[0].payload.requiresTrackPin",
          H,
          "input.seedGraphNodes[0].payload.requiresTrackPin must be false on generic skill",
        ),
      );
      const badPlanEdge = [
        ...baseSeed.edges,
        {
          edgeId: "e:badplan",
          relationTypeId: "projectsTrackDecisionOrReport",
          sourceEntityId: "h2a_skill:harness/plan",
          targetEntityId: "track_domain:TrackDecision:dec-2",
        },
      ];
      expect(await runH(baseHDoc, baseSeed.nodes, badPlanEdge)).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_DOMAIN_POLICY_INVALID",
          "input.seedGraphEdges[6]",
          H,
          "input.seedGraphEdges[6] must keep requiresTrackPin:false off Track",
        ),
      );
      const frozenAnchor = baseSeed.nodes.map((n) =>
        n.entityId === "h2a_skill:track/present-decision"
          ? { ...n, payload: { ...n.payload, skillArtifactDigest: SKILL_DIGEST } }
          : n,
      );
      expect(await runH(baseHDoc, frozenAnchor)).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          "input.seedGraphNodes[3].payload.skillArtifactDigest",
          H,
          "input.seedGraphNodes[3].payload.skillArtifactDigest must be null for @sentropic/track anchors",
        ),
      );
      const anchorStep = [
        ...baseSeed.edges,
        {
          edgeId: "e:badstep",
          relationTypeId: "hasEntryStep",
          sourceEntityId: "h2a_skill:track/present-decision",
          targetEntityId: "h2a_step:s1",
        },
      ];
      expect(await runH(baseHDoc, baseSeed.nodes, anchorStep)).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          "input.seedGraphEdges[6]",
          H,
          "input.seedGraphEdges[6] must not attach H2aSkillStepNode to a @sentropic/track anchor",
        ),
      );
    },
  );

  it(
    "claiming a @sentropic/track skill under @sentropic/h2a or attaching steps to anchors is refused",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const r1 = await upsertRoleOntologyGraph(buildUpsertInput(makeRolesTemplate()), opts);
      if (r1.status !== "accepted") throw new Error("setup failed");
      const baseHDoc = makeHarnessTemplate(r1.templateDigestSha256, {
        templateId: "sentropic.agile-product", digest: trackDigest, wbs: "WorkPackage", item: "UserStory",
      });
      const baseSeed = makeHarnessSeedGraph("WorkPackage", "UserStory");
      const runH = (doc: Record<string, unknown>, nodes = baseSeed.nodes, edges = baseSeed.edges) =>
        upsertRoleOntologyGraph(buildUpsertInput(doc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);
      const H = H2A_HARNESS_TEMPLATE_ID;

      // Blocker 2b: hijacking @sentropic/track skill under @sentropic/h2a & non-hasEntryStep anchor/step edges
      for (const anchor of H2A_EXTERNAL_TRACK_SKILL_ANCHORS) {
        const hijackNodes: H2aSeedGraphNode[] = [
          {
            entityId: `h2a_skill:hijack-${anchor}`,
            entityTypeId: "H2aHarnessSkillGraph",
            payload: {
              skillNamespaceId: anchor,
              packageOwner: "@sentropic/h2a",
              requiresTrackPin: true,
              skillArtifactDigest: SKILL_DIGEST,
            },
          },
        ];
        expect(await runH(baseHDoc, hijackNodes, [])).toEqual(
          refused(
            "refused-metamodel-invalid",
            "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
            "input.seedGraphNodes[0].payload.skillNamespaceId",
            H,
            "input.seedGraphNodes[0].payload.skillNamespaceId " +
              "must not claim @sentropic/track skill under @sentropic/h2a",
          ),
        );
      }
      expect(
        await runH(
          baseHDoc,
          [
            {
              entityId: "h2a_skill:unknown",
              entityTypeId: "H2aHarnessSkillGraph",
              payload: {
                skillNamespaceId: "harness/not-in-h2a",
                packageOwner: "@sentropic/h2a",
                requiresTrackPin: false,
                skillArtifactDigest: SKILL_DIGEST,
              },
            },
          ],
          [],
        ),
      ).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_ATTR_INVALID_DECLARATION",
          "input.seedGraphNodes[0].payload.skillNamespaceId",
          H,
          "input.seedGraphNodes[0].payload.skillNamespaceId must be one of the 13 @sentropic/h2a skills",
        ),
      );
      const customStepDoc = {
        ...baseHDoc,
        relation_types: {
          ...(baseHDoc.relation_types as Record<string, unknown>),
          customAnchorStep: { source_types: ["H2aHarnessSkillGraph"], target_types: ["H2aSkillStepNode"] },
          customStepToAnchor: { source_types: ["H2aSkillStepNode"], target_types: ["H2aHarnessSkillGraph"] },
        },
      };
      for (const badCustomEdge of [
        {
          edgeId: "e:cust1",
          relationTypeId: "customAnchorStep",
          sourceEntityId: "h2a_skill:track/propose-workpackages",
          targetEntityId: "h2a_step:s1",
        },
        {
          edgeId: "e:cust2",
          relationTypeId: "customStepToAnchor",
          sourceEntityId: "h2a_step:s1",
          targetEntityId: "h2a_skill:track/propose-workpackages",
        },
      ]) {
        expect(await runH(customStepDoc, baseSeed.nodes, [...baseSeed.edges, badCustomEdge])).toEqual(
          refused(
            "refused-metamodel-invalid",
            "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
            "input.seedGraphEdges[6]",
            H,
            "input.seedGraphEdges[6] must not attach H2aSkillStepNode to a @sentropic/track anchor",
          ),
        );
      }

    },
  );

  it(
    "archi@1 source endpoints, disallowed archi targets, mixed Track targets, and Track redefinitions are refused",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const r1 = await upsertRoleOntologyGraph(buildUpsertInput(makeRolesTemplate()), opts);
      if (r1.status !== "accepted") throw new Error("setup failed");
      const baseHDoc = makeHarnessTemplate(r1.templateDigestSha256, {
        templateId: "sentropic.agile-product", digest: trackDigest, wbs: "WorkPackage", item: "UserStory",
      });
      const baseSeed = makeHarnessSeedGraph("WorkPackage", "UserStory");
      const runH = (doc: Record<string, unknown>, nodes = baseSeed.nodes, edges = baseSeed.edges) =>
        upsertRoleOntologyGraph(buildUpsertInput(doc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);
      const H = H2A_HARNESS_TEMPLATE_ID;
      const trackRelMsg = "must bind read-only Track targets only on allowed harness/scope relations";

      // Blocker 2c: archi_v1:* source endpoint, disallowed archi_v1 target, mixed Track target_types
      const archiSrcDoc = {
        ...baseHDoc,
        relation_types: {
          ...(baseHDoc.relation_types as Record<string, unknown>),
          archiSourceMut: { source_types: ["archi_v1:actor"], target_types: ["H2aHarnessSkillGraph"] },
        },
      };
      expect(await runH(archiSrcDoc, [], [])).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          "relation_types.archiSourceMut",
          H,
          "relation_types.archiSourceMut must not attach outgoing relations from archi@1",
        ),
      );
      const archiBadTgtDoc = {
        ...baseHDoc,
        relation_types: {
          ...(baseHDoc.relation_types as Record<string, unknown>),
          archiStoreRef: { source_types: ["H2aMasterHarnessRule"], target_types: ["archi_v1:store"] },
        },
      };
      expect(await runH(archiBadTgtDoc, [], [])).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          "relation_types.archiStoreRef",
          H,
          "relation_types.archiStoreRef must reference archi@1 only via actor, artifact, runtime, or repo",
        ),
      );
      const mixedTrackTgtDoc = {
        ...baseHDoc,
        relation_types: {
          ...(baseHDoc.relation_types as Record<string, unknown>),
          governsTrackWbsScope: {
            source_types: ["H2aDevScopeBoundary"],
            target_types: ["track_domain:WorkPackage", "H2aSkillStepNode"],
          },
        },
      };
      expect(await runH(mixedTrackTgtDoc, [], [])).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          "relation_types.governsTrackWbsScope",
          H,
          `relation_types.governsTrackWbsScope ${trackRelMsg}`,
        ),
      );

      const redefNodeDoc = {
        ...baseHDoc,
        node_types: {
          ...(baseHDoc.node_types as Record<string, unknown>),
          "track_domain:WorkPackage": { definition: "x" },
        },
      };
      expect(await runH(redefNodeDoc, [], [])).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          "node_types.track_domain:WorkPackage",
          H,
          "node_types.track_domain:WorkPackage must be local",
        ),
      );
      expect(await runH({ ...baseHDoc, extends: "track_domain" }, [], [])).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          "extends",
          H,
          "extends must not override external types",
        ),
      );
      const badRelDoc = {
        ...baseHDoc,
        relation_types: {
          ...(baseHDoc.relation_types as Record<string, unknown>),
          customTrackMut: { source_types: ["H2aDevScopeBoundary"], target_types: ["track_domain:WorkPackage"] },
        },
      };
      expect(await runH(badRelDoc, [], [])).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
          "relation_types.customTrackMut",
          H,
          `relation_types.customTrackMut ${trackRelMsg}`,
        ),
      );
    },
  );

  it(
    "cyclic skill step graphs are refused, including the precedesStep hierarchy fallback",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const r1 = await upsertRoleOntologyGraph(buildUpsertInput(makeRolesTemplate()), opts);
      if (r1.status !== "accepted") throw new Error("setup failed");
      const baseHDoc = makeHarnessTemplate(r1.templateDigestSha256, {
        templateId: "sentropic.agile-product", digest: trackDigest, wbs: "WorkPackage", item: "UserStory",
      });
      const baseSeed = makeHarnessSeedGraph("WorkPackage", "UserStory");
      const runH = (doc: Record<string, unknown>, nodes = baseSeed.nodes, edges = baseSeed.edges) =>
        upsertRoleOntologyGraph(buildUpsertInput(doc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);
      const H = H2A_HARNESS_TEMPLATE_ID;
      const cycEdge = (id: string, src: string, tgt: string): H2aSeedGraphEdge => ({
        edgeId: id, relationTypeId: "precedesStep", sourceEntityId: src, targetEntityId: tgt,
      });
      for (const extra of [
        cycEdge("e:c1", "h2a_step:s1", "h2a_step:s1"),
        cycEdge("e:c2", "h2a_step:s2", "h2a_step:s1"),
        cycEdge("e:c3", "h2a_step:s3", "h2a_step:s1"),
      ]) {
        expect(await runH(baseHDoc, baseSeed.nodes, [...baseSeed.edges, extra])).toEqual(
          refused(
            "refused-metamodel-invalid",
            "MM_REL_INVALID_HIERARCHY",
            "input.seedGraphEdges",
            H,
            "input.seedGraphEdges must be acyclic on precedesStep",
          ),
        );
      }

      // Kills C43: precedesStep cycle refused even when template omits hierarchy on precedesStep
      const noHierDoc = {
        ...baseHDoc,
        relation_types: {
          ...(baseHDoc.relation_types as Record<string, unknown>),
          precedesStep: { source_types: ["H2aSkillStepNode"], target_types: ["H2aSkillStepNode"] },
        },
      };
      expect(
        await runH(noHierDoc, baseSeed.nodes, [...baseSeed.edges, cycEdge("e:fb", "h2a_step:s2", "h2a_step:s1")]),
      ).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_REL_INVALID_HIERARCHY",
          "input.seedGraphEdges",
          H,
          "input.seedGraphEdges must be acyclic on precedesStep",
        ),
      );
    },
  );
});

describe("seed graph schema, id_prefix, declared attributes, and cardinality enforcement (Blocker 2d)", () => {
  it("validates id_prefix and declared node attributes against the normalized template", async () => {
      const { opts, R, strictDoc, validNodes, validEdges, runStrict } = await makeStrictSeedCase();

    for (const badId of ["wrong:AGENTS", "h2a_role:", "h2a_role:   "]) {
      expect(await runStrict([{ ...validNodes[0]!, entityId: badId }], [])).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_NODE_INVALID_IDENTIFIER",
          "input.seedGraphNodes[0].entityId",
          R,
          "input.seedGraphNodes[0].entityId must start with h2a_role:",
        ),
      );
    }

    const p0 = validNodes[0]!.payload;
    const attrCases: ReadonlyArray<readonly [Record<string, unknown>, string, string]> = [
      [{ ...p0, undeclaredField: 999 }, "undeclaredField", "be declared in attributes"],
      [{ roleCode: "AGENTS" }, "canSignMandateArtifact", "be stated"],
      [{ ...p0, roleCode: "SUPERADMIN" }, "roleCode", "be a declared enum value"],
      [{ ...p0, canSignMandateArtifact: "not-a-boolean" }, "canSignMandateArtifact", "be a boolean"],
      [{ ...p0, label: "A" }, "label", "have length >= 2"],
      [{ ...p0, label: "ABCDEFGHIJK" }, "label", "have length <= 10"],
      [{ ...p0, label: "lower" }, "label", "match pattern ^[A-Z]+$"],
      [{ ...p0, weight: 0.1 }, "weight", "be >= 0.5"],
      [{ ...p0, weight: 11 }, "weight", "be <= 10.5"],
      [{ ...p0, rank: 2.5 }, "rank", "be an integer"],
      [{ ...p0, rank: 0 }, "rank", "be >= 1"],
      [{ ...p0, rank: 7 }, "rank", "be <= 6"],
      [{ ...p0, createdAt: "2025-02-29T10:00:00Z" }, "createdAt", "be a valid RFC 3339 timestamp"],
      [{ ...p0, specDigest: "not-a-digest" }, "specDigest", "be a valid digest"],
      [{ ...p0, tags: [] }, "tags", "have >= 1 items"],
      [{ ...p0, tags: ["a", "b", "c"] }, "tags", "have <= 2 items"],
      [{ ...p0, tags: [""] }, "tags[0]", "have length >= 1"],
      [{ ...p0, meta: {} }, "meta.owner", "be stated"],
      [{ ...p0, meta: { owner: "h2a", extra: 1 } }, "meta.extra", "be declared in attributes"],
    ];
    for (const [badPayload, subPath, expectedMsg] of attrCases) {
      const path = `input.seedGraphNodes[0].payload.${subPath}`;
      expect(await runStrict([{ ...validNodes[0]!, payload: badPayload }, validNodes[1]!], validEdges)).toEqual(
        refused("refused-metamodel-invalid", "MM_ATTR_INVALID_DECLARATION", path, R, `${path} must ${expectedMsg}`),
      );
    }

    },
  );

  it(
    "validates ref targets and edge attributes against declared types",
    async () => {
      const { opts, R, strictDoc, validNodes, validEdges, runStrict } = await makeStrictSeedCase();

    expect(
      await runStrict(
        [
          validNodes[0]!,
          { ...validNodes[1]!, payload: { ...validNodes[1]!.payload, primaryRoleRef: "h2a_scope:org" } },
          { entityId: "h2a_scope:org", entityTypeId: "H2aScope", payload: {} },
        ],
        validEdges,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphNodes[1].payload.primaryRoleRef",
        R,
        "input.seedGraphNodes[1].payload.primaryRoleRef must reference a declared target type",
      ),
    );
    expect(
      await runStrict(
        [validNodes[0]!, { ...validNodes[1]!, payload: { ...validNodes[1]!.payload, archiRef: "archi_v1:actor:" } }],
        validEdges,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphNodes[1].payload.archiRef",
        R,
        "input.seedGraphNodes[1].payload.archiRef must reference a declared target type",
      ),
    );

    expect(await runStrict(validNodes, [{ ...validEdges[0]!, attributes: undefined }])).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphEdges[0].attributes.grantReason",
        R,
        "input.seedGraphEdges[0].attributes.grantReason must be stated",
      ),
    );
    expect(
      await runStrict(validNodes, [{ ...validEdges[0]!, attributes: { grantReason: "ok", priority: 9 } }]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphEdges[0].attributes.priority",
        R,
        "input.seedGraphEdges[0].attributes.priority must be <= 5",
      ),
    );
    expect(
      await runStrict(validNodes, [{ ...validEdges[0]!, attributes: { grantReason: "ok", bogus: true } }]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphEdges[0].attributes.bogus",
        R,
        "input.seedGraphEdges[0].attributes.bogus must be declared in attributes",
      ),
    );

    },
  );

  it(
    "enforces relation cardinalities and accepts the strict seed graph",
    async () => {
      const { opts, R, strictDoc, validNodes, validEdges, runStrict } = await makeStrictSeedCase();

    expect(await runStrict(validNodes, [])).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_INVALID_CARDINALITY",
        "input.seedGraphEdges",
        R,
        "input.seedGraphEdges must satisfy holdsStandardRole out cardinality for h2a_inst:a1",
      ),
    );
    const twoRoleNodes: H2aSeedGraphNode[] = [
      ...validNodes,
      {
        entityId: "h2a_role:PRINCIPAL",
        entityTypeId: "H2aStandardRole",
        payload: { roleCode: "PRINCIPAL", canSignMandateArtifact: true },
      },
    ];
    expect(
      await runStrict(twoRoleNodes, [
        validEdges[0]!,
        {
          edgeId: "e:r2",
          relationTypeId: "holdsStandardRole",
          sourceEntityId: "h2a_inst:a1",
          targetEntityId: "h2a_role:PRINCIPAL",
          attributes: { grantReason: "dup" },
        },
      ]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_INVALID_CARDINALITY",
        "input.seedGraphEdges",
        R,
        "input.seedGraphEdges must satisfy holdsStandardRole out cardinality for h2a_inst:a1",
      ),
    );
    expect(await runStrict(twoRoleNodes, [validEdges[0]!])).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_INVALID_CARDINALITY",
        "input.seedGraphEdges",
        R,
        "input.seedGraphEdges must satisfy holdsStandardRole in cardinality for h2a_role:PRINCIPAL",
      ),
    );
    const threeInstNodes: H2aSeedGraphNode[] = [
      ...validNodes,
      {
        entityId: "h2a_inst:a2",
        entityTypeId: "H2aActorInstance",
        payload: { instanceKey: "h2a:a2", capabilities: ["x"] },
      },
      {
        entityId: "h2a_inst:a3",
        entityTypeId: "H2aActorInstance",
        payload: { instanceKey: "h2a:a3", capabilities: ["x"] },
      },
    ];
    expect(
      await runStrict(threeInstNodes, [
        validEdges[0]!,
        { ...validEdges[0]!, edgeId: "e:r2", sourceEntityId: "h2a_inst:a2" },
        { ...validEdges[0]!, edgeId: "e:r3", sourceEntityId: "h2a_inst:a3" },
      ]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_INVALID_CARDINALITY",
        "input.seedGraphEdges",
        R,
        "input.seedGraphEdges must satisfy holdsStandardRole in cardinality for h2a_role:AGENTS",
      ),
    );
    expect(
      await runStrict(validNodes, [
        ...validEdges,
        {
          edgeId: "e:arch2",
          relationTypeId: "actsAsArchiActor",
          sourceEntityId: "h2a_inst:a1",
          targetEntityId: "archi_v1:actor:eng",
        },
      ]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_INVALID_CARDINALITY",
        "input.seedGraphEdges",
        R,
        "input.seedGraphEdges must satisfy actsAsArchiActor in cardinality for archi_v1:actor:eng",
      ),
    );

    const strictIn = buildUpsertInput(strictDoc, { seedGraphNodes: validNodes, seedGraphEdges: validEdges });
    const okStrict = await upsertRoleOntologyGraph(strictIn, opts);
    expect(okStrict.status).toBe("accepted");
    if (okStrict.status === "accepted") {
      expect(okStrict).toEqual({
        status: "accepted",
        graphCommitId: expectedCommitId(strictIn, okStrict.bundleDigest),
        templateEnvelope: strictIn.templateEnvelope,
        rawSha256: sha256(strictIn.rawTemplateUtf8),
        templateDigestSha256: strictIn.templateEnvelope.templateDigestSha256,
        presentationDigest: okStrict.presentationDigest,
        pinsDigest: okStrict.pinsDigest,
        bundleDigest: okStrict.bundleDigest,
        idempotent: false,
        validatedSeedNodeCount: 2,
        validatedSeedEdgeCount: 2,
        warnings: [],
      });
    }

    },
  );

  it(
    "refuses invalid regex patterns and accepts null digests on Track anchors",
    async () => {
      const { store } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const R = H2A_ROLES_TEMPLATE_ID;

    // Invalid regex pattern on attribute returns MM_REGEX_INVALID_UNICODE without throwing
    const badPatDoc = makeRolesTemplate({
      node_types: {
        H2aScope: {
          definition: "Scope.",
          id_prefix: "h2a_scope",
          attributes: { code: { kind: "string", pattern: "[unclosed" } },
        },
      },
    });
    expect(
      await upsertRoleOntologyGraph(
        buildUpsertInput(badPatDoc, {
          seedGraphNodes: [{ entityId: "h2a_scope:x", entityTypeId: "H2aScope", payload: { code: "abc" } }],
        }),
        opts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REGEX_INVALID_UNICODE",
        "input.seedGraphNodes[0].payload.code",
        R,
        "input.seedGraphNodes[0].payload.code must match a valid Unicode RegExp",
      ),
    );

    // @sentropic/track anchor with skillArtifactDigest: null passes declared optional digest attribute on harness
    const { store: hStore, trackDigest: hTrackDig } = await openRegistryWithTrack("sentropic.agile-product");
    const hOpts = { registry: hStore, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
    const rRole = await upsertRoleOntologyGraph(buildUpsertInput(makeRolesTemplate()), hOpts);
    if (rRole.status !== "accepted") throw new Error("setup failed");
    const strictH = makeHarnessTemplate(
      rRole.templateDigestSha256,
      { templateId: "sentropic.agile-product", digest: hTrackDig, wbs: "WorkPackage", item: "UserStory" },
      {
        node_types: {
          ...(makeHarnessTemplate(rRole.templateDigestSha256).node_types as Record<string, unknown>),
          H2aHarnessSkillGraph: {
            definition: "Skill graph.",
            id_prefix: "h2a_skill",
            attributes: {
              skillNamespaceId: { kind: "string", required: true },
              packageOwner: { kind: "enum", values: ["@sentropic/h2a", "@sentropic/track"], required: true },
              requiresTrackPin: { kind: "boolean", required: true },
              skillArtifactDigest: { kind: "digest", required: false },
            },
          },
        },
      },
    );
    const anchorNode: H2aSeedGraphNode = {
      entityId: "h2a_skill:track/propose-workpackages",
      entityTypeId: "H2aHarnessSkillGraph",
      payload: {
        skillNamespaceId: "propose-workpackages",
        packageOwner: "@sentropic/track",
        requiresTrackPin: true,
        skillArtifactDigest: null,
      },
    };
    const strictHIn = buildUpsertInput(strictH, { seedGraphNodes: [anchorNode] });
    const strictHRes = await upsertRoleOntologyGraph(strictHIn, hOpts);
    expect(strictHRes.status).toBe("accepted");
    if (strictHRes.status === "accepted") {
      expect(strictHRes.graphCommitId).toBe(expectedCommitId(strictHIn, strictHRes.bundleDigest));
    }
  });
});

describe("symmetric guards, injected clock, crypto, and D7 privacy", () => {
  it("enforces symmetric writerMandate envelope and template identity guards", async () => {
    const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
    let clockIso = NOW;
    const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => clockIso } };
    const rolesDoc = makeRolesTemplate();
    const baseIn = buildUpsertInput(rolesDoc);
    const R = H2A_ROLES_TEMPLATE_ID;

    expect(await upsertRoleOntologyGraph({ ...baseIn, writerMandateId: "other-id" }, opts)).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_MANDATE_MISSING_OR_INVALID",
        "input.writerMandateId",
        R,
        "input.writerMandateId must equal writerMandate.body.id",
      ),
    );
    const diffBody = makeMandate({ mandateId: "body-other" });
    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, writerMandate: diffBody.wireEnvelope, envelopeDigest: diffBody.envelopeDigest },
        opts,
      ),
    ).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_MANDATE_MISSING_OR_INVALID",
        "input.writerMandateId",
        R,
        "input.writerMandateId must equal writerMandate.body.id",
      ),
    );

    // Kills C26, C29, C27
    expect(await upsertRoleOntologyGraph({ ...baseIn, metamodelVersion: "engram.metamodel/v2" }, opts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_IDENTITY_UNKNOWN_METAMODEL_VERSION",
        "input.metamodelVersion",
        "input",
        "input.metamodelVersion must be one of: engram.metamodel/v1",
      ),
    );
    expect(
      await upsertRoleOntologyGraph(buildUpsertInput({ ...rolesDoc, metamodel_version: "engram.metamodel/v2" }), opts),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_IDENTITY_UNKNOWN_METAMODEL_VERSION",
        "metamodel_version",
        R,
        "metamodel_version must match input",
      ),
    );
    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, composedLineagePins: [{ ...ARCHI_PIN, templateVersion: "^1.0.0" }] },
        opts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_FLOATING_VERSION",
        "input.composedLineagePins[0].templateVersion",
        "input",
        "input.composedLineagePins[0].templateVersion must be exact SemVer MAJOR.MINOR.PATCH",
      ),
    );

    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, templateEnvelope: { ...baseIn.templateEnvelope, templateId: H2A_HARNESS_TEMPLATE_ID } },
        opts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_IDENTITY_MISSING_REQUIRED",
        "id",
        H2A_HARNESS_TEMPLATE_ID,
        "id must match input.templateEnvelope.templateId",
      ),
    );
    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, templateEnvelope: { ...baseIn.templateEnvelope, templateVersion: "1.0.1" } },
        opts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_VERSION_NOT_EXACT_SEMVER",
        "version",
        R,
        "version must match input.templateEnvelope.templateVersion",
      ),
    );
    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, templateEnvelope: { ...baseIn.templateEnvelope, lineage: "track" } },
        opts,
      ),
    ).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION",
        "input.templateEnvelope.lineage",
        R,
        "input.templateEnvelope.lineage must be h2a",
      ),
    );
    expect(await upsertRoleOntologyGraph(buildUpsertInput({ ...rolesDoc, lineage: "track" }), opts)).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION",
        "lineage",
        R,
        "lineage must be h2a",
        "track",
      ),
    );
    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, templateEnvelope: { ...baseIn.templateEnvelope, templateDigestSha256: ZERO_SHA } },
        opts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DIGEST_MISMATCH",
        "input.templateEnvelope.templateDigestSha256",
        R,
        "input.templateEnvelope.templateDigestSha256 must match digest",
      ),
    );
    expect(await upsertRoleOntologyGraph({ ...baseIn, composedLineagePins: [] }, opts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_DIGEST_MISMATCH",
        "input.composedLineagePins",
        R,
        "input.composedLineagePins must match template",
      ),
    );
    },
  );

  it(
    "enforces symmetric composed pin digest guards and multi-byte template bounds",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      let clockIso = NOW;
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => clockIso } };
      const rolesDoc = makeRolesTemplate();
      const baseIn = buildUpsertInput(rolesDoc);
      const R = H2A_ROLES_TEMPLATE_ID;
    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, composedLineagePins: [...baseIn.composedLineagePins, { ...ARCHI_PIN, importAlias: "extra" }] },
        opts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_DIGEST_MISMATCH",
        "input.composedLineagePins",
        R,
        "input.composedLineagePins must match template",
      ),
    );
    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, composedLineagePins: [{ ...ARCHI_PIN, importAlias: "wrong_alias" }] },
        opts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_DIGEST_MISMATCH",
        "input.composedLineagePins[0]",
        R,
        "input.composedLineagePins[0] must match pin",
      ),
    );

    // Kills C30: duplicate [pinA, pinA] vs [pinA, pinB]
    const pinB = {
      importAlias: "archi_alt",
      lineage: "archi" as const,
      templateId: "archi",
      templateVersion: "2.0.0",
      templateDigestSha256: SKILL_DIGEST,
    };
    const twoPinIn = buildUpsertInput(makeRolesTemplate({ composed_lineage_pins: [ARCHI_PIN, pinB] }));
    expect(
      await upsertRoleOntologyGraph({ ...twoPinIn, composedLineagePins: [ARCHI_PIN, ARCHI_PIN] }, opts),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_DIGEST_MISMATCH",
        "input.composedLineagePins[1]",
        R,
        "input.composedLineagePins[1] must match pin",
      ),
    );

    // Roles stream forbids Track pin (with or without importAlias — Blocker 2c) and file_projections
    for (const trackPin of [
      {
        importAlias: "track_domain",
        lineage: "track" as const,
        templateId: "sentropic.agile-product",
        templateVersion: "1.0.0",
        templateDigestSha256: trackDigest,
      },
      {
        lineage: "track" as const,
        templateId: "sentropic.agile-product",
        templateVersion: "1.0.0",
        templateDigestSha256: trackDigest,
      },
    ]) {
      const rolesWithTrack = makeRolesTemplate({ composed_lineage_pins: [ARCHI_PIN, trackPin] });
      expect(await upsertRoleOntologyGraph(buildUpsertInput(rolesWithTrack), opts)).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_DOMAIN_POLICY_INVALID",
          "composed_lineage_pins",
          R,
          "composed_lineage_pins must omit track pins",
        ),
      );
    }
    },
  );

  it(
    "refuses roles file projections and enforces injected clock expiry with astral-safe templates",
    async () => {
      const { store } = await openRegistryWithTrack("sentropic.agile-product");
      let clockIso = NOW;
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => clockIso } };
      const rolesDoc = makeRolesTemplate();
      const baseIn = buildUpsertInput(rolesDoc);
      const R = H2A_ROLES_TEMPLATE_ID;
    const rolesWithProj = makeRolesTemplate({
      file_projections: {
        bad: {
          kind: "h2a-harness-overlay", root_dir: ".h2a", relative_path_template: ".h2a/o.json",
          format: "json", include_node_types: ["H2aStandardRole"], order_by: ["entity_id"], projected_fields: ["x"],
        },
      },
    });
    expect(await upsertRoleOntologyGraph(buildUpsertInput(rolesWithProj), opts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_FILE_SHAPE_LINEAGE_FORBIDDEN",
        "file_projections",
        R,
        "file_projections must be omitted",
      ),
    );

    // Multi-byte UTF-8 > 8 MiB refused even when UTF-16 length <= 8 MiB (kills C23)
    expect(await upsertRoleOntologyGraph({ ...baseIn, rawTemplateUtf8: "€".repeat(2_800_000) }, opts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_PARSE_ERROR",
        "input.rawTemplateUtf8",
        "input",
        "input.rawTemplateUtf8 must be non-empty UTF-8 text",
      ),
    );

    // Valid astral UTF-16 surrogate pair in rawTemplateUtf8 accepted (kills C09)
    const astralDoc = makeRolesTemplate({
      node_types: {
        ...(rolesDoc.node_types as Record<string, unknown>),
        H2aScope: { definition: "Scope \uD83D\uDE80 ok", id_prefix: "h2a_scope" },
      },
    });
    const astralIn = buildUpsertInput(astralDoc);
    const astralRes = await upsertRoleOntologyGraph(astralIn, opts);
    expect(astralRes.status).toBe("accepted");
    if (astralRes.status === "accepted") {
      expect(astralRes.graphCommitId).toBe(expectedCommitId(astralIn, astralRes.bundleDigest));
    }

    // Injected clock expiry boundary
    const { store: expStore } = await openRegistryWithTrack("sentropic.agile-product");
    const expOpts = { registry: expStore, trustRoot: TRUST_ROOT, clock: { now: () => clockIso } };
    const expMsg = "request.wireEnvelope.body.expiresAt must be later than the instant the clock reads";
    for (const badExp of [NOW, MINUS_1MS]) {
      expect(await upsertRoleOntologyGraph(buildUpsertInput(rolesDoc, { expiresAt: badExp }), expOpts)).toEqual(
        refused(
          "refused-unauthorized",
          "MM_AUTH_MANDATE_MISSING_OR_INVALID",
          "input.writerMandate.body.expiresAt",
          R,
          expMsg,
        ),
      );
    }
    const expPlus1 = buildUpsertInput(rolesDoc, { expiresAt: PLUS_1MS });
    const okExp = await upsertRoleOntologyGraph(expPlus1, expOpts);
    expect(okExp.status).toBe("accepted");
    if (okExp.status === "accepted") {
      expect(okExp.graphCommitId).toBe(expectedCommitId(expPlus1, okExp.bundleDigest));
    }
    clockIso = PLUS_1MS;
    expect(await upsertRoleOntologyGraph(expPlus1, expOpts)).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_MANDATE_MISSING_OR_INVALID",
        "input.writerMandate.body.expiresAt",
        R,
        expMsg,
      ),
    );
  });

  it("refuses revoked and tampered mandates and blocks unscreened PII templates", async () => {
    const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
    const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
    const rolesDoc = makeRolesTemplate();
    const baseIn = buildUpsertInput(rolesDoc);
    const R = H2A_ROLES_TEMPLATE_ID;
    const H = H2A_HARNESS_TEMPLATE_ID;
    const sigMsg =
      "request.wireEnvelope.signatures[0] must be a signature of the signed bytes by a trusted key of the issuer";
    for (const signer of [REVOKED_SIGNER, WRONG_INST_SIGNER, STRANGER_SIGNER]) {
      const signerIn = buildUpsertInput(rolesDoc, { by: signer, role: "PRINCIPAL" });
      expect(await upsertRoleOntologyGraph(signerIn, opts)).toEqual(
        refused(
          "refused-unauthorized",
          "MM_AUTH_MANDATE_MISSING_OR_INVALID",
          "input.writerMandate.signatures[0]",
          R,
          sigMsg,
        ),
      );
    }
    const tamperedEnv = { ...baseIn.writerMandate, id: "env:tampered" } as unknown as H2AWireMandateEnvelope;
    expect(await upsertRoleOntologyGraph({ ...baseIn, writerMandate: tamperedEnv }, opts)).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_MANDATE_MISSING_OR_INVALID",
        "input.envelopeDigest",
        R,
        "request.envelopeDigest must be the SHA-256 of the signed bytes of wireEnvelope",
      ),
    );
    const tamperedNoDig = { ...baseIn, writerMandate: tamperedEnv, envelopeDigest: undefined };
    expect(await upsertRoleOntologyGraph(tamperedNoDig, opts)).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_MANDATE_MISSING_OR_INVALID",
        "input.writerMandate.signatures[0]",
        R,
        sigMsg,
      ),
    );

    // Major 1b: unconditional template D7 screening when options.privacy is omitted (before registry write)
    let spyRegCalls = 0;
    const spyReg = {
      resolveTemplateVersion: store.resolveTemplateVersion,
      registerTemplateVersion: async (...args: unknown[]) => {
        spyRegCalls += 1;
        return store.registerTemplateVersion(args[0] as Parameters<LineageRegistryStore["registerTemplateVersion"]>[0]);
      },
      listTemplates: store.listTemplates,
    };
    const piiTplDoc = makeRolesTemplate({
      node_types: {
        ...(rolesDoc.node_types as Record<string, unknown>),
        H2aScope: { definition: "Contact admin@secret-corp.com", id_prefix: "h2a_scope" },
      },
    });
    expect(
      await upsertRoleOntologyGraph(buildUpsertInput(piiTplDoc), {
        registry: spyReg,
        trustRoot: TRUST_ROOT,
        clock: { now: () => NOW },
      }),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "node_types.H2aScope.definition",
        R,
        "Template value violates D7 confidentiality deny-list (pii:email)",
      ),
    );
    expect(spyRegCalls).toBe(0);
    },
  );

  it(
    "screens salted deny-list hits on seed nodes and edges and honors termSalt",
    async () => {
      const { store } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const rolesDoc = makeRolesTemplate();
      const R = H2A_ROLES_TEMPLATE_ID;

    // Custom salted deny-list screening on seed nodes (input. prefix), seed edges (C44), and template
    const salt = "salt-4e1";
    const secretHash = hashConfidentialTermV1({ term: "TopSecretProject", salt });
    const exemptWordHash = hashConfidentialTermV1({ term: "exempt", salt });
    if (!secretHash.ok || !exemptWordHash.ok) throw new Error("term hash failed");
    const deny = createConfidentialityDenyListV1({
      version: "test.d7/v1",
      saltedTermHashes: [secretHash.value, exemptWordHash.value],
      deterministicPatterns: [],
      piiCategoryRules: [...PII_CATEGORY_RULES_V1],
    });
    if (!deny.ok) throw new Error("deny-list init failed");
    const privOpts = { ...opts, privacy: { denyList: deny.value, termSalt: salt } };
    const secretNode: H2aSeedGraphNode = {
      entityId: "h2a_scope:s1", entityTypeId: "H2aScope", payload: { note: "TopSecretProject" },
    };
    const secretNodeIn = buildUpsertInput(rolesDoc, { seedGraphNodes: [secretNode] });
    expect(await upsertRoleOntologyGraph(secretNodeIn, privOpts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "input.seedGraphNodes[0].payload.note",
        R,
        "Template value violates D7 confidentiality deny-list (salted-term)",
      ),
    );
    // Non-default termSalt ("unknown") does not match salt-4e1 hash, proving termSalt is respected
    const { store: sSalt } = await openRegistryWithTrack("sentropic.agile-product");
    const wrongSaltIn = buildUpsertInput(rolesDoc, { seedGraphNodes: [secretNode] });
    const wrongSaltRes = await upsertRoleOntologyGraph(wrongSaltIn, {
      registry: sSalt,
      trustRoot: TRUST_ROOT,
      clock: { now: () => NOW },
      privacy: { denyList: deny.value, termSalt: "unknown" },
    });
    expect(wrongSaltRes.status).toBe("accepted");
    if (wrongSaltRes.status === "accepted") {
      expect(wrongSaltRes.graphCommitId).toBe(expectedCommitId(wrongSaltIn, wrongSaltRes.bundleDigest));
    }

    // Kills C44: seedGraphEdges[0].attributes screened by both custom salted deny-list and default PII
    const scopePair: H2aSeedGraphNode[] = [
      { entityId: "h2a_scope:org", entityTypeId: "H2aScope", payload: { scopeId: "org" } },
      { entityId: "h2a_scope:ws", entityTypeId: "H2aScope", payload: { scopeId: "ws" } },
    ];
    const secretEdge: H2aSeedGraphEdge = {
      edgeId: "e:sec",
      relationTypeId: "parentScope",
      sourceEntityId: "h2a_scope:ws",
      targetEntityId: "h2a_scope:org",
      attributes: { note: "TopSecretProject" },
    };
    expect(
      await upsertRoleOntologyGraph(
        buildUpsertInput(rolesDoc, { seedGraphNodes: scopePair, seedGraphEdges: [secretEdge] }),
        privOpts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "input.seedGraphEdges[0].attributes.note",
        R,
        "Template value violates D7 confidentiality deny-list (salted-term)",
      ),
    );
    const piiEdge: H2aSeedGraphEdge = { ...secretEdge, attributes: { note: "leak@secret-corp.com" } };
    expect(
      await upsertRoleOntologyGraph(
        buildUpsertInput(rolesDoc, { seedGraphNodes: scopePair, seedGraphEdges: [piiEdge] }),
        opts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "input.seedGraphEdges[0].attributes.note",
        R,
        "Template value violates D7 confidentiality deny-list (pii:email)",
      ),
    );
    expect(
      await upsertRoleOntologyGraph(
        buildUpsertInput(
          makeRolesTemplate({
            node_types: {
              ...(rolesDoc.node_types as Record<string, unknown>),
              H2aScope: { definition: "TopSecretProject", id_prefix: "h2a_scope" },
            },
          }),
        ),
        privOpts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "node_types.H2aScope.definition",
        R,
        "Template value violates D7 confidentiality deny-list (salted-term)",
      ),
    );

    },
  );

  it(
    "exempts exact digest paths with empty string on skill and overlay nodes",
    async () => {
      const salt = "salt-4e1";
      const secretHash = hashConfidentialTermV1({ term: "TopSecretProject", salt });
      const exemptWordHash = hashConfidentialTermV1({ term: "exempt", salt });
      if (!secretHash.ok || !exemptWordHash.ok) throw new Error("term hash failed");
      const deny = createConfidentialityDenyListV1({
        version: "test.d7/v1",
        saltedTermHashes: [secretHash.value, exemptWordHash.value],
        deterministicPatterns: [],
        piiCategoryRules: [...PII_CATEGORY_RULES_V1],
      });
      if (!deny.ok) throw new Error("deny-list init failed");
      const rolesDoc = makeRolesTemplate();
      const baseIn = buildUpsertInput(rolesDoc);
      const R = H2A_ROLES_TEMPLATE_ID;
      const H = H2A_HARNESS_TEMPLATE_ID;

    // Major 1c: exact digest exemptions use "" (not "exempt") on H2aHarnessSkillGraph & H2aHarnessOverlayRuleNode ONLY
    const { store: exStore, trackDigest: exTrackDig } = await openRegistryWithTrack("sentropic.agile-product");
    const exR1 = await upsertRoleOntologyGraph(baseIn, {
      registry: exStore, trustRoot: TRUST_ROOT, clock: { now: () => NOW },
    });
    if (exR1.status !== "accepted") throw new Error("exempt setup failed");
    const exBaseH = makeHarnessTemplate(exR1.templateDigestSha256, {
      templateId: "sentropic.agile-product", digest: exTrackDig, wbs: "WorkPackage", item: "UserStory",
    });
    const digestOrExempt = (value: string) =>
      value === "exempt" || value.startsWith("sha256:") ? "digest-or-exempt" : null;
    const exemptOpts = {
      registry: exStore,
      trustRoot: TRUST_ROOT,
      clock: { now: () => NOW },
      privacy: { denyList: deny.value, termSalt: salt, customMatcher: digestOrExempt },
    };
    const exemptSeedNodes: H2aSeedGraphNode[] = [
      {
        entityId: "h2a_skill:harness/plan",
        entityTypeId: "H2aHarnessSkillGraph",
        payload: {
          skillNamespaceId: "harness/plan",
          packageOwner: "@sentropic/h2a",
          requiresTrackPin: false,
          skillArtifactDigest: SKILL_DIGEST,
        },
      },
      {
        entityId: "h2a_ovl:r1",
        entityTypeId: "H2aHarnessOverlayRuleNode",
        payload: { tier: "repo", mandateDigest: MANDATE_DIGEST },
      },
    ];
    const exIn = buildUpsertInput(exBaseH, { seedGraphNodes: exemptSeedNodes });
    const exOk = await upsertRoleOntologyGraph(exIn, exemptOpts);
    expect(exOk.status).toBe("accepted");
    if (exOk.status === "accepted") {
      expect(exOk.graphCommitId).toBe(expectedCommitId(exIn, exOk.bundleDigest));
    }
    expect(
      await upsertRoleOntologyGraph(
        buildUpsertInput(rolesDoc, {
          seedGraphNodes: [
            { entityId: "h2a_scope:s1", entityTypeId: "H2aScope", payload: { skillArtifactDigest: SKILL_DIGEST } },
          ],
        }),
        exemptOpts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "input.seedGraphNodes[0].payload.skillArtifactDigest",
        R,
        "Template value violates D7 confidentiality deny-list (digest-or-exempt)",
      ),
    );
    const exemptScopePair: H2aSeedGraphNode[] = [
      { entityId: "h2a_scope:org", entityTypeId: "H2aScope", payload: { scopeId: "org" } },
      { entityId: "h2a_scope:ws", entityTypeId: "H2aScope", payload: { scopeId: "ws" } },
    ];
    const exemptSecretEdge: H2aSeedGraphEdge = {
      edgeId: "e:sec",
      relationTypeId: "parentScope",
      sourceEntityId: "h2a_scope:ws",
      targetEntityId: "h2a_scope:org",
      attributes: { note: "TopSecretProject" },
    };
    expect(
      await upsertRoleOntologyGraph(
        buildUpsertInput(rolesDoc, {
          seedGraphNodes: exemptScopePair,
          seedGraphEdges: [{ ...exemptSecretEdge, attributes: { skillArtifactDigest: SKILL_DIGEST } }],
        }),
        exemptOpts,
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "input.seedGraphEdges[0].attributes.skillArtifactDigest",
        R,
        "Template value violates D7 confidentiality deny-list (digest-or-exempt)",
      ),
    );

    },
  );

  it(
    "refuses Track overrides and harness skill seed negatives",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const rolesDoc = makeRolesTemplate();
      const baseIn = buildUpsertInput(rolesDoc);
      const R = H2A_ROLES_TEMPLATE_ID;
      const H = H2A_HARNESS_TEMPLATE_ID;

    // Track overrides, .track/ projection refusal, and skill seed negatives (kills C32-C34)
    const r1 = await upsertRoleOntologyGraph(baseIn, opts);
    if (r1.status !== "accepted") throw new Error("roles setup failed");
    const baseH = makeHarnessTemplate(r1.templateDigestSha256, {
      templateId: "sentropic.agile-product", digest: trackDigest, wbs: "WorkPackage", item: "UserStory",
    });
    const nodeInherits = {
      ...baseH,
      node_types: {
        ...(baseH.node_types as Record<string, unknown>),
        H2aDevScopeBoundary: { definition: "x", id_prefix: "h2a_devscope", inherits: "track_domain:WorkPackage" },
      },
    };
    expect(await upsertRoleOntologyGraph(buildUpsertInput(nodeInherits), opts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
        "node_types.H2aDevScopeBoundary.inherits",
        H,
        "node_types.H2aDevScopeBoundary.inherits must not override external types",
      ),
    );
    const trackSourceRel = {
      ...baseH,
      relation_types: {
        ...(baseH.relation_types as Record<string, unknown>),
        governsTrackWbsScope: { source_types: ["track_domain:WorkPackage"], target_types: ["H2aDevScopeBoundary"] },
      },
    };
    expect(await upsertRoleOntologyGraph(buildUpsertInput(trackSourceRel), opts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
        "relation_types.governsTrackWbsScope",
        H,
        "relation_types.governsTrackWbsScope must bind read-only Track targets only on allowed harness/scope relations",
      ),
    );
    const trackProj = {
      ...baseH,
      file_projections: {
        bad: {
          kind: "h2a-harness-overlay", root_dir: ".track", relative_path_template: ".track/x.json",
          format: "json", include_node_types: ["H2aHarnessOverlayRuleNode"], order_by: ["entity_id"],
          projected_fields: ["entityId"],
        },
      },
    };
    expect(await upsertRoleOntologyGraph(buildUpsertInput(trackProj), opts)).toEqual({
      status: "refused-metamodel-invalid",
      diagnostics: [
        metaErr(
          "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN",
          "file_projections.bad.root_dir",
          H,
          "h2a-harness-overlay root_dir must not target Track path .track",
        ),
        metaErr(
          "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN",
          "file_projections.bad.relative_path_template",
          H,
          "h2a harness overlay must never target Track path .track/x.json",
        ),
      ],
    });
    const seed = makeHarnessSeedGraph("WorkPackage", "UserStory");
    const patchNode = (id: string, patch: Record<string, unknown>) =>
      seed.nodes.map((n) => (n.entityId === id ? { ...n, payload: { ...n.payload, ...patch } } : n));
    const runSeed = (nodes: readonly H2aSeedGraphNode[]) =>
      upsertRoleOntologyGraph(buildUpsertInput(baseH, { seedGraphNodes: nodes, seedGraphEdges: seed.edges }), opts);
    expect(await runSeed(patchNode("h2a_skill:harness/track-report", { requiresTrackPin: false }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DOMAIN_POLICY_INVALID",
        "input.seedGraphNodes[1].payload.requiresTrackPin",
        H,
        "input.seedGraphNodes[1].payload.requiresTrackPin must be true on track-report",
      ),
    );
    const badAnchorName = patchNode("h2a_skill:track/present-decision", { skillNamespaceId: "unknown-track-skill" });
    expect(await runSeed(badAnchorName)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphNodes[3].payload.skillNamespaceId",
        H,
        "input.seedGraphNodes[3].payload.skillNamespaceId must be a Track anchor",
      ),
    );
    expect(await runSeed(patchNode("h2a_skill:track/present-decision", { requiresTrackPin: false }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphNodes[3].payload.requiresTrackPin",
        H,
        "input.seedGraphNodes[3].payload.requiresTrackPin must be true",
      ),
    );
    for (const [patch, field, expectedMsg] of [
      [{ skillNamespaceId: "   " }, "skillNamespaceId", "be non-empty string"],
      [{ packageOwner: "@sentropic/other" }, "packageOwner", "be @sentropic/h2a or @sentropic/track"],
      [{ requiresTrackPin: "false" }, "requiresTrackPin", "be a boolean"],
    ] as const) {
      const path = `input.seedGraphNodes[0].payload.${field}`;
      expect(await runSeed(patchNode("h2a_skill:harness/plan", patch))).toEqual(
        refused("refused-metamodel-invalid", "MM_ATTR_INVALID_DECLARATION", path, H, `${path} must ${expectedMsg}`),
      );
    }
  });
});

describe("four-state inputs, non-default shadowing, and standalone symmetric guards", () => {
  it("treats absent, undefined, null, and 'unknown' distinctly across subagent bindings", () => {
    const parent = {
      instanceKey: "h2a:p1",
      role: "AGENTS" as const,
      capabilities: ["cap:b", "cap:a"],
      declaredCapabilities: ["cap:decl"],
      scopes: ["sc:2", "sc:1"],
    };
    const mkBind = (extra?: Record<string, unknown>) => ({
      id: "h2a:p1~leaf",
      parentInstance: "h2a:p1",
      name: "leaf",
      createdAt: NOW,
      ...extra,
    });
    for (const form of [mkBind(), mkBind({ capabilities: undefined, scopes: undefined, requestedRole: undefined })]) {
      expect(resolveSubagentRoleInheritance(form, parent)).toEqual({
        ok: true,
        id: "h2a:p1~leaf",
        parentInstance: "h2a:p1",
        name: "leaf",
        effectiveRole: "AGENTS",
        effectiveCapabilities: ["cap:a", "cap:b"],
        effectiveScopes: ["sc:1", "sc:2"],
        ignoredDeclaredCapabilities: ["cap:decl"],
      });
    }
    expect(resolveSubagentRoleInheritance(mkBind({ capabilities: [], scopes: [], requestedRole: "AGENTS" }), parent))
      .toEqual({
        ok: true,
        id: "h2a:p1~leaf",
        parentInstance: "h2a:p1",
        name: "leaf",
        effectiveRole: "AGENTS",
        effectiveCapabilities: [],
        effectiveScopes: [],
        ignoredDeclaredCapabilities: ["cap:decl"],
      });

    // Kills C15 & parent four-state checks
    const { scopes: _dropSc, declaredCapabilities: _dropDc, ...parentNoOpt } = parent;
    for (const pForm of [parentNoOpt, { ...parentNoOpt, scopes: undefined, declaredCapabilities: undefined }]) {
      expect(resolveSubagentRoleInheritance(mkBind(), pForm)).toEqual({
        ok: true,
        id: "h2a:p1~leaf",
        parentInstance: "h2a:p1",
        name: "leaf",
        effectiveRole: "AGENTS",
        effectiveCapabilities: ["cap:a", "cap:b"],
        effectiveScopes: [],
        ignoredDeclaredCapabilities: [],
      });
    }
    const scopeMsg = "binding.scopes[0] must be within parent scopes";
    expect(resolveSubagentRoleInheritance(mkBind({ scopes: ["sc:1"] }), parentNoOpt)).toEqual(
      guardRefused("H2A_SUBAGENT_SCOPES_EXCEED_PARENT", "binding.scopes[0]", scopeMsg),
    );
    for (const bad of [null, "unknown"]) {
      expect(resolveSubagentRoleInheritance(mkBind(), { ...parentNoOpt, scopes: bad })).toEqual(
        guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "parent.scopes", "parent.scopes must be an array"),
      );
      expect(resolveSubagentRoleInheritance(mkBind(), { ...parentNoOpt, declaredCapabilities: bad })).toEqual(
        guardRefused(
          "MM_SYNTAX_NON_PLAIN_OBJECT",
          "parent.declaredCapabilities",
          "parent.declaredCapabilities must be an array",
        ),
      );
    }

    // Kills C12 (parent.role absent/undefined/null/"unknown" -> MM_SYNTAX_NON_PLAIN_OBJECT, distinct from role guard)
    const { role: _dropRole, ...parentNoRole } = parent;
    expect(resolveSubagentRoleInheritance(mkBind(), parentNoRole)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "parent.role", "parent.role must be stated"),
    );
    expect(resolveSubagentRoleInheritance(mkBind(), { ...parentNoRole, role: undefined })).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "parent.role", "parent.role must be stated"),
    );
    const roleEnumMsg = "parent.role must be one of: PRINCIPAL, EXECUTIF, CONDUCTOR, AGENTS, CONTROL, MANDATAIRE";
    for (const badRole of [null, "unknown"]) {
      expect(resolveSubagentRoleInheritance(mkBind(), { ...parentNoRole, role: badRole })).toEqual(
        guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "parent.role", roleEnumMsg),
      );
    }

    // Kills C11 (binding.createdAt)
    const { createdAt: _dropAt, ...bindNoAt } = mkBind();
    expect(resolveSubagentRoleInheritance(bindNoAt, parent)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding.createdAt", "binding.createdAt must be stated"),
    );
    const instantMsg = "binding.createdAt must be an ISO 8601 UTC instant of the form YYYY-MM-DDTHH:mm:ss.sssZ";
    for (const badAt of [null, "unknown", "2025-02-31T00:00:00.000Z"]) {
      expect(resolveSubagentRoleInheritance(mkBind({ createdAt: badAt }), parent)).toEqual(
        guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding.createdAt", instantMsg),
      );
    }

    for (const bad of [null, "unknown"]) {
      expect(resolveSubagentRoleInheritance(mkBind({ capabilities: bad }), parent)).toEqual(
        guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding.capabilities", "binding.capabilities must be an array"),
      );
    }
    expect(resolveSubagentRoleInheritance(mkBind({ scopes: null }), parent)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding.scopes", "binding.scopes must be an array"),
    );
    expect(resolveSubagentRoleInheritance(mkBind({ scopes: ["unknown"] }), parent)).toEqual(
      guardRefused("H2A_SUBAGENT_SCOPES_EXCEED_PARENT", "binding.scopes[0]", scopeMsg),
    );
    expect(resolveSubagentRoleInheritance(mkBind({ requestedRole: null }), parent)).toEqual(
      guardRefused(
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "binding.requestedRole",
        "binding.requestedRole must be a non-empty string",
      ),
    );
    for (const badReqRole of ["unknown", "PRINCIPAL"]) {
      expect(resolveSubagentRoleInheritance(mkBind({ requestedRole: badReqRole }), parent)).toEqual(
        guardRefused(
          "H2A_SUBAGENT_ROLE_OVERRIDE_FORBIDDEN",
          "binding.requestedRole",
          "binding.requestedRole must be AGENTS",
        ),
      );
    }
    expect(resolveSubagentRoleInheritance(mkBind({ parentInstance: "h2a:wrong" }), parent)).toEqual(
      guardRefused(
        "H2A_SUBAGENT_PARENT_MISMATCH",
        "binding.parentInstance",
        "binding.parentInstance must match id prefix",
      ),
    );
    expect(resolveSubagentRoleInheritance(mkBind({ name: "wrong" }), parent)).toEqual(
      guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "binding.name", "binding.name must match id leaf segment"),
    );
    expect(resolveSubagentRoleInheritance(mkBind(), { ...parent, instanceKey: "h2a:other" })).toEqual(
      guardRefused(
        "H2A_SUBAGENT_PARENT_MISMATCH",
        "binding.parentInstance",
        "binding.parentInstance must match parent key",
      ),
    );

    // Four states + C16 (custom array prototype) + C17 (blank element) on evaluateActorCapabilities
    },
  );

  it("treats absent, undefined, null, and 'unknown' distinctly across actor capabilities", () => {
    const baseActor = { instanceKey: "h2a:a1", capabilities: ["cap:a"] };
    for (const aForm of [baseActor, { ...baseActor, declaredCapabilities: undefined, mandateRights: undefined }]) {
      expect(evaluateActorCapabilities(aForm, undefined)).toEqual({
        ok: true,
        instanceKey: "h2a:a1",
        authoritativeCapabilities: ["cap:a"],
        declaredCapabilities: [],
        mandateRights: [],
        authorizationInputForDeclared: false,
        authorized: true,
        missingCapabilities: [],
        blockedDeclaredOnlyCapabilities: [],
      });
    }
    for (const bad of [null, "unknown"]) {
      expect(evaluateActorCapabilities({ ...baseActor, declaredCapabilities: bad })).toEqual(
        guardRefused(
          "MM_SYNTAX_NON_PLAIN_OBJECT",
          "actor.declaredCapabilities",
          "actor.declaredCapabilities must be an array",
        ),
      );
      expect(evaluateActorCapabilities({ ...baseActor, mandateRights: bad })).toEqual(
        guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "actor.mandateRights", "actor.mandateRights must be an array"),
      );
      expect(evaluateActorCapabilities(baseActor, bad)).toEqual(
        guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "requiredCapabilities", "requiredCapabilities must be an array"),
      );
    }
    const customProtoArr = Object.setPrototypeOf(["cap:a"], Object.create(Array.prototype));
    expect(evaluateActorCapabilities(baseActor, customProtoArr)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "requiredCapabilities", "requiredCapabilities must be a plain array"),
    );
    for (const blankArr of [[""], ["   "]]) {
      expect(evaluateActorCapabilities(baseActor, blankArr)).toEqual(
        guardRefused(
          "MM_SYNTAX_NON_PLAIN_OBJECT",
          "requiredCapabilities[0]",
          "requiredCapabilities[0] must be a non-empty string",
        ),
      );
    }
    expect(evaluateActorCapabilities(baseActor, ["unknown"])).toEqual({
      ok: true,
      instanceKey: "h2a:a1",
      authoritativeCapabilities: ["cap:a"],
      declaredCapabilities: [],
      mandateRights: [],
      authorizationInputForDeclared: false,
      authorized: false,
      missingCapabilities: ["unknown"],
      blockedDeclaredOnlyCapabilities: [],
    });
  });

  it("reverses seed edge order and binds subagents only to AGENTS parents", async () => {
    const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
    const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
    const rolesDoc = makeRolesTemplate();
    const rolesSeed = makeRolesSeedGraph();
    const R = H2A_ROLES_TEMPLATE_ID;
    const H = H2A_HARNESS_TEMPLATE_ID;
    const runRoles = (nodes = rolesSeed.nodes, edges = rolesSeed.edges) =>
      upsertRoleOntologyGraph(buildUpsertInput(rolesDoc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);

    // Reversed edge order (boundToParentAgent before holdsStandardRole) succeeds
    const revIn = buildUpsertInput(rolesDoc, {
      seedGraphNodes: rolesSeed.nodes,
      seedGraphEdges: [...rolesSeed.edges].reverse(),
    });
    const revOk = await upsertRoleOntologyGraph(revIn, opts);
    expect(revOk.status).toBe("accepted");
    if (revOk.status === "accepted") {
      expect(revOk.graphCommitId).toBe(expectedCommitId(revIn, revOk.bundleDigest));
    }

    // Blocker 1b: boundToParentAgent targeting non-AGENTS, dual-role, or unassigned H2aActorInstance is refused
    const parentAgentsMsg = "must bind only to a parent actor holding AGENTS role";
    const prinParentEdges = rolesSeed.edges.map((e) =>
      e.edgeId === "e:root-role" ? { ...e, targetEntityId: "h2a_role:PRINCIPAL" } : e,
    );
    expect(await runRoles(rolesSeed.nodes, prinParentEdges)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DOMAIN_POLICY_INVALID",
        "input.seedGraphEdges[2].targetEntityId",
        R,
        `input.seedGraphEdges[2].targetEntityId ${parentAgentsMsg}`,
      ),
    );
    const dualRoleEdges: H2aSeedGraphEdge[] = [
      ...rolesSeed.edges,
      {
        edgeId: "e:root-prin",
        relationTypeId: "holdsStandardRole",
        sourceEntityId: "h2a_inst:root",
        targetEntityId: "h2a_role:PRINCIPAL",
      },
    ];
    expect(await runRoles(rolesSeed.nodes, dualRoleEdges)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DOMAIN_POLICY_INVALID",
        "input.seedGraphEdges[2].targetEntityId",
        R,
        `input.seedGraphEdges[2].targetEntityId ${parentAgentsMsg}`,
      ),
    );
    const unassignedParentEdges = rolesSeed.edges.filter((e) => e.edgeId !== "e:root-role");
    expect(await runRoles(rolesSeed.nodes, unassignedParentEdges)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DOMAIN_POLICY_INVALID",
        "input.seedGraphEdges[1].targetEntityId",
        R,
        `input.seedGraphEdges[1].targetEntityId ${parentAgentsMsg}`,
      ),
    );

    // Kills C24 & C25: duplicate entityId & duplicate edgeId
    expect(await runRoles([rolesSeed.nodes[0]!, rolesSeed.nodes[0]!], [])).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "input.seedGraphNodes[1]",
        "input",
        "input.seedGraphNodes[1] must not repeat an entry of input.seedGraphNodes",
      ),
    );
    expect(await runRoles(rolesSeed.nodes, [rolesSeed.edges[0]!, rolesSeed.edges[0]!])).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "input.seedGraphEdges[1]",
        "input",
        "input.seedGraphEdges[1] must not repeat an entry of input.seedGraphEdges",
      ),
    );

    const reversedBadSub = [...rolesSeed.nodes].reverse().map((n) =>
      n.entityId === "h2a_sub:grand" ? { ...n, payload: { ...n.payload, capabilities: ["mandate:sign"] } } : n,
    );
    expect(await runRoles(reversedBadSub)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DOMAIN_POLICY_INVALID",
        "input.seedGraphNodes[2].payload.capabilities[0]",
        R,
        "input.seedGraphNodes[2].payload.capabilities[0] must be within parent authoritative capabilities",
      ),
    );

    },
  );

  it(
    "rejects duplicate IDs and invalid subagent and actor seed payloads",
    async () => {
      const { store } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const rolesDoc = makeRolesTemplate();
      const rolesSeed = makeRolesSeedGraph();
      const R = H2A_ROLES_TEMPLATE_ID;
      const runRoles = (nodes = rolesSeed.nodes, edges = rolesSeed.edges) =>
        upsertRoleOntologyGraph(buildUpsertInput(rolesDoc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);
      const patchRolesNode = (id: string, patch: Record<string, unknown>) =>
        rolesSeed.nodes.map((n) => (n.entityId === id ? { ...n, payload: { ...n.payload, ...patch } } : n));

    // Kills C35-C41
    expect(await runRoles(patchRolesNode("h2a_sub:child", { id: "no-tilde" }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_NODE_INVALID_IDENTIFIER",
        "input.seedGraphNodes[3].payload.id",
        R,
        "input.seedGraphNodes[3].payload.id must be a valid <parent>~<leaf> id",
      ),
    );
    expect(await runRoles(patchRolesNode("h2a_sub:child", { parentInstance: "h2a:wrong" }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_NODE_INVALID_IDENTIFIER",
        "input.seedGraphNodes[3].payload.parentInstance",
        R,
        "input.seedGraphNodes[3].payload.parentInstance must match id prefix",
      ),
    );
    expect(await runRoles(patchRolesNode("h2a_sub:child", { name: "wrong" }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_NODE_INVALID_IDENTIFIER",
        "input.seedGraphNodes[3].payload.name",
        R,
        "input.seedGraphNodes[3].payload.name must match id leaf segment",
      ),
    );
    expect(await runRoles(patchRolesNode("h2a_sub:child", { role: "PRINCIPAL" }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DOMAIN_POLICY_INVALID",
        "input.seedGraphNodes[3].payload.role",
        R,
        "input.seedGraphNodes[3].payload.role must be AGENTS",
      ),
    );
    expect(await runRoles(patchRolesNode("h2a_sub:child", { capabilities: ["   "] }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphNodes[3].payload.capabilities",
        R,
        "input.seedGraphNodes[3].payload.capabilities must be string array",
      ),
    );
    expect(await runRoles(patchRolesNode("h2a_inst:root", { instanceKey: "   " }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphNodes[2].payload.instanceKey",
        R,
        "input.seedGraphNodes[2].payload.instanceKey must be non-empty string",
      ),
    );
    expect(await runRoles(patchRolesNode("h2a_inst:root", { capabilities: "not-array" }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphNodes[2].payload.capabilities",
        R,
        "input.seedGraphNodes[2].payload.capabilities must be string array",
      ),
    );
    expect(await runRoles(patchRolesNode("h2a_inst:root", { declaredCapabilities: [""] }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_ATTR_INVALID_DECLARATION",
        "input.seedGraphNodes[2].payload.declaredCapabilities",
        R,
        "input.seedGraphNodes[2].payload.declaredCapabilities must be strings",
      ),
    );
    expect(await runRoles(patchRolesNode("h2a_inst:root", { authorizationInput: true }))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DOMAIN_POLICY_INVALID",
        "input.seedGraphNodes[2].payload.authorizationInput",
        R,
        "input.seedGraphNodes[2].payload.authorizationInput must be false",
      ),
    );

    },
  );

  it(
    "rejects misbound role edges, scope cycles, and empty external target suffixes",
    async () => {
      const { store } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const rolesDoc = makeRolesTemplate();
      const rolesSeed = makeRolesSeedGraph();
      const R = H2A_ROLES_TEMPLATE_ID;
      const runRoles = (nodes = rolesSeed.nodes, edges = rolesSeed.edges) =>
        upsertRoleOntologyGraph(buildUpsertInput(rolesDoc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);
      const badRoleEdge = rolesSeed.edges.map((e) =>
        e.edgeId === "e:role" ? { ...e, targetEntityId: "h2a_role:PRINCIPAL" } : e,
      );
    expect(await runRoles(rolesSeed.nodes, badRoleEdge)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DOMAIN_POLICY_INVALID",
        "input.seedGraphEdges[1].targetEntityId",
        R,
        "input.seedGraphEdges[1].targetEntityId must bind to AGENTS",
      ),
    );
    const badBoundEdge = rolesSeed.edges.map((e) =>
      e.edgeId === "e:sub2" ? { ...e, targetEntityId: "h2a_inst:root" } : e,
    );
    expect(await runRoles(rolesSeed.nodes, badBoundEdge)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_NODE_INVALID_IDENTIFIER",
        "input.seedGraphEdges[3].targetEntityId",
        R,
        "input.seedGraphEdges[3].targetEntityId must match parent",
      ),
    );
    expect(
      await runRoles(rolesSeed.nodes, [
        ...rolesSeed.edges,
        {
          edgeId: "e:sc-cyc",
          relationTypeId: "parentScope",
          sourceEntityId: "h2a_scope:org",
          targetEntityId: "h2a_scope:ws",
        },
      ]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_INVALID_HIERARCHY",
        "input.seedGraphEdges",
        R,
        "input.seedGraphEdges must be acyclic on parentScope",
      ),
    );
    expect(
      await runRoles(rolesSeed.nodes, [
        ...rolesSeed.edges,
        {
          edgeId: "e:dup-p",
          relationTypeId: "parentScope",
          sourceEntityId: "h2a_scope:ws",
          targetEntityId: "h2a_scope:org",
        },
      ]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_INVALID_HIERARCHY",
        "input.seedGraphEdges",
        R,
        "input.seedGraphEdges must be a tree on parentScope",
      ),
    );

    // Kills C42 (empty & whitespace external target suffix)
    for (const badExtTarget of ["archi_v1:actor:", "archi_v1:actor:   "]) {
      const badExtEdges = rolesSeed.edges.map((e) =>
        e.edgeId === "e:archi" ? { ...e, targetEntityId: badExtTarget } : e,
      );
      expect(await runRoles(rolesSeed.nodes, badExtEdges)).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_REL_UNKNOWN_ENDPOINT_TYPE",
          "input.seedGraphEdges[5].targetEntityId",
          R,
          "input.seedGraphEdges[5].targetEntityId must match target_types",
        ),
      );
    }
    },
  );

  it(
    "rejects unknown endpoints and types and invalid harness digests",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const rolesDoc = makeRolesTemplate();
      const rolesSeed = makeRolesSeedGraph();
      const R = H2A_ROLES_TEMPLATE_ID;
      const runRoles = (nodes = rolesSeed.nodes, edges = rolesSeed.edges) =>
        upsertRoleOntologyGraph(buildUpsertInput(rolesDoc, { seedGraphNodes: nodes, seedGraphEdges: edges }), opts);
      expect(
        await runRoles(rolesSeed.nodes, [
          { edgeId: "e:u1", relationTypeId: "parentScope", sourceEntityId: "missing", targetEntityId: "h2a_scope:org" },
        ]),
      ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_UNKNOWN_ENDPOINT_TYPE",
        "input.seedGraphEdges[0].sourceEntityId",
        R,
        "input.seedGraphEdges[0].sourceEntityId must match source_types",
      ),
    );
    expect(
      await runRoles(rolesSeed.nodes, [
        { edgeId: "e:u2", relationTypeId: "parentScope", sourceEntityId: "h2a_scope:ws", targetEntityId: "missing" },
      ]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_UNKNOWN_ENDPOINT_TYPE",
        "input.seedGraphEdges[0].targetEntityId",
        R,
        "input.seedGraphEdges[0].targetEntityId must match target_types",
      ),
    );
    expect(
      await runRoles(rolesSeed.nodes, [
        {
          edgeId: "e:u3",
          relationTypeId: "noSuchRel",
          sourceEntityId: "h2a_scope:ws",
          targetEntityId: "h2a_scope:org",
        },
      ]),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_UNKNOWN_ENDPOINT_TYPE",
        "input.seedGraphEdges[0].relationTypeId",
        R,
        "input.seedGraphEdges[0].relationTypeId must exist in template",
      ),
    );
    expect(await runRoles([{ entityId: "x:1", entityTypeId: "archi_v1:actor", payload: {} }], [])).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
        "input.seedGraphNodes[0].entityTypeId",
        R,
        "input.seedGraphNodes[0].entityTypeId must be local",
      ),
    );
    expect(await runRoles([{ entityId: "x:1", entityTypeId: "NoSuchType", payload: {} }], [])).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_REL_UNKNOWN_ENDPOINT_TYPE",
        "input.seedGraphNodes[0].entityTypeId",
        R,
        "input.seedGraphNodes[0].entityTypeId must exist in node_types",
      ),
    );
    },
  );

  it(
    "validates four-state registration fields and envelope digests",
    async () => {
      const { store, trackDigest } = await openRegistryWithTrack("sentropic.agile-product");
      const opts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
      const rolesDoc = makeRolesTemplate();
      const R = H2A_ROLES_TEMPLATE_ID;
      const H = H2A_HARNESS_TEMPLATE_ID;

    const r1 = await upsertRoleOntologyGraph(buildUpsertInput(rolesDoc), opts);
    if (r1.status !== "accepted") throw new Error("setup failed");
    const hDoc = makeHarnessTemplate(r1.templateDigestSha256, {
      templateId: "sentropic.agile-product", digest: trackDigest, wbs: "WorkPackage", item: "UserStory",
    });
    const hSeed = makeHarnessSeedGraph("WorkPackage", "UserStory");
    for (const badTrackDig of [{}, { skillArtifactDigest: undefined }, { skillArtifactDigest: "unknown" }]) {
      const nodes = hSeed.nodes.map((n) => {
        if (n.entityId !== "h2a_skill:track/present-decision") return n;
        const { skillArtifactDigest: _drop, ...rest } = n.payload;
        return { ...n, payload: { ...rest, ...badTrackDig } };
      });
      const code = badTrackDig.skillArtifactDigest === "unknown"
        ? "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION"
        : "MM_ATTR_INVALID_DECLARATION";
      expect(await upsertRoleOntologyGraph(buildUpsertInput(hDoc, { seedGraphNodes: nodes }), opts)).toEqual(
        refused(
          "refused-metamodel-invalid",
          code,
          "input.seedGraphNodes[3].payload.skillArtifactDigest",
          H,
          "input.seedGraphNodes[3].payload.skillArtifactDigest must be null for @sentropic/track anchors",
        ),
      );
    }
    const badH2aDigs = [
      {},
      { skillArtifactDigest: undefined },
      { skillArtifactDigest: null },
      { skillArtifactDigest: "unknown" },
    ];
    for (const badH2aDig of badH2aDigs) {
      const nodes = hSeed.nodes.map((n) => {
        if (n.entityId !== "h2a_skill:harness/plan") return n;
        const { skillArtifactDigest: _drop, ...rest } = n.payload;
        return { ...n, payload: { ...rest, ...badH2aDig } };
      });
      expect(await upsertRoleOntologyGraph(buildUpsertInput(hDoc, { seedGraphNodes: nodes }), opts)).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_ATTR_INVALID_DECLARATION",
          "input.seedGraphNodes[0].payload.skillArtifactDigest",
          H,
          "input.seedGraphNodes[0].payload.skillArtifactDigest must be a Sha256Digest",
        ),
      );
    }
    const baseIn = buildUpsertInput(rolesDoc);
    expect(await upsertRoleOntologyGraph({ ...baseIn, seedGraphNodes: null }, opts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "input.seedGraphNodes",
        "input",
        "input.seedGraphNodes must be an array",
      ),
    );
    expect(await upsertRoleOntologyGraph({ ...baseIn, seedGraphEdges: "unknown" }, opts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "input.seedGraphEdges",
        "input",
        "input.seedGraphEdges must be an array",
      ),
    );
    for (const badEnvDig of [null, "unknown"]) {
      expect(await upsertRoleOntologyGraph({ ...baseIn, envelopeDigest: badEnvDig }, opts)).toEqual(
        refused(
          "refused-unauthorized",
          "MM_AUTH_MANDATE_MISSING_OR_INVALID",
          "input.envelopeDigest",
          "input",
          "input.envelopeDigest must be sha256:<64 lowercase hex digits>",
        ),
      );
    }
    for (const [rolePatch, expectedMsg] of [
      [{}, "request.wireEnvelope.actor.role must be stated"],
      [{ role: undefined }, "request.wireEnvelope.actor.role must be stated"],
      [{ role: null }, "request.wireEnvelope.actor.role must be one of: PRINCIPAL, EXECUTIF"],
      [{ role: "unknown" }, "request.wireEnvelope.actor.role must be one of: PRINCIPAL, EXECUTIF"],
    ] as const) {
      const { role: _drop, ...actorBase } = baseIn.writerMandate.actor;
      const env = { ...baseIn.writerMandate, actor: { ...actorBase, ...rolePatch } };
      expect(
        await upsertRoleOntologyGraph({ ...baseIn, writerMandate: env, envelopeDigest: undefined }, opts),
      ).toEqual(
        refused(
          "refused-unauthorized",
          "MM_AUTH_MANDATE_MISSING_OR_INVALID",
          "input.writerMandate.actor.role",
          R,
          expectedMsg,
        ),
      );
    }
  });

  it("refuses failing ports and corrupt registry, trust, and clock entries", async () => {
    const rolesDoc = makeRolesTemplate();
    const baseIn = buildUpsertInput(rolesDoc);
    const R = H2A_ROLES_TEMPLATE_ID;
    const okArchi = { ok: true, status: "found", record: { ...ARCHI_V1_BOOTSTRAP_RECORD } };
    const stubReg = (over: Partial<Record<string, (...args: unknown[]) => unknown>>) => ({
      resolveTemplateVersion: async () => okArchi,
      registerTemplateVersion: async () => ({
        status: "accepted",
        rawSha256: baseIn.templateEnvelope.templateDigestSha256,
        templateDigestSha256: baseIn.templateEnvelope.templateDigestSha256,
        presentationDigest: baseIn.templateEnvelope.templateDigestSha256,
        pinsDigest: baseIn.templateEnvelope.templateDigestSha256,
        bundleDigest: baseIn.templateEnvelope.templateDigestSha256,
        idempotent: false,
        warnings: [],
      }),
      listTemplates: async () => ({ ok: true, status: "ok", records: [] }),
      ...over,
    });
    const runOpts = (over: Record<string, unknown>) =>
      upsertRoleOntologyGraph(baseIn, {
        registry: stubReg({}),
        trustRoot: TRUST_ROOT,
        clock: { now: () => NOW },
        ...over,
      });

    const throwArr = new Proxy([], { get() { throw new Error("boom"); } });
    expect(
      await verifyArchiV1Unchanged({
        resolveTemplateVersion: async () => ({
          ok: true, status: "found", record: { ...ARCHI_V1_BOOTSTRAP_RECORD, nodeTypeIds: throwArr },
        }),
      }),
    ).toEqual(archiRefused("archi", "archi@1 bootstrap record must be readable"));

    const regPath = "options.registry.registerTemplateVersion";
    expect(
      await runOpts({ registry: stubReg({ registerTemplateVersion: () => { throw new Error("sync"); } }) }),
    ).toEqual(refused("refused-metamodel-invalid", "MM_DIGEST_MISMATCH", regPath, R, "must not throw"));
    expect(
      await runOpts({ registry: stubReg({ registerTemplateVersion: async () => Promise.reject(new Error("async")) }) }),
    ).toEqual(refused("refused-metamodel-invalid", "MM_DIGEST_MISMATCH", regPath, R, "must not throw"));
    expect(
      await runOpts({
        registry: stubReg({ registerTemplateVersion: async () => ({ status: "refused", diagnostics: [null] }) }),
      }),
    ).toEqual(refused("refused-metamodel-invalid", "MM_DIGEST_MISMATCH", regPath, R, "refused write"));
    expect(
      await runOpts({
        registry: stubReg({ registerTemplateVersion: async () => ({ status: "accepted", idempotent: false }) }),
      }),
    ).toEqual(refused("refused-metamodel-invalid", "MM_DIGEST_MISMATCH", regPath, R, "invalid receipt"));
    expect(
      await runOpts({
        registry: stubReg({
          registerTemplateVersion: async () => ({
            status: "accepted",
            rawSha256: baseIn.templateEnvelope.templateDigestSha256,
            templateDigestSha256: baseIn.templateEnvelope.templateDigestSha256,
            presentationDigest: baseIn.templateEnvelope.templateDigestSha256,
            pinsDigest: baseIn.templateEnvelope.templateDigestSha256,
            bundleDigest: baseIn.templateEnvelope.templateDigestSha256,
            idempotent: false,
            warnings: throwArr,
          }),
        }),
      }),
    ).toEqual(refused("refused-metamodel-invalid", "MM_DIGEST_MISMATCH", regPath, R, "readable receipt"));

    let calls = 0;
    const postTamper = stubReg({
      resolveTemplateVersion: async () => (++calls === 1 ? okArchi : { ok: false, status: "not-found" }),
    });
    expect(await runOpts({ registry: postTamper })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_DIGEST_MISMATCH",
        "archi",
        "archi",
        "archi@1 bootstrap record must be present and valid",
        "archi",
      ),
    );
    expect(await runOpts({ trustRoot: { resolvePublicKey: () => { throw new Error("boom"); } } })).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_MANDATE_MISSING_OR_INVALID",
        "input.writerMandate.signatures[0]",
        R,
        "request.wireEnvelope.signatures[0] must be a signature of the signed bytes by a trusted key of the issuer",
      ),
    );
    const clkMsg = "context.clock.now must answer an ISO 8601 UTC instant of the form YYYY-MM-DDTHH:mm:ss.sssZ";
    for (const badClock of [{ now: () => { throw new Error("boom"); } }, { now: () => "not-an-iso" }]) {
      expect(await runOpts({ clock: badClock })).toEqual(
        refused("refused-metamodel-invalid", "MM_SYNTAX_NON_PLAIN_OBJECT", "options.clock.now", R, clkMsg),
      );
    }
    expect(await runOpts({ privacy: { customMatcher: () => { throw new Error("boom"); } } })).toEqual(
      refused("refused-metamodel-invalid", "MM_PRIVACY_DENYLIST_VIOLATION", "options.privacy", R, "must not throw"),
    );
    for (const badArchiReg of [
      stubReg({ resolveTemplateVersion: () => { throw new Error("sync-archi"); } }),
      stubReg({ resolveTemplateVersion: async () => Promise.reject(new Error("async-archi")) }),
    ]) {
      expect(await runOpts({ registry: badArchiReg })).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_DIGEST_MISMATCH",
          "registry.resolveTemplateVersion",
          "archi",
          "registry.resolveTemplateVersion must resolve archi@1",
          "archi",
        ),
      );
    }

    // Major 1a: options.privacy & options.privacy.denyList settled once at entry with closed schema & validation
    },
  );

  it(
    "refuses invalid options.privacy.denyList entries at the gate",
    async () => {
      const rolesDoc = makeRolesTemplate();
      const baseIn = buildUpsertInput(rolesDoc);
      const R = H2A_ROLES_TEMPLATE_ID;
      const okArchi = { ok: true, status: "found", record: { ...ARCHI_V1_BOOTSTRAP_RECORD } };
      const stubReg = (over: Partial<Record<string, (...args: unknown[]) => unknown>>) => ({
        resolveTemplateVersion: async () => okArchi,
        registerTemplateVersion: async () => ({
          status: "accepted",
          rawSha256: baseIn.templateEnvelope.templateDigestSha256,
          templateDigestSha256: baseIn.templateEnvelope.templateDigestSha256,
          presentationDigest: baseIn.templateEnvelope.templateDigestSha256,
          pinsDigest: baseIn.templateEnvelope.templateDigestSha256,
          bundleDigest: baseIn.templateEnvelope.templateDigestSha256,
          idempotent: false,
          warnings: [],
        }),
        listTemplates: async () => ({ ok: true, status: "ok", records: [] }),
        ...over,
      });
      const runOpts = (over: Record<string, unknown>) =>
        upsertRoleOntologyGraph(baseIn, {
          registry: stubReg({}),
          trustRoot: TRUST_ROOT,
          clock: { now: () => NOW },
          ...over,
        });
    const validDenyRes = createConfidentialityDenyListV1({
      version: "entry.d7/v1",
      saltedTermHashes: [],
      deterministicPatterns: ["forbidden-token"],
      piiCategoryRules: ["email"],
    });
    if (!validDenyRes.ok) throw new Error("deny-list init failed");
    const validDeny = validDenyRes.value;
    const revDeny = Proxy.revocable({}, {});
    revDeny.revoke();
    expect(await runOpts({ privacy: { denyList: revDeny.proxy } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options",
        "options",
        "options must be readable as plain data",
      ),
    );
    for (const badPriv of [null, "unknown"]) {
      expect(await runOpts({ privacy: badPriv })).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_SYNTAX_NON_PLAIN_OBJECT",
          "options.privacy",
          "options",
          "options.privacy must be a plain object",
        ),
      );
    }
    expect(await runOpts({ privacy: { customMatcher: "bad" } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.privacy.customMatcher",
        "options",
        "options.privacy.customMatcher must be a function",
      ),
    );
    for (const badDeny of [null, "unknown"]) {
      expect(await runOpts({ privacy: { denyList: badDeny } })).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_SYNTAX_NON_PLAIN_OBJECT",
          "options.privacy.denyList",
          "options",
          "options.privacy.denyList must be a plain object",
        ),
      );
    }
    expect(await runOpts({ privacy: { termSalt: null } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.privacy.termSalt",
        "options",
        "options.privacy.termSalt must be a non-empty string",
      ),
    );
    expect(await runOpts({ privacy: { denyList: { ...validDeny, undeclaredExtra: 123 } } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.privacy.denyList.undeclaredExtra",
        "options",
        "options.privacy.denyList.undeclaredExtra must not be stated: closed schema",
      ),
    );
    expect(await runOpts({ privacy: { denyList: { ...validDeny, digestSha256: ZERO_SHA } } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "options.privacy.denyList",
        "options",
        "options.privacy.denyList must be a valid ConfidentialityDenyListV1 " +
          "(confidentiality deny-list digest does not bind its rules)",
      ),
    );
    expect(await runOpts({ privacy: { denyList: { ...validDeny, deterministicPatterns: ["[unclosed"] } } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "options.privacy.denyList",
        "options",
        "options.privacy.denyList must be a valid ConfidentialityDenyListV1 " +
          "(deterministicPatterns[0] is not a valid RegExp)",
      ),
    );
    const saltedHash = hashConfidentialTermV1({ term: "Secret", salt: "s1" });
    if (!saltedHash.ok) throw new Error("hash failed");
    const saltedDeny = createConfidentialityDenyListV1({
      version: "s.d7/v1",
      saltedTermHashes: [saltedHash.value],
      deterministicPatterns: [],
      piiCategoryRules: [],
    });
    if (!saltedDeny.ok) throw new Error("deny failed");
    expect(await runOpts({ privacy: { denyList: saltedDeny.value } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "options.privacy.termSalt",
        "options",
        "options.privacy.termSalt must be stated when denyList declares saltedTermHashes",
      ),
    );
    },
  );

  it(
    "screens empty and duplicate deny-list rules and probes absent privacy forms",
    async () => {
      const rolesDoc = makeRolesTemplate();
      const baseIn = buildUpsertInput(rolesDoc);
      const R = H2A_ROLES_TEMPLATE_ID;
      const okArchi = { ok: true, status: "found", record: { ...ARCHI_V1_BOOTSTRAP_RECORD } };
      const stubReg = (over: Partial<Record<string, (...args: unknown[]) => unknown>>) => ({
        resolveTemplateVersion: async () => okArchi,
        registerTemplateVersion: async () => ({
          status: "accepted",
          rawSha256: baseIn.templateEnvelope.templateDigestSha256,
          templateDigestSha256: baseIn.templateEnvelope.templateDigestSha256,
          presentationDigest: baseIn.templateEnvelope.templateDigestSha256,
          pinsDigest: baseIn.templateEnvelope.templateDigestSha256,
          bundleDigest: baseIn.templateEnvelope.templateDigestSha256,
          idempotent: false,
          warnings: [],
        }),
        listTemplates: async () => ({ ok: true, status: "ok", records: [] }),
        ...over,
      });
      const runOpts = (over: Record<string, unknown>) =>
        upsertRoleOntologyGraph(baseIn, {
          registry: stubReg({}),
          trustRoot: TRUST_ROOT,
          clock: { now: () => NOW },
          ...over,
        });
      const validDenyRes = createConfidentialityDenyListV1({
        version: "entry.d7/v1",
        saltedTermHashes: [],
        deterministicPatterns: ["forbidden-token"],
        piiCategoryRules: ["email"],
      });
      if (!validDenyRes.ok) throw new Error("deny-list init failed");
      const validDeny = validDenyRes.value;
      expect(
        await runOpts({
          privacy: {
            denyList: { ...validDeny, saltedTermHashes: [], deterministicPatterns: [], piiCategoryRules: [] },
          },
        }),
      ).toEqual(
        refused(
          "refused-metamodel-invalid",
          "MM_PRIVACY_DENYLIST_VIOLATION",
          "options.privacy.denyList",
          "options",
          "options.privacy.denyList must be a valid ConfidentialityDenyListV1 " +
            "(confidentiality deny-list must declare at least one rule)",
        ),
      );
    expect(await runOpts({ privacy: { denyList: { ...validDeny, piiCategoryRules: ["email", "email"] } } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.privacy.denyList.piiCategoryRules[1]",
        "options",
        "options.privacy.denyList.piiCategoryRules[1] must not repeat an entry of " +
          "options.privacy.denyList.piiCategoryRules",
      ),
    );
    expect(await runOpts({ privacy: { denyList: { ...validDeny, piiCategoryRules: ["unknown"] } } })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.privacy.denyList.piiCategoryRules[0]",
        "options",
        "options.privacy.denyList.piiCategoryRules[0] must be one of: " +
          "email, phone, national-id, iban, secret-token, private-key, client-program-code",
      ),
    );
    // Entry check on options.privacy.denyList runs BEFORE auth (fails even with bad callerProvider)
    expect(
      await upsertRoleOntologyGraph(
        { ...baseIn, callerProvider: "sentropic.engram" },
        {
          registry: stubReg({}),
          trustRoot: TRUST_ROOT,
          clock: { now: () => NOW },
          privacy: { denyList: { ...validDeny, undeclaredExtra: 1 } },
        },
      ),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.privacy.denyList.undeclaredExtra",
        "options",
        "options.privacy.denyList.undeclaredExtra must not be stated: closed schema",
      ),
    );
    // Empty privacy object & explicit undefined fields succeed cleanly (default D7 rules still apply)
    for (const privForm of [{}, { denyList: undefined, termSalt: undefined }]) {
      const okPriv = await runOpts({ privacy: privForm });
      expect(okPriv.status).toBe("accepted");
    }
  });

  it("reads inputs and options.privacy.denyList once via Proxy without firing getters across all entries", async () => {
    const countProxy = <T extends object>(target: T, maxOwnKeys?: number) => {
      let getCalls = 0;
      let ownKeysCalls = 0;
      const descCounts: Record<string, number> = {};
      const proxy = new Proxy(target, {
        get(t, prop, r) {
          getCalls += 1;
          return Reflect.get(t, prop, r);
        },
        ownKeys(t) {
          ownKeysCalls += 1;
          if (maxOwnKeys !== undefined && ownKeysCalls > maxOwnKeys) throw new Error("ownKeys read more than once");
          return Reflect.ownKeys(t);
        },
        getOwnPropertyDescriptor(t, prop) {
          if (typeof prop === "string") descCounts[prop] = (descCounts[prop] ?? 0) + 1;
          return Reflect.getOwnPropertyDescriptor(t, prop);
        },
      });
      return { proxy, getCalls: () => getCalls, ownKeysCalls: () => ownKeysCalls, descCounts };
    };
    const allOnce = (obj: object, counts: Record<string, number>) =>
      Object.fromEntries(Object.keys(obj).map((k) => [k, counts[k] ?? 0]));
    const onesFor = (obj: object) => Object.fromEntries(Object.keys(obj).map((k) => [k, 1]));

    const bindRaw = { id: "h2a:p~leaf", parentInstance: "h2a:p", name: "leaf", createdAt: NOW };
    const parRaw = { instanceKey: "h2a:p", role: "AGENTS" as const, capabilities: ["cap:a"], scopes: ["s:1"] };
    const bP = countProxy(bindRaw, 1);
    const pP = countProxy(parRaw, 1);
    expect(resolveSubagentRoleInheritance(bP.proxy, pP.proxy)).toEqual({
      ok: true,
      id: "h2a:p~leaf",
      parentInstance: "h2a:p",
      name: "leaf",
      effectiveRole: "AGENTS",
      effectiveCapabilities: ["cap:a"],
      effectiveScopes: ["s:1"],
      ignoredDeclaredCapabilities: [],
    });
    expect(bP.getCalls()).toBe(0);
    expect(pP.getCalls()).toBe(0);
    expect(allOnce(bindRaw, bP.descCounts)).toEqual(onesFor(bindRaw));
    expect(allOnce(parRaw, pP.descCounts)).toEqual(onesFor(parRaw));

    const actRaw = { instanceKey: "h2a:a1", capabilities: ["cap:a"], declaredCapabilities: ["cap:d"] };
    const reqArr = ["cap:a"];
    const aP = countProxy(actRaw, 1);
    const rP = countProxy(reqArr, 1);
    expect(evaluateActorCapabilities(aP.proxy, rP.proxy)).toEqual({
      ok: true,
      instanceKey: "h2a:a1",
      authoritativeCapabilities: ["cap:a"],
      declaredCapabilities: ["cap:d"],
      mandateRights: [],
      authorizationInputForDeclared: false,
      authorized: true,
      missingCapabilities: [],
      blockedDeclaredOnlyCapabilities: [],
    });
    expect(aP.getCalls()).toBe(0);
    expect(rP.getCalls()).toBe(0);
    expect(allOnce(actRaw, aP.descCounts)).toEqual(onesFor(actRaw));
    expect(rP.descCounts).toEqual({ length: 1, "0": 1 });

    const { store } = await openRegistryWithTrack("sentropic.agile-product");
    const regPortP = countProxy({ resolveTemplateVersion: store.resolveTemplateVersion });
    expect(await verifyArchiV1Unchanged(regPortP.proxy)).toEqual({
      ok: true,
      status: "byte-identical",
      templateDigestSha256: ARCHI_V1_BOOTSTRAP_RECORD.templateDigestSha256,
      rawSha256: ARCHI_V1_BOOTSTRAP_RECORD.rawSha256,
      byteLength: ARCHI_V1_BOOTSTRAP_RECORD.pinnedRawBytes.byteLength,
    });
    expect(regPortP.getCalls()).toBe(1);

    const denyRes = createConfidentialityDenyListV1({
      version: "proxy.d7/v1",
      saltedTermHashes: [],
      deterministicPatterns: ["never-matches-xyz"],
      piiCategoryRules: ["email"],
    });
    if (!denyRes.ok) throw new Error("deny init failed");
    const denyP = countProxy(denyRes.value, 1);
    const privRaw = { denyList: denyP.proxy, termSalt: "salt-proxy" };
    const privP = countProxy(privRaw, 1);
    const baseIn = buildUpsertInput(makeRolesTemplate(), {
      seedGraphNodes: [{ entityId: "h2a_scope:org", entityTypeId: "H2aScope", payload: { scopeId: "org" } }],
    });
    const optsRaw = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW }, privacy: privP.proxy };
    const inP = countProxy(baseIn, 1);
    const optP = countProxy(optsRaw, 1);
    const okRes = await upsertRoleOntologyGraph(inP.proxy, optP.proxy);
    expect(okRes.status).toBe("accepted");
    if (okRes.status === "accepted") {
      expect(okRes.graphCommitId).toBe(expectedCommitId(baseIn, okRes.bundleDigest));
    }
    expect(inP.getCalls()).toBe(0);
    expect(optP.getCalls()).toBe(0);
    expect(privP.getCalls()).toBe(0);
    expect(denyP.getCalls()).toBe(0);
    expect(denyP.ownKeysCalls()).toBe(1);
    expect(allOnce(baseIn, inP.descCounts)).toEqual(onesFor(baseIn));
    expect(allOnce(optsRaw, optP.descCounts)).toEqual(onesFor(optsRaw));
    expect(allOnce(privRaw, privP.descCounts)).toEqual(onesFor(privRaw));
    expect(allOnce(denyRes.value, denyP.descCounts)).toEqual(onesFor(denyRes.value));

    },
  );

  it(
    "never invokes getters across entry readers",
    async () => {
      const countProxy = <T extends object>(target: T, maxOwnKeys?: number) => {
        let getCalls = 0;
        let ownKeysCalls = 0;
        const descCounts: Record<string, number> = {};
        const proxy = new Proxy(target, {
          get(t, prop, r) {
            getCalls += 1;
            return Reflect.get(t, prop, r);
          },
          ownKeys(t) {
            ownKeysCalls += 1;
            if (maxOwnKeys !== undefined && ownKeysCalls > maxOwnKeys) throw new Error("ownKeys read more than once");
            return Reflect.ownKeys(t);
          },
          getOwnPropertyDescriptor(t, prop) {
            if (typeof prop === "string") descCounts[prop] = (descCounts[prop] ?? 0) + 1;
            return Reflect.getOwnPropertyDescriptor(t, prop);
          },
        });
        return { proxy, getCalls: () => getCalls, ownKeysCalls: () => ownKeysCalls, descCounts };
      };
      const bindRaw = { id: "h2a:p~leaf", parentInstance: "h2a:p", name: "leaf", createdAt: NOW };
      const parRaw = { instanceKey: "h2a:p", role: "AGENTS" as const, capabilities: ["cap:a"], scopes: ["s:1"] };
      const actRaw = { instanceKey: "h2a:a1", capabilities: ["cap:a"], declaredCapabilities: ["cap:d"] };
      const { store } = await openRegistryWithTrack("sentropic.agile-product");
      const denyRes = createConfidentialityDenyListV1({
        version: "proxy.d7/v1",
        saltedTermHashes: [],
        deterministicPatterns: ["never-matches-xyz"],
        piiCategoryRules: ["email"],
      });
      if (!denyRes.ok) throw new Error("deny init failed");
      const baseIn = buildUpsertInput(makeRolesTemplate(), {
        seedGraphNodes: [{ entityId: "h2a_scope:org", entityTypeId: "H2aScope", payload: { scopeId: "org" } }],
      });
    let fired = 0;
    const withGetter = <T extends object>(base: T, key: string) => {
      const clone = { ...base };
      Object.defineProperty(clone, key, { enumerable: true, configurable: true, get() { fired += 1; return "x"; } });
      return clone;
    };
    const arrWithGetter = ["cap:a"];
    Object.defineProperty(arrWithGetter, "0", { enumerable: true, get() { fired += 1; return "cap:a"; } });
    const dataProp = "must be an enumerable data property";
    const plainOpts = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };
    expect(resolveSubagentRoleInheritance(withGetter(bindRaw, "name"), parRaw)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding.name", `binding.name ${dataProp}`),
    );
    expect(resolveSubagentRoleInheritance(bindRaw, withGetter(parRaw, "role"))).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "parent.role", `parent.role ${dataProp}`),
    );
    expect(evaluateActorCapabilities(withGetter(actRaw, "instanceKey"), ["cap:a"])).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "actor.instanceKey", `actor.instanceKey ${dataProp}`),
    );
    expect(evaluateActorCapabilities(actRaw, arrWithGetter)).toEqual(
      guardRefused(
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "requiredCapabilities[0]",
        "requiredCapabilities[0] must be an enumerable data element",
      ),
    );
    expect(await upsertRoleOntologyGraph(withGetter(baseIn, "originTxId"), plainOpts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "input.originTxId",
        "input",
        `input.originTxId ${dataProp}`,
      ),
    );
    expect(await upsertRoleOntologyGraph(baseIn, withGetter(plainOpts, "clock"))).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.clock",
        "options",
        `options.clock ${dataProp}`,
      ),
    );
    const getterDenyOpts = { ...plainOpts, privacy: { denyList: withGetter(denyRes.value, "version") } };
    expect(await upsertRoleOntologyGraph(baseIn, getterDenyOpts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.privacy.denyList.version",
        "options",
        `options.privacy.denyList.version ${dataProp}`,
      ),
    );
    expect(fired).toBe(0);

    // Single-read Proxy on options.privacy.denyList STILL fires ownKeys only once even on a D7 hit
    const hitDenyP = countProxy(denyRes.value, 1);
    const hitIn = buildUpsertInput(makeRolesTemplate(), {
      seedGraphNodes: [{ entityId: "h2a_scope:leak", entityTypeId: "H2aScope", payload: { note: "a@b.example" } }],
    });
    expect(
      await upsertRoleOntologyGraph(hitIn, {
        ...plainOpts,
        privacy: { denyList: hitDenyP.proxy },
      }),
    ).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_PRIVACY_DENYLIST_VIOLATION",
        "input.seedGraphNodes[0].payload.note",
        H2A_ROLES_TEMPLATE_ID,
        "Template value violates D7 confidentiality deny-list (pii:email)",
      ),
    );
    expect(hitDenyP.ownKeysCalls()).toBe(1);
    expect(hitDenyP.getCalls()).toBe(0);
  });

  it("refuses revoked or throwing Proxies, __proto__, sparse arrays, cycles, surrogates, and extra keys", async () => {
    const bindRaw = { id: "h2a:p~leaf", parentInstance: "h2a:p", name: "leaf", createdAt: NOW };
    const parRaw = { instanceKey: "h2a:p", role: "AGENTS" as const, capabilities: ["cap:a"], scopes: ["s:1"] };
    const actRaw = { instanceKey: "h2a:a1", capabilities: ["cap:a"], declaredCapabilities: ["cap:d"] };
    const { store } = await openRegistryWithTrack("sentropic.agile-product");
    const baseIn = buildUpsertInput(makeRolesTemplate());
    const optsRaw = { registry: store, trustRoot: TRUST_ROOT, clock: { now: () => NOW } };

    const rev = Proxy.revocable({}, {});
    rev.revoke();
    const boomP = new Proxy({ x: 1 }, { getOwnPropertyDescriptor() { throw new Error("trap"); } });
    const readable = "must be readable as plain data";
    expect(parseSubagentAddress(rev.proxy)).toEqual(
      guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", "address must be a string"),
    );
    expect(resolveSubagentRoleInheritance(rev.proxy, parRaw)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding", `binding ${readable}`),
    );
    expect(resolveSubagentRoleInheritance(bindRaw, rev.proxy)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "parent", `parent ${readable}`),
    );
    expect(resolveSubagentRoleInheritance(boomP, parRaw)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding", `binding ${readable}`),
    );
    expect(evaluateActorCapabilities(rev.proxy, ["cap:a"])).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "actor", `actor ${readable}`),
    );
    expect(evaluateActorCapabilities(actRaw, rev.proxy)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "requiredCapabilities", `requiredCapabilities ${readable}`),
    );
    expect(await verifyArchiV1Unchanged(rev.proxy)).toEqual(archiRefused("registry", `registry ${readable}`));
    expect(await upsertRoleOntologyGraph(rev.proxy, optsRaw)).toEqual(
      refused("refused-metamodel-invalid", "MM_SYNTAX_NON_PLAIN_OBJECT", "input", "input", `input ${readable}`),
    );
    expect(await upsertRoleOntologyGraph(baseIn, rev.proxy)).toEqual(
      refused("refused-metamodel-invalid", "MM_SYNTAX_NON_PLAIN_OBJECT", "options", "options", `options ${readable}`),
    );
    expect(await upsertRoleOntologyGraph(boomP, optsRaw)).toEqual(
      refused("refused-metamodel-invalid", "MM_SYNTAX_NON_PLAIN_OBJECT", "input", "input", `input ${readable}`),
    );

    const protoObj = JSON.parse('{"__proto__":{}}') as Record<string, unknown>;
    const protoArr: unknown[] = [];
    Object.defineProperty(protoArr, "__proto__", { value: {}, enumerable: true });
    const protoMsg = "must not be stated: __proto__ is forbidden";
    expect(resolveSubagentRoleInheritance(protoObj, parRaw)).toEqual(
      guardRefused("MM_SYNTAX_FORBIDDEN_PROTO_KEY", "binding.__proto__", `binding.__proto__ ${protoMsg}`),
    );
    expect(evaluateActorCapabilities(actRaw, protoArr)).toEqual(
      guardRefused(
        "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
        "requiredCapabilities.__proto__",
        `requiredCapabilities.__proto__ ${protoMsg}`,
      ),
    );
    expect(await upsertRoleOntologyGraph(protoObj, optsRaw)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
        "input.__proto__",
        "input",
        `input.__proto__ ${protoMsg}`,
      ),
    );
    expect(evaluateActorCapabilities({ ...actRaw, [Symbol("k")]: 1 })).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "actor", "actor must hold no symbol key"),
    );
    expect(resolveSubagentRoleInheritance(new Date(), parRaw)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding", "binding must be a plain object"),
    );
    const sparse: string[] = [];
    sparse[1] = "cap:a";
    expect(evaluateActorCapabilities(actRaw, sparse)).toEqual(
      guardRefused(
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "requiredCapabilities",
        "requiredCapabilities must be a dense array holding its elements alone",
      ),
    );
    const cyc: Record<string, unknown> = { ...bindRaw };
    cyc.self = cyc;
    expect(resolveSubagentRoleInheritance(cyc, parRaw)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding.self", "binding.self must not contain a cycle"),
    );
    expect(parseSubagentAddress("h2a:p~\uD800bad")).toEqual(
      guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", "address must be a well-formed subagent address"),
    );
    expect(evaluateActorCapabilities(actRaw, ["bad\uDC00"])).toEqual(
      guardRefused(
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "requiredCapabilities[0]",
        "requiredCapabilities[0] must be well-formed Unicode",
      ),
    );
    expect(await upsertRoleOntologyGraph({ ...baseIn, rawTemplateUtf8: "bad\uD800" }, optsRaw)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_PARSE_ERROR",
        "input.rawTemplateUtf8",
        "input",
        "input.rawTemplateUtf8 must be non-empty UTF-8 text",
      ),
    );
    const closedMsg = "must not be stated: closed schema";
    expect(resolveSubagentRoleInheritance({ ...bindRaw, extra: 1 }, parRaw)).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "binding.extra", `binding.extra ${closedMsg}`),
    );
    expect(resolveSubagentRoleInheritance(bindRaw, { ...parRaw, extra: 1 })).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "parent.extra", `parent.extra ${closedMsg}`),
    );
    expect(evaluateActorCapabilities({ ...actRaw, extra: 1 })).toEqual(
      guardRefused("MM_SYNTAX_NON_PLAIN_OBJECT", "actor.extra", `actor.extra ${closedMsg}`),
    );
    expect(await upsertRoleOntologyGraph({ ...baseIn, extra: 1 }, optsRaw)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "input.extra",
        "input",
        `input.extra ${closedMsg}`,
      ),
    );
    expect(await upsertRoleOntologyGraph(baseIn, { ...optsRaw, extra: 1 })).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_SYNTAX_NON_PLAIN_OBJECT",
        "options.extra",
        "options",
        `options.extra ${closedMsg}`,
      ),
    );
  });

  it("enforces auth-before-templateId ordering, control-char, parent-id, and pre-registry guards", async () => {
    expect(parseSubagentAddress("h2a:p\x00~leaf")).toEqual(
      guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", "address must be a well-formed subagent address"),
    );
    expect(parseSubagentAddress("h2a:p~leaf\n")).toEqual(
      guardRefused("H2A_SUBAGENT_INVALID_ADDRESS", "address", "address must be a well-formed subagent address"),
    );

    const parRaw = { instanceKey: "h2a:p", role: "AGENTS" as const, capabilities: ["cap:a"], scopes: ["s:1"] };
    expect(
      resolveSubagentRoleInheritance(
        { id: "h2a:other~leaf", parentInstance: "h2a:p", name: "leaf", createdAt: NOW },
        parRaw,
      ),
    ).toEqual(
      guardRefused(
        "H2A_SUBAGENT_PARENT_MISMATCH",
        "binding.parentInstance",
        "binding.parentInstance must match id prefix",
      ),
    );

    let registerCalls = 0;
    let trustCalls = 0;
    const spyReg = {
      resolveTemplateVersion: async () => ({ ok: true, status: "found", record: { ...ARCHI_V1_BOOTSTRAP_RECORD } }),
      registerTemplateVersion: async () => { registerCalls += 1; return { status: "refused" }; },
      listTemplates: async () => ({ ok: true, status: "ok", records: [] }),
    };
    const spyOpts = {
      registry: spyReg,
      trustRoot: { resolvePublicKey: (k: string) => { trustCalls += 1; return TRUST_ROOT.resolvePublicKey(k); } },
      clock: { now: () => NOW },
    };
    const rolesDoc = makeRolesTemplate();
    const R = H2A_ROLES_TEMPLATE_ID;
    const engramNoMandate = {
      ...buildUpsertInput(rolesDoc, { callerProvider: "sentropic.engram" }),
      writerMandate: {} as unknown as H2AWireMandateEnvelope,
      envelopeDigest: undefined,
    };
    expect(await upsertRoleOntologyGraph(engramNoMandate, spyOpts)).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION",
        "input.callerProvider",
        R,
        "input.callerProvider must be sentropic.h2a",
      ),
    );
    expect(trustCalls).toBe(0);

    // Blocker 2a: forged/unsigned or CONDUCTOR caller probing unknown templateId gets refused-unauthorized FIRST
    const rogueId = "sentropic.h2a-rogue-stream";
    const rogueDoc = { ...rolesDoc, id: rogueId };
    const forgedRogue = {
      ...buildUpsertInput(rogueDoc),
      writerMandate: { bogus: "forged-unsigned" } as unknown as H2AWireMandateEnvelope,
      envelopeDigest: undefined,
    };
    const mCode = "MM_AUTH_MANDATE_MISSING_OR_INVALID" as const;
    const bogusMsg = "request.wireEnvelope.bogus must not be stated: no such member in the closed schema";
    expect(await upsertRoleOntologyGraph(forgedRogue, spyOpts)).toEqual({
      status: "refused-unauthorized",
      diagnostics: [
        metaErr(mCode, "input.writerMandate.bogus", rogueId, bogusMsg),
        metaErr(mCode, "input.writerMandate.protocol", rogueId, "request.wireEnvelope.protocol must be stated"),
        metaErr(mCode, "input.writerMandate.version", rogueId, "request.wireEnvelope.version must be stated"),
        metaErr(mCode, "input.writerMandate.id", rogueId, "request.wireEnvelope.id must be stated"),
        metaErr(mCode, "input.writerMandate.type", rogueId, "request.wireEnvelope.type must be stated"),
        metaErr(mCode, "input.writerMandate.artifactKind", rogueId, "request.wireEnvelope.artifactKind must be stated"),
        metaErr(mCode, "input.writerMandate.createdAt", rogueId, "request.wireEnvelope.createdAt must be stated"),
        metaErr(mCode, "input.writerMandate.actor", rogueId, "request.wireEnvelope.actor must be stated"),
        metaErr(mCode, "input.writerMandate.body", rogueId, "request.wireEnvelope.body must be stated"),
        metaErr(mCode, "input.writerMandate.signatures", rogueId, "request.wireEnvelope.signatures must be stated"),
      ],
    });
    expect(trustCalls).toBe(0);
    expect(registerCalls).toBe(0);

    const conductorRogue = buildUpsertInput(rogueDoc, { by: CONDUCTOR_SIGNER, role: "CONDUCTOR" });
    expect(await upsertRoleOntologyGraph(conductorRogue, spyOpts)).toEqual(
      refused(
        "refused-unauthorized",
        "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION",
        "input.writerMandate.actor.role",
        rogueId,
        "input.writerMandate.actor.role must be PRINCIPAL or EXECUTIF",
      ),
    );
    expect(trustCalls).toBe(0);
    expect(registerCalls).toBe(0);

    // Valid PRINCIPAL-signed caller with rogue templateId passes auth (trustCalls=1) and fails in admitTemplateBinding
    expect(await upsertRoleOntologyGraph(buildUpsertInput(rogueDoc), spyOpts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_IDENTITY_MISSING_REQUIRED",
        "input.templateEnvelope.templateId",
        rogueId,
        "input.templateEnvelope.templateId must be one of: " +
          "sentropic.h2a-roles-and-activities, sentropic.h2a-harness-and-skills",
      ),
    );
    expect(trustCalls).toBe(1);
    expect(registerCalls).toBe(0);

    const redefNodeDoc = {
      ...rolesDoc,
      node_types: {
        ...(rolesDoc.node_types as Record<string, unknown>),
        "track_domain:WorkPackage": { definition: "x" },
      },
    };
    expect(await upsertRoleOntologyGraph(buildUpsertInput(redefNodeDoc), spyOpts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
        "node_types.track_domain:WorkPackage",
        R,
        "node_types.track_domain:WorkPackage must be local",
      ),
    );
    expect(registerCalls).toBe(0);

    const inhNodeDoc = {
      ...rolesDoc,
      node_types: {
        ...(rolesDoc.node_types as Record<string, unknown>),
        H2aStandardRole: { definition: "x", id_prefix: "h2a_role", inherits: "track_domain:WorkPackage" },
      },
    };
    expect(await upsertRoleOntologyGraph(buildUpsertInput(inhNodeDoc), spyOpts)).toEqual(
      refused(
        "refused-metamodel-invalid",
        "MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION",
        "node_types.H2aStandardRole.inherits",
        R,
        "node_types.H2aStandardRole.inherits must not override external types",
      ),
    );
    expect(registerCalls).toBe(0);
  });
});

void ARCHI_V1_BOOTSTRAP_KEY;
