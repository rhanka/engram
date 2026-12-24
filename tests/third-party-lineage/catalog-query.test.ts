import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { H2AWireMandateEnvelope, LineageRegistryRecord, LineageRegistryStore } from "../../src/lineage-registry/ports.js";
import { ARCHI_V1_BOOTSTRAP_RECORD, createLineageRegistryStore } from "../../src/lineage-registry/store.js";
import { thirdPartyRegistrationRight } from "../../src/lineage-registry/third-party/auth.js";
import { createStaticPublisherCharterStore } from "../../src/lineage-registry/third-party/charter.js";
import { THIRD_PARTY_CHARTER_SCHEMA, type ThirdPartyLineageId, type ThirdPartyPublisherCharter } from "../../src/lineage-registry/third-party/contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_CODES } from "../../src/lineage-registry/third-party/diagnostics.js";
import { createCrossLineageCatalog, type CrossLineageCatalogPorts, type CrossLineageCatalogQueryPort } from "../../src/lineage-registry/third-party/query.js";
import type { ThirdPartyLineageRecord } from "../../src/lineage-registry/third-party/row.js";
import { createThirdPartyLineageStore, type ThirdPartyLineageStore } from "../../src/lineage-registry/third-party/store.js";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { pinsDigestOf, semanticProfileDigest } from "../../src/ontology-guardian/digests.js";

type Loose = Record<string, unknown>;
const UI = "ext.sentropic-ds.ui" as ThirdPartyLineageId;
const BASE = "ext.partner.base" as ThirdPartyLineageId;
const HIDDEN = "ext.partner.hidden" as ThirdPartyLineageId;
const REPO = "github.com/sentropic/design-system";
const NOW = "2024-03-01T12:00:00.000Z";
const TENANT = { viewerTenant: "tenant-a" };
const OTHER = { viewerTenant: "tenant-b" };
const PRIVATE = { visibility: "private:tenant-a" };
const SYNTAX = "MM_SYNTAX_NON_PLAIN_OBJECT";
const CURSOR = "MM_TP_CATALOG_CURSOR_INVALID@filter.cursor";
const LIMIT = "MM_TP_CATALOG_LIMIT_EXCEEDED@filter.limit";
const hex = (digest: string): string => digest.slice("sha256:".length);
const publisherOf = (lineage: unknown): string => String(lineage).split(".")[1]!;

