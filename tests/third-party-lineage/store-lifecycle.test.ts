import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { H2AMandateTrustRootPort, H2AWireMandateEnvelope } from "../../src/lineage-registry/ports.js";
import {
  ARCHI_V1_BOOTSTRAP_KEY,
  ARCHI_V1_BOOTSTRAP_RECORD,
  createInMemoryLineageRegistryStorage,
  createLineageRegistryStore,
} from "../../src/lineage-registry/store.js";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import type { Receipt } from "../../src/ontology-guardian/catalog.js";
import { mappingDigestOf, pinsDigestOf, semanticProfileDigest } from "../../src/ontology-guardian/digests.js";
import { thirdPartyRegistrationRight } from "../../src/lineage-registry/third-party/auth.js";
import { createStaticPublisherCharterStore } from "../../src/lineage-registry/third-party/charter.js";
import {
  THIRD_PARTY_CHARTER_SCHEMA,
  type TemplateLifecycleState,
  type ThirdPartyLineageId,
  type ThirdPartyPublisherCharter,
} from "../../src/lineage-registry/third-party/contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_CODES } from "../../src/lineage-registry/third-party/diagnostics.js";
import { bundleOfTemplate } from "../../src/lineage-registry/third-party/derivation.js";
import { THIRD_PARTY_LIFECYCLE_USAGE, checkNewInstance } from "../../src/lineage-registry/third-party/lifecycle.js";
import {
  createInMemoryThirdPartyStorage,
  createThirdPartyLineageStore,
  type ThirdPartyLineageStore,
  type ThirdPartyStoragePort,
  type ThirdPartyStoreOptions,
} from "../../src/lineage-registry/third-party/store.js";

const LINEAGE = "ext.sentropic-ds.ui" as ThirdPartyLineageId;
const PARTNER = "ext.partner.base" as ThirdPartyLineageId;
const REPO = "github.com/sentropic/design-system";
const NOW = "2024-03-01T12:00:00.000Z";
const LATER = "2024-03-01T13:00:00.000Z";
const TOMORROW = "2024-03-02T12:00:00.000Z";
const VALIDATOR_VERSION = "0.35.0";
const CORPUS = "c".repeat(64);
const RESULT = "e".repeat(64);
const SYNTAX = "MM_SYNTAX_NON_PLAIN_OBJECT";
const STATE = "MM_STATE_INVALID_MACHINE";
const INTEGRITY = "refused-integrity-mismatch";

type Loose = Record<string, unknown>;

