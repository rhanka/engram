import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import type { H2AMandateTrustRootPort, H2AWireMandateEnvelope } from "../../src/lineage-registry/ports.js";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import { pinsDigestOf, semanticProfileDigest } from "../../src/ontology-guardian/digests.js";
import type { Receipt } from "../../src/ontology-guardian/catalog.js";
import { thirdPartyRegistrationRight } from "../../src/lineage-registry/third-party/auth.js";
import { createStaticPublisherCharterStore } from "../../src/lineage-registry/third-party/charter.js";
import {
  THIRD_PARTY_CHARTER_SCHEMA,
  type ThirdPartyLineageId,
  type ThirdPartyPublisherCharter,
} from "../../src/lineage-registry/third-party/contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_CODES } from "../../src/lineage-registry/third-party/diagnostics.js";
import {
  admitThirdPartyTemplate,
  type ThirdPartyAdmissionContext,
  type ThirdPartyAdmissionResult,
} from "../../src/lineage-registry/third-party/admit.js";

const loader = vi.hoisted(() => ({ calls: 0 }));
vi.mock("node:module", async (original) => {
  const actual = await original<typeof import("node:module")>();
  return { ...actual, createRequire: (from: string | URL) => { loader.calls += 1; return actual.createRequire(from); } };
});

const admitPath = fileURLToPath(new URL("../../src/lineage-registry/third-party/admit.ts", import.meta.url));
const inputPath = fileURLToPath(new URL("../../src/lineage-registry/third-party/admit-input.ts", import.meta.url));

const LINEAGE = "ext.sentropic-ds.ui" as ThirdPartyLineageId;
const REPO = "github.com/sentropic/design-system";
const NOW = "2024-03-01T12:00:00.000Z";
const TOMORROW = "2024-03-02T12:00:00.000Z";
const VALIDATOR_VERSION = "0.35.0";
const CORPUS = "c".repeat(64);
const RESULT = "e".repeat(64);
const TARGET_DIGEST = `sha256:${"7".repeat(64)}` as const;

type Loose = Record<string, unknown>;