/** Keys generated for this suite. No key of any real system is read. */
const KEYS = generateKeyPairSync("ed25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
function mandate(lineage: ThirdPartyLineageId): H2AWireMandateEnvelope {
  const instance = `${publisherOf(lineage)}-ci`;
  const unsigned: Loose = {
    protocol: "sentropic.h2a", version: "0.1", id: "env:mandate:tp7", type: "event", artifactKind: "MANDATE", createdAt: NOW,
    actor: { instance, role: "PRINCIPAL", scope: "scope:workspace" },
    body: { kind: "MANDATE", id: "mandate:tp7", instance, role: "AGENTS", scope: "scope:workspace", rights: [thirdPartyRegistrationRight(lineage)], expiresAt: "2024-03-02T12:00:00.000Z" },
  };
  const value = sign(null, Buffer.from(canonicalBytes(unsigned), "utf8"), KEYS.privateKey).toString("base64");
  return { ...unsigned, signatures: [{ by: "key:partner", alg: "ed25519", value }] } as unknown as H2AWireMandateEnvelope;
}
const charter = (allowedLineages: readonly ThirdPartyLineageId[], patch: Partial<ThirdPartyPublisherCharter> = {}): ThirdPartyPublisherCharter => {
  const publisherId = publisherOf(allowedLineages[0]);
  return {
    schema: THIRD_PARTY_CHARTER_SCHEMA, publisherId, callerProvider: `partner.${publisherId}`, actorInstance: `${publisherId}-ci`, allowedLineages, allowedSourceRepos: [REPO],
    trustedKeyIds: ["key:partner"], licenceAllowlist: ["MIT"], defaultVisibility: "public", maxTemplateBytes: 2 ** 20, status: "active",
    charteredAtIso: "2024-01-01T00:00:00.000Z", governanceRef: "gov:tp7", ...patch,
  };
};

const template = (lineage: string, id: string, version = "1.0.0", patch: Loose = {}): Loose => ({
  metamodel_version: "engram.metamodel/v1", lineage, id, version, node_types: { Thing: { definition: "thing" } }, ...patch,
});
const pinOf = (doc: Loose) => ({ id: String(doc.id), version: String(doc.version), contentDigest: hex(semanticProfileDigest(doc)) });
const pinTo = (target: Loose, importAlias = "base"): Loose => ({ importAlias, lineage: target.lineage, templateId: target.id, templateVersion: target.version, templateDigestSha256: semanticProfileDigest(target) });
const composing = (...targets: Loose[]): Loose => ({ composed_lineage_pins: targets.map((target, index) => pinTo(target, `dep${index}`)) });
const keyOf = (doc: Loose) => ({ lineage: doc.lineage, templateId: doc.id, templateVersion: doc.version }) as never;
const refOf = (key: { readonly lineage: string; readonly templateId: string; readonly templateVersion: string }): string => `${key.lineage}:${key.templateId}@${key.templateVersion}`;

function request(doc: Loose, patch: Loose = {}): Loose {
  const self = pinOf(doc);
  const composed = ((doc.composed_lineage_pins ?? []) as Loose[]).map((pin) => ({ id: String(pin.templateId), version: String(pin.templateVersion), contentDigest: hex(String(pin.templateDigestSha256)) }));
  const resultEvidence = { evidenceState: "resolved", digest: "e".repeat(64) };
  return {
    lineage: doc.lineage, callerProvider: `partner.${publisherOf(doc.lineage)}`, wireEnvelope: mandate(doc.lineage as ThirdPartyLineageId), visibility: "public",
    templateBytes: new Uint8Array(Buffer.from(JSON.stringify(doc), "utf8")), corpusDigest: "c".repeat(64), resultEvidence,
    provenance: {
      sourceRepo: REPO, sourcePath: "profiles/ui/v1/profile.yaml", sourceRevision: "f".repeat(40), validatorPin: { packageName: "@sentropic/engram", version: "0.35.0", commitSha: "b".repeat(40) },
      licenceClosure: { licences: ["MIT"], closureDigest: "a".repeat(64) }, coverage: { declaredLimits: "bindings-only", coverageDigest: "d".repeat(64) },
    },
    receipts: [{
      receiptKind: "family-corpus", family: "EXT", validatorRole: "retained-check", corpusDigest: "c".repeat(64), fixtureDigest: "c".repeat(64), libraryId: "@sentropic/engram", libraryVersion: "0.35.0",
      verdict: "pass", issuedAt: NOW, evaluatedStack: { stack: [self], pinsDigest: pinsDigestOf({ layers: [self, ...composed] }), resultEvidence }, severityPolicyDigest: null, ruleVerdicts: [],
    }], ...patch,
  };
}

interface Bench { readonly store: ThirdPartyLineageStore; readonly catalog: CrossLineageCatalogQueryPort; readonly ports: CrossLineageCatalogPorts }
/** Real stores on both sides; `extra` adds built-in records no gate registers yet, such as an engram-authored bridge. */
function bench(extra: readonly LineageRegistryRecord[] = [], charters = [charter([UI]), charter([BASE, HIDDEN])]): Bench {
  const clock = { now: () => NOW };
  const v1 = createLineageRegistryStore({ clock });
  const builtins: Pick<LineageRegistryStore, "listTemplates"> = { listTemplates: async (filter) => {
    const listed = await v1.listTemplates(filter);
    return listed.ok ? { ...listed, records: [...extra, ...listed.records] } : listed;
  } };
  const charterStore = createStaticPublisherCharterStore(charters);
  const store = createThirdPartyLineageStore({ charterStore, clock, builtins: v1, trustRoot: { resolvePublicKey: () => ({ publicKeyPem: KEYS.publicKey }) }, governance: { authorizes: () => true } });
  const ports = { thirdParty: store, builtins, charterStore };
  return { store, ports, catalog: createCrossLineageCatalog(ports) };
}
const bridge = (id: string, targets: readonly Loose[], role: string | undefined = "bridge"): LineageRegistryRecord => ({
  ...ARCHI_V1_BOOTSTRAP_RECORD, lineage: "engram", templateId: id, composedLineagePins: targets.map((target, index) => pinTo(target, `dep${index}`)), document: { profile_role: role },
}) as unknown as LineageRegistryRecord;
const ARCHI = { lineage: "archi", id: "archi", version: "1.0.0" };
const archiPin = { importAlias: "archi", lineage: "archi", templateId: "archi", templateVersion: "1.0.0", templateDigestSha256: ARCHI_V1_BOOTSTRAP_RECORD.templateDigestSha256 };

/** The same registries once the rows of HIDDEN are private to tenant-a, or gone: importers admission would refuse today, that a storage may still hold. */
function narrowed(target: Bench, hidden: "private" | "gone"): Bench {
  const thirdParty: CrossLineageCatalogPorts["thirdParty"] = { listTemplates: async (filter) => {
    const listed = await target.store.listTemplates(filter);
    if (!listed.ok) return listed;
    const records = listed.records.filter(({ row }) => hidden === "private" || row.lineage !== HIDDEN);
    return { ...listed, records: records.map((record) => (record.row.lineage === HIDDEN ? { ...record, row: { ...record.row, visibility: "private:tenant-a" as const } } : record)) };
  } };
  const ports = { ...target.ports, thirdParty };
  return { store: target.store, ports, catalog: createCrossLineageCatalog(ports) };
}

async function registered(target: Bench, doc: Loose, patch: Loose = {}): Promise<Loose> {
  const result = await target.store.registerTemplateVersion(request(doc, patch), { lifecycle: "published", originTxId: "tx:1" });
  expect(result.ok, JSON.stringify(result)).toBe(true);
  return doc;
}
async function governed(target: Bench, doc: Loose, to: string): Promise<void> {
  const result = await target.store.transitionLifecycle({ ...(keyOf(doc) as Loose), to, originTxId: "tx:2", governanceRef: "gov:1", reason: "incident" });
  expect(result.ok, JSON.stringify(result)).toBe(true);
}
/** A transition the publisher asks for: governance may not publish or supersede. */
async function moved(target: Bench, doc: Loose, patch: Loose): Promise<void> {
  const { lineage, callerProvider, wireEnvelope } = request(doc);
  const result = await target.store.transitionLifecycle({ ...(keyOf(doc) as Loose), lineage, callerProvider, wireEnvelope, originTxId: "tx:2", ...patch });
  expect(result.ok, JSON.stringify(result)).toBe(true);
}
const sites = (result: { readonly ok: boolean }): string[] =>
  result.ok ? ["ok"] : (result as unknown as { diagnostics: { code: string; path: string }[] }).diagnostics.map((item) => `${item.code}@${item.path}`);
function refs(result: { readonly ok: boolean }): string[] {
  expect(sites(result)).toEqual(["ok"]);
  return (result as unknown as { items: Parameters<typeof refOf>[0][] }).items.map(refOf);
}
async function versions(target: Bench): Promise<Loose[]> {
  const first = template(BASE, "base");
  const second = template(BASE, "base", "1.9.0", { parent_pin: pinOf(first), node_types: { Thing: { definition: "thing" }, Two: {} } });
  const third = template(BASE, "base", "1.10.0", { parent_pin: pinOf(second), node_types: { Thing: { definition: "thing" }, Two: {}, Three: {} } });
  for (const doc of [first, second, third]) await registered(target, doc);
  return [first, second, third];
}
/** A listing of `count` distinct templates, made from one real record. */
async function crowded(count: number): Promise<CrossLineageCatalogQueryPort> {
  const target = bench();
  await registered(target, template(BASE, "base"));
  const found = await target.store.resolveTemplateVersion(keyOf(template(BASE, "base")));
  if (!found.ok) throw new Error("fixture");
  const records = Array.from({ length: count }, (_, index): ThirdPartyLineageRecord => ({ ...found.record, row: { ...found.record.row, templateId: `t${String(index).padStart(4, "0")}` } }));
  return createCrossLineageCatalog({ ...target.ports, thirdParty: { listTemplates: async () => ({ ok: true, status: "ok", records: [...records].reverse() }) } });
}

describe("TP-7 listTemplates", () => {
  it("orders by lineage, template and SemVer precedence, whatever the storage order", async () => {
    const target = bench();
    await registered(target, template(UI, "ui"));
    await versions(target);
    await registered(target, template(BASE, "Alpha"));
    const expected = ["archi:archi@1.0.0", `${BASE}:Alpha@1.0.0`, `${BASE}:base@1.0.0`, `${BASE}:base@1.9.0`, `${BASE}:base@1.10.0`, `${UI}:ui@1.0.0`];
    expect(refs(await target.catalog.listTemplates())).toEqual(expected);
    const reversed = createCrossLineageCatalog({ ...target.ports, thirdParty: { listTemplates: async (filter) => {
      const listed = await target.store.listTemplates(filter);
      return listed.ok ? { ...listed, records: [...listed.records].reverse() } : listed;
    } } });
    expect(await reversed.listTemplates()).toEqual(await target.catalog.listTemplates());
  });

  it("summarizes metadata and pins, never bytes, bundles or mandates", async () => {
    const target = bench();
    const base = await registered(target, template(BASE, "base"));
    const doc = await registered(target, template(UI, "ui", "1.0.0", composing(base)));
    const result = await target.catalog.listTemplates({ lineage: UI });
    expect(result).toEqual({ ok: true, status: "ok", nextCursor: null, items: [{
      lineage: UI, templateId: "ui", templateVersion: "1.0.0", kind: "third-party", owner: "sentropic-ds", publisherId: "sentropic-ds", family: "EXT", profileRole: "domain", visibility: "public",
      lifecycle: "published", metamodelVersion: "engram.metamodel/v1", templateDigestSha256: semanticProfileDigest(doc), parentPin: null, supersededBy: null, composedLineagePins: [pinTo(base, "dep0")],
    }] });
    expect(Object.isFrozen(result) && result.ok && Object.isFrozen(result.items) && result.items.every(Object.isFrozen)).toBe(true);
    expect(await target.catalog.listTemplates({ lineage: "archi" })).toMatchObject({ items: [{ kind: "builtin", owner: "engram", publisherId: null, family: "DIA", visibility: "public", lifecycle: "published" }] });
  });

  it("filters by template, publisher, role and lifecycle; retired and revoked only on request", async () => {
    const target = bench([bridge("ui-bridge", [ARCHI].map(() => ({ ...template(UI, "ui") })))]);
    await registered(target, template(UI, "ui"));
    const base = await registered(target, template(BASE, "base"));
    const gone = await registered(target, template(BASE, "gone"));
    await governed(target, base, "suspended");
    await governed(target, gone, "revoked");
    const list = async (filter: Loose): Promise<string[]> => refs(await target.catalog.listTemplates(filter as never)).map((ref) => ref.split(":")[1]!.split("@")[0]!);
    expect(await list({})).toEqual(["archi", "ui-bridge", "base", "ui"]);
    expect(await list({ templateId: "ui" })).toEqual(["ui"]);
    expect(await list({ publisherId: "partner" })).toEqual(["base"]);
    expect(await list({ publisherId: "partner", includeRevoked: true })).toEqual(["base", "gone"]);
    expect(await list({ includeRetired: true })).toEqual(["archi", "ui-bridge", "base", "ui"]);
    expect(await list({ profileRole: "bridge" })).toEqual(["ui-bridge"]);
    expect(await list({ lifecycles: ["suspended"] })).toEqual(["base"]);
    expect(await list({ lifecycles: ["suspended", "revoked"] })).toEqual(["base", "gone"]);
    expect(await list({ lifecycles: ["suspended"], includeRevoked: true })).toEqual(["base", "gone"]);
    expect(await list({ lifecycles: [] })).toEqual([]);
  });
});

describe("TP-7 pagination", () => {
  it("defaults to 50, accepts 1..200 and refuses any other limit", async () => {
    const catalog = await crowded(230);
    const count = async (limit?: unknown): Promise<number> => refs(await catalog.listTemplates({ lineage: BASE, ...(limit === undefined ? {} : { limit }) } as never)).length;
    expect([await count(), await count(1), await count(200)]).toEqual([50, 1, 200]);
    for (const limit of [0, -1, 201, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "50", null]) {
      const paged = { limit } as never;
      const refused = [await catalog.listTemplates(paged), await catalog.listLineages(paged), await catalog.listBridgesFor({ lineage: BASE, limit } as never)];
      for (const result of refused) {
        expect(result).toMatchObject({ ok: false, status: "refused-metamodel-invalid" });
        // A number JSON cannot hold is refused by the boundary, before the limit is looked at.
        expect(sites(result)[0]).toMatch(typeof limit === "number" && !Number.isFinite(limit) ? new RegExp(`^${SYNTAX}@`) : new RegExp(`^${LIMIT}$`));
      }
    }
  });

  it("walks every item once, in order, also when the page size changes or a row leaves the listing", async () => {
    const catalog = await crowded(230);
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await catalog.listTemplates({ lineage: BASE, limit: pages === 0 ? 100 : 65, ...(cursor === undefined ? {} : { cursor }) });
      seen.push(...refs(page));
      cursor = page.ok ? page.nextCursor ?? undefined : undefined;
      pages += 1;
    } while (cursor !== undefined);
    expect([pages, seen.length, new Set(seen).size]).toEqual([3, 230, 230]);
    expect(seen).toEqual([...seen].sort());

    const target = bench();
    const docs = [];
    for (const id of ["a", "b", "c"]) docs.push(await registered(target, template(BASE, id)));
    const first = await target.catalog.listTemplates({ lineage: BASE, limit: 2 });
    await governed(target, docs[1]!, "revoked");
    expect(refs(await target.catalog.listTemplates({ lineage: BASE, limit: 2, cursor: first.ok ? first.nextCursor! : "" }))).toEqual([`${BASE}:c@1.0.0`]);
  });

  it("binds a cursor to its method, filter and viewer", async () => {
    const catalog = await crowded(5);
    const first = await catalog.listTemplates({ lineage: BASE, lifecycles: ["published", "draft"], limit: 2 }, TENANT);
    const cursor = first.ok ? first.nextCursor! : "";
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(refs(await catalog.listTemplates({ cursor, lifecycles: ["draft", "published", "draft"], lineage: BASE }, TENANT))).toHaveLength(3);
    const replays = [
      await catalog.listTemplates({ lineage: BASE, cursor }, TENANT), await catalog.listTemplates({ lifecycles: ["published", "draft"], cursor }, TENANT),
      await catalog.listTemplates({ lineage: BASE, lifecycles: ["published", "draft"], cursor }, OTHER), await catalog.listTemplates({ lineage: BASE, lifecycles: ["published", "draft"], cursor }),
      await catalog.listLineages({ cursor }, TENANT), await catalog.listBridgesFor({ lineage: BASE, cursor }, TENANT),
    ];
    expect(replays.map(sites)).toEqual(replays.map(() => [CURSOR]));
  });

  it("refuses a malformed or altered cursor", async () => {
    const catalog = await crowded(5);
    const first = await catalog.listTemplates({ lineage: BASE, limit: 2 });
    const cursor = first.ok ? first.nextCursor! : "";
    const parts = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as unknown[];
    const forge = (value: unknown): string => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
    const forged = ["", "x", `${cursor}=`, ` ${cursor}`, cursor.slice(0, -3), forge(null), forge({}), forge([]), forge(parts.slice(0, 3)), forge([...parts, "x"]), forge([...parts.slice(0, 3), "latest"]), forge([...parts.slice(0, 3), 1]), forge([...parts.slice(0, 2), "\ud800", "1.0.0"]), forge([parts[0], 1, "a", "1.0.0"]), forge(["0".repeat(64), ...parts.slice(1)]), 7];
    for (const value of forged) expect(sites(await catalog.listTemplates({ lineage: BASE, cursor: value } as never)), String(value)).toEqual([CURSOR]);
    expect(refs(await catalog.listTemplates({ lineage: BASE, cursor }))).toHaveLength(3);
  });
});

