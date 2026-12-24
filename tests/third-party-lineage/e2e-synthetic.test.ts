import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import type { H2AWireMandateEnvelope, LineageRegistryRecord, LineageRegistryStore } from "../../src/lineage-registry/ports.js";
import { ARCHI_V1_BOOTSTRAP_KEY, ARCHI_V1_BOOTSTRAP_RECORD, createLineageRegistryStore } from "../../src/lineage-registry/store.js";
import * as thirdParty from "../../src/lineage-registry/third-party/index.js";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { mappingDigestOf, pinsDigestOf, semanticProfileDigest } from "../../src/ontology-guardian/digests.js";

const {
  THIRD_PARTY_CHARTER_SCHEMA, THIRD_PARTY_DIAGNOSTIC_CODES, checkNewInstance, createCrossLineageCatalog, createStaticPublisherCharterStore,
  createThirdPartyLineageStore, thirdPartyRegistrationRight, validateBridgeProfile, validateNoCrossEmissionExtraction, validateThirdPartyComposition,
} = thirdParty;

type Loose = Record<string, unknown>;
const UI = "ext.sentropic-ds.ui" as thirdParty.ThirdPartyLineageId;
const REPO = "github.com/sentropic/design-system";
const NOW = "2024-03-01T12:00:00.000Z";
const EVIDENCE = { evidenceState: "resolved", digest: "e".repeat(64) };
const CORPUS = "c".repeat(64);

const fixtureUrl = (name: string): URL => new URL(`../fixtures/third-party/${name}`, import.meta.url);
const text = (name: string): string => readFileSync(fixtureUrl(name), "utf8");
const bytes = (name: string): Uint8Array => new Uint8Array(readFileSync(fixtureUrl(name)));
const load = (name: string): Loose => parse(text(name)) as Loose;
const V100 = "ui-1.0.0.yaml";
const V110 = "ui-1.1.0.yaml";
const V200 = "ui-2.0.0.yaml";
const APP = "app-context-1.0.0.yaml";
const BRIDGE = "ui-bridge-1.0.0.yaml";
const mappingFile = JSON.parse(text("ui-1-to-2.mapping.json")) as Loose & { entries: never[]; contentDigest: string };
const hex = (digest: string): string => digest.slice("sha256:".length);
const pinOf = (doc: Loose) => ({ id: String(doc.id), version: String(doc.version), contentDigest: hex(semanticProfileDigest(doc)) });
const keyOf = (doc: Loose) => ({ lineage: doc.lineage, templateId: doc.id, templateVersion: doc.version }) as thirdParty.CatalogTemplateKey;