/** Independent RFC 8785 serialisation of the JSON this suite builds (strings, integers, booleans, null). */
function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const members = Object.entries(value).filter(([, member]) => member !== undefined);
  members.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${members.map(([name, member]) => `${JSON.stringify(name)}:${jcs(member)}`).join(",")}}`;
}

/** Keys generated for this suite. No key of any real system is read. */
const KEYS = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const KEY_ID = "key:partner";
const trustRoot: H2AMandateTrustRootPort = {
  resolvePublicKey: (keyId: string) => (keyId === KEY_ID ? { publicKeyPem: KEYS.publicKey } : null),
};

function mandate(expiresAt = TOMORROW): H2AWireMandateEnvelope {
  const unsigned: Loose = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: "env:mandate:tp5",
    type: "event",
    artifactKind: "MANDATE",
    createdAt: NOW,
    actor: { instance: "sentropic-ds-ci", role: "PRINCIPAL", scope: "scope:workspace" },
    body: {
      kind: "MANDATE",
      id: "mandate:tp5",
      instance: "sentropic-ds-ci",
      role: "AGENTS",
      scope: "scope:workspace",
      rights: [thirdPartyRegistrationRight(LINEAGE)],
      expiresAt,
    },
  };
  const value = sign(null, Buffer.from(jcs(unsigned), "utf8"), KEYS.privateKey).toString("base64");
  return { ...unsigned, signatures: [{ by: KEY_ID, alg: "ed25519", value }] } as unknown as H2AWireMandateEnvelope;
}

function charter(patch: Partial<ThirdPartyPublisherCharter> = {}): ThirdPartyPublisherCharter {
  return {
    schema: THIRD_PARTY_CHARTER_SCHEMA,
    publisherId: "sentropic-ds",
    callerProvider: "partner.sentropic-ds",
    actorInstance: "sentropic-ds-ci",
    allowedLineages: [LINEAGE],
    allowedSourceRepos: [REPO],
    trustedKeyIds: [KEY_ID],
    licenceAllowlist: ["MIT", "CC0"],
    defaultVisibility: "public",
    maxTemplateBytes: 2 ** 20,
    status: "active",
    charteredAtIso: "2026-12-22T00:00:00.000Z",
    governanceRef: "gov:tp5",
    ...patch,
  };
}

function context(patch: Partial<ThirdPartyAdmissionContext> = {}): ThirdPartyAdmissionContext {
  return {
    charterStore: createStaticPublisherCharterStore([charter()]),
    trustRoot,
    clock: { now: () => NOW },
    ...patch,
  };
}

function template(patch: Loose = {}): Loose {
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: LINEAGE,
    id: "ui",
    version: "1.0.0",
    node_types: {
      Component: { definition: "A reusable interface part" },
      Token: { definition: "A named design value" },
    },
    relation_types: {
      uses_token: {
        source_types: ["Component"],
        target_types: ["Token"],
        cardinality: { out: { min: 0, max: "many" }, in: { min: 0, max: "many" } },
      },
    },
    ...patch,
  };
}

const bytesOf = (doc: unknown): Uint8Array =>
  new Uint8Array(Buffer.from(typeof doc === "string" ? doc : JSON.stringify(doc), "utf8"));

function pinsOf(doc: Loose): { self: { id: string; version: string; contentDigest: string }; pinsDigest: string } {
  const hex = (digest: string): string => digest.slice("sha256:".length);
  const self = { id: String(doc.id), version: String(doc.version), contentDigest: hex(semanticProfileDigest(doc)) };
  const composed = (Array.isArray(doc.composed_lineage_pins) ? (doc.composed_lineage_pins as Loose[]) : []).map((pin) => ({
    id: String(pin.templateId),
    version: String(pin.templateVersion),
    contentDigest: hex(String(pin.templateDigestSha256)),
  }));
  return { self, pinsDigest: pinsDigestOf({ layers: [self, ...composed] }) };
}

function receipt(doc: Loose, patch: Loose = {}): Receipt {
  const { self, pinsDigest } = pinsOf(doc);
  return {
    receiptKind: "family-corpus",
    family: "EXT",
    validatorRole: "retained-check",
    corpusDigest: CORPUS,
    fixtureDigest: CORPUS,
    libraryId: "@sentropic/engram",
    libraryVersion: VALIDATOR_VERSION,
    verdict: "pass",
    issuedAt: NOW,
    evaluatedStack: { stack: [self], pinsDigest, resultEvidence: { evidenceState: "resolved", digest: RESULT } },
    severityPolicyDigest: null,
    ruleVerdicts: [],
    ...patch,
  } as unknown as Receipt;
}

function provenance(patch: Loose = {}): Loose {
  return {
    sourceRepo: REPO,
    sourcePath: "packages/ui-ontology/profiles/ui/v1/profile.yaml",
    sourceRevision: "fbabb4ff97211a50a26673c9fbc9e7c9c55b8333",
    validatorPin: { packageName: "@sentropic/engram", version: VALIDATOR_VERSION, commitSha: "b".repeat(40) },
    licenceClosure: { licences: ["MIT"], closureDigest: "a".repeat(64) },
    coverage: { declaredLimits: "2 node types, 1 relation type; bindings-only", coverageDigest: "d".repeat(64) },
    ...patch,
  };
}

function request(doc: Loose = template(), patch: Loose = {}): Loose {
  return {
    lineage: LINEAGE,
    callerProvider: "partner.sentropic-ds",
    wireEnvelope: mandate(),
    visibility: "public",
    templateBytes: bytesOf(doc),
    provenance: provenance(),
    corpusDigest: CORPUS,
    resultEvidence: { evidenceState: "resolved", digest: RESULT },
    receipts: [receipt(doc)],
    ...patch,
  };
}

const sites = (result: ThirdPartyAdmissionResult): string[] =>
  result.ok ? ["ok"] : result.diagnostics.map((item) => `${item.code}@${item.path}`);
const without = (record: Loose, name: string): Loose =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== name));
const g0Reason = (result: ThirdPartyAdmissionResult): string => (result.ok || result.g0 === null ? "" : result.g0.reason);

describe("TP-5 G0 EXT admission", () => {
  it("admits a public EXT template carrying a resolved family-corpus receipt", () => {
    const doc = template();
    const bytes = bytesOf(doc);
    const result = admitThirdPartyTemplate(request(doc), context());
    expect(sites(result)).toEqual(["ok"]);
    if (!result.ok) return;
    expect(result.family).toBe("EXT");
    expect([result.lineage, result.templateId, result.templateVersion]).toEqual([LINEAGE, "ui", "1.0.0"]);
    expect(result.digests.rawSha256).toBe(`sha256:${createHash("sha256").update(bytes).digest("hex")}`);
    expect(result.digests.templateDigestSha256).toBe(semanticProfileDigest(doc));
    expect(result.digests.pinsDigest).toBe(`sha256:${pinsOf(doc).pinsDigest}`);
    expect(result.digests.bundleDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result.nodeTypeIds).toEqual(["Component", "Token"]);
    expect(result.receipt.receiptKind).toBe("family-corpus");
    expect(Buffer.from(result.templateBytes).equals(Buffer.from(bytes))).toBe(true);
    expect(Object.isFrozen(result) && Object.isFrozen(result.template)).toBe(true);
  });

  it("is deterministic and accepts the 0.1.0 tag and YAML sources", () => {
    const doc = template({ metamodel_version: "engram.metamodel/0.1.0" });
    const input = request(doc);
    expect(sites(admitThirdPartyTemplate(input, context()))).toEqual(["ok"]);
    expect(admitThirdPartyTemplate(input, context())).toEqual(admitThirdPartyTemplate(input, context()));
    const yaml = `metamodel_version: engram.metamodel/v1\nlineage: ${LINEAGE}\nid: ui\nversion: 1.0.0\nnode_types:\n  Component:\n    definition: part\n`;
    const parsed = { metamodel_version: "engram.metamodel/v1", lineage: LINEAGE, id: "ui", version: "1.0.0", node_types: { Component: { definition: "part" } } };
    expect(sites(admitThirdPartyTemplate(request(parsed, { templateBytes: bytesOf(yaml) }), context()))).toEqual(["ok"]);
  });

  const doc = template();
  const refusedReceipts: ReadonlyArray<readonly [string, unknown, RegExp]> = [
    ["no receipt", [], /missing/],
    ["unresolved evidence", [receipt(doc, { evaluatedStack: { ...receipt(doc).evaluatedStack, resultEvidence: { evidenceState: "unresolved" } } })], /unresolved/],
    ["a failed verdict", [receipt(doc, { verdict: "fail" })], /verdict fail/],
    ["another family", [receipt(doc, { family: "ENG" })], /family mismatch/],
    ["another corpus", [receipt(doc, { corpusDigest: "9".repeat(64) })], /corpusDigest mismatch/],
    ["another template", [receipt(template({ id: "other" }))], /stack mismatch/],
    ["another validator version", [receipt(doc, { libraryVersion: "0.34.0" })], /missing/],
    ["an oracle role", [receipt(doc, { validatorRole: "transitional-oracle", transitionQualification: { claim: "oracle-witness", parityMatrixDigest: CORPUS } })], /missing/],
    ["a policy digest without rule sheets", [receipt(doc, { severityPolicyDigest: CORPUS })], /missing/],
  ];
  it.each(refusedReceipts)("refuses %s as missing-receipt", (_name, receipts, reason) => {
    const result = admitThirdPartyTemplate(request(doc, { receipts }), context());
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.g0).toMatchObject({ admitted: false, code: "missing-receipt" });
    expect(g0Reason(result)).toMatch(reason);
  });

  it("refuses unresolved entry evidence even beside a resolved receipt", () => {
    const result = admitThirdPartyTemplate(request(doc, { resultEvidence: { evidenceState: "unresolved" } }), context());
    expect(g0Reason(result)).toMatch(/unresolved/);
  });

  it("selects the admitted receipt when a failing one is stated beside it", () => {
    const result = admitThirdPartyTemplate(request(doc, { receipts: [receipt(doc, { verdict: "fail" }), receipt(doc)] }), context());
    expect(result.ok && result.receipt.verdict).toBe("pass");
  });
});

describe("TP-5 licences and coverage", () => {
  const closureDigest = "a".repeat(64);
  const badLicences: ReadonlyArray<readonly [string, unknown]> = [
    ["GPL", { licences: ["GPL-3.0"], closureDigest }],
    ["GPL beside MIT", { licences: ["MIT", "GPL-3.0"], closureDigest }],
    ["a known licence outside the charter", { licences: ["Apache-2.0"], closureDigest }],
    ["an empty closure", { licences: [], closureDigest }],
    ["a malformed closure digest", { licences: ["MIT"], closureDigest: "unverified:compute" }],
    ["an unknown closure member", { licences: ["MIT"], closureDigest, waived: true }],
    ["an absent closure", undefined],
  ];
  it.each(badLicences)("refuses %s", (_name, licenceClosure) => {
    const stated = licenceClosure === undefined ? without(provenance(), "licenceClosure") : provenance({ licenceClosure });
    expect(sites(admitThirdPartyTemplate(request(template(), { provenance: stated }), context()))).toEqual([
      "MM_TP_LICENCE_NOT_ALLOWED@provenance.licenceClosure",
    ]);
  });

  const badCoverage: ReadonlyArray<readonly [string, unknown]> = [
    ["an absent record", undefined],
    ["blank limits", { declaredLimits: "  ", coverageDigest: "d".repeat(64) }],
    ["a malformed digest", { declaredLimits: "bindings-only", coverageDigest: "D".repeat(64) }],
  ];
  it.each(badCoverage)("refuses coverage with %s", (_name, coverage) => {
    const stated = coverage === undefined ? without(provenance(), "coverage") : provenance({ coverage });
    expect(sites(admitThirdPartyTemplate(request(template(), { provenance: stated }), context()))).toEqual([
      "MM_TP_COVERAGE_MISSING@provenance.coverage",
    ]);
  });

  it("fails closed on a private entry whose licence outcome depends on open question U10", () => {
    const stated = provenance({ licenceClosure: { licences: ["GPL-3.0"], closureDigest } });
    const result = admitThirdPartyTemplate(request(template(), { visibility: "private:tenant-a", provenance: stated }), context());
    expect(sites(result)).toEqual(["MM_TP_LICENCE_NOT_ALLOWED@provenance.licenceClosure"]);
    expect(result.ok ? "" : result.diagnostics[0]!.message).toContain("U10");
    expect(sites(admitThirdPartyTemplate(request(template(), { visibility: "private:tenant-a" }), context()))).toEqual(["ok"]);
  });
});

describe("TP-5 zero-load", () => {
  it("refuses linking.normalize.fn and never loads the named module", () => {
    const marker = "__tp5_loaded__";
    const directory = mkdtempSync(join(tmpdir(), "tp5-"));
    try {
      const file = join(directory, "normalize.cjs");
      writeFileSync(file, `globalThis.${marker} = true; module.exports = (value) => value;`);
      for (const fn of [file, `${file}#default`, { module: file }]) {
        const doc = template({ node_types: { Component: { linking: { normalize: { fn } } }, Token: {} } });
        const result = admitThirdPartyTemplate(request(doc), context());
        expect(sites(result)).toContain("MM_NODE_UNSUPPORTED_LINKING_FN@node_types.Component.linking.normalize.fn");
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    expect(admitThirdPartyTemplate(request(), context()).ok).toBe(true);
    expect((globalThis as Loose)[marker]).toBeUndefined();
    expect(loader.calls).toBe(0);
  });

  /** Loading constructs of one source file, read from its syntax tree so that comments and strings never count. */
  function scan(file: string): { loads: string[]; statics: string[] } {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2022, true);
    const loads: string[] = [];
    const statics: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if (callee.kind === ts.SyntaxKind.ImportKeyword) loads.push("import()");
        if (ts.isIdentifier(callee) && ["require", "eval", "createRequire", "Function"].includes(callee.text)) loads.push(callee.text);
      }
      if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && ["Function", "Worker"].includes(node.expression.text)) loads.push(node.expression.text);
      const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly === true : ts.isExportDeclaration(node) && node.isTypeOnly;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && !typeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        statics.push(node.moduleSpecifier.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return { loads, statics };
  }

  it("holds zero dynamic loading in the gate, and only the one pre-existing unreached loader in its import closure", () => {
    for (const path of [admitPath, inputPath]) expect(scan(path).loads).toEqual([]);
    const queue = [admitPath];
    const seen = new Set<string>(queue);
    const offences: string[] = [];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      const { loads, statics } = scan(file);
      offences.push(...loads.map((load) => `${file}: ${load}`));
      for (const specifier of statics) {
        if (/^(?:node:)?(?:child_process|vm|worker_threads|module|net|https?)$/.test(specifier)) offences.push(`${file}: ${specifier}`);
        if (!specifier.startsWith(".")) continue;
        const target = resolve(dirname(file), specifier);
        const next = [target.replace(/\.js$/, ".ts"), target].find((candidate) => existsSync(candidate));
        expect(next, `${file} -> ${specifier}`).toBeDefined();
        if (next !== undefined && !next.endsWith(".json") && !seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(20);
    // The linking.normalize.fn loader, imported by profile-bundle.ts; the test above proves the gate never calls it.
    const known = resolve(dirname(admitPath), "../../entity-normalizer.ts");
    expect(offences.sort()).toEqual([`${known}: createRequire`, `${known}: node:module`]);
  });
});