describe("TP-7 listLineages", () => {
  it("lists built-in, delegated and third-party lineages with owner, family, charter and visible count", async () => {
    const target = bench([], [charter([UI]), charter([BASE, HIDDEN])]);
    await versions(target);
    await registered(target, template(UI, "ui"));
    await registered(target, template(UI, "secret"), PRIVATE);
    const ended = createCrossLineageCatalog({ ...target.ports, charterStore: createStaticPublisherCharterStore([charter([UI], { status: "suspended" })]) });
    expect(await ended.listLineages()).toEqual({ ok: true, status: "ok", nextCursor: null, items: [
      { lineage: "archi", kind: "builtin", owner: "engram", family: "DIA", templateCount: 1 },
      { lineage: "engram", kind: "builtin", owner: "engram", family: "ENG", templateCount: 0 },
      { lineage: BASE, kind: "third-party", owner: "partner", family: "EXT", templateCount: 1 },
      { lineage: UI, kind: "third-party", owner: "sentropic-ds", family: "EXT", charterStatus: "suspended", templateCount: 1 },
      { lineage: "h2a", kind: "delegated", owner: "sentropic.h2a", family: "H2A", templateCount: 0 },
      { lineage: "track", kind: "delegated", owner: "sentropic.track", family: "TRK", templateCount: 0 },
    ] });
    const names = async (filter: Loose, viewer = {}): Promise<string[]> => {
      const result = await target.catalog.listLineages(filter as never, viewer);
      return result.ok ? result.items.map((item) => `${item.lineage}#${item.templateCount}`) : sites(result);
    };
    expect(await names({ includeBuiltin: false }, TENANT)).toEqual([`${BASE}#1`, `${UI}#2`]);
    expect(await names({ includeThirdParty: false })).toEqual(["archi#1", "engram#0", "h2a#0", "track#0"]);
    expect(await names({ publisherId: "partner" })).toEqual([`${BASE}#1`]);
    expect(await names({ family: "TRK" })).toEqual(["track#0"]);
    const first = await target.catalog.listLineages({ limit: 4 });
    expect(await names({ limit: 4, cursor: first.ok ? first.nextCursor : null })).toEqual(["h2a#0", "track#0"]);
  });
});