/** Independent RFC 8785 serialisation of the JSON this suite builds (strings, integers, booleans, null). */
function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const members = Object.entries(value).filter(([, member]) => member !== undefined);
  members.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${members.map(([name, member]) => `${JSON.stringify(name)}:${jcs(member)}`).join(",")}}`;
}
const sha = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const hex = (digest: string): string => digest.slice("sha256:".length);

/** Keys generated for this suite. No key of any real system is read. */
const KEYS = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const KEY_ID = "key:partner";
const trustRoot: H2AMandateTrustRootPort = {
  resolvePublicKey: (keyId: string) => (keyId === KEY_ID ? { publicKeyPem: KEYS.publicKey } : null),
};

const publisherOf = (lineage: string): string => lineage.split(".")[1]!;
function mandate(lineage: string = LINEAGE, expiresAt = TOMORROW, right = thirdPartyRegistrationRight(lineage as ThirdPartyLineageId)): H2AWireMandateEnvelope {
  const instance = `${publisherOf(lineage)}-ci`;
  const unsigned: Loose = {
    protocol: "sentropic.h2a", version: "0.1", id: "env:mandate:tp6", type: "event", artifactKind: "MANDATE", createdAt: NOW,
    actor: { instance, role: "PRINCIPAL", scope: "scope:workspace" },
    body: { kind: "MANDATE", id: "mandate:tp6", instance, role: "AGENTS", scope: "scope:workspace", rights: [right], expiresAt },
  };
  const value = sign(null, Buffer.from(jcs(unsigned), "utf8"), KEYS.privateKey).toString("base64");
  return { ...unsigned, signatures: [{ by: KEY_ID, alg: "ed25519", value }] } as unknown as H2AWireMandateEnvelope;
}

const charter = (lineage: ThirdPartyLineageId, patch: Partial<ThirdPartyPublisherCharter> = {}): ThirdPartyPublisherCharter => ({
  schema: THIRD_PARTY_CHARTER_SCHEMA, publisherId: publisherOf(lineage), callerProvider: `partner.${publisherOf(lineage)}`,
  actorInstance: `${publisherOf(lineage)}-ci`, allowedLineages: [lineage], allowedSourceRepos: [REPO], trustedKeyIds: [KEY_ID],
  licenceAllowlist: ["MIT"], defaultVisibility: "public", maxTemplateBytes: 2 ** 20, status: "active",
  charteredAtIso: "2026-12-22T00:00:00.000Z", governanceRef: "gov:tp6", ...patch,
});

const template = (patch: Loose = {}): Loose => ({
  metamodel_version: "engram.metamodel/v1", lineage: LINEAGE, id: "ui", version: "1.0.0",
  node_types: { Component: { definition: "A reusable interface part" }, Token: { definition: "A named design value" } },
  relation_types: { uses_token: { source_types: ["Component"], target_types: ["Token"], cardinality: { out: { min: 0, max: "many" }, in: { min: 0, max: "many" } } } },
  ...patch,
});
const base = (patch: Loose = {}): Loose => ({
  metamodel_version: "engram.metamodel/v1", lineage: PARTNER, id: "base", version: "1.0.0", node_types: { Thing: { definition: "thing" } }, ...patch,
});
const pinOf = (doc: Loose): { id: string; version: string; contentDigest: string } => ({ id: String(doc.id), version: String(doc.version), contentDigest: hex(semanticProfileDigest(doc)) });
const pinTo = (target: Loose, importAlias = "base"): Loose => ({
  importAlias, lineage: target.lineage, templateId: target.id, templateVersion: target.version, templateDigestSha256: semanticProfileDigest(target),
});
const composing = (target: Loose, patch: Loose = {}): Loose => template({ composed_lineage_pins: [pinTo(target)], ...patch });

function receipt(doc: Loose, patch: Loose = {}): Receipt {
  const self = pinOf(doc);
  const composed = ((doc.composed_lineage_pins ?? []) as Loose[]).map((pin) => ({ id: String(pin.templateId), version: String(pin.templateVersion), contentDigest: hex(String(pin.templateDigestSha256)) }));
  const pinsDigest = pinsDigestOf({ layers: [self, ...composed], mappingDigest: (doc.mapping_pin as { contentDigest: string } | undefined)?.contentDigest });
  return {
    receiptKind: "family-corpus", family: "EXT", validatorRole: "retained-check", corpusDigest: CORPUS, fixtureDigest: CORPUS,
    libraryId: "@sentropic/engram", libraryVersion: VALIDATOR_VERSION, verdict: "pass", issuedAt: NOW,
    evaluatedStack: { stack: [self], pinsDigest, resultEvidence: { evidenceState: "resolved", digest: RESULT } },
    severityPolicyDigest: null, ruleVerdicts: [], ...patch,
  } as unknown as Receipt;
}

const bytesOf = (doc: unknown): Uint8Array => new Uint8Array(Buffer.from(typeof doc === "string" ? doc : JSON.stringify(doc), "utf8"));
const request = (doc: Loose = template(), patch: Loose = {}): Loose => ({
  lineage: doc.lineage, callerProvider: `partner.${publisherOf(String(doc.lineage))}`, wireEnvelope: mandate(String(doc.lineage)), visibility: "public", templateBytes: bytesOf(doc),
  provenance: {
    sourceRepo: REPO, sourcePath: "packages/ui-ontology/profiles/ui/v1/profile.yaml", sourceRevision: "fbabb4ff97211a50a26673c9fbc9e7c9c55b8333",
    validatorPin: { packageName: "@sentropic/engram", version: VALIDATOR_VERSION, commitSha: "b".repeat(40) },
    licenceClosure: { licences: ["MIT"], closureDigest: "a".repeat(64) }, coverage: { declaredLimits: "bindings-only", coverageDigest: "d".repeat(64) },
  },
  corpusDigest: CORPUS, resultEvidence: { evidenceState: "resolved", digest: RESULT }, receipts: [receipt(doc)], ...patch,
});

interface Bench { readonly store: ThirdPartyLineageStore; readonly storage: ThirdPartyStoragePort; readonly clock: { at: string }; readonly options: ThirdPartyStoreOptions }
function bench(patch: Partial<ThirdPartyStoreOptions> = {}): Bench {
  const clock = { at: NOW };
  const storage = patch.storage ?? createInMemoryThirdPartyStorage();
  const options: ThirdPartyStoreOptions = {
    charterStore: createStaticPublisherCharterStore([charter(LINEAGE), charter(PARTNER)]), trustRoot, clock: { now: () => clock.at },
    governance: { authorizes: (act) => act.governanceRef === "gov:incident-1" }, ...patch, storage,
  };
  return { store: createThirdPartyLineageStore(options), storage, clock, options };
}

const PUBLISH = { lifecycle: "published", originTxId: "tx:1" };
const DRAFT = { lifecycle: "draft", originTxId: "tx:1" };
type Answer = { readonly ok: boolean; readonly status: string; readonly diagnostics?: readonly { readonly code: string; readonly path: string }[] };
const sites = (result: unknown): string[] => {
  const answer = result as Answer;
  return answer.ok ? ["ok"] : answer.diagnostics!.map((item) => `${item.code}@${item.path}`);
};
const keyOf = (doc: Loose): Loose => ({ lineage: doc.lineage, templateId: doc.id, templateVersion: doc.version });
const move = (doc: Loose, to: TemplateLifecycleState, patch: Loose = {}): Loose => ({
  ...keyOf(doc), to, originTxId: `tx:${to}`, callerProvider: `partner.${publisherOf(String(doc.lineage))}`, wireEnvelope: mandate(String(doc.lineage)), ...patch,
});
const govern = (doc: Loose, to: TemplateLifecycleState, patch: Loose = {}): Loose => ({ ...keyOf(doc), to, originTxId: `tx:${to}`, governanceRef: "gov:incident-1", ...patch });
async function registered(target: Bench, doc: Loose, settings: Loose = PUBLISH, patch: Loose = {}): Promise<void> {
  expect(sites(await target.store.registerTemplateVersion(request(doc, patch), settings))).toEqual(["ok"]);
}
async function moved(target: Bench, input: Loose): Promise<void> {
  expect(sites(await target.store.transitionLifecycle(input))).toEqual(["ok"]);
}
const recordOf = async (target: Bench, doc: Loose) => {
  const found = await target.store.resolveTemplateVersion(keyOf(doc));
  if (!found.ok) throw new Error(sites(found).join());
  return found.record;
};

describe("TP-6 V2 row", () => {
  it("persists a public row that pins the exact bytes and every recomputed digest", async () => {
    const target = bench();
    const doc = template();
    const result = await target.store.registerTemplateVersion(request(doc), PUBLISH);
    expect(result).toMatchObject({ ok: true, status: "accepted", idempotent: false, changeClass: "initial" });
    if (!result.ok) return;
    const { row, events, entryDigest } = result.record;
    expect(row).toMatchObject({
      registrySchemaVersion: 2, lineage: LINEAGE, templateId: "ui", templateVersion: "1.0.0", metamodelVersion: "engram.metamodel/v1", profileRole: "domain",
      family: "EXT", publisherId: "sentropic-ds", visibility: "public", lifecycle: "published", mappingDigestSha256: null, parentPin: null, mappingPin: null,
      composedLineagePins: [], nodeTypeIds: ["Component", "Token"], locked: false, coReviewSignoffs: [], registeredAtIso: NOW, originTxId: "tx:1",
    });
    expect(row.rawSha256).toBe(`sha256:${sha(bytesOf(doc))}`);
    expect(Buffer.compare(row.pinnedRawBytes!, bytesOf(doc))).toBe(0);
    expect(row.templateDigestSha256).toBe(semanticProfileDigest(doc));
    expect(row.charterDigest).toBe(`sha256:${sha(jcs(charter(LINEAGE)))}`);
    expect(row.writerMandate.rights).toEqual([thirdPartyRegistrationRight(LINEAGE)]);
    expect(events).toMatchObject([{ from: null, to: "published", atIso: NOW, initiator: "publisher", originTxId: "tx:1", previousEntryDigest: null }]);
    const { pinnedRawBytes: _bytes, ...columns } = row;
    expect(entryDigest).toBe(`sha256:${sha(jcs({ row: columns, events }))}`);
    expect("entryDigest" in row).toBe(false);
    expect([result.record, row, events, row.provenance].every(Object.isFrozen)).toBe(true);
  });

  it("stores a private row by reference and still re-derives it (OD-4)", async () => {
    const target = bench();
    const doc = template({ x_note: { deep: ["kept"] }, presentation: { theme: "dark" }, metamodel_version: "engram.metamodel/0.1.0" });
    await registered(target, doc, PUBLISH, { visibility: "private:tenant-a" });
    const { row, document } = await recordOf(target, doc);
    expect([row.visibility, row.pinnedRawBytes, row.metamodelVersion]).toEqual(["private:tenant-a", null, "engram.metamodel/0.1.0"]);
    expect(document).toEqual(doc);
    const next = { ...doc, version: "1.1.0", parent_pin: pinOf(doc), node_types: { ...(doc.node_types as Loose), Icon: {} } };
    await registered(target, next, PUBLISH, { visibility: "private:tenant-a" });
  });

  it("hands out bytes no caller shares with the storage", async () => {
    const target = bench();
    await registered(target, template());
    (await recordOf(target, template())).row.pinnedRawBytes!.fill(0);
    expect(Buffer.compare((await recordOf(target, template())).row.pinnedRawBytes!, bytesOf(template()))).toBe(0);
  });
});

describe("TP-6 bundle digest contract (TP-5 review C1)", () => {
  const ARCHI_PIN = { importAlias: "archi_v1", lineage: "archi", templateId: "archi", templateVersion: "1.0.0", templateDigestSha256: ARCHI_V1_BOOTSTRAP_RECORD.templateDigestSha256 };
  const composed: Loose = {
    metamodel_version: "engram.metamodel/v1", lineage: "engram", id: "tp6-composed", version: "1.0.0", composed_lineage_pins: [ARCHI_PIN],
    registries: { notes: { source: "registries/notes.csv", id_column: "id", label_column: "label" } },
    node_types: { Note: { definition: "note" } },
  };

  it("pins the composed value and its RFC 8785 preimage", () => {
    const { digest } = bundleOfTemplate(JSON.stringify(composed), composed as never, true);
    const preimage = {
      schema: "engram.profile-bundle/v1", document: composed, registriesMode: "bindings-only",
      registries: { notes: { binding: (composed.registries as Loose).notes, recordCount: null, recordsDigest: "not_bundled" } },
    };
    expect(digest).toBe(`sha256:${sha(jcs(preimage))}`);
    expect(digest).toBe("sha256:83a8d4a8f9f4e384da331160128e51cc80b208cdc79681c7bbcd49ec4c7bf13b");
  });

  it("is byte for byte the bundle the v1 registry stores for the same composed document", async () => {
    const v1 = createLineageRegistryStore({ clock: { now: () => NOW } });
    const text = JSON.stringify(composed);
    const result = await v1.registerTemplateVersion({ template: text, callerProvider: "engram", provenance: { sourceRepo: "engram", sourcePath: "a.json", sourceRevision: "b".repeat(40) }, originTxId: "tx:v1" });
    expect(result.status, JSON.stringify(result)).toBe("accepted");
    if (result.status !== "accepted") return;
    expect(bundleOfTemplate(text, composed as never, true)).toEqual({ json: result.record.pinnedBundleJson, digest: result.bundleDigest });
  });

  it("reads a composed third-party row back with the digest admission computed", async () => {
    const target = bench();
    await registered(target, base());
    const doc = composing(base(), { registries: composed.registries });
    await registered(target, doc);
    expect((await recordOf(target, doc)).row.bundleDigest).toBe(bundleOfTemplate(JSON.stringify(doc), doc as never, true).digest);
  });
});

describe("TP-6 idempotency and conflict (stage 12)", () => {
  function counting(): { storage: ThirdPartyStoragePort; puts: () => number } {
    const inner = createInMemoryThirdPartyStorage();
    let puts = 0;
    return { storage: { ...inner, putEntry: (entry, revision) => { puts += 1; return inner.putEntry(entry, revision); } }, puts: () => puts };
  }

  it("answers the stored record for the same semantics and writes nothing", async () => {
    const { storage, puts } = counting();
    const target = bench({ storage });
    await registered(target, template());
    const first = await recordOf(target, template());
    target.clock.at = LATER;
    for (const templateBytes of [bytesOf(template()), bytesOf(JSON.stringify(template(), null, 2))]) {
      const again = await target.store.registerTemplateVersion(request(template(), { templateBytes }), { lifecycle: "published", originTxId: "tx:2" });
      expect(again).toMatchObject({ ok: true, idempotent: true, changeClass: "idempotent" });
      expect(again.ok && again.record).toEqual(first);
    }
    expect(puts()).toBe(1);
  });

  it("refuses divergent semantics, presentation or tag under a registered version", async () => {
    const { storage, puts } = counting();
    const target = bench({ storage });
    await registered(target, template());
    for (const patch of [{ node_types: { Component: {}, Token: {} } }, { presentation: { theme: "dark" } }, { metamodel_version: "engram.metamodel/0.1.0" }]) {
      expect(sites(await target.store.registerTemplateVersion(request(template(patch)), PUBLISH))).toEqual(["MM_VERSION_IMMUTABLE_CONFLICT@version"]);
    }
    expect(puts()).toBe(1);
  });

  it("serializes concurrent registrations, and refuses the loser of a race between two stores", async () => {
    const target = bench();
    const both = await Promise.all([1, 2].map(() => target.store.registerTemplateVersion(request(), PUBLISH)));
    expect(both.map((item) => item.ok && item.idempotent)).toEqual([false, true]);
    const inner = createInMemoryThirdPartyStorage();
    const raced: ThirdPartyStoragePort = { ...inner, putEntry: async (entry, revision) => {
      await createThirdPartyLineageStore({ ...target.options, storage: inner }).registerTemplateVersion(request(), { ...PUBLISH, originTxId: "tx:other" });
      return inner.putEntry(entry, revision);
    } };
    const lost = await bench({ storage: raced }).store.registerTemplateVersion(request(), PUBLISH);
    expect([lost.status, ...sites(lost)]).toEqual([INTEGRITY, "MM_DIGEST_MISMATCH@storage.putEntry"]);
    expect((await recordOf(bench({ storage: inner }), template())).row.originTxId).toBe("tx:other");
  });

  it("refuses a storage that drops, alters or fails to answer a write", async () => {
    let inner = createInMemoryThirdPartyStorage();
    const fail = (): never => { throw new Error("down"); };
    const faults: Partial<ThirdPartyStoragePort>[] = [
      { putEntry: () => true }, { putEntry: fail }, { listEntries: fail }, { getEntry: fail }, { listEntries: () => null as never },
      { putEntry: (entry, revision) => inner.putEntry({ ...entry, row: { ...entry.row, originTxId: "tx:swapped" }, events: entry.events.map((event) => ({ ...event, originTxId: "tx:swapped" })) }, revision) },
    ];
    for (const fault of faults) {
      inner = createInMemoryThirdPartyStorage();
      expect((await bench({ storage: { ...inner, ...fault } }).store.registerTemplateVersion(request(), PUBLISH)).status).toBe(INTEGRITY);
    }
  });
});

describe("TP-6 SemVer progression (stage 9)", () => {
  const next = (patch: Loose): Loose => template({ parent_pin: pinOf(template()), ...patch });
  const nodes = template().node_types as Loose;
  const run = async (doc: Loose, settings: Loose = PUBLISH): Promise<string[]> => {
    const target = bench();
    await registered(target, template());
    return sites(await target.store.registerTemplateVersion(request(doc), settings));
  };

  it("requires three exact numbers, and no prerelease or build metadata once published", async () => {
    for (const version of ["1", "1.0", "v1.0.0", "01.0.0", "1.0.x"]) {
      expect(sites(await bench().store.registerTemplateVersion(request(template({ version })), DRAFT)), version).toContain("MM_VERSION_NOT_EXACT_SEMVER@version");
    }
    for (const version of ["1.0.0-rc.1", "1.0.0+build.1"]) {
      const target = bench();
      const doc = template({ version });
      expect(sites(await target.store.registerTemplateVersion(request(doc), PUBLISH))).toEqual(["MM_VERSION_NOT_EXACT_SEMVER@version"]);
      await registered(target, doc, DRAFT);
      expect(sites(await target.store.transitionLifecycle(move(doc, "published")))).toEqual(["MM_VERSION_NOT_EXACT_SEMVER@version"]);
    }
  });

  it("requires a registered parent of the same stream and a higher version", async () => {
    expect(await run(template({ version: "1.1.0" }))).toEqual(["MM_VERSION_PARENT_PIN_MISSING_OR_MISMATCH@parent_pin"]);
    expect(await run(next({ version: "1.1.0", parent_pin: { ...pinOf(template()), contentDigest: "0".repeat(64) } }))).toEqual(["MM_VERSION_PARENT_PIN_MISSING_OR_MISMATCH@parent_pin"]);
    expect(await run(next({ version: "0.9.0" }))).toEqual(["MM_VERSION_REGRESSION@version"]);
    expect(sites(await bench().store.registerTemplateVersion(request(next({ version: "1.1.0" })), PUBLISH))).toEqual(["MM_VERSION_PARENT_PIN_MISSING_OR_MISMATCH@parent_pin"]);
  });

  it("holds PATCH to documentation, MINOR to additions and MAJOR to breaks", async () => {
    const added = { node_types: { ...nodes, Icon: {} } };
    const removed = { node_types: { Component: nodes.Component }, relation_types: {} };
    expect(await run(next({ version: "1.0.1", node_types: { ...nodes, Token: { definition: "A design value" } } }))).toEqual(["ok"]);
    expect(await run(next({ version: "1.0.1", ...added }))).toEqual(["MM_VERSION_MINOR_REQUIRED_FOR_ADDITIVE@version"]);
    expect(await run(next({ version: "1.1.0", ...added }))).toEqual(["ok"]);
    expect(await run(next({ version: "1.1.0", ...removed }))).toEqual(["MM_VERSION_MAJOR_REQUIRED_FOR_BREAKING@version"]);
    expect(await run(next({ version: "2.0.0", ...removed }))).toEqual(["ok"]);
  });

  it("requires the MappingFile itself on a rename, verified against its own digest", async () => {
    const entries = [{ kind: "rename" as const, from: "node_types.Token", to: "node_types.Value" }];
    const mapping = { mappingId: "ui-map", version: "2.0.0", contentDigest: mappingDigestOf({ mappingId: "ui-map", version: "2.0.0", entries }), entries };
    const renamed = {
      version: "2.0.0", node_types: { Component: nodes.Component, Value: { definition: "A named design value", aliases: ["Token"] } },
      relation_types: { uses_token: { source_types: ["Component"], target_types: ["Value"], cardinality: { out: { min: 0, max: "many" }, in: { min: 0, max: "many" } } } },
    };
    const pinned = next({ ...renamed, mapping_pin: { id: "ui-map", version: "2.0.0", contentDigest: mapping.contentDigest } });
    const UNMAPPED = ["MM_VERSION_UNMAPPED_BREAKING_RENAME@mapping_pin"];
    expect(await run(next(renamed))).toEqual(UNMAPPED);
    expect(await run(pinned)).toEqual(UNMAPPED);
    expect(await run(pinned, { ...PUBLISH, mappingFile: { ...mapping, entries: [] } })).toEqual(["MM_DIGEST_MISMATCH@mappingFile.contentDigest"]);
    expect(await run(pinned, { ...PUBLISH, mappingFile: mapping })).toEqual(["ok"]);
  });
});

describe("TP-6 tampering", () => {
  const thief = template({ version: "2.0.0", node_types: { Component: {} }, relation_types: {}, parent_pin: pinOf(template()) });
  /** A store over the genuine entries of two versions, with the entry of the first one altered. */
  async function altered(change: (entry: Loose, other: Loose) => unknown): Promise<Bench> {
    const source = bench();
    await registered(source, template());
    await registered(source, thief);
    const [first, second] = (await source.storage.listEntries()) as unknown as [Loose, Loose];
    const forged = change({ ...first, row: { ...(first.row as Loose) } }, second) as never;
    return bench({ storage: { getEntry: () => forged, listEntries: () => [forged, second as never], putEntry: () => true } });
  }
  const row = (entry: Loose, patch: Loose): Loose => ({ ...entry, row: { ...(entry.row as Loose), ...patch } });
  const DIGEST = `sha256:${"0".repeat(64)}`;
  const refusedEverywhere = async (target: Bench): Promise<void> => {
    const read = await target.store.resolveTemplateVersion(keyOf(template()));
    expect(read.status).toBe(INTEGRITY);
    expect((await target.store.listTemplates()).status).toBe(INTEGRITY);
    expect((await target.store.registerTemplateVersion(request(), PUBLISH)).status).toBe(INTEGRITY);
  };

  const forgedColumns: ReadonlyArray<readonly [string, unknown]> = [
    ["registrySchemaVersion", 1], ["lineage", PARTNER], ["templateId", "other"], ["templateVersion", "1.0.1"], ["metamodelVersion", "engram.metamodel/0.1.0"],
    ["profileRole", "bridge"], ["family", "ENG"], ["publisherId", "partner"], ["charterDigest", "x"], ["visibility", "private:"], ["lifecycle", "draft"],
    ["lifecycle", "revoked"], ["deprecatedReason", "x"], ["revocationReason", "x"], ["templateDigestSha256", DIGEST], ["presentationDigest", DIGEST], ["rawSha256", DIGEST],
    ["pinsDigest", DIGEST], ["bundleDigest", DIGEST], ["mappingDigestSha256", DIGEST], ["parentPin", pinOf(template())], ["composedLineagePins", [pinTo(base())]],
    ["nodeTypeIds", ["Component"]], ["locked", true], ["pinnedRawBytes", null], ["pinnedRawBytes", bytesOf(template({ x_a: 1 }))], ["pinnedBundleJson", "{}"], ["provenance", {}],
    ["writerMandate", null], ["admissionReceipts", []], ["admissionReceipts", [receipt(thief)]], ["coReviewSignoffs", [{}]], ["registeredAtIso", LATER], ["originTxId", "tx:9"], ["extra", 1],
  ];
  it.each(forgedColumns)("refuses a forged %s", async (name, value) => {
    await refusedEverywhere(await altered((entry) => row(entry, { [name]: value })));
  });

  it("refuses swapped rows, swapped bytes and a consistent rewrite of the bytes alone", async () => {
    await refusedEverywhere(await altered((_entry, other) => other));
    await refusedEverywhere(await altered((entry, other) => row(entry, { pinnedRawBytes: (other.row as Loose).pinnedRawBytes })));
    const bytes = bytesOf(template({ node_types: { Component: {}, Token: {} } }));
    await refusedEverywhere(await altered((entry) => row(entry, { pinnedRawBytes: bytes, rawSha256: `sha256:${sha(bytes)}` })));
  });

  it("refuses a kept mandate without the right, or expired when the row was written", async () => {
    const patched = (patch: Loose) => altered((entry) => row(entry, { writerMandate: { ...((entry.row as Loose).writerMandate as Loose), ...patch } }));
    await refusedEverywhere(await patched({ rights: ["engram:register-template:*"] }));
    await refusedEverywhere(await patched({ expiresAt: NOW }));
  });

  it("refuses a rewritten history and binds an earlier row to the digest the next event holds", async () => {
    await refusedEverywhere(await altered((entry) => ({ ...entry, events: [] })));
    const source = bench();
    await registered(source, template());
    await moved(source, move(template(), "suspended", { reason: "hold" }));
    const [entry] = (await source.storage.listEntries()) as unknown as [Loose];
    const forge = (forged: Loose): Bench => bench({ storage: { getEntry: () => forged as never, listEntries: () => [forged as never], putEntry: () => true } });
    const events = entry.events as Loose[];
    await refusedEverywhere(forge({ ...row(entry, { lifecycle: "published" }), events: events.slice(0, 1).concat({ ...events[1], to: "published" }) }));
    await refusedEverywhere(forge({ ...entry, events: [{ ...events[0], authorityRef: "other" }, events[1]] }));
    await refusedEverywhere(forge(row(entry, { provenance: { ...((entry.row as Loose).provenance as Loose), sourceRevision: "c".repeat(40) } })));
    expect(sites(await forge(entry).store.resolveTemplateVersion(keyOf(template())))).toEqual(["ok"]);
  });

  it("detects a deleted parent row, a repeated key, and a rollback against an external entry digest", async () => {
    const source = bench();
    await registered(source, template());
    const before = (await source.storage.getEntry(keyOf(template()) as never))!;
    await registered(source, thief);
    const entries = await source.storage.listEntries();
    const over = (list: readonly unknown[]): Bench => bench({ storage: { getEntry: () => before, listEntries: () => list as never, putEntry: () => true } });
    expect((await over([entries[1]]).store.listTemplates()).status).toBe(INTEGRITY);
    const composer = composing(template(), { id: "composer" });
    await registered(source, composer);
    const last = await source.storage.getEntry(keyOf(composer) as never);
    expect((await over([last]).store.listTemplates()).status).toBe(INTEGRITY);
    expect((await over([entries[0], last]).store.listTemplates()).status).toBe("ok");
    expect((await over([entries[0], entries[0]]).store.listTemplates()).status).toBe(INTEGRITY);
    await moved(source, move(template(), "revoked", { reason: "key compromise" }));
    const { entryDigest } = await recordOf(source, template());
    expect(sites(await source.store.resolveTemplateVersion({ ...keyOf(template()), entryDigest }))).toEqual(["ok"]);
    expect(sites(await over(entries).store.resolveTemplateVersion({ ...keyOf(template()), entryDigest }))).toEqual(["MM_DIGEST_MISMATCH@lookup.entryDigest"]);
  });

  it("refuses a proxy from the storage, and an accessor without running it", async () => {
    let ran = 0;
    const trap = (): never => { ran += 1; throw new Error("ran"); };
    await refusedEverywhere(await altered((entry) => new Proxy(entry, {})));
    await refusedEverywhere(await altered((entry) => Object.defineProperty({ ...entry }, "row", { enumerable: true, get: trap })));
    expect(ran).toBe(0);
  });
});

describe("TP-6 lifecycle", () => {
  const STATES: readonly TemplateLifecycleState[] = ["draft", "published", "deprecated", "superseded", "retired", "suspended", "revoked"];
  const EDGES = new Set(["draft>published", "published>deprecated", "published>superseded", "deprecated>superseded", "deprecated>retired", "superseded>retired", "published>suspended", "suspended>published", "draft>revoked", "published>revoked", "suspended>revoked", "deprecated>revoked", "superseded>revoked"]);
  const successor = template({ version: "1.0.1", parent_pin: pinOf(template()) });
  const members = (to: TemplateLifecycleState): Loose =>
    to === "superseded" ? { supersededBy: pinOf(successor), migrationRef: "docs/migrate.md" } : ["deprecated", "suspended", "revoked"].includes(to) ? { reason: `to ${to}` } : {};
  const ROUTES: Readonly<Record<TemplateLifecycleState, readonly TemplateLifecycleState[]>> = {
    draft: [], published: ["published"], deprecated: ["published", "deprecated"], superseded: ["published", "superseded"],
    retired: ["published", "deprecated", "retired"], suspended: ["published", "suspended"], revoked: ["revoked"],
  };
  async function at(state: TemplateLifecycleState): Promise<Bench> {
    const target = bench();
    await registered(target, template(), DRAFT);
    await registered(target, successor);
    for (const to of ROUTES[state]) await moved(target, move(template(), to, members(to)));
    return target;
  }

  it.each(STATES)("allows exactly the edges of the specification out of %s", async (from) => {
    for (const to of STATES) {
      const result = await (await at(from)).store.transitionLifecycle(move(template(), to, members(to)));
      const refusal = from === "retired" || from === "revoked" ? "MM_TP_VERSION_RETIRED@version" : `${STATE}@request.to`;
      expect(sites(result), `${from}>${to}`).toEqual([EDGES.has(`${from}>${to}`) ? "ok" : refusal]);
    }
  });

  it("keeps an audited history, the lifecycle columns, and the pinned digests", async () => {
    const target = bench();
    await registered(target, template(), DRAFT);
    await registered(target, successor);
    const first = await recordOf(target, template());
    target.clock.at = LATER;
    for (const to of ["published", "deprecated", "superseded", "retired"] as const) await moved(target, move(template(), to, members(to)));
    const last = await recordOf(target, template());
    expect(last.row).toEqual({ ...first.row, lifecycle: "retired", deprecatedReason: "to deprecated", deprecatedAtIso: LATER, supersededBy: pinOf(successor), migrationRef: "docs/migrate.md" });
    expect(last.events.map(({ from, to }) => [from, to])).toEqual([[null, "draft"], ["draft", "published"], ["published", "deprecated"], ["deprecated", "superseded"], ["superseded", "retired"]]);
    expect(last.events[1]).toMatchObject({ previousEntryDigest: first.entryDigest, atIso: LATER, initiator: "publisher", originTxId: "tx:published" });
    expect(last.entryDigest).not.toBe(first.entryDigest);
  });

  it("requires the members of the target state and no other", async () => {
    const target = await at("published");
    const run = async (to: TemplateLifecycleState, patch: Loose): Promise<string[]> => sites(await target.store.transitionLifecycle(move(template(), to, patch)));
    expect(await run("deprecated", {})).toEqual([`${STATE}@request.reason`]);
    expect(await run("revoked", { reason: "  " })).toEqual([`${STATE}@request.reason`]);
    expect(await run("deprecated", { reason: "x", migrationRef: "y" })).toEqual([`${STATE}@request.migrationRef`]);
    expect(await run("superseded", { supersededBy: pinOf(successor) })).toEqual([`${STATE}@request.migrationRef`]);
    expect(await run("superseded", { migrationRef: "m" })).toEqual([`${STATE}@request.supersededBy`]);
    expect(await run("revoked", { reason: "ask someone@example.com" })).toEqual(["MM_PRIVACY_DENYLIST_VIOLATION@request.reason"]);
    expect(await run("retired", { force: true })).toEqual([`${SYNTAX}@request.force`]);
  });

  it("supersedes only by a published higher version of the same stream", async () => {
    const run = async (target: Bench, supersededBy: Loose): Promise<string[]> => sites(await target.store.transitionLifecycle(move(template(), "superseded", { supersededBy, migrationRef: "m" })));
    const target = await at("published");
    expect(await run(target, { ...pinOf(successor), version: "9.0.0" })).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@request.supersededBy"]);
    expect(await run(target, { ...pinOf(successor), contentDigest: "0".repeat(64) })).toEqual(["MM_COMPOSE_DIGEST_MISMATCH@request.supersededBy"]);
    expect(await run(target, pinOf(template()))).toEqual(["MM_VERSION_REGRESSION@request.supersededBy"]);
    await moved(target, move(successor, "revoked", { reason: "bad" }));
    expect(await run(target, pinOf(successor))).toEqual(["MM_TP_PIN_TARGET_REVOKED@request.supersededBy"]);
  });

  it("authorizes a publisher by the lineage mandate alone", async () => {
    const target = await at("published");
    const run = async (patch: Loose): Promise<string[]> => sites(await target.store.transitionLifecycle({ ...move(template(), "deprecated", { reason: "old" }), ...patch }));
    expect(await run({ wireEnvelope: mandate(LINEAGE, "2024-02-01T00:00:00.000Z") })).toEqual([expect.stringContaining("MM_AUTH_MANDATE_MISSING_OR_INVALID")]);
    expect(await run({ wireEnvelope: mandate(LINEAGE, TOMORROW, "engram:register-template:*") })).toEqual(["MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.writerMandate.rights"]);
    expect(await run({ callerProvider: "partner.partner" })).toEqual(["MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.callerProvider"]);
    expect(await run({ governanceRef: "gov:incident-1" })).toEqual([`${SYNTAX}@request`]);
    expect(await run({ wireEnvelope: undefined, callerProvider: undefined })).toEqual([`${SYNTAX}@request`]);
    expect((await recordOf(target, template())).row.lifecycle).toBe("published");
  });

  it("lets governance suspend, clear and revoke only, and keeps its hold from the publisher", async () => {
    const DENIED = ["MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION@request.governanceRef"];
    const target = await at("published");
    expect(sites(await target.store.transitionLifecycle(govern(template(), "deprecated", { reason: "x" })))).toEqual(DENIED);
    expect(sites(await target.store.transitionLifecycle(govern(template(), "suspended", { reason: "x", governanceRef: "gov:forged" })))).toEqual(DENIED);
    await moved(target, govern(template(), "suspended", { reason: "licence contamination" }));
    expect((await recordOf(target, template())).events.at(-1)).toMatchObject({ initiator: "governance", authorityRef: "gov:incident-1", reason: "licence contamination" });
    expect(sites(await target.store.transitionLifecycle(move(template(), "published")))).toEqual(["MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION@request.to"]);
    await moved(target, govern(template(), "published"));
    await moved(target, govern(template(), "revoked", { reason: "key compromise" }));
    const alone = bench({ governance: undefined });
    await registered(alone, template());
    expect(sites(await alone.store.transitionLifecycle(govern(template(), "suspended", { reason: "x" })))).toEqual(DENIED);
  });

  it("does not let governance publish a draft or a publisher under a revoked charter act", async () => {
    const target = await at("draft");
    expect(sites(await target.store.transitionLifecycle(govern(template(), "published")))).toEqual(["MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION@request.governanceRef"]);
    const charterStore = createStaticPublisherCharterStore([charter(LINEAGE, { status: "revoked", revocationReason: "x" })]);
    const revoked = bench({ storage: target.storage, charterStore });
    expect(sites(await revoked.store.transitionLifecycle(move(template(), "published")))).toEqual(["MM_TP_PUBLISHER_REVOKED@auth.charter"]);
    expect(sites(await revoked.store.resolveTemplateVersion(keyOf(template())))).toEqual(["ok"]);
    await moved(revoked, govern(template(), "revoked", { reason: "charter revoked" }));
  });

  it("refuses a clock behind the history, and answers a private version as missing to an unauthorized caller", async () => {
    const target = await at("published");
    target.clock.at = "2024-03-01T11:00:00.000Z";
    expect(sites(await target.store.transitionLifecycle(move(template(), "suspended", { reason: "x" })))).toEqual([`${SYNTAX}@clock`]);
    const MISSING = ["MM_COMPOSE_TARGET_NOT_REGISTERED@request"];
    const hidden = bench();
    await registered(hidden, template(), PUBLISH, { visibility: "private:tenant-a" });
    const stranger = { callerProvider: "partner.partner" };
    expect(sites(await hidden.store.transitionLifecycle(move(template(), "retired", stranger)))).toEqual(MISSING);
    expect(sites(await hidden.store.transitionLifecycle(move(successor, "retired", stranger)))).toEqual(MISSING);
  });

  it("states what each lifecycle allows new instances (§5.2)", () => {
    expect(Object.fromEntries(STATES.map((state) => [state, THIRD_PARTY_LIFECYCLE_USAGE[state].newInstances]))).toEqual({
      draft: "no", published: "yes", deprecated: "warning", superseded: "warning", retired: "no", suspended: "no", revoked: "no",
    });
    const verdict = (lifecycle: TemplateLifecycleState): string | undefined => {
      const found = checkNewInstance({ lineage: LINEAGE, templateId: "ui", lifecycle });
      return found === null ? undefined : `${found.severity}:${found.code}`;
    };
    expect(STATES.map(verdict)).toEqual([
      "error:MM_COMPOSE_TARGET_NOT_REGISTERED", undefined, "warning:MM_TP_PIN_TARGET_DEPRECATED", "warning:MM_TP_PIN_TARGET_DEPRECATED",
      "error:MM_TP_VERSION_RETIRED", "error:MM_TP_VERSION_RETIRED", "error:MM_TP_VERSION_RETIRED",
    ]);
  });
});

describe("TP-6 revoked pins", () => {
  const REVOKED = ["MM_TP_PIN_TARGET_REVOKED@composed_lineage_pins[0]"];
  it("refuses new pins on a revoked target while the rows that pinned it stay readable", async () => {
    const target = bench();
    const draft = composing(base(), { id: "draft-ui" });
    await registered(target, base());
    await registered(target, composing(base()));
    await registered(target, draft, DRAFT);
    await moved(target, move(base(), "revoked", { reason: "poisoned" }));
    expect(sites(await target.store.registerTemplateVersion(request(composing(base(), { id: "late-ui" })), PUBLISH))).toEqual(REVOKED);
    expect(sites(await target.store.transitionLifecycle(move(draft, "published")))).toEqual(REVOKED);
    expect((await recordOf(target, composing(base()))).row.lifecycle).toBe("published");
    expect((await recordOf(target, base())).row).toMatchObject({ lifecycle: "revoked", revocationReason: "poisoned" });
  });

  it("warns on a deprecated target and refuses a draft or unknown one", async () => {
    const target = bench();
    await registered(target, base(), DRAFT);
    const run = () => target.store.registerTemplateVersion(request(composing(base())), PUBLISH);
    expect(sites(await run())).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@composed_lineage_pins[0]"]);
    await moved(target, move(base(), "published"));
    await moved(target, move(base(), "deprecated", { reason: "old" }));
    const accepted = await run();
    expect(accepted.ok && accepted.warnings.map((item) => item.code)).toEqual(["MM_TP_PIN_TARGET_DEPRECATED"]);
  });

  it("refuses to register again a retired, suspended or revoked version", async () => {
    const target = bench();
    await registered(target, template());
    await moved(target, move(template(), "suspended", { reason: "hold" }));
    expect(sites(await target.store.registerTemplateVersion(request(), PUBLISH))).toEqual(["MM_TP_VERSION_RETIRED@version"]);
  });
});

describe("TP-6 reads and boundary", () => {
  it("lists in lineage, template and SemVer order, and resolves exact versions only", async () => {
    const target = bench();
    const chain = ["1.0.0", "1.2.0", "1.10.0"].reduce<Loose[]>((all, version) => [...all, template({ version, ...(all.length === 0 ? {} : { parent_pin: pinOf(all.at(-1)!) }) })], []);
    for (const doc of [...chain, base()]) await registered(target, doc);
    const all = await target.store.listTemplates();
    expect(all.ok && all.records.map(({ row }) => `${row.templateId}@${row.templateVersion}`)).toEqual(["base@1.0.0", "ui@1.0.0", "ui@1.2.0", "ui@1.10.0"]);
    const one = await target.store.listTemplates({ lineage: PARTNER });
    expect(one.ok && one.records.length).toBe(1);
    const lookup = keyOf(template());
    expect((await target.store.resolveTemplateVersion({ ...lookup, templateVersion: "7.0.0" })).status).toBe("not-found");
    expect(sites(await target.store.resolveTemplateVersion({ ...lookup, templateVersion: "latest" }))).toEqual(["MM_VERSION_NOT_EXACT_SEMVER@lookup.templateVersion"]);
    expect(sites(await target.store.resolveTemplateVersion({ ...lookup, templateDigestSha256: `sha256:${"0".repeat(64)}` }))).toEqual(["MM_DIGEST_MISMATCH@lookup.templateDigestSha256"]);
  });

  it("never throws or rejects on hostile input, and propagates the G0 refusal", async () => {
    const { store } = bench();
    for (const raw of [null, undefined, 1, "x", [], {}, new Proxy({}, {})]) {
      for (const answer of [await store.registerTemplateVersion(raw, PUBLISH), await store.registerTemplateVersion(request(), raw), await store.transitionLifecycle(raw), await store.resolveTemplateVersion(raw)]) expect(answer.ok).toBe(false);
    }
    expect(sites(await store.registerTemplateVersion(request(), { ...PUBLISH, lifecycle: "deprecated" }))).toEqual([`${SYNTAX}@settings.lifecycle`]);
    expect(await store.registerTemplateVersion(request(template(), { receipts: [] }), PUBLISH)).toMatchObject({ ok: false, g0: { code: "missing-receipt" } });
    expect((await createThirdPartyLineageStore(undefined as never).registerTemplateVersion(request(), PUBLISH)).ok).toBe(false);
  });
});

describe("TP-6 built-in lineages stay untouched", () => {
  it("pins archi@1 read-only and leaves the v1 registry rows byte-identical", async () => {
    const storage = createInMemoryLineageRegistryStorage();
    const builtins = createLineageRegistryStore({ storage, clock: { now: () => NOW } });
    await builtins.ensureBootstrapped();
    const before = structuredClone(await storage.listRows());
    const target = bench({ builtins });
    const archi = { importAlias: "archi_v1", lineage: "archi", templateId: "archi", templateVersion: "1.0.0", templateDigestSha256: ARCHI_V1_BOOTSTRAP_RECORD.templateDigestSha256 };
    const doc = template({ composed_lineage_pins: [archi] });
    await registered(target, doc);
    await moved(target, move(doc, "revoked", { reason: "x" }));
    expect(await storage.listRows()).toEqual(before);
    expect(before).toHaveLength(1);
    expect(sites(await bench().store.registerTemplateVersion(request(doc), PUBLISH))).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@composed_lineage_pins[0]"]);
  });

  it("holds no built-in lineage, and the v1 registry still refuses ext.*", async () => {
    for (const lineage of ["archi", "h2a", "track", "engram"]) {
      const target = bench();
      expect(sites(await target.store.registerTemplateVersion(request(template(), { lineage }), PUBLISH))).toEqual(["MM_TP_LINEAGE_COLLISION_BUILTIN@lineage"]);
      expect(sites(await target.store.transitionLifecycle({ ...move(template(), "revoked", { reason: "x" }), lineage }))).toEqual(["MM_TP_LINEAGE_COLLISION_BUILTIN@request.lineage"]);
      expect(await target.storage.listEntries()).toEqual([]);
    }
    const v1 = createLineageRegistryStore({ clock: { now: () => NOW } });
    const refused = await v1.registerTemplateVersion({ template: template(), callerProvider: "partner.sentropic-ds", provenance: { sourceRepo: "r", sourcePath: "p", sourceRevision: "s" }, originTxId: "tx" });
    expect(refused.status).toBe("refused-metamodel-invalid");
  });

  it("keeps the closed sets, the archi@1 key and the registered codes", () => {
    expect([...VALID_LINEAGES]).toEqual(["archi", "h2a", "track", "engram"]);
    expect(ARCHI_V1_BOOTSTRAP_KEY).toEqual({ lineage: "archi", templateId: "archi", templateVersion: "1.0.0" });
    expect([METAMODEL_DIAGNOSTIC_CODES.length, THIRD_PARTY_DIAGNOSTIC_CODES.length]).toEqual([40, 23]);
  });

  const files = ["derivation", "storage", "progression", "store-input", "row", "store", "lifecycle", "admit", "admit-input"];
  it.each(files)("keeps %s.ts within 150 counted lines, on registered codes, off the wall clock and loading nothing", (name) => {
    const text = readFileSync(fileURLToPath(new URL(`../../src/lineage-registry/third-party/${name}.ts`, import.meta.url)), "utf8");
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("//"));
    expect(code.length).toBeLessThanOrEqual(150);
    expect(code.join("\n")).not.toMatch(/Date\.now|new Date|fetch\(|process\.env|import\(|require\(|eval\(|new Function/);
    const known = new Set<string>([...METAMODEL_DIAGNOSTIC_CODES, ...THIRD_PARTY_DIAGNOSTIC_CODES]);
    for (const quoted of text.match(/"MM_[A-Z0-9_]+"/g) ?? []) expect(known.has(quoted.slice(1, -1)), quoted).toBe(true);
  });
});