describe("TP-5 D7 privacy", () => {
  it("refuses a denied string in the template and in public provenance text", () => {
    const inTemplate = template({ node_types: { Component: { definition: "ask someone@example.com" }, Token: {} } });
    expect(sites(admitThirdPartyTemplate(request(inTemplate), context()))).toEqual([
      "MM_PRIVACY_DENYLIST_VIOLATION@node_types.Component.definition",
    ]);
    const coverage = { declaredLimits: "ask someone@example.com", coverageDigest: "d".repeat(64) };
    expect(sites(admitThirdPartyTemplate(request(template(), { provenance: provenance({ coverage }) }), context()))).toEqual([
      "MM_PRIVACY_DENYLIST_VIOLATION@provenance.coverage.declaredLimits",
    ]);
  });

  it("applies the host matcher to keys", () => {
    const privacy = { customMatcher: (value: string) => (value === "Token" ? "host-term" : null) };
    expect(sites(admitThirdPartyTemplate(request(), context({ privacy })))).toContain("MM_PRIVACY_DENYLIST_VIOLATION@node_types.Token");
  });
});

describe("TP-5 boundary", () => {
  const SYNTAX = "MM_SYNTAX_NON_PLAIN_OBJECT";
  it("refuses proxies at every level without running a trap", () => {
    let traps = 0;
    const trap = (): never => {
      traps += 1;
      throw new Error("trap ran");
    };
    const hostile = <T extends object>(target: T): T =>
      new Proxy(target, { get: trap, ownKeys: trap, getPrototypeOf: trap, getOwnPropertyDescriptor: trap, has: trap });
    expect(sites(admitThirdPartyTemplate(hostile(request()), context()))).toEqual([`${SYNTAX}@request`]);
    for (const name of ["wireEnvelope", "provenance", "receipts", "templateBytes"]) {
      const input = request();
      input[name] = hostile(input[name] as object);
      expect(sites(admitThirdPartyTemplate(input, context()))).toEqual([`${SYNTAX}@request.${name}`]);
    }
    expect(traps).toBe(0);
  });

  it("refuses accessors, symbols, __proto__, cycles, non-plain objects and unknown members", () => {
    const accessor = request();
    Object.defineProperty(accessor, "provenance", { enumerable: true, get: () => provenance() });
    expect(sites(admitThirdPartyTemplate(accessor, context()))).toEqual([`${SYNTAX}@request.provenance`]);
    expect(sites(admitThirdPartyTemplate({ ...request(), [Symbol("s")]: 1 }, context()))).toEqual([`${SYNTAX}@request`]);
    const proto = request(template(), { provenance: JSON.parse('{"__proto__":{}}') });
    expect(sites(admitThirdPartyTemplate(proto, context()))).toEqual(["MM_SYNTAX_FORBIDDEN_PROTO_KEY@request.provenance.__proto__"]);
    const cyclic: Loose = {};
    cyclic.self = cyclic;
    expect(sites(admitThirdPartyTemplate(request(template(), { provenance: cyclic }), context()))[0]).toContain(SYNTAX);
    expect(sites(admitThirdPartyTemplate(request(template(), { provenance: new Date(0) }), context()))).toEqual([`${SYNTAX}@request.provenance`]);
    expect(sites(admitThirdPartyTemplate(request(template(), { waiver: true }), context()))).toEqual([`${SYNTAX}@request.waiver`]);
    for (const raw of [null, undefined, 1, "x", []]) expect(admitThirdPartyTemplate(raw, context()).ok).toBe(false);
  });

  it("refuses oversized text, over-charter bytes and invalid UTF-8", () => {
    const long = provenance({ sourceTag: "x".repeat(2 ** 16 + 1) });
    expect(sites(admitThirdPartyTemplate(request(template(), { provenance: long }), context()))).toEqual([`${SYNTAX}@request.provenance.sourceTag`]);
    const small = createStaticPublisherCharterStore([charter({ maxTemplateBytes: 16 })]);
    expect(sites(admitThirdPartyTemplate(request(), context({ charterStore: small })))).toEqual([`${SYNTAX}@templateBytes`]);
    expect(sites(admitThirdPartyTemplate(request(template(), { templateBytes: new Uint8Array([0xff, 0xfe]) }), context()))).toEqual(["MM_SYNTAX_PARSE_ERROR@templateBytes"]);
    let deep: unknown = 1;
    for (let level = 0; level < 300; level += 1) deep = [deep];
    expect(sites(admitThirdPartyTemplate(request(template({ x_deep: deep })), context()))[0]).toMatch(/^MM_SYNTAX_NON_PLAIN_OBJECT@template\.x_deep/);
  });

  it("keeps the unsigned-mandate refusal reachable, and never throws on hostile ports", () => {
    expect(sites(admitThirdPartyTemplate(request(template(), { writerMandate: undefined }), context()))).toEqual([
      "MM_AUTH_MANDATE_MISSING_OR_INVALID@request.writerMandate",
    ]);
    const clock = { now: (): string => { throw new Error("clock"); } };
    expect(admitThirdPartyTemplate(request(), context({ clock })).ok).toBe(false);
    expect(admitThirdPartyTemplate(request(), undefined as unknown as ThirdPartyAdmissionContext).ok).toBe(false);
  });
});