describe("TP-7 listBridgesFor", () => {
  it("answers the bridges pinning a lineage, a template or a version, and no composing domain profile", async () => {
    const one = template(UI, "ui");
    const base = template(BASE, "base");
    const target = bench([bridge("b-bridge", [one, base]), bridge("a-bridge", [one]), bridge("no-bridge", [one], "domain")]);
    await registered(target, base);
    await registered(target, one);
    await registered(target, template(UI, "composer", "1.0.0", composing(base)));
    const [a, b] = ["engram:a-bridge@1.0.0", "engram:b-bridge@1.0.0"];
    const find = async (query: Loose): Promise<string[]> => refs(await target.catalog.listBridgesFor(query as never));
    expect(await find({ lineage: UI })).toEqual([a, b]);
    expect(await find({ lineage: BASE, templateId: "base" })).toEqual([b]);
    expect(await find({ lineage: UI, templateId: "ui", templateVersion: "1.0.0" })).toEqual([a, b]);
    expect(await find({ lineage: UI, templateId: "ui", templateVersion: "2.0.0" })).toEqual([]);
    expect(await find({ lineage: "archi" })).toEqual([]);
    const page = await target.catalog.listBridgesFor({ lineage: UI, limit: 1 });
    expect(refs(page)).toEqual([a]);
    expect(await find({ lineage: UI, limit: 1, cursor: page.ok ? page.nextCursor : null })).toEqual([b]);
  });
});