/** Keys generated for this suite. No key of any real system is read. */
const KEYS = generateKeyPairSync("ed25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
function mandate(): H2AWireMandateEnvelope {
  const instance = "sentropic-ds-ci";
  const unsigned: Loose = {
    protocol: "sentropic.h2a", version: "0.1", id: "env:mandate:tp8", type: "event", artifactKind: "MANDATE", createdAt: NOW,
    actor: { instance, role: "PRINCIPAL", scope: "scope:workspace" },
    body: { kind: "MANDATE", id: "mandate:tp8", instance, role: "AGENTS", scope: "scope:workspace", rights: [thirdPartyRegistrationRight(UI)], expiresAt: "2024-03-02T12:00:00.000Z" },
  };
  const value = sign(null, Buffer.from(canonicalBytes(unsigned), "utf8"), KEYS.privateKey).toString("base64");
  return { ...unsigned, signatures: [{ by: "key:partner", alg: "ed25519", value }] } as unknown as H2AWireMandateEnvelope;
}
const charter: thirdParty.ThirdPartyPublisherCharter = {
  schema: THIRD_PARTY_CHARTER_SCHEMA, publisherId: "sentropic-ds", callerProvider: "partner.sentropic-ds", actorInstance: "sentropic-ds-ci", allowedLineages: [UI],
  allowedSourceRepos: [REPO], trustedKeyIds: ["key:partner"], licenceAllowlist: ["MIT"], defaultVisibility: "public", maxTemplateBytes: 2 ** 20, status: "active",
  charteredAtIso: "2024-01-01T00:00:00.000Z", governanceRef: "gov:tp8",
};
/** What a partner CI sends: the exact YAML bytes of the file, and a receipt over the pins it states. */
function request(name: string, templateBytes = bytes(name)): Loose {
  const doc = load(name);
  const self = pinOf(doc);
  const mapping = doc.mapping_pin as { contentDigest: string } | undefined;
  return {
    lineage: UI, callerProvider: "partner.sentropic-ds", wireEnvelope: mandate(), visibility: "public", templateBytes, corpusDigest: CORPUS, resultEvidence: EVIDENCE,
    provenance: {
      sourceRepo: REPO, sourcePath: `packages/ui-ontology/${name}`, sourceRevision: "f".repeat(40), validatorPin: { packageName: "@sentropic/engram", version: "0.35.0", commitSha: "b".repeat(40) },
      licenceClosure: { licences: ["MIT"], closureDigest: "a".repeat(64) }, coverage: { declaredLimits: "bindings-only", coverageDigest: "d".repeat(64) },
    },
    receipts: [{
      receiptKind: "family-corpus", family: "EXT", validatorRole: "retained-check", corpusDigest: CORPUS, fixtureDigest: CORPUS, libraryId: "@sentropic/engram", libraryVersion: "0.35.0", verdict: "pass", issuedAt: NOW,
      evaluatedStack: { stack: [self], pinsDigest: pinsDigestOf({ layers: [self], mappingDigest: mapping?.contentDigest }), resultEvidence: EVIDENCE }, severityPolicyDigest: null, ruleVerdicts: [],
    }],
  };
}

interface Bench { readonly store: thirdParty.ThirdPartyLineageStore; readonly v1: LineageRegistryStore; readonly charterStore: thirdParty.PublisherCharterStorePort }
/** Both registries, with the synthetic app-context registered in the v1 one by its sole author. */
async function bench(): Promise<Bench> {
  const clock = { now: () => NOW };
  const v1 = createLineageRegistryStore({ clock });
  const app = await v1.registerTemplateVersion({ template: text(APP), callerProvider: "engram", provenance: { sourceRepo: "engram", sourcePath: APP, sourceRevision: "b".repeat(40) }, originTxId: "tx:app" });
  expect(app.status, JSON.stringify(app)).toBe("accepted");
  const charterStore = createStaticPublisherCharterStore([charter]);
  const store = createThirdPartyLineageStore({ charterStore, clock, builtins: v1, trustRoot: { resolvePublicKey: (id) => (id === "key:partner" ? { publicKeyPem: KEYS.publicKey } : null) } });
  return { store, v1, charterStore };
}
const sites = (result: { readonly ok: boolean }): string[] =>
  result.ok ? ["ok"] : (result as unknown as { diagnostics: { code: string; path: string }[] }).diagnostics.map((item) => `${item.code}@${item.path}`);
const PUBLISH = { lifecycle: "published", originTxId: "tx:ui" };
async function release(target: Bench, name: string, extra: Loose = {}): Promise<{ readonly changeClass: string; readonly record: thirdParty.ThirdPartyLineageRecord }> {
  const result = await target.store.registerTemplateVersion(request(name), { ...PUBLISH, ...extra });
  if (!result.ok) throw new Error(`${name}: ${sites(result).join()}`);
  return result;
}
const move = (name: string, patch: Loose): Loose => ({ ...keyOf(load(name)), originTxId: "tx:move", callerProvider: "partner.sentropic-ds", wireEnvelope: mandate(), ...patch });

describe("TP-8 fixtures", () => {
  it("holds 20 node types and { in, out } cardinalities only, whose pins are the digests of the files", () => {
    const [first, second, third] = [load(V100), load(V110), load(V200)];
    expect(Object.keys(first.node_types as Loose)).toHaveLength(20);
    for (const doc of [first, second, third, load(APP), load(BRIDGE)]) {
      const relations = Object.values(doc.relation_types as Record<string, { cardinality: Loose }>);
      expect(relations.length).toBeGreaterThan(0);
      for (const { cardinality } of relations) expect(Object.keys(cardinality).sort()).toEqual(["in", "out"]);
    }
    expect(second.parent_pin).toEqual(pinOf(first));
    expect(third.parent_pin).toEqual(pinOf(second));
    expect(mappingDigestOf(mappingFile as never)).toBe(mappingFile.contentDigest);
    expect(third.mapping_pin).toEqual({ id: mappingFile.mappingId, version: mappingFile.version, contentDigest: mappingFile.contentDigest });
    const pins = load(BRIDGE).composed_lineage_pins as Loose[];
    expect(pins.map((pin) => pin.templateDigestSha256)).toEqual([semanticProfileDigest(load(APP)), semanticProfileDigest(first)]);
  });
});

describe("TP-8 partner stream, end to end", () => {
  it("registers 1.0.0, 1.1.0 and 2.0.0 from their YAML bytes, and reads each one back", async () => {
    const target = await bench();
    expect((await release(target, V100)).changeClass).toBe("initial");
    expect((await release(target, V110)).changeClass).toBe("minor");
    expect((await release(target, V200, { mappingFile })).changeClass).toBe("major");
    for (const name of [V100, V110, V200]) {
      const doc = load(name);
      const found = await target.store.resolveTemplateVersion({ ...keyOf(doc), templateDigestSha256: semanticProfileDigest(doc) });
      if (!found.ok) throw new Error(sites(found).join());
      const { row, document } = found.record;
      expect(row).toMatchObject({ registrySchemaVersion: 2, lineage: UI, family: "EXT", publisherId: "sentropic-ds", profileRole: "domain", lifecycle: "published", visibility: "public" });
      expect(Buffer.compare(row.pinnedRawBytes!, bytes(name))).toBe(0);
      expect([...row.nodeTypeIds].sort()).toEqual(Object.keys(doc.node_types as Loose).sort());
      expect(row.nodeTypeIds).toHaveLength(name === V100 ? 20 : 21);
      expect(document).toEqual(doc);
    }
    const last = await target.store.resolveTemplateVersion(keyOf(load(V200)));
    expect(last.ok && last.record.row.mappingDigestSha256).toBe(`sha256:${mappingFile.contentDigest}`);
  });

  it("answers the same record for the same bytes, and refuses other semantics under that version", async () => {
    const target = await bench();
    const first = await release(target, V100);
    const again = await target.store.registerTemplateVersion(request(V100), PUBLISH);
    expect(again).toMatchObject({ ok: true, idempotent: true });
    expect(again.ok && again.record).toEqual(first.record);
    // The receipt covers the altered bytes, so that the registered version alone refuses them.
    const altered = new Uint8Array(Buffer.from(text(V100).replace("A pictogram", "A small picture"), "utf8"));
    const doc = parse(Buffer.from(altered).toString("utf8")) as Loose;
    const sent = request(V100, altered) as { receipts: Loose[] };
    const self = pinOf(doc);
    sent.receipts[0]!.evaluatedStack = { stack: [self], pinsDigest: pinsDigestOf({ layers: [self] }), resultEvidence: EVIDENCE };
    expect(sites(await target.store.registerTemplateVersion(sent, PUBLISH))).toEqual(["MM_VERSION_IMMUTABLE_CONFLICT@version"]);
  });

  it("refuses 1.1.0 without its parent, and 2.0.0 without its MappingFile", async () => {
    const target = await bench();
    expect(sites(await target.store.registerTemplateVersion(request(V110), PUBLISH))).toEqual(["MM_VERSION_PARENT_PIN_MISSING_OR_MISMATCH@parent_pin"]);
    await release(target, V100);
    await release(target, V110);
    expect(sites(await target.store.registerTemplateVersion(request(V200), PUBLISH))).toEqual(["MM_VERSION_UNMAPPED_BREAKING_RENAME@mapping_pin"]);
  });

  it("refuses the { source, target, status } cardinality of a partner draft (OD-3)", async () => {
    const target = await bench();
    const draft = text(V100).replace('      in: { min: 1, max: 1 }\n      out: { min: 1, max: "many" }', '      source: "1"\n      target: "1..n"\n      status: declared');
    expect(draft).not.toBe(text(V100));
    const refused = await target.store.registerTemplateVersion(request(V100, new Uint8Array(Buffer.from(draft, "utf8"))), PUBLISH);
    expect(sites(refused).join()).toContain("MM_REL_INVALID_CARDINALITY@relation_types.contains_component.cardinality");
  });

  it("supersedes 1.1.0 by 2.0.0, which leaves it readable and warns new instances", async () => {
    const target = await bench();
    for (const name of [V100, V110]) await release(target, name);
    await release(target, V200, { mappingFile });
    const superseded = await target.store.transitionLifecycle(move(V110, { to: "superseded", supersededBy: pinOf(load(V200)), migrationRef: "ui-1-to-2" }));
    if (!superseded.ok) throw new Error(sites(superseded).join());
    expect(superseded.record.row).toMatchObject({ lifecycle: "superseded", supersededBy: pinOf(load(V200)), migrationRef: "ui-1-to-2" });
    expect(Buffer.compare(superseded.record.row.pinnedRawBytes!, bytes(V110))).toBe(0);
    expect(checkNewInstance(superseded.record.row)).toMatchObject({ code: "MM_TP_PIN_TARGET_DEPRECATED", severity: "warning" });
  });

  it("keeps extractions of the partner profile inside its lineage", () => {
    const node = { id: "n1", node_type: "Component", lineage: UI };
    expect(validateNoCrossEmissionExtraction(UI, { nodes: [node] })).toEqual([]);
    const foreign = validateNoCrossEmissionExtraction(UI, { nodes: [{ ...node, lineage: "engram" }, { ...node, node_type: "app:View" }] });
    expect(foreign.map((item) => `${item.code}@${item.path}`)).toEqual(["MM_TP_CROSS_EMISSION_FORBIDDEN@nodes[0].lineage", "MM_TP_CROSS_EMISSION_FORBIDDEN@nodes[1].node_type"]);
  });
});

describe("TP-8 ui-bridge@1", () => {
  const DIGEST = `sha256:${"a".repeat(64)}` as const;
  const signoff = (lineage: thirdParty.AnyLineageId, reviewerProvider: string): thirdParty.CoReviewSignoff => ({ lineage, reviewerProvider, envelopeDigest: DIGEST, signedAtIso: NOW });
  const owners = { engram: "engram", [UI]: "partner.sentropic-ds" };
  const signoffs = [signoff("engram", "engram"), signoff(UI, "partner.sentropic-ds")];
  async function targets(target: Bench): Promise<readonly thirdParty.CompositionTargetRecord[]> {
    const [builtin, partner] = [await target.v1.listTemplates(), await target.store.listTemplates()];
    if (!builtin.ok || !partner.ok) throw new Error("fixture");
    return [...builtin.records, ...partner.records.map(({ row }) => row)];
  }

  it("binds registered types of both lineages, once both owners have signed", async () => {
    const target = await bench();
    await release(target, V100);
    const doc = load(BRIDGE);
    const knownTypesByAlias = { app: Object.keys(load(APP).node_types as Loose), ui: Object.keys(load(V100).node_types as Loose) };
    const options = { lifecycle: "published" as const, expectedOwnerByLineage: owners, knownTypesByAlias, expectedDigest: semanticProfileDigest(doc) };
    expect(validateBridgeProfile(doc, { ...options, coReviewSignoffs: signoffs })).toEqual({ ok: true, pinnedLineages: ["engram", UI], relationIds: ["view_composes_component", "view_follows_pattern"] });
    const unsigned = validateBridgeProfile(doc, { ...options, coReviewSignoffs: signoffs.slice(0, 1) });
    expect(unsigned.ok ? [] : unsigned.diagnostics.map(({ code, lineage }) => [code, lineage])).toEqual([["MM_TP_BRIDGE_COREVIEW_MISSING", UI]]);
    expect(validateThirdPartyComposition(doc, { registry: await targets(target), lifecycle: "published" })).toMatchObject({ ok: true, diagnostics: [], pinnedLineages: ["engram", UI] });
  });

  it("refuses the same pins in a domain profile, or before the partner version is registered", async () => {
    const target = await bench();
    const { profile_role: _role, ...domain } = load(BRIDGE);
    expect(sites(validateThirdPartyComposition(load(BRIDGE), { registry: await targets(target) }))).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@composed_lineage_pins[1]"]);
    await release(target, V100);
    expect(sites(validateThirdPartyComposition(domain, { registry: await targets(target) }))).toEqual(["MM_TP_CORE_DEPENDENCY_INVERSION@composed_lineage_pins[1].lineage"]);
  });

  it("is found by the catalogue from either side, and shows in the dependents of ui@1.0.0", async () => {
    const target = await bench();
    for (const name of [V100, V110]) await release(target, name);
    await release(target, V200, { mappingFile });
    // No store persists a bridge yet: its record is made here, over the real registries.
    const doc = load(BRIDGE);
    const record = { ...ARCHI_V1_BOOTSTRAP_RECORD, ...keyOf(doc), templateDigestSha256: semanticProfileDigest(doc), composedLineagePins: doc.composed_lineage_pins, document: doc } as unknown as LineageRegistryRecord;
    const builtins: thirdParty.CrossLineageCatalogPorts["builtins"] = { listTemplates: async (filter) => {
      const listed = await target.v1.listTemplates(filter);
      return listed.ok ? { ...listed, records: [...listed.records, record] } : listed;
    } };
    const catalog = createCrossLineageCatalog({ thirdParty: target.store, builtins, charterStore: target.charterStore });
    const names = (result: thirdParty.CatalogListResult<thirdParty.CatalogTemplateSummary>): string[] => (result.ok ? result.items.map((item) => `${item.lineage}:${item.templateId}@${item.templateVersion}`) : sites(result));
    const REF = "engram:ui-bridge@1.0.0";
    expect(names(await catalog.listTemplates())).toEqual(["archi:archi@1.0.0", "engram:app-context@1.0.0", REF, `${UI}:ui@1.0.0`, `${UI}:ui@1.1.0`, `${UI}:ui@2.0.0`]);
    expect(names(await catalog.listBridgesFor({ lineage: UI }))).toEqual([REF]);
    expect(names(await catalog.listBridgesFor({ lineage: "engram", templateId: "app-context" }))).toEqual([REF]);
    expect(names(await catalog.listBridgesFor(keyOf(load(V200))))).toEqual([]);
    const graph = await catalog.getDependencyGraph({ ...keyOf(load(V100)), direction: "dependents" });
    expect(graph.ok && graph.edges.map((edge) => [edge.from.templateId, edge.to?.templateId, edge.importAlias])).toEqual([["ui-bridge", "ui", "ui"]]);
    const lineages = await catalog.listLineages({ includeBuiltin: false });
    expect(lineages.ok && lineages.items).toEqual([{ lineage: UI, kind: "third-party", owner: "sentropic-ds", family: "EXT", charterStatus: "active", templateCount: 1 }]);
  });
});

describe("TP-8 zero regression", () => {
  it("leaves the v1 registry as it was, and closed to ext.*", async () => {
    const target = await bench();
    const before = await target.v1.listTemplates();
    for (const name of [V100, V110]) await release(target, name);
    await release(target, V200, { mappingFile });
    expect(await target.v1.listTemplates()).toEqual(before);
    const refused = await target.v1.registerTemplateVersion({ template: text(V100), callerProvider: "partner.sentropic-ds", provenance: { sourceRepo: REPO, sourcePath: V100, sourceRevision: "f".repeat(40) }, originTxId: "tx" });
    expect(refused.status).toBe("refused-metamodel-invalid");
    expect(ARCHI_V1_BOOTSTRAP_KEY).toEqual({ lineage: "archi", templateId: "archi", templateVersion: "1.0.0" });
    expect(readFileSync(new URL("../../registry/entries.v1.json", import.meta.url), "utf8")).not.toContain('"ext.');
  });

  it("keeps the 4 lineages and the 40 + 23 disjoint codes", () => {
    expect([...VALID_LINEAGES]).toEqual(["archi", "h2a", "track", "engram"]);
    expect([METAMODEL_DIAGNOSTIC_CODES.length, THIRD_PARTY_DIAGNOSTIC_CODES.length]).toEqual([40, 23]);
    expect(new Set<string>([...METAMODEL_DIAGNOSTIC_CODES, ...THIRD_PARTY_DIAGNOSTIC_CODES]).size).toBe(63);
  });
});

describe("TP-8 production files", () => {
  const directory = new URL("../../src/lineage-registry/third-party/", import.meta.url);
  const files = [...readdirSync(directory).filter((name) => name.endsWith(".ts")).map((name) => new URL(name, directory)), new URL("../../src/metamodel/metamodel-version-tag.ts", import.meta.url)];
  /** Non-blank lines left once comments are removed; a comment opener inside a string only ever raises the count. */
  const counted = (source: string): string[] => source.replace(/^\s*\/\*[\s\S]*?\*\/[^\S\n]*$/gm, "").split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("//"));

  it("counts code lines, not blanks nor comments", () => {
    expect(counted('/** a\n * b\n */\nconst a = 1; // c\n\n// d\n  /* e */\nconst b = "/*";\n')).toEqual(["const a = 1; // c", 'const b = "/*";']);
    expect(files.length).toBeGreaterThanOrEqual(21);
  });

  it.each(files.map((url) => [url.pathname.split("/src/").at(-1)!, url] as const))("keeps %s within 150 counted lines, on registered codes, loading nothing", (_name, url) => {
    const source = readFileSync(url, "utf8");
    const code = counted(source);
    expect(code.length).toBeGreaterThan(0);
    expect(code.length).toBeLessThanOrEqual(150);
    expect(code.join("\n")).not.toMatch(/\bimport\(|\brequire\(|\beval\(|new Function|child_process|Date\.now|new Date\(\)/);
    const known = new Set<string>([...METAMODEL_DIAGNOSTIC_CODES, ...THIRD_PARTY_DIAGNOSTIC_CODES]);
    expect((source.match(/"MM_[A-Z0-9_]+"/g) ?? []).filter((quoted) => !known.has(quoted.slice(1, -1)))).toEqual([]);
  });

  it("exports the closed public surface, and no reader or refusal of the gate", () => {
    expect(Object.keys(thirdParty).sort()).toEqual([
      "BUILTIN_LINEAGE_IDS", "THIRD_PARTY_ALLOWED_LICENCES", "THIRD_PARTY_CATALOG_DEFAULT_LIMIT", "THIRD_PARTY_CATALOG_MAX_LIMIT", "THIRD_PARTY_CHARTER_SCHEMA",
      "THIRD_PARTY_DIAGNOSTIC_CODES", "THIRD_PARTY_DIAGNOSTIC_SEVERITY", "THIRD_PARTY_LIFECYCLE_TRANSITIONS", "THIRD_PARTY_LIFECYCLE_USAGE", "THIRD_PARTY_LINEAGE_MAX_LENGTH",
      "THIRD_PARTY_LINEAGE_RE", "THIRD_PARTY_MAX_COMPOSITION_TARGETS", "THIRD_PARTY_MAX_TEMPLATE_BYTES", "THIRD_PARTY_PUBLISHER_MAX_LENGTH", "THIRD_PARTY_REGISTRY_SCHEMA_VERSION",
      "admitThirdPartyTemplate", "checkImportAliasShadow", "checkNewInstance", "createCrossLineageCatalog", "createInMemoryThirdPartyStorage", "createStaticPublisherCharterStore",
      "createThirdPartyLineageStore", "isBuiltinLineageId", "isThirdPartyDiagnosticCode", "isThirdPartyLineageId", "thirdPartyRegistrationRight", "validateBridgeCoReview",
      "validateBridgeProfile", "validateNoCrossEmissionExtraction", "validateNoCrossEmissionProfile", "validatePublisherCharter", "validateThirdPartyComposition",
      "validateThirdPartyLineageId", "verifyMetamodelTagDigest", "verifyThirdPartyMandate",
    ]);
  });
});