describe("TP-5 composed stages", () => {
  it("refuses identity, charter, expiry and lineage disagreement", () => {
    expect(sites(admitThirdPartyTemplate(request(template(), { lineage: "archi" }), context()))).toEqual(["MM_TP_LINEAGE_COLLISION_BUILTIN@lineage"]);
    expect(sites(admitThirdPartyTemplate(request(template(), { lineage: "ext.unknown.ui" }), context()))).toEqual(["MM_TP_PUBLISHER_NOT_CHARTERED@lineage"]);
    expect(sites(admitThirdPartyTemplate(request(template(), { wireEnvelope: mandate("2024-02-01T00:00:00.000Z") }), context()))[0]).toContain("MM_AUTH_MANDATE_MISSING_OR_INVALID");
    const foreign = template({ lineage: "ext.sentropic-ds.widgets" });
    expect(sites(admitThirdPartyTemplate(request(foreign), context()))).toContain("MM_TP_PUBLISHER_SCOPE_VIOLATION@lineage");
  });

  it("refuses unpinned provenance details", () => {
    const run = (patch: Loose): string[] => sites(admitThirdPartyTemplate(request(template(), { provenance: provenance(patch) }), context()));
    expect(run({ sourcePath: "../profile.yaml" })).toEqual(["MM_FILE_SHAPE_PATH_ESCAPE@provenance.sourcePath"]);
    expect(run({ validatorPin: { packageName: "@sentropic/engram", version: "latest", commitSha: "b".repeat(40) } })).toEqual(["MM_TP_PROVENANCE_COMMIT_NOT_PINNED@provenance.validatorPin"]);
    expect(run({ note: "x" })).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@provenance.note"]);
  });

  it("refuses metamodel, cardinality, projection, colon-key and duplicate-key violations", () => {
    const run = (patch: Loose): string[] => sites(admitThirdPartyTemplate(request(template(patch)), context()));
    expect(run({ version: "1" })).toContain("MM_VERSION_NOT_EXACT_SEMVER@version");
    expect(run({ node_types: {} })).toContain("MM_NODE_EMPTY_SET@node_types");
    const cardinality = { source: "1", target: "0..n", status: "provisional" };
    expect(run({ relation_types: { r: { source_types: ["Component"], target_types: ["Token"], cardinality } } }).join()).toContain("MM_REL_INVALID_CARDINALITY");
    expect(run({ file_projections: { x: { kind: "track-pr-slice" } } })).toContain("MM_FILE_SHAPE_LINEAGE_FORBIDDEN@file_projections.x");
    expect(run({ node_types: { "archi:App": {} } })).toContain("MM_TP_CROSS_EMISSION_FORBIDDEN@node_types.archi:App");
    const duplicated = JSON.stringify(template()).replace('"id":"ui"', '"id":"ui","id":"ui"');
    expect(sites(admitThirdPartyTemplate(request(template(), { templateBytes: bytesOf(duplicated) }), context()))).toEqual(["MM_SYNTAX_PARSE_ERROR@id"]);
  });

  it("verifies caller digest assertions and maps a cross-tag replay", () => {
    const run = (expectedDigests: Loose): string[] => sites(admitThirdPartyTemplate(request(template(), { expectedDigests }), context()));
    const wrong = `sha256:${"0".repeat(64)}`;
    for (const name of ["templateDigestSha256", "rawSha256", "presentationDigest", "pinsDigest", "bundleDigest"]) {
      expect(run({ [name]: wrong })).toEqual([`MM_DIGEST_MISMATCH@${name}`]);
    }
    expect(run({ templateDigestSha256: semanticProfileDigest(template({ metamodel_version: "engram.metamodel/0.1.0" })) })).toEqual(["MM_TP_TAG_MISMATCH@metamodel_version"]);
    expect(run({ rawSha: wrong })).toEqual(["MM_SYNTAX_NON_PLAIN_OBJECT@expectedDigests.rawSha"]);
    const good = admitThirdPartyTemplate(request(), context());
    expect(good.ok && run({ ...good.digests })).toEqual(["ok"]);
  });

  it("resolves built-in and third-party pins against the registry only", () => {
    const pinTo = (lineage: string): Loose => template({
      composed_lineage_pins: [{ importAlias: "base", lineage, templateId: "base", templateVersion: "1.0.0", templateDigestSha256: TARGET_DIGEST }],
      relation_types: { refines: { source_types: ["Component"], target_types: ["base:Thing"] } },
    });
    for (const lineage of ["engram", "ext.partner.base"]) {
      const target = { lineage: lineage as ThirdPartyLineageId, templateId: "base", templateVersion: "1.0.0", templateDigestSha256: TARGET_DIGEST, nodeTypeIds: ["Thing"] };
      const run = (registry?: ThirdPartyAdmissionContext["registry"]): ThirdPartyAdmissionResult => admitThirdPartyTemplate(request(pinTo(lineage)), context({ registry }));
      expect(sites(run([target]))).toEqual(["ok"]);
      expect(sites(run())).toContain("MM_COMPOSE_TARGET_NOT_REGISTERED@composed_lineage_pins[0]");
      expect(sites(run([{ ...target, nodeTypeIds: [] }]))).toEqual(["MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE@relation_types.refines.target_types[0]"]);
      expect(sites(run([{ ...target, lifecycle: "revoked" }]))).toContain("MM_TP_PIN_TARGET_REVOKED@composed_lineage_pins[0]");
      const deprecated = run([{ ...target, lifecycle: "deprecated" }]);
      expect(deprecated.ok && deprecated.warnings.map((item) => item.code)).toEqual(["MM_TP_PIN_TARGET_DEPRECATED"]);
    }
  });

  it("refuses bridge authoring in a third-party lineage, which stays an open point (§4.7 item 4)", () => {
    expect(sites(admitThirdPartyTemplate(request(template({ profile_role: "bridge" })), context()))).toContain("MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION@profile_role");
  });
});