describe("TP-7 getDependencyGraph", () => {
  type Shape = { nodes: string[]; edges: string[]; truncated: boolean };
  const shape = async (target: Bench, doc: Loose, patch: Loose, viewer = {}): Promise<Shape> => {
    const result = await target.catalog.getDependencyGraph({ ...(keyOf(doc) as Loose), ...patch } as never, viewer);
    if (!result.ok) throw new Error(sites(result).join());
    const id = (key: Parameters<typeof refOf>[0] | null): string => key?.templateId ?? "?";
    return { nodes: result.nodes.map((node) => `${id(node.key)}#${node.depth}${node.template === null ? "?" : ""}`), edges: result.edges.map((edge) => `${id(edge.from)}>${id(edge.to)}`), truncated: result.truncated };
  };
  /** top -> mid -> low -> archi, and top -> low. */
  async function chain(): Promise<Record<"target", Bench> & Record<"top" | "mid" | "low", Loose>> {
    const target = bench();
    const low = await registered(target, template(HIDDEN, "low", "1.0.0", { composed_lineage_pins: [archiPin] }));
    const mid = await registered(target, template(BASE, "mid", "1.0.0", composing(low)));
    const top = await registered(target, template(UI, "top", "1.0.0", composing(mid, low)));
    return { target, top, mid, low };
  }

  it("walks imports, dependents or both, transitively, from importer to imported", async () => {
    const { target, top, mid, low } = await chain();
    expect(await shape(target, top, { direction: "imports" })).toEqual({ nodes: ["archi#2", "mid#1", "low#1", "top#0"], edges: ["mid>low", "low>archi", "top>mid", "top>low"], truncated: false });
    expect(await shape(target, low, { direction: "dependents" })).toEqual({ nodes: ["mid#1", "low#0", "top#1"], edges: ["mid>low", "top>mid", "top>low"], truncated: false });
    expect(await shape(target, mid, { direction: "both" })).toEqual({ nodes: ["archi#2", "mid#0", "low#1", "top#1"], edges: ["mid>low", "low>archi", "top>mid"], truncated: false });
    expect((await shape(target, { ...ARCHI }, { direction: "dependents" })).nodes).toEqual(["archi#0", "mid#2", "low#1", "top#2"]);
  });

  it("stops at maxDepth and at 1024 reached versions, and says so", async () => {
    const { target, top, low } = await chain();
    expect(await shape(target, top, { direction: "imports", maxDepth: 1 })).toEqual({ nodes: ["mid#1", "low#1", "top#0"], edges: ["top>mid", "top>low"], truncated: true });
    expect((await shape(target, top, { direction: "imports", maxDepth: 2 })).truncated).toBe(false);
    expect((await shape(target, low, { direction: "imports", maxDepth: 1 })).truncated).toBe(false);
    for (const maxDepth of [0, -1, 1.5, 1025, "2"]) expect(sites(await target.catalog.getDependencyGraph({ ...(keyOf(top) as Loose), direction: "both", maxDepth } as never))).toEqual([`${SYNTAX}@query.maxDepth`]);
    const many = bench(Array.from({ length: 1030 }, (_, index) => bridge(`b${index}`, [template(BASE, "base")])));
    const base = await registered(many, template(BASE, "base"));
    const result = await shape(many, base, { direction: "dependents" });
    expect([result.nodes.length, result.edges.length, result.truncated]).toEqual([1025, 1024, true]);
  });

  it("terminates on a cycle a storage would present", async () => {
    const [a, b] = [bridge("a", []), bridge("b", [])];
    const link = (record: LineageRegistryRecord): Loose => ({ importAlias: "x", lineage: "engram", templateId: record.templateId, templateVersion: record.templateVersion, templateDigestSha256: record.templateDigestSha256 });
    const target = bench([{ ...a, composedLineagePins: [link(b)] } as never, { ...b, composedLineagePins: [link(a)] } as never]);
    expect(await shape(target, { lineage: "engram", id: "a", version: "1.0.0" }, { direction: "both" })).toEqual({ nodes: ["a#0", "b#1"], edges: ["a>b", "b>a"], truncated: false });
  });

  it("neither names, describes nor crosses a version the viewer may not see", async () => {
    const { target: open, top, low } = await chain();
    const target = narrowed(open, "private");
    for (const viewer of [{}, OTHER]) {
      // Every pin the viewer may not follow leads to the one unnamed node, so that not even a shared target shows.
      expect(await shape(target, top, { direction: "imports" }, viewer)).toEqual({ nodes: ["mid#1", "top#0", "?#1?"], edges: ["mid>?", "top>mid", "top>?"], truncated: false });
      const graph = await target.catalog.getDependencyGraph({ ...(keyOf(top) as Loose), direction: "imports" } as never, viewer);
      expect(graph).toMatchObject({ nodes: [{}, {}, { key: null, depth: 1, template: null }], edges: [{ to: null, importAlias: null, templateDigestSha256: null }, {}, { to: null, importAlias: null, templateDigestSha256: null }] });
      expect(await shape(target, { ...ARCHI }, { direction: "dependents" }, viewer)).toEqual({ nodes: ["archi#0"], edges: [], truncated: false });
      expect((await shape(target, { ...ARCHI }, { direction: "dependents", maxDepth: 1 }, viewer)).truncated).toBe(false);
      expect(sites(await target.catalog.getDependencyGraph({ ...(keyOf(low) as Loose), direction: "both" } as never, viewer))).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@query"]);
    }
    expect((await shape(target, { ...ARCHI }, { direction: "dependents" }, TENANT)).nodes).toEqual(["archi#0", "mid#2", "low#1", "top#2"]);
    expect(await target.catalog.getDependencyGraph({ ...(keyOf(top) as Loose), direction: "both" } as never, TENANT)).toMatchObject({ edges: [{ to: keyOf(low), importAlias: "dep0", templateDigestSha256: semanticProfileDigest(low) }, {}, {}, {}] });
  });
});

