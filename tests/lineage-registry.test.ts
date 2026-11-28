import { createHash, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as rootApi from "../src/index.js";
import * as registryApi from "../src/lineage-registry/store.js";
import {
  ARCHI_V1_BOOTSTRAP_KEY,
  ARCHI_V1_BOOTSTRAP_RECORD,
  LINEAGE_REGISTRATION_RIGHTS,
  LINEAGE_REGISTRY_PORT_VERSION,
  LINEAGE_SOLE_AUTHOR_PROVIDER,
  createInMemoryLineageRegistryStorage,
  createLineageRegistryStore,
  openLineageRegistryStore,
  verifySignedH2AMandate,
  type H2AWireMandateEnvelope,
  type LineageRegistryKey,
  type LineageRegistryStoragePort,
  type LineageRegistryStore,
  type LineageRegistryStoredRow,
  type ListTemplatesFilter,
} from "../src/lineage-registry/store.js";
import type { Sha256Digest } from "../src/metamodel-contracts.js";
import type { MetamodelTemplateDocument } from "../src/metamodel/types.js";
import {
  ARCHI1_DECLARATION,
  ARCHI_V1,
  ARCHI_V1_PIN,
  RECORD_ARCHI_V1,
} from "../src/ontology-guardian/archi-profile.js";
import type { MappingFile } from "../src/ontology-guardian/types.js";

/*
 * Time in this suite is the fixed clock below and nothing else. `NOW` is deliberately far from any real date: the
 * suite gives the same results whatever the wall clock reads, which the tests of the clock prove by moving it.
 */
const NOW = "2024-03-01T12:00:00.000Z";
const A_MILLISECOND_LATER = "2024-03-01T12:00:00.001Z";
const A_MILLISECOND_EARLIER = "2024-03-01T11:59:59.999Z";
const TOMORROW = "2024-03-02T12:00:00.000Z";

const SYNTAX = "MM_SYNTAX_NON_PLAIN_OBJECT";
const PROTO_KEY = "MM_SYNTAX_FORBIDDEN_PROTO_KEY";
const IDENTITY = "MM_IDENTITY_MISSING_REQUIRED";
const NOT_SEMVER = "MM_VERSION_NOT_EXACT_SEMVER";
const MANDATE = "MM_AUTH_MANDATE_MISSING_OR_INVALID";
const SOLE_AUTHOR = "MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION";
const INTEGRITY = "MM_DIGEST_MISMATCH";
const NOT_REGISTERED = "MM_COMPOSE_TARGET_NOT_REGISTERED";

/** Independent RFC 8785 serialisation of the JSON the suite builds: strings, integers, booleans, null. */
function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const members = Object.entries(value).filter(([, member]) => member !== undefined);
  members.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${members.map(([name, member]) => `${JSON.stringify(name)}:${jcs(member)}`).join(",")}}`;
}

const sha256 = (bytes: string | Uint8Array): Sha256Digest =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);
const textOf = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** The semantic projection of a template, as Spec 0 §2.4 states it, written out here independently. */
function semanticProjection(value: unknown, path: readonly string[] = []): unknown {
  if (Array.isArray(value)) return value.map((item, index) => semanticProjection(item, [...path, String(index)]));
  if (value === null || typeof value !== "object") return value;
  const kept = Object.entries(value).filter(([name]) => {
    const excludedRoot = ["sourcePath", "profile_hash", "presentation", "presentation_hash"];
    if (path.length === 0 && excludedRoot.includes(name)) return false;
    return !(path.length === 2 && path[0] === "node_types" && name === "visual_encoding");
  });
  return Object.fromEntries(kept.map(([name, member]) => [name, semanticProjection(member, [...path, name])]));
}
const templateDigestOf = (template: unknown): Sha256Digest => sha256(jcs(semanticProjection(template)));

type Refused = { readonly diagnostics?: ReadonlyArray<{ readonly code: string; readonly path: string }> };
/** The refusals of a result as `code@path`, in order: what every negative vector asserts, exactly. */
const sites = (result: unknown): string[] =>
  ((result as Refused).diagnostics ?? []).map((found) => `${found.code}@${found.path}`);

interface Signer {
  readonly keyId: string;
  readonly instance: string;
  readonly publicKeyPem: string;
  readonly privateKeyPem: string;
}

function signer(keyId: string, instance: string): Signer {
  const pair = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { keyId, instance, publicKeyPem: pair.publicKey, privateKeyPem: pair.privateKey };
}

/** Keys generated for the suite. No key of any real system is read. */
const PRINCIPAL = signer("key:principal", "h2a:principal");
const COSIGNER = signer("key:cosigner", "h2a:principal");
const EXECUTIF = signer("key:executif", "h2a:executif");
const REVOKED = signer("key:revoked", "h2a:principal");
const BOUND_ELSEWHERE = signer("key:bound-elsewhere", "h2a:principal");
const STRANGER = signer("key:stranger", "h2a:principal");

/** Flips one bit inside the 32-byte Ed25519 public key material of an SPKI PEM while keeping valid DER. */
function flipSpkiPublicKeyBit(pem: string): string {
  const der = Buffer.from(createPublicKey(pem).export({ type: "spki", format: "der" }));
  der[der.length - 1] = der[der.length - 1]! ^ 0x01;
  return `-----BEGIN PUBLIC KEY-----\n${der.toString("base64")}\n-----END PUBLIC KEY-----\n`;
}

const RSA_PUBLIC_PEM = generateKeyPairSync("rsa", {
  modulusLength: 1024,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
}).publicKey;

type KeyTable = Readonly<Record<string, unknown>>;
const KEY_TABLE: KeyTable = {
  [PRINCIPAL.keyId]: { publicKeyPem: PRINCIPAL.publicKeyPem },
  [COSIGNER.keyId]: { publicKeyPem: COSIGNER.publicKeyPem, instance: PRINCIPAL.instance },
  [EXECUTIF.keyId]: { publicKeyPem: EXECUTIF.publicKeyPem, instance: EXECUTIF.instance },
  [REVOKED.keyId]: { publicKeyPem: REVOKED.publicKeyPem, revoked: true },
  [BOUND_ELSEWHERE.keyId]: { publicKeyPem: BOUND_ELSEWHERE.publicKeyPem, instance: "h2a:someone-else" },
};
const trustRootOf = (table: KeyTable) => ({
  resolvePublicKey: (keyId: string) => (Object.hasOwn(table, keyId) ? table[keyId] : null),
});
const TRUST_ROOT = trustRootOf(KEY_TABLE);
const fixedClock = (iso: string = NOW) => ({ now: () => iso });

type Loose = Record<string, unknown>;
interface EnvelopeParts {
  readonly by?: Signer;
  readonly role?: string;
  readonly rights?: readonly string[];
  readonly expiresAt?: string;
  readonly mandatedRole?: string;
  /** Changes the envelope before it is signed: the signature covers the change. */
  readonly signedWith?: (envelope: Loose) => void;
}

/** The part of an envelope h2a signs: everything but `signatures`. */
function unsignedEnvelope(parts: EnvelopeParts = {}): Loose {
  const by = parts.by ?? PRINCIPAL;
  const envelope: Loose = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: "env:mandate:1",
    type: "event",
    artifactKind: "MANDATE",
    createdAt: NOW,
    actor: { instance: by.instance, role: parts.role ?? "PRINCIPAL", scope: "scope:workspace" },
    body: {
      kind: "MANDATE",
      id: "mandate:1",
      instance: "track:publisher",
      role: parts.mandatedRole ?? "AGENTS",
      scope: "scope:workspace",
      rights: [...(parts.rights ?? [LINEAGE_REGISTRATION_RIGHTS.track])],
      ...(parts.expiresAt === undefined ? {} : { expiresAt: parts.expiresAt }),
    },
  };
  parts.signedWith?.(envelope);
  return envelope;
}

const signatureOf = (unsigned: Loose, by: Signer): string =>
  sign(null, Buffer.from(jcs(unsigned), "utf8"), by.privateKeyPem).toString("base64");

/** A signed mandate envelope and the digest of its signed bytes, both computed here, not by the registry. */
function signedMandate(parts: EnvelopeParts = {}, ...cosigners: readonly Signer[]) {
  const unsigned = unsignedEnvelope(parts);
  const signers = [parts.by ?? PRINCIPAL, ...cosigners];
  const signatures = signers.map((by) => ({ by: by.keyId, alg: "ed25519", value: signatureOf(unsigned, by) }));
  return {
    wireEnvelope: { ...unsigned, signatures } as unknown as H2AWireMandateEnvelope,
    envelopeDigest: sha256(jcs(unsigned)),
  };
}

/** A copy of a signed envelope changed after it was signed: the signature no longer covers it. */
function tampered(envelope: H2AWireMandateEnvelope, change: (copy: Loose) => void): H2AWireMandateEnvelope {
  const copy = structuredClone(envelope) as unknown as Loose;
  change(copy);
  return copy as unknown as H2AWireMandateEnvelope;
}

const TRACK_MANDATE = signedMandate({ expiresAt: TOMORROW });
const H2A_MANDATE = signedMandate({
  by: EXECUTIF,
  role: "EXECUTIF",
  rights: [LINEAGE_REGISTRATION_RIGHTS.h2a],
});

const TRACK_ID = "sentropic.agile-product";
function trackTemplate(version = "1.0.0"): MetamodelTemplateDocument {
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "track",
    id: TRACK_ID,
    version,
    default_language: "en",
    composed_lineage_pins: [],
    node_types: {
      WorkItem: {
        definition: "Trackable unit of product work.",
        id_prefix: "WI",
        aliases: ["work-item"],
        attributes: {
          title: { kind: "string", required: true, minLength: 1, maxLength: 160 },
          rank: { kind: "integer", required: true, min: 0, max: 3 },
        },
        state_machines: {
          realization: {
            states: ["to-do", "in-progress", "closed"],
            initial_state: "to-do",
            terminal_states: ["closed"],
            transitions: [
              { from: ["to-do"], to: ["in-progress"], authority: "author" },
              { from: ["in-progress"], to: ["closed"], authority: "mandated-act" },
            ],
          },
        },
        visual_encoding: { shape: "box", fill: "solid", border: "normal", color_hex: "#2B6CB0" },
      },
      RiskEntry: {
        definition: "Tracked project risk.",
        id_prefix: "RSK",
        attributes: { severity: { kind: "enum", values: ["low", "medium", "high"] } },
      },
    },
    relation_types: {
      depends_on: {
        description: "Ordering dependency between work items.",
        source_types: ["WorkItem"],
        target_types: ["WorkItem"],
        cardinality: { out: { min: 0, max: "many" }, in: { min: 0, max: "many" } },
      },
    },
    domain_policies: {
      levels: [
        { id: "milestone", rank: 0 },
        { id: "deliverable", rank: 1 },
      ],
      autonomy_policy: { actor_classes: ["human", "agent"], max_autonomous_create_rank: 1 },
    },
    file_projections: {
      pr_slice: {
        kind: "track-pr-slice",
        content_mode: "both",
        root_dir: ".track",
        event_journal: {
          relative_path_template: ".track/events.jsonl",
          format: "track-events-jsonl/v1",
          forbid_header_lines: true,
          aggregates: ["item", "risk"],
          event_types: ["item.created", "risk.recorded"],
          order_by: ["stream_seq"],
          frame_integrity: "positional-prevhash-and-aggregate-seq",
          envelope_contract: {
            core_fields: ["id", "type", "aggregate", "aggregateId", "at", "by", "payload"],
            optional_core_fields: ["prov", "clientToken", "cmdId", "cmd"],
            frame_fields: ["seq", "prevHash", "contentHash"],
          },
        },
        head_anchor: { relative_path_template: ".track/head.json", format: "track-head/v1" },
        state_snapshot: {
          relative_path_template: ".track/snapshot.json",
          schema: "track.state-snapshot/v1",
          include_collections: ["items"],
          status_vocabulary: ["to-do", "in-progress", "closed"],
          stage_vocabulary: ["to-do", "in-progress", "closed"],
          remaining_work_realizations: ["to-do", "in-progress"],
        },
        link_fingerprint_sidecar: {
          relative_path_template: ".track/engram-link.json",
          schema: "engram.track-pr-link-fingerprint/v1",
          hash_algorithm: "sha256-rfc8785",
        },
      },
    },
  };
}

function h2aTemplate(): MetamodelTemplateDocument {
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "h2a",
    id: "sentropic.h2a-roles-and-activities",
    version: "1.0.0",
    default_language: "en",
    composed_lineage_pins: [],
    node_types: {
      H2aRole: {
        definition: "Governed H2A authority role.",
        id_prefix: "HRL",
        attributes: { role_code: { kind: "string", required: true, minLength: 2, maxLength: 64 } },
      },
    },
    file_projections: {
      harness_overlay: {
        kind: "h2a-harness-overlay",
        root_dir: ".h2a",
        relative_path_template: ".h2a/overlay.json",
        precedence: "tighten-only",
        format: "json",
        include_node_types: ["H2aRole"],
        order_by: ["entity_id"],
        projected_fields: ["role_code"],
      },
    },
  };
}

function archi2Template(): MetamodelTemplateDocument {
  const named = { name: { kind: "string" as const, required: true, minLength: 1, maxLength: 200 } };
  return {
    metamodel_version: "engram.metamodel/v1",
    lineage: "archi",
    id: "archi",
    version: "2.0.0",
    default_language: "en",
    parent_pin: ARCHI_V1_PIN,
    composed_lineage_pins: [],
    node_types: {
      ...Object.fromEntries(
        ARCHI_V1.declaration.entityTypes.map((entity) => [
          entity.id,
          { definition: `Legacy archi@1 entity ${entity.label}`, attributes: named },
        ]),
      ),
      capability: {
        definition: "Architectural capability introduced in archi@2.",
        id_prefix: "CAP",
        attributes: named,
      },
    },
  };
}

const ARCHI_V1_SHA256: Sha256Digest = `sha256:${ARCHI_V1_PIN.contentDigest}`;
/** An engram-authored bridge that pins archi@1 and names one of its types as a relation endpoint. */
function bridgeTemplate(change: (template: Loose) => void = () => undefined): MetamodelTemplateDocument {
  const template: Loose = {
    metamodel_version: "engram.metamodel/v1",
    lineage: "engram",
    id: "track-archi2-bridge",
    version: "1.0.0",
    composed_lineage_pins: [
      {
        importAlias: "archi_v1",
        lineage: "archi",
        templateId: "archi",
        templateVersion: "1.0.0",
        templateDigestSha256: ARCHI_V1_SHA256,
      },
    ],
    registries: {
      bridge_notes: {
        source: "registries/notes.csv",
        id_column: "id",
        label_column: "label",
        node_type: "BridgeNote",
      },
    },
    node_types: {
      BridgeNote: {
        definition: "A note on an architecture asset.",
        id_prefix: "BN",
        registry: "bridge_notes",
      },
    },
    relation_types: {
      annotates: {
        description: "A note annotates an actor.",
        source_types: ["BridgeNote"],
        target_types: ["archi_v1:actor"],
      },
    },
  };
  change(template);
  return template as unknown as MetamodelTemplateDocument;
}

const PROVENANCE = {
  sourceRepo: "h2a",
  sourcePath: "packages/track/src/ontology/templates/t.yaml",
  sourceRevision: "rev-1",
};
const TRACK_KEY: LineageRegistryKey = { lineage: "track", templateId: TRACK_ID, templateVersion: "1.0.0" };
const BRIDGE_KEY: LineageRegistryKey = {
  lineage: "engram",
  templateId: "track-archi2-bridge",
  templateVersion: "1.0.0",
};

/** A registration by Track of a track template, valid as it stands: each negative vector changes one thing. */
const trackRequest = (template: unknown = trackTemplate(), more: Loose = {}): Loose => ({
  template,
  callerProvider: LINEAGE_SOLE_AUTHOR_PROVIDER.track,
  provenance: PROVENANCE,
  originTxId: "tx:track:1",
  ...TRACK_MANDATE,
  ...more,
});

/** A registration by engram of one of its own templates. */
const engramRequest = (template: unknown, more: Loose = {}): Loose => ({
  template,
  callerProvider: "engram",
  provenance: { sourceRepo: "engram", sourcePath: "profiles/bridge.yaml", sourceRevision: "rev-9" },
  originTxId: "tx:engram:1",
  ...more,
});

const keyTextOf = (key: LineageRegistryKey): string => `${key.lineage}|${key.templateId}|${key.templateVersion}`;

/**
 * A storage the suite can look into and corrupt: a table of rows it hands out as they are, never checked. It
 * counts every call, and `answers` replaces what a method returns.
 */
function tableStorage() {
  const rows = new Map<string, LineageRegistryStoredRow>();
  const calls = { getRow: 0, putRow: 0, listRows: 0 };
  const answers: {
    getRow?: (key: LineageRegistryKey) => unknown;
    putRow?: (row: LineageRegistryStoredRow) => unknown;
    listRows?: (filter?: ListTemplatesFilter) => unknown;
  } = {};
  const storage: LineageRegistryStoragePort = {
    getRow(key) {
      calls.getRow += 1;
      if (answers.getRow !== undefined) return answers.getRow(key) as LineageRegistryStoredRow | null;
      return rows.get(keyTextOf(key)) ?? null;
    },
    putRow(row) {
      calls.putRow += 1;
      if (answers.putRow !== undefined) {
        answers.putRow(row);
        return;
      }
      rows.set(keyTextOf(row), row);
    },
    listRows(filter) {
      calls.listRows += 1;
      if (answers.listRows !== undefined) return answers.listRows(filter) as readonly LineageRegistryStoredRow[];
      return [...rows.values()].filter(
        (row) =>
          (filter?.lineage === undefined || row.lineage === filter.lineage) &&
          (filter?.templateId === undefined || row.templateId === filter.templateId),
      );
    },
  };
  /** Replaces the row of a key by a changed copy of it. The copy is a plain object: nothing of it is frozen. */
  const corrupt = (key: LineageRegistryKey, change: (row: Loose) => void): void => {
    const row = { ...rows.get(keyTextOf(key))! } as Loose;
    change(row);
    rows.set(keyTextOf(key), row as unknown as LineageRegistryStoredRow);
  };
  return { storage, rows, calls, answers, corrupt };
}

type Table = ReturnType<typeof tableStorage>;

async function opened(options: Loose = {}): Promise<LineageRegistryStore> {
  const result = await openLineageRegistryStore({ clock: fixedClock(), trustRoot: TRUST_ROOT, ...options });
  if (!result.ok) throw new Error(`the registry did not open: ${sites(result).join(", ")}`);
  return result.store;
}

/** A registry over a table the test may corrupt, holding archi@1, the track template and the bridge. */
async function populated(): Promise<{ readonly store: LineageRegistryStore; readonly table: Table }> {
  const table = tableStorage();
  const store = await opened({ storage: table.storage });
  for (const request of [trackRequest(), engramRequest(bridgeTemplate())]) {
    const registered = await store.registerTemplateVersion(request);
    if (registered.status !== "accepted") throw new Error(`fixture not registered: ${sites(registered).join(", ")}`);
  }
  return { store, table };
}

/** Counts every trap a value answers, and forwards each to the value. */
function counting<Target extends object>(target: Target) {
  const traps: Record<string, number> = {};
  const count = (name: string): void => {
    traps[name] = (traps[name] ?? 0) + 1;
  };
  const proxy = new Proxy(target, {
    get: (object, key, receiver) => (count("get"), count(`get:${String(key)}`), Reflect.get(object, key, receiver)),
    has: (object, key) => (count("has"), Reflect.has(object, key)),
    ownKeys: (object) => (count("ownKeys"), Reflect.ownKeys(object)),
    getPrototypeOf: (object) => (count("getPrototypeOf"), Reflect.getPrototypeOf(object)),
    getOwnPropertyDescriptor: (object, key) => (
      count("getOwnPropertyDescriptor"),
      count(`descriptor:${String(key)}`),
      Reflect.getOwnPropertyDescriptor(object, key)
    ),
  });
  return { proxy, traps };
}

function revokedProxy(target: object = {}): object {
  const { proxy, revoke } = Proxy.revocable(target, {});
  revoke();
  return proxy;
}

/** A proxy every trap of which throws. */
const throwingProxy = (target: object = {}): object =>
  new Proxy(target, {
    get: () => { throw new Error("trap:get"); },
    has: () => { throw new Error("trap:has"); },
    ownKeys: () => { throw new Error("trap:ownKeys"); },
    getPrototypeOf: () => { throw new Error("trap:getPrototypeOf"); },
    getOwnPropertyDescriptor: () => { throw new Error("trap:getOwnPropertyDescriptor"); },
  });

/** Builds a valid v2 template that renames `RiskEntry` -> `HazardEntry` with a pinned `MappingFile`. */
function trackV2WithRename(parentDigest: Sha256Digest) {
  const parentContentDigest = parentDigest.slice("sha256:".length);
  const mappingContentDigest = createHash("sha256").update("map:risk-to-hazard:2.0.0").digest("hex");
  const mappingFile: MappingFile = {
    mappingId: "track-agile-v1-to-v2",
    version: "2.0.0",
    contentDigest: mappingContentDigest,
    entries: [{ kind: "rename", from: "node_types.RiskEntry", to: "node_types.HazardEntry" }],
  };
  const base = trackTemplate("2.0.0") as unknown as Loose;
  const nodeTypes = { ...(base.node_types as Loose) };
  const risk = nodeTypes.RiskEntry as Loose;
  delete nodeTypes.RiskEntry;
  nodeTypes.HazardEntry = { ...risk, aliases: ["RiskEntry"], id_prefix: "HZD" };
  const doc = {
    ...base,
    parent_pin: { id: TRACK_ID, version: "1.1.0", contentDigest: parentContentDigest },
    mapping_pin: { id: mappingFile.mappingId, version: mappingFile.version, contentDigest: mappingFile.contentDigest },
    node_types: nodeTypes,
  };
  return { doc, mappingFile };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("lineage registry (Lot 0.4)", () => {
  it("the registry starts with archi@1 locked against any write and accepts a distinct archi@2", async () => {
    const table = tableStorage();
    const store = await opened({ storage: table.storage });

    // archi@1 is there from the start, and is the pinned declaration and nothing else.
    const archi1 = await store.resolveTemplateVersion(ARCHI_V1_BOOTSTRAP_KEY);
    expect(archi1).toMatchObject({ ok: true, status: "found" });
    if (!archi1.ok) return;
    const declaration = jcs(ARCHI1_DECLARATION);
    expect(textOf(archi1.record.pinnedRawBytes)).toBe(declaration);
    expect(archi1.record).toMatchObject({
      lineage: "archi",
      templateId: "archi",
      templateVersion: "1.0.0",
      metamodelVersion: "engram.metamodel/legacy-v0",
      locked: true,
      rawSha256: sha256(declaration),
      templateDigestSha256: ARCHI_V1_SHA256,
      pinsDigest: `sha256:${RECORD_ARCHI_V1.digests!.pinsDigest}`,
      mappingDigestSha256: null,
      parentPin: null,
      mappingPin: null,
      composedLineagePins: [],
      writerMandate: null,
      document: null,
      templateEnvelope: { ...ARCHI_V1_BOOTSTRAP_KEY, templateDigestSha256: ARCHI_V1_SHA256 },
    });
    expect(archi1.record.rawSha256).toBe(`sha256:${ARCHI_V1.artifactDigest}`);
    expect(archi1.record.nodeTypeIds).toEqual([
      "actor", "system", "repo", "package", "component", "runtime", "service", "api", "store", "artifact", "host",
    ]);
    expect(archi1.record.bundleDigest).toBe(`sha256:${JSON.parse(archi1.record.pinnedBundleJson).digest}`);
    const { templateEnvelope: _envelope, document: _document, ...stored } = archi1.record;
    expect(stored).toEqual(ARCHI_V1_BOOTSTRAP_RECORD);
    expect(table.calls.putRow).toBe(1);

    // No write reaches it: not by its sole author, not as text, not under a mandate, not by anyone else.
    const rewrite = { ...archi2Template(), version: "1.0.0", parent_pin: undefined };
    const attempts: Loose[] = [
      engramRequest(rewrite),
      engramRequest(JSON.stringify(rewrite)),
      engramRequest(rewrite, TRACK_MANDATE),
      engramRequest(rewrite, { callerProvider: LINEAGE_SOLE_AUTHOR_PROVIDER.track }),
      engramRequest(rewrite, { callerProvider: undefined }),
    ];
    for (const attempt of attempts) {
      const refused = await store.registerTemplateVersion(attempt);
      expect(refused.status).toBe("refused-metamodel-invalid");
      expect(sites(refused)).toEqual([`${SOLE_AUTHOR}@version`]);
    }
    expect(table.calls.putRow).toBe(1);

    // archi@2 is another version of the same template: engram registers it, and archi@1 does not move.
    const archi2 = await store.registerTemplateVersion(engramRequest(archi2Template()));
    expect(archi2).toMatchObject({ status: "accepted", changeClass: "major", idempotent: false });
    if (archi2.status !== "accepted") return;
    expect(archi2.record).toMatchObject({
      lineage: "archi",
      templateId: "archi",
      templateVersion: "2.0.0",
      metamodelVersion: "engram.metamodel/v1",
      locked: false,
      parentPin: ARCHI_V1_PIN,
      writerMandate: null,
      registeredAtIso: NOW,
      templateDigestSha256: templateDigestOf(archi2Template()),
    });
    expect(table.calls.putRow).toBe(2);
    const after = await store.resolveTemplateVersion(ARCHI_V1_BOOTSTRAP_KEY);
    expect(after.ok && textOf(after.record.pinnedRawBytes)).toBe(declaration);
    expect(after.ok && after.record.locked).toBe(true);
    const listed = await store.listTemplates({ lineage: "archi" });
    expect(listed.ok && listed.records.map((record) => record.templateVersion)).toEqual(["1.0.0", "2.0.0"]);

    // The archi lineage is engram's alone: one defect per vector.
    const another = { ...archi2Template(), version: "2.1.0" };
    const notEngram = await store.registerTemplateVersion(
      engramRequest(another, { callerProvider: "sentropic.track" }),
    );
    expect(sites(notEngram)).toEqual([`${SOLE_AUTHOR}@request.callerProvider`]);
    const unattributed = await store.registerTemplateVersion(engramRequest(another, { callerProvider: undefined }));
    expect(sites(unattributed)).toEqual([`${SOLE_AUTHOR}@request.callerProvider`]);
    const underMandate = await store.registerTemplateVersion(engramRequest(another, TRACK_MANDATE));
    expect(sites(underMandate)).toEqual([`${SOLE_AUTHOR}@request.wireEnvelope`]);
    expect(table.calls.putRow).toBe(2);
  });
});