describe("TP-5 invariants", () => {
  it("emits only registered codes and leaves the closed sets unchanged", () => {
    expect([...VALID_LINEAGES]).toEqual(["archi", "h2a", "track", "engram"]);
    expect(METAMODEL_DIAGNOSTIC_CODES).toHaveLength(40);
    const known = new Set<string>([...METAMODEL_DIAGNOSTIC_CODES, ...THIRD_PARTY_DIAGNOSTIC_CODES]);
    expect(known.size).toBe(METAMODEL_DIAGNOSTIC_CODES.length + THIRD_PARTY_DIAGNOSTIC_CODES.length);
    const emitted = [admitPath, inputPath].flatMap((path) => readFileSync(path, "utf8").match(/"MM_[A-Z0-9_]+"/g) ?? []);
    expect(emitted.length).toBeGreaterThan(0);
    for (const code of emitted) expect(known.has(code.slice(1, -1)), code).toBe(true);
  });

  it.each([admitPath, inputPath])("keeps %s within 150 counted lines and off the wall clock", (path) => {
    const text = readFileSync(path, "utf8");
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("//"));
    expect(code.length).toBeLessThanOrEqual(150);
    expect(code.join("\n")).not.toMatch(/Date\.now|new Date|fetch\(|process\.env/);
  });
});