describe("TP-7 C1: pins to a version the viewer may not see", () => {
  const FAR = "0".repeat(64);
  /** A public domain profile and a public bridge, each pinning a visible version and a hidden one. */
  async function exposed(): Promise<{ readonly open: Bench; readonly low: Loose; readonly importer: Loose; readonly base: Loose }> {
    const low = template(HIDDEN, "low");
    const base = template(BASE, "base");
    const open = bench([bridge("a-bridge", [low, base])]);
    await registered(open, low);
    await registered(open, base);
    const importer = await registered(open, template(UI, "importer", "1.0.0", composing(low, base)));
    return { open, low, importer, base };
  }
  const answers = async ({ catalog }: Bench, { low, importer, base }: Record<"low" | "importer" | "base", Loose>, viewer: Loose): Promise<unknown[]> => {
    const asked = low as never as { lineage: never; id: string; version: string };
    const graph = (doc: Loose) => catalog.getDependencyGraph({ ...(keyOf(doc) as object), direction: "both" } as never, viewer);
    return [
      await catalog.listTemplates({}, viewer), await catalog.listTemplates({ limit: 1 }, viewer), await catalog.listLineages({}, viewer), await catalog.listBridgesFor({ lineage: BASE }, viewer),
      await catalog.listBridgesFor({ lineage: asked.lineage }, viewer), await catalog.listBridgesFor({ lineage: asked.lineage, templateId: asked.id, templateVersion: asked.version }, viewer),
      await graph(importer), await graph(base), await graph(low), await graph({ lineage: "engram", id: "a-bridge", version: "1.0.0" }),
      await catalog.resolveTemplateVersion(keyOf(importer), viewer), await catalog.resolveTemplateVersion({ ...(keyOf(low) as object), templateDigestSha256: semanticProfileDigest(low) } as never, viewer),
      await catalog.resolveTemplateVersion(keyOf({ lineage: "engram", id: "a-bridge", version: "1.0.0" }), viewer),
    ];
  };

  it("tells an unauthorized viewer nothing of the hidden version, in any query", async () => {
    const { open, ...docs } = await exposed();
    const target = narrowed(open, "private");
    for (const viewer of [{}, OTHER]) {
      const told = await answers(target, docs, viewer);
      // The very answers of registries where the version was never registered: neither its name nor its existence shows.
      expect(told).toEqual(await answers(narrowed(open, "gone"), docs, viewer));
      expect(JSON.stringify(told)).not.toMatch(new RegExp(`hidden|low|dep0|tenant-a|${hex(semanticProfileDigest(docs.low))}`));
      expect(await target.catalog.listTemplates({ lineage: UI }, viewer)).toMatchObject({ items: [{ templateId: "importer", composedLineagePins: [null, pinTo(docs.base, "dep1")] }] });
      expect(await target.catalog.listBridgesFor({ lineage: BASE }, viewer)).toMatchObject({ items: [{ templateId: "a-bridge", composedLineagePins: [null, pinTo(docs.base, "dep1")] }] });
      expect(refs(await target.catalog.listBridgesFor({ lineage: HIDDEN }, viewer))).toEqual([]);
    }
  });

  it("withholds the record of an importer whose bytes state the pin, and still checks the digest asked", async () => {
    const { open, importer, base } = await exposed();
    const { catalog } = narrowed(open, "private");
    expect(await catalog.resolveTemplateVersion(keyOf(importer), OTHER)).toEqual({ ok: true, status: "found", record: null });
    expect(sites(await catalog.resolveTemplateVersion({ ...(keyOf(importer) as object), templateDigestSha256: `sha256:${FAR}` } as never, OTHER))).toEqual(["MM_DIGEST_MISMATCH@lookup.templateDigestSha256"]);
    expect(await catalog.resolveTemplateVersion(keyOf(base), OTHER)).toMatchObject({ record: { document: base } });
    expect(await catalog.resolveTemplateVersion(keyOf(importer), TENANT)).toMatchObject({ record: { document: importer } });
  });

  it("shows the tenant every pin in full", async () => {
    const { open, low, importer, base } = await exposed();
    const { catalog } = narrowed(open, "private");
    const pins = [pinTo(low, "dep0"), pinTo(base, "dep1")];
    expect(await catalog.listTemplates({ lineage: UI }, TENANT)).toMatchObject({ items: [{ composedLineagePins: pins }] });
    expect(await catalog.listBridgesFor({ lineage: HIDDEN }, TENANT)).toMatchObject({ items: [{ templateId: "a-bridge", composedLineagePins: pins }] });
    expect(await catalog.getDependencyGraph({ ...(keyOf(importer) as object), direction: "imports" } as never, TENANT)).toEqual(await open.catalog.getDependencyGraph({ ...(keyOf(importer) as object), direction: "imports" } as never).then((graph) => (
      graph.ok ? { ...graph, nodes: graph.nodes.map((node) => (node.key?.lineage === HIDDEN ? { ...node, template: { ...node.template, visibility: "private:tenant-a" } } : node)) } : graph)));
  });

  it("withholds a hidden parent or successor from the summaries of its public neighbour", async () => {
    const target = bench();
    const first = await registered(target, template(BASE, "base"), PRIVATE);
    const second = await registered(target, template(BASE, "base", "1.1.0", { parent_pin: pinOf(first), node_types: { Thing: { definition: "thing" }, Two: {} } }));
    const third = await registered(target, template(BASE, "base", "1.2.0", { parent_pin: pinOf(second), node_types: { Thing: { definition: "thing" }, Two: {}, Three: {} } }), PRIVATE);
    await moved(target, second, { to: "superseded", supersededBy: pinOf(third), migrationRef: "doc:1" });
    const own = { lineage: BASE, lifecycles: ["superseded" as const] };
    expect(await target.catalog.listTemplates(own, TENANT)).toMatchObject({ items: [{ parentPin: pinOf(first), supersededBy: pinOf(third) }] });
    expect(await target.catalog.listTemplates(own, OTHER)).toMatchObject({ items: [{ templateVersion: "1.1.0", parentPin: null, supersededBy: null }] });
  });
});

describe("TP-7 C2: the record of a version whose parent or successor is hidden", () => {
  const PUBLIC = { visibility: "public" };
  const two = { Thing: { definition: "thing" }, Two: {} };
  /** 1.0.0, then 1.1.0 (public), then 1.2.0 that supersedes it. Admission takes any visibility on either side. */
  async function stream(parent: Loose, successor: Loose): Promise<{ readonly target: Bench; readonly docs: readonly [Loose, Loose, Loose] }> {
    const target = bench();
    const first = await registered(target, template(BASE, "base"), parent);
    const second = await registered(target, template(BASE, "base", "1.1.0", { parent_pin: pinOf(first), node_types: two }));
    const third = await registered(target, template(BASE, "base", "1.2.0", { parent_pin: pinOf(second), node_types: { ...two, Three: {} } }), successor);
    await moved(target, second, { to: "superseded", supersededBy: pinOf(third), migrationRef: "doc:1" });
    return { target, docs: [first, second, third] };
  }

  it("withholds it when both are hidden, and tells their key and digest to the tenant alone", async () => {
    const { target, docs: [first, second, third] } = await stream(PRIVATE, PRIVATE);
    // The same public row where its neighbours are no longer registered: the answers must not differ.
    const gone = createCrossLineageCatalog({ ...target.ports, thirdParty: { listTemplates: async (filter) => {
      const listed = await target.store.listTemplates(filter);
      return listed.ok ? { ...listed, records: listed.records.filter(({ row }) => row.visibility === "public") } : listed;
    } } });
    for (const viewer of [undefined, {}, OTHER]) {
      const told = await target.catalog.resolveTemplateVersion(keyOf(second), viewer);
      expect(told).toEqual({ ok: true, status: "found", record: null });
      expect(told).toEqual(await gone.resolveTemplateVersion(keyOf(second), viewer));
      expect(await target.catalog.resolveTemplateVersion({ ...(keyOf(second) as object), templateDigestSha256: semanticProfileDigest(second) } as never, viewer)).toEqual(told);
      expect(sites(await target.catalog.resolveTemplateVersion({ ...(keyOf(second) as object), templateDigestSha256: semanticProfileDigest(first) } as never, viewer))).toEqual(["MM_DIGEST_MISMATCH@lookup.templateDigestSha256"]);
      for (const doc of [first, third]) expect(sites(await target.catalog.resolveTemplateVersion(keyOf(doc), viewer))).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@lookup"]);
    }
    expect(await target.catalog.resolveTemplateVersion(keyOf(second), TENANT)).toMatchObject({ record: { row: { parentPin: pinOf(first), supersededBy: pinOf(third) }, document: second } });
  });

  it("withholds it when only one is hidden", async () => {
    for (const [parent, successor] of [[PRIVATE, PUBLIC], [PUBLIC, PRIVATE]] as const) {
      const { target, docs: [, second] } = await stream(parent, successor);
      expect(await target.catalog.resolveTemplateVersion(keyOf(second), OTHER)).toEqual({ ok: true, status: "found", record: null });
      expect(await target.catalog.resolveTemplateVersion(keyOf(second), TENANT)).toMatchObject({ record: { document: second } });
    }
  });

  it("gives it when both are visible, and when there is neither", async () => {
    const { target, docs: [first, second, third] } = await stream(PUBLIC, PUBLIC);
    expect(await target.catalog.resolveTemplateVersion(keyOf(second), OTHER)).toMatchObject({ record: { row: { parentPin: pinOf(first), supersededBy: pinOf(third) }, document: second } });
    // Neither pin is stated here, so the summary holds the same nulls as a redacted one.
    expect(await target.catalog.listTemplates({ templateId: "base", limit: 1 }, OTHER)).toMatchObject({ items: [{ templateVersion: "1.0.0", parentPin: null, supersededBy: null }] });
    expect(await target.catalog.resolveTemplateVersion(keyOf(first), OTHER)).toMatchObject({ record: { row: { parentPin: null }, document: first } });
  });
});

describe("TP-7 C1: admission", () => {
  const settings = { lifecycle: "published", originTxId: "tx:1" };

  it("refuses a public version pinning a private one, exactly as if it were not registered", async () => {
    const target = bench();
    const low = await registered(target, template(HIDDEN, "low"), PRIVATE);
    const importer = template(BASE, "mid", "1.0.0", composing(low));
    const refused = await target.store.registerTemplateVersion(request(importer), settings);
    expect([(refused as { status: string }).status, ...sites(refused)]).toEqual(["refused-metamodel-invalid", "MM_COMPOSE_TARGET_NOT_REGISTERED@composed_lineage_pins[0]"]);
    expect(refused).toEqual(await bench().store.registerTemplateVersion(request(importer), settings));
    // Nor does a wrong digest tell that the version exists.
    const guess = { ...low, node_types: { Other: {} } };
    expect(sites(await target.store.registerTemplateVersion(request(template(BASE, "mid", "1.0.0", composing(guess))), settings))).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@composed_lineage_pins[0]"]);
    expect(refs(await target.catalog.listTemplates({ lineage: BASE }, TENANT))).toEqual([]);
  });

  it("admits a private pin within its tenant alone, and a public pin from anywhere", async () => {
    const target = bench();
    const low = await registered(target, template(HIDDEN, "low"), PRIVATE);
    const base = await registered(target, template(BASE, "base"));
    await registered(target, template(BASE, "same", "1.0.0", composing(low, base)), PRIVATE);
    expect(sites(await target.store.registerTemplateVersion(request(template(BASE, "other", "1.0.0", composing(low)), { visibility: "private:tenant-b" }), settings))).toEqual(["MM_COMPOSE_TARGET_NOT_REGISTERED@composed_lineage_pins[0]"]);
  });

  it("publishes a private draft that pins its own tenant", async () => {
    const target = bench();
    const low = await registered(target, template(HIDDEN, "low"), PRIVATE);
    const draft = template(BASE, "mid", "1.0.0", composing(low));
    expect(sites(await target.store.registerTemplateVersion(request(draft, PRIVATE), { ...settings, lifecycle: "draft" }))).toEqual(["ok"]);
    await moved(target, draft, { to: "published" });
  });
});

describe("TP-7 resolveTemplateVersion and deny-as-missing", () => {
  it("resolves exact versions of both registries and checks a stated digest", async () => {
    const target = bench();
    const doc = await registered(target, template(UI, "ui"));
    const found = await target.catalog.resolveTemplateVersion({ ...(keyOf(doc) as object), templateDigestSha256: semanticProfileDigest(doc) } as never);
    expect(found).toMatchObject({ ok: true, status: "found", record: { row: { lineage: UI, templateId: "ui" }, document: doc } });
    expect(await target.catalog.resolveTemplateVersion(keyOf(ARCHI))).toMatchObject({ ok: true, record: { lineage: "archi", locked: true } });
    const wrong = await target.catalog.resolveTemplateVersion({ ...(keyOf(doc) as object), templateDigestSha256: `sha256:${"0".repeat(64)}` } as never);
    expect([wrong.status, ...sites(wrong)]).toEqual(["refused-integrity-mismatch", "MM_DIGEST_MISMATCH@lookup.templateDigestSha256"]);
  });

  it("answers a private version to its tenant alone, and to anyone else exactly as a missing one", async () => {
    const target = bench();
    const doc = await registered(target, template(HIDDEN, "low"), PRIVATE);
    expect((await target.catalog.resolveTemplateVersion(keyOf(doc), TENANT)).ok).toBe(true);
    expect(refs(await target.catalog.listTemplates({ lineage: HIDDEN }, TENANT))).toEqual([`${HIDDEN}:low@1.0.0`]);
    for (const viewer of [undefined, {}, { viewerTenant: undefined }, OTHER, { viewerTenant: "tenant" }]) {
      const missing = await target.catalog.resolveTemplateVersion(keyOf(template(HIDDEN, "absent")), viewer);
      expect(missing).toMatchObject({ ok: false, status: "not-found" });
      expect(await target.catalog.resolveTemplateVersion(keyOf(doc), viewer)).toEqual(missing);
      expect(await target.catalog.resolveTemplateVersion({ ...(keyOf(doc) as object), templateDigestSha256: `sha256:${"0".repeat(64)}` } as never, viewer)).toEqual(missing);
      const listings = [await target.catalog.listTemplates({}, viewer), await target.catalog.listTemplates({ lineage: HIDDEN }, viewer), await target.catalog.listLineages({}, viewer), await target.catalog.listBridgesFor({ lineage: HIDDEN }, viewer)];
      expect(listings.every((item) => item.ok)).toBe(true);
      expect(JSON.stringify(listings)).not.toMatch(/hidden|low|tenant-a/);
    }
  });

  it("does not grant an anonymous viewer the tenant named undefined, nor an invisible row a page boundary", async () => {
    const target = bench();
    await registered(target, template(BASE, "a"));
    await registered(target, template(BASE, "b"), { visibility: "private:undefined" });
    for (const viewer of [undefined, {}, { viewerTenant: undefined }]) {
      expect(await target.catalog.listTemplates({ lineage: BASE, limit: 1 }, viewer)).toMatchObject({ items: [{ templateId: "a" }], nextCursor: null });
    }
  });

  it("answers a corrupt registry without naming what is corrupt, even to a caller asking for another row", async () => {
    const target = bench();
    const low = await registered(target, template(HIDDEN, "low"), PRIVATE);
    const failing = async (patch: Partial<CrossLineageCatalogPorts>): Promise<void> => {
      const catalog = createCrossLineageCatalog({ ...target.ports, ...patch });
      for (const result of [await catalog.listTemplates(), await catalog.listLineages(), await catalog.resolveTemplateVersion(keyOf(ARCHI)), await catalog.listBridgesFor({ lineage: "archi" }), await catalog.getDependencyGraph({ ...(keyOf(ARCHI) as object), direction: "both" } as never)]) {
        expect([result.status, ...sites(result)]).toEqual(["refused-integrity-mismatch", "MM_DIGEST_MISMATCH@registry"]);
        expect(JSON.stringify(result)).not.toMatch(/hidden|low|secret/);
      }
    };
    await failing({ thirdParty: { listTemplates: async () => ({ ok: false, status: "refused-integrity-mismatch", diagnostics: [{ code: "MM_DIGEST_MISMATCH", path: "secret", message: "secret" }] as never, g0: null }) } });
    await failing({ builtins: { listTemplates: async () => { throw new Error("secret"); } } });
    // A registered target under another digest than its pin: the two registries no longer agree.
    await failing({ builtins: { listTemplates: async () => ({ ok: true, status: "ok", records: [bridge("x", [{ ...low, node_types: { Other: {} } }])] }) } });
  });
});

describe("TP-7 boundary and invariants", () => {
  it("refuses unknown members, unregistrable names, floating versions and non-plain input", async () => {
    const { catalog } = bench();
    const key = keyOf(ARCHI) as Loose;
    const cases: readonly (readonly [Promise<{ readonly ok: boolean }>, string])[] = [
      [catalog.listTemplates({ tenant: "x" } as never), `${SYNTAX}@filter.tenant`], [catalog.listTemplates(null as never), `${SYNTAX}@filter`],
      [catalog.listTemplates(new Proxy({}, {})), `${SYNTAX}@filter`], [catalog.listTemplates({ get lineage(): never { throw new Error("ran"); } }), `${SYNTAX}@filter.lineage`],
      [catalog.listTemplates({ lineage: "acme" } as never), "MM_TP_LINEAGE_INVALID_SYNTAX@filter.lineage"], [catalog.listTemplates({ lifecycles: ["live"] } as never), `${SYNTAX}@filter.lifecycles`],
      [catalog.listTemplates({ includeRetired: "no" } as never), `${SYNTAX}@filter.includeRetired`], [catalog.listLineages({ family: "XYZ" } as never), `${SYNTAX}@filter.family`],
      [catalog.resolveTemplateVersion({ ...key, templateVersion: "latest" } as never), "MM_VERSION_NOT_EXACT_SEMVER@lookup.templateVersion"],
      [catalog.resolveTemplateVersion({ lineage: "archi", templateId: "archi" } as never), "MM_VERSION_NOT_EXACT_SEMVER@lookup.templateVersion"],
      [catalog.resolveTemplateVersion({ ...key, templateDigestSha256: "x" } as never), "MM_COMPOSE_INVALID_DIGEST@lookup.templateDigestSha256"],
      [catalog.listBridgesFor({} as never), "MM_TP_LINEAGE_INVALID_SYNTAX@target.lineage"], [catalog.getDependencyGraph({ ...key } as never), `${SYNTAX}@query.direction`],
      [catalog.listTemplates({}, { viewerTenant: "Tenant A" }), `${SYNTAX}@viewer.viewerTenant`], [catalog.listTemplates({}, { tenant: "x" } as never), `${SYNTAX}@viewer.tenant`], [catalog.listTemplates({}, null as never), `${SYNTAX}@viewer`],
    ];
    for (const [answer, site] of cases) {
      const result = await answer;
      expect([(result as { status?: string }).status, ...sites(result)]).toEqual(["refused-metamodel-invalid", site]);
    }
  });

  it("reads its input when called", async () => {
    const { catalog } = bench();
    const filter = { lineage: "archi" as const, limit: 1 };
    const answer = catalog.listTemplates(filter);
    filter.limit = 0;
    expect((await answer).ok).toBe(true);
  });

  it("keeps the closed sets, loads no code and stays within 150 counted lines", () => {
    expect([...VALID_LINEAGES].sort()).toEqual(["archi", "engram", "h2a", "track"]);
    expect([METAMODEL_DIAGNOSTIC_CODES.length, THIRD_PARTY_DIAGNOSTIC_CODES.length]).toEqual([40, 23]);
    expect(new Set([...METAMODEL_DIAGNOSTIC_CODES, ...THIRD_PARTY_DIAGNOSTIC_CODES]).size).toBe(63);
    for (const name of ["query.ts", "query-input.ts"]) {
      const source = readFileSync(fileURLToPath(new URL(`../../src/lineage-registry/third-party/${name}`, import.meta.url)), "utf8");
      expect(source).not.toMatch(/\bimport\(|\brequire\(|\beval\(|new Function|child_process|Date\.now|new Date/);
      const counted = source.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("//"));
      expect(counted.length, name).toBeLessThanOrEqual(150);
    }
  });
});
